import Foundation

/// Small JSON files in the App Group: the app, the widgets and the share sheet read and write them.
/// No credential is ever stored here (see SessionVault).
final class SharedStore: @unchecked Sendable {
    static let group = Bundle.main.object(forInfoDictionaryKey: "NFAppGroup") as? String ?? ""
    static let shared = SharedStore(
        folder: FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?
            .appendingPathComponent("NewsFlux", isDirectory: true)
            ?? FileManager.default.temporaryDirectory.appendingPathComponent("NewsFlux", isDirectory: true))

    static let maxQueue = 200
    static let maxSeen = 2000
    static let maxQuick = 3

    enum File: String, CaseIterable {
        case snapshot, queue, outbox, notifications, seen, launch, status, focus, sources, answers, keep, articles, summary, quick, search, hideCounts, kept
    }

    struct Seen: Codable {
        var ids: [Int] = []
        /// False until the first refresh after enabling, which only records what exists.
        var primed = false
    }

    struct Status: Codable {
        /// The server refused the key: nothing is sent until the reader signs in again.
        var refused = false
        /// When the server last answered a refresh made by the phone itself.
        var checkedAt: String?
    }

    let folder: URL
    private let gate = NSLock()

    init(folder: URL) {
        self.folder = folder
        try? FileManager.default.createDirectory(
            at: folder, withIntermediateDirectories: true,
            attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
    }

    func read<T: Decodable>(_ file: File, as type: T.Type = T.self) -> T? {
        guard let data = try? Data(contentsOf: url(file)) else { return nil }
        return try? JSONDecoder().decode(T.self, from: data)
    }

    /// Reads, changes and writes as one step, also between processes.
    @discardableResult
    func update<T: Codable, R>(_ file: File, _ initial: T, _ change: (inout T) -> R) -> R {
        exclusively {
            var value = read(file, as: T.self) ?? initial
            let result = change(&value)
            write(file, value)
            return result
        }
    }

    func save<T: Codable>(_ file: File, _ value: T) {
        exclusively { write(file, value) }
    }

    func remove(_ file: File) {
        exclusively { _ = try? FileManager.default.removeItem(at: url(file)) }
    }

    /// Everything that belongs to an account. Notification choices stay unless asked.
    func clearAccount(includingSettings: Bool, keepingQueue: Bool = false) {
        for file in File.allCases
        where (includingSettings || ![.notifications, .focus, .summary].contains(file)) && !(keepingQueue && file == .queue) {
            remove(file)
        }
        for name in ["images", "icons"] { try? FileManager.default.removeItem(at: folder.appendingPathComponent(name)) }
        pictures.clear()
    }

    /// The server that refused the key, while what waits for it is kept; nil otherwise.
    var keptServer: String? { read(.kept) }

    /// The account goes. With `server`, the one that refused its key, what waits to be sent and the
    /// notification choices stay for it.
    func endAccount(keeping server: String?) {
        clearAccount(includingSettings: server == nil, keepingQueue: server != nil)
        if let server { save(.kept, server) }
    }

    /// Before `session` is stored: what the `previous` one left is kept or cleared. True when
    /// something was cleared, so that what the system shows of it goes too.
    func startAccount(on session: Session, after previous: Session?) -> Bool {
        let from = previous?.server ?? keptServer
        remove(.kept)
        if let from, from != session.server {
            clearAccount(includingSettings: true)
        } else if let previous, previous.token != session.token {
            // A new key for the same server: the same person signing in again, as far as can be told.
            clearAccount(includingSettings: false, keepingQueue: true)
        } else {
            // The same account keeps its status, the last check included: only the refusal goes.
            if previous == nil {
                remove(.status)
            } else {
                update(.status, Status()) { $0.refused = false }
            }
            return false
        }
        return true
    }

    // MARK: Snapshot

    var snapshot: Snapshot? { read(.snapshot) }

    /// Stores a snapshot from the reader or the server; changes still waiting to be sent win.
    @discardableResult
    func publish(_ snapshot: Snapshot) -> Snapshot {
        exclusively {
            let next = snapshot.trimmed.applying(read(.queue) ?? [])
            write(.snapshot, next)
            return next
        }
    }

    /// Stores what the server answered to a question asked when `before` was the snapshot and `waiting`
    /// the queue: that queue, and what was read or saved since, are newer than the answer, even when sent.
    func publishAnswer(
        since before: Snapshot?, waiting: [StoryChange], _ merge: (Snapshot?) -> Snapshot
    ) -> Snapshot {
        exclusively {
            let current = snapshot
            let since = Self.merge(waiting, current?.changes(since: before) ?? [])
            let changes = Self.merge(since, read(.queue) ?? [])
            let next = merge(current).trimmed.applying(changes)
            write(.snapshot, next)
            return next
        }
    }

    // MARK: Search

    /// True when the saved stories may be asked for again. The time is taken at once, so that two
    /// passes never ask together.
    func claimSaved(every pause: TimeInterval, now: Date) -> Bool {
        update(.search, SearchIndex()) { index in
            if let asked = index.asked, abs(now.timeIntervalSince(asked)) < pause { return false }
            index.asked = now
            return true
        }
    }

    // MARK: Changes made outside the reader

    /// Applies a change at once and queues it for the server; the reader hears of it by `outbox`.
    func change(_ change: StoryChange) {
        exclusively {
            write(.queue, Self.merge(read(.queue) ?? [], [change]))
            if let current = snapshot { write(.snapshot, current.applying([change])) }
            if let answers: [SourceAnswer] = read(.answers) { write(.answers, answers.map { $0.applying([change]) }) }
        }
        update(.outbox, [StoryChange]()) { $0 = Array(($0 + [change]).suffix(Self.maxQueue)) }
    }

    /// Removes what was sent, unless a newer choice for the same story replaced it meanwhile.
    func sent(_ changes: [StoryChange]) {
        update(.queue, [StoryChange]()) { queue in
            queue = queue.compactMap { item in
                guard let done = changes.first(where: { $0.id == item.id }) else { return item }
                var rest = item
                if done.read != nil, done.read == item.read { rest.read = nil }
                if done.starred != nil, done.starred == item.starred { rest.starred = nil }
                return rest.read == nil && rest.starred == nil ? nil : rest
            }
        }
    }

    /// The reader chose for these stories: its choice takes the place of an older, opposite one that
    /// waits here, which may be on its way to the server. Returns the stories that had one.
    func overrule(_ ids: Set<Int>, read: Bool?, starred: Bool?) -> [Int] {
        guard let queue: [StoryChange] = self.read(.queue), queue.contains(where: { ids.contains($0.id) }) else { return [] }
        return update(.queue, [StoryChange]()) { queue in
            let newer = queue.filter { ids.contains($0.id) }.compactMap { item -> StoryChange? in
                let change = StoryChange(
                    id: item.id, read: item.read == nil || item.read == read ? nil : read,
                    starred: item.starred == nil || item.starred == starred ? nil : starred)
                return change.values.isEmpty ? nil : change
            }
            queue = Self.merge(queue, newer)
            return newer.map(\.id)
        }
    }

    /// The value being sent stays here until the server answers.
    var waitingChanges: [StoryChange] { read(.queue) ?? [] }

    /// The next value to send, one at a time and as it is by now; nil when all were `tried`.
    func nextToSend(except tried: Set<StoryChange>) -> StoryChange? {
        waitingChanges.flatMap(\.values).first { !tried.contains($0) }
    }

    func takeOutbox() -> [StoryChange] {
        guard let waiting: [StoryChange] = read(.outbox), !waiting.isEmpty else { return [] }
        return update(.outbox, [StoryChange]()) { box in
            defer { box = [] }
            return box
        }
    }

    static func merge(_ queue: [StoryChange], _ changes: [StoryChange]) -> [StoryChange] {
        var result = queue
        for change in changes {
            if let index = result.firstIndex(where: { $0.id == change.id }) {
                var merged = result.remove(at: index)
                merged.read = change.read ?? merged.read
                merged.starred = change.starred ?? merged.starred
                result.append(merged)
            } else {
                result.append(change)
            }
        }
        return Array(result.suffix(maxQueue))
    }

    // MARK: Sources

    static let maxAnswers = 20
    /// The name the system knows the source widget by.
    static let sourceWidget = "source"

    var sources: [Source] { read(.sources) ?? [] }

    func answer(_ source: Int) -> SourceAnswer? {
        read(.answers, as: [SourceAnswer].self)?.first { $0.source == source }
    }

    /// Keeps an answer, newest first; what waited to be sent when the server was asked, and what was
    /// read or saved in the answer kept `before` it, win.
    @discardableResult
    func keep(_ answer: SourceAnswer, waiting: [StoryChange], since before: SourceAnswer? = nil) -> SourceAnswer {
        exclusively {
            let kept = read(.answers, as: [SourceAnswer].self) ?? []
            let changes = kept.first { $0.source == answer.source }?.changes(since: before) ?? []
            let next = answer.applying(waiting + changes + (read(.queue) ?? []))
            let others = kept.filter { $0.source != answer.source }
            write(.answers, Array(([next] + others).prefix(Self.maxAnswers)))
            return next
        }
    }

    // MARK: Full texts for reading without internet

    /// The pictures that go with them.
    var pictures: OfflinePictures { OfflinePictures(folder: folder.appendingPathComponent("article-pictures", isDirectory: true)) }

    var hidesCounts: Bool { read(.hideCounts, as: Bool.self) == true }

    /// Stores whether unread numbers are hidden; returns true when the value changed.
    @discardableResult
    func setHidesCounts(_ on: Bool) -> Bool {
        exclusively {
            guard hidesCounts != on else { return false }
            write(.hideCounts, on)
            return true
        }
    }

    var keepsArticles: Bool { read(.keep, as: Bool.self) == true }

    /// Read the full answer without taking it from the reader. After handover only the snapshot remains.
    var keptStories: [Story]? {
        guard let body = try? Data(contentsOf: url(.articles)) else { return snapshot?.stories }
        return try? MinifluxClient.parse(body).stories
    }

    /// The body exactly as the server sent it; its date is when it arrived.
    func keepArticles(_ body: Data) {
        guard keepsArticles else { return }
        exclusively {
            var target = url(.articles)
            try? body.write(to: target, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? target.setResourceValues(values)
        }
    }

    func takeArticles() -> (received: Date, body: Data)? {
        exclusively {
            let file = url(.articles)
            let dates = try? FileManager.default.attributesOfItem(atPath: file.path)
            guard let body = try? Data(contentsOf: file), let received = dates?[.modificationDate] as? Date else { return nil }
            try? FileManager.default.removeItem(at: file)
            return (received, body)
        }
    }

    // MARK: Seen stories

    /// Records ids and returns the ones never seen before; none on the first run.
    func newIds(among ids: [Int]) -> Set<Int> {
        update(.seen, Seen()) { seen in
            let known = Set(seen.ids)
            let fresh = ids.filter { !known.contains($0) }
            seen.ids = Array((seen.ids + fresh).suffix(Self.maxSeen))
            defer { seen.primed = true }
            return seen.primed ? Set(fresh) : []
        }
    }

    func markSeen(_ ids: [Int]) {
        update(.seen, Seen()) { seen in
            let known = Set(seen.ids)
            seen.ids = Array((seen.ids + ids.filter { !known.contains($0) }).suffix(Self.maxSeen))
        }
    }

    // MARK: Launch

    func leaveLaunch(_ launch: Launch) { save(.launch, launch) }

    func takeLaunch() -> Launch? {
        exclusively {
            guard let launch: Launch = read(.launch) else { return nil }
            try? FileManager.default.removeItem(at: url(.launch))
            return launch
        }
    }

    // MARK: Files

    private func url(_ file: File) -> URL { folder.appendingPathComponent(file.rawValue + ".json") }

    private func write<T: Encodable>(_ file: File, _ value: T) {
        guard let data = try? JSONEncoder().encode(value) else { return }
        try? data.write(to: url(file), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    private func exclusively<R>(_ work: () -> R) -> R {
        gate.lock()
        defer { gate.unlock() }
        let handle = open(folder.appendingPathComponent("lock").path, O_CREAT | O_RDWR, 0o600)
        if handle >= 0 { flock(handle, LOCK_EX) }
        defer {
            if handle >= 0 {
                flock(handle, LOCK_UN)
                close(handle)
            }
        }
        return work()
    }
}

/// What the phone's search holds: the stories of the snapshot and the saved ones, two sets apart.
struct SearchIndex: Codable, Sendable {
    static let maxSaved = 200

    /// Nil until first written.
    var snapshot: [Int]?
    var saved: [Story] = []
    /// When the server was last asked for the saved stories.
    var asked: Date?

    /// What to do when one of the two sets changes: all of the new one is written again, and a story
    /// leaves only when the other set does not hold it either.
    static func change(from old: Set<Int>, to new: Set<Int>, other: Set<Int>) -> (add: Set<Int>, delete: Set<Int>) {
        (new, old.subtracting(new).subtracting(other))
    }
}

/// Tells the running app that another process changed the shared files.
enum Signal {
    static let changed = "io.github.jfsdias.newsflux.changed"

    static func post() {
        CFNotificationCenterPostNotification(
            CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName(changed as CFString), nil, nil, true)
    }
}
