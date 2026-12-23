import AppIntents
import CoreSpotlight
import UniformTypeIdentifiers

/// A source of the reader, for the source widget, Shortcuts, Siri and Spotlight.
struct SourceEntity: AppEntity, IndexedEntity {
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Source", numericFormat: "\(placeholder: .int) sources")
    static let defaultQuery = SourceQuery()

    let id: Int
    @Property(title: "Name") var name: String
    @Property(title: "Category") var category: String

    init(_ source: Source) {
        id = source.id
        name = source.title
        category = source.category
    }

    var displayRepresentation: DisplayRepresentation {
        category.isEmpty
            ? DisplayRepresentation(title: "\(name)", image: .init(systemName: "dot.radiowaves.up.forward"))
            : DisplayRepresentation(
                title: "\(name)", subtitle: "\(category)", image: .init(systemName: "dot.radiowaves.up.forward"))
    }

    var attributeSet: CSSearchableItemAttributeSet {
        let set = CSSearchableItemAttributeSet(contentType: .content)
        set.displayName = name
        set.title = name
        set.contentDescription = category
        return set
    }
}

struct SourceQuery: EntityStringQuery {
    func entities(for identifiers: [Int]) async throws -> [SourceEntity] {
        let byId = Dictionary(SharedStore.shared.sources.map { ($0.id, $0) }) { first, _ in first }
        return identifiers.compactMap { byId[$0].map(SourceEntity.init) }
    }

    func entities(matching string: String) async throws -> [SourceEntity] {
        SharedStore.shared.sources
            .filter { "\($0.title) \($0.category)".localizedStandardContains(string) }
            .map(SourceEntity.init)
    }

    func suggestedEntities() async throws -> [SourceEntity] { SharedStore.shared.sources.map(SourceEntity.init) }
}

struct OpenSourceIntent: OpenIntent {
    static let title: LocalizedStringResource = "Open source"
    static let description = IntentDescription("Opens the stories of one source.")
    static var supportedModes: IntentModes { .foreground }

    @Parameter(title: "Source") var target: SourceEntity

    init() {}
    init(_ source: SourceEntity) { target = source }

    func perform() async throws -> some IntentResult {
        Outside.open(.source(target.id))
        return .result()
    }
}

struct ListenSourceIntent: AudioPlaybackIntent {
    static let title: LocalizedStringResource = "Listen to a source"
    static let description = IntentDescription("Reads the unread stories of one source aloud, without opening the app.")
    static var parameterSummary: some ParameterSummary { Summary("Listen to \(\.$source)") }

    @Parameter(title: "Source") var source: SourceEntity

    init() {}
    init(_ source: SourceEntity) { self.source = source }

    func perform() async throws -> some IntentResult {
        let stories = await SourceStories.load(source.id)?.unread ?? []
        let items = SpeechBuilder.items(Array(stories.prefix(Snapshot.maxEssentials)))
        guard !items.isEmpty else { throw IntentProblem.nothingUnread }
        guard await Listening.start?(items) == true else { throw IntentProblem.noSound }
        return .result()
    }
}

/// The button of the control; without a choice it opens the list of sources.
struct SourceButtonIntent: AppIntent {
    static let title: LocalizedStringResource = "Open source"
    static let isDiscoverable = false
    static var supportedModes: IntentModes { .foreground }

    @Parameter(title: "Source") var source: SourceEntity?

    init() {}
    init(_ source: SourceEntity?) { self.source = source }

    func perform() async throws -> some IntentResult {
        Outside.open(source.map { .source($0.id) } ?? Launch(route: "/sources", action: ""))
        return .result()
    }
}
