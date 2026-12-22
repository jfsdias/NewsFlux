import AppIntents
import CoreSpotlight
import UniformTypeIdentifiers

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

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(title)", subtitle: "\(source)", image: .init(systemName: "newspaper"))
    }

    var attributeSet: CSSearchableItemAttributeSet {
        let set = CSSearchableItemAttributeSet(contentType: .text)
        set.displayName = title
        set.title = title
        set.contentDescription = excerpt
        set.creator = source
        set.contentCreationDate = published
        return set
    }
}

struct StoryQuery: EntityStringQuery {
    func entities(for identifiers: [Int]) async throws -> [StoryEntity] {
        guard let snapshot = SharedStore.shared.snapshot else { return [] }
        return identifiers.compactMap { snapshot.story($0).map(StoryEntity.init) }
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
