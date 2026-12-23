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

    enum File: String, CaseIterable {
        case snapshot, queue, outbox, notifications, seen, launch, status, focus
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
    func clearAccount(includingSettings: Bool) {
        for file in File.allCases where includingSettings || ![.notifications, .focus].contains(file) {
            remove(file)
        }
        try? FileManager.default.removeItem(at: folder.appendingPathComponent("images"))
    }

    // MARK: Snapshot

    var snapshot: Snapshot? { read(.snapshot) }

    /// Stores a snapshot from the reader or the server; changes still waiting to be sent win.
    @discardableResult
    func publish(_ snapshot: Snapshot) -> Snapshot {
        exclusively {
            let waiting: [StoryChange] = read(.queue) ?? []
            let next = snapshot.trimmed.applying(waiting)
            write(.snapshot, next)
            return next
        }
    }

    // MARK: Changes made outside the reader

    /// Applies a change at once and queues it for the server; the reader hears of it by `outbox`.
    func change(_ change: StoryChange) {
        exclusively {
            write(.queue, Self.merge(read(.queue) ?? [], [change]))
            if let current = snapshot { write(.snapshot, current.applying([change])) }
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

/// Tells the running app that another process changed the shared files.
enum Signal {
    static let changed = "io.github.jfsdias.newsflux.changed"

    static func post() {
        CFNotificationCenterPostNotification(
            CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName(changed as CFString), nil, nil, true)
    }
}
