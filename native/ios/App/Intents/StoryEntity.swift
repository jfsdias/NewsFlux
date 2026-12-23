import AppIntents
import CoreSpotlight
import CoreTransferable
import UniformTypeIdentifiers

/// The story open in the reader now, in memory only: what Siri means by "this".
struct Reading: Sendable {
    let id: Int
    let title: String
    let source: String
    let address: URL?
    let text: String

    private static let gate = NSLock()
    nonisolated(unsafe) private static var open: Reading?

    static var now: Reading? {
        get { gate.withLock { open } }
        set { gate.withLock { open = newValue } }
    }
}

/// A story of the phone's snapshot, for Shortcuts, Siri and Spotlight.
struct StoryEntity: AppEntity, IndexedEntity {
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Story", numericFormat: "\(placeholder: .int) stories")
    static let defaultQuery = StoryQuery()

    let id: Int
    @Property(title: "Title") var title: String
    @Property(title: "Source") var source: String
    @Property(title: "Address") var address: URL?
    @Property(title: "Saved") var saved: Bool
    var excerpt: String
    var published: Date?

    init(_ story: Story) {
        id = story.id
        excerpt = story.excerpt
        published = story.published
        title = story.title
        source = story.source
        address = SafeAddress.web(story.url)
        saved = story.starred
    }

    /// Any story can be open in the reader, also one the snapshot does not have.
    init(_ reading: Reading) {
        id = reading.id
        excerpt = PlainText.shorten(reading.text, limit: 600)
        title = reading.title
        source = reading.source
        address = reading.address
        saved = false
    }

    /// The story in words, for an assistant asked about it.
    var words: String {
        let text = Reading.now.flatMap { $0.id == id ? $0.text : nil } ?? ""
        return [title, source, text.isEmpty ? excerpt : text].filter { !$0.isEmpty }.joined(separator: "\n\n")
    }

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(title)", subtitle: "\(source)", image: .init(systemName: "newspaper"))
    }

    var attributeSet: CSSearchableItemAttributeSet {
        let set = CSSearchableItemAttributeSet(contentType: .text)
        set.displayName = title
        set.title = title
        set.contentDescription = excerpt
        set.creator = source
        set.keywords = [source]
        set.contentCreationDate = published
        return set
    }
}

/// Lets Siri read the story on screen when the person asks about it.
extension StoryEntity: Transferable {
    static var transferRepresentation: some TransferRepresentation {
        ProxyRepresentation(exporting: \.words)
    }
}

struct StoryQuery: EntityStringQuery {
    func entities(for identifiers: [Int]) async throws -> [StoryEntity] {
        let (snapshot, reading) = (SharedStore.shared.snapshot, Reading.now)
        // A saved story found by the phone's search has to open too.
        let saved = SharedStore.shared.read(.search, as: SearchIndex.self)?.saved ?? []
        return identifiers.compactMap { id in
            if let story = snapshot?.story(id) ?? saved.first(where: { $0.id == id }) { return StoryEntity(story) }
            return reading.flatMap { $0.id == id ? StoryEntity($0) : nil }
        }
    }

    func entities(matching string: String) async throws -> [StoryEntity] {
        (SharedStore.shared.snapshot?.stories ?? [])
            .filter { "\($0.title) \($0.source)".localizedCaseInsensitiveContains(string) }
            .map(StoryEntity.init)
    }

    func suggestedEntities() async throws -> [StoryEntity] {
        (SharedStore.shared.snapshot?.stories ?? []).filter { !$0.read }.map(StoryEntity.init)
    }
}
