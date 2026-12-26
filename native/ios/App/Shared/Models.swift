import Foundation

/// The types of docs/native-bridge.md.
struct Story: Codable, Hashable, Identifiable, Sendable {
    var id: Int
    var title: String
    var source: String
    var feedId: Int
    var publishedAt: String
    var url: String
    var excerpt: String
    var image: String
    var starred: Bool
    var read: Bool

    var published: Date? { Dates.parse(publishedAt) }
}

struct Snapshot: Codable, Hashable, Sendable {
    static let maxEssentials = 8
    static let maxLatest = 40

    var v = 1
    var updatedAt: String
    var unread: Int
    var essentials: [Story]
    var latest: [Story]

    var updated: Date? { Dates.parse(updatedAt) }
    var stories: [Story] { essentials + latest.filter { story in !essentials.contains { $0.id == story.id } } }

    func story(_ id: Int) -> Story? {
        essentials.first { $0.id == id } ?? latest.first { $0.id == id }
    }

    /// What to read or listen to next: the unread Essentials, or the newest stories without them.
    var upNext: [Story] {
        let unreadEssentials = essentials.filter { !$0.read }
        return unreadEssentials.isEmpty
            ? Array(latest.filter { !$0.read }.prefix(Self.maxEssentials)) : unreadEssentials
    }

    var trimmed: Snapshot {
        var copy = self
        copy.unread = max(0, unread)
        copy.essentials = Array(essentials.prefix(Self.maxEssentials))
        copy.latest = Array(latest.prefix(Self.maxLatest))
        return copy
    }

    /// What was read or saved since `before`, also when it was sent meanwhile.
    func changes(since before: Snapshot?) -> [StoryChange] {
        before.map { StoryChange.between($0.stories, stories) } ?? []
    }

    /// The same snapshot with one change applied, keeping the unread count honest.
    func applying(_ changes: [StoryChange]) -> Snapshot {
        var copy = self
        for change in changes {
            if let read = change.read, let story = story(change.id), story.read != read {
                copy.unread = max(0, copy.unread + (read ? -1 : 1))
            }
            let patch: (inout Story) -> Void = { story in
                guard story.id == change.id else { return }
                if let read = change.read { story.read = read }
                if let starred = change.starred { story.starred = starred }
            }
            for index in copy.essentials.indices { patch(&copy.essentials[index]) }
            for index in copy.latest.indices { patch(&copy.latest[index]) }
        }
        return copy
    }
}

enum DigestText {
    static let fallback = "Open NewsFlux to see what is new."

    static func body(_ snapshot: Snapshot?, hideCounts: Bool) -> String {
        let titles = (snapshot?.upNext ?? []).prefix(3).map(\.title)
        guard let snapshot, snapshot.unread > 0, !titles.isEmpty else { return fallback }
        let lines = hideCounts ? titles : ["\(snapshot.unread) unread"] + titles
        return lines.joined(separator: "\n")
    }
}

/// A source the reader can open.
struct Source: Codable, Hashable, Identifiable, Sendable {
    static let maxCount = 2000

    var id: Int
    var title: String
    var category: String
}

/// The last answer about the unread stories of one source.
struct SourceAnswer: Codable, Hashable, Sendable {
    var source: Int
    var fetched: Date
    var total: Int
    /// The server no longer has this source.
    var gone = false
    var stories: [Story]

    var unread: [Story] { stories.filter { !$0.read } }

    /// What was read or saved since `before`, also when it was sent meanwhile.
    func changes(since before: SourceAnswer?) -> [StoryChange] {
        before.map { StoryChange.between($0.stories, stories) } ?? []
    }

    func applying(_ changes: [StoryChange]) -> SourceAnswer {
        var copy = self
        for change in changes {
            guard let index = copy.stories.firstIndex(where: { $0.id == change.id }) else { continue }
            if let read = change.read, copy.stories[index].read != read {
                copy.stories[index].read = read
                copy.total = max(0, copy.total + (read ? -1 : 1))
            }
            if let starred = change.starred { copy.stories[index].starred = starred }
        }
        return copy
    }
}

struct StoryChange: Codable, Hashable, Sendable {
    var id: Int
    var read: Bool?
    var starred: Bool?

    /// Each value on its own.
    var values: [StoryChange] {
        (read == nil ? [] : [StoryChange(id: id, read: read)]) + (starred == nil ? [] : [StoryChange(id: id, starred: starred)])
    }

    static func between(_ before: [Story], _ after: [Story]) -> [StoryChange] {
        let old = Dictionary(before.map { ($0.id, $0) }) { first, _ in first }
        return after.compactMap { now in
            guard let then = old[now.id], then.read != now.read || then.starred != now.starred else { return nil }
            return StoryChange(
                id: now.id, read: then.read == now.read ? nil : now.read,
                starred: then.starred == now.starred ? nil : now.starred)
        }
    }
}

struct NotificationSettings: Codable, Hashable, Sendable {
    var enabled = false
    var newStories = false
    var feedIds: [Int] = []
    var digest = false
    var digestTimes: [String] = []

    /// Only valid times, in order, at most three.
    var times: [DateComponents] {
        Set(digestTimes).sorted().compactMap(Self.time).prefix(3).map { $0 }
    }

    static func time(_ text: String) -> DateComponents? {
        let parts = text.split(separator: ":", omittingEmptySubsequences: false)
        guard text.count == 5, parts.count == 2, let hour = Int(parts[0]), let minute = Int(parts[1]),
              (0...23).contains(hour), (0...59).contains(minute) else { return nil }
        return DateComponents(hour: hour, minute: minute)
    }
}

struct SpeechItem: Codable, Hashable, Sendable {
    struct Chunk: Codable, Hashable, Sendable {
        var text: String
        var block: Int
    }

    var entryId: Int
    var title: String
    var source: String
    var image: String
    var lang: String
    var chunks: [Chunk]

    var blockCount: Int { (chunks.last?.block ?? -1) + 1 }
}

struct Session: Codable, Hashable, Sendable {
    var server: String
    var token: String
    var readerUrl: String
}

enum Dates {
    static func parse(_ text: String) -> Date? {
        (try? Date(text, strategy: .iso8601.year().month().day().time(includingFractionalSeconds: true)))
            ?? (try? Date(text, strategy: .iso8601))
            ?? fractional.date(from: text) ?? plain.date(from: text)
    }

    static func now() -> String { Date().formatted(.iso8601) }

    private nonisolated(unsafe) static let plain = ISO8601DateFormatter()
    private nonisolated(unsafe) static let fractional: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()
}
