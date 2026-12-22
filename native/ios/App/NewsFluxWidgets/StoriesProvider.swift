import AppIntents
import UIKit
import WidgetKit

enum StoryList: String, AppEnum {
    case essentials, latest

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Stories"
    static let caseDisplayRepresentations: [StoryList: DisplayRepresentation] = [
        .essentials: "Essentials",
        .latest: "Latest",
    ]
}

struct StoriesConfiguration: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Stories"
    static let description = IntentDescription("Choose which stories to show.")

    @Parameter(title: "Show", default: .essentials) var list: StoryList
}

struct StoriesEntry: TimelineEntry {
    var date: Date
    var list: StoryList
    var stories: [Story]
    var unread: Int
    var pictures: [Int: UIImage] = [:]
    var signedIn = true

    var heading: String { list == .essentials ? "Essentials" : "Latest" }

    static let sample = StoriesEntry(
        date: .now, list: .essentials,
        stories: [
            Story(
                id: 1, title: "The stories that matter most, chosen from your own sources", source: "NewsFlux",
                feedId: 0, publishedAt: "", url: "", excerpt: "", image: "", starred: false, read: false),
            Story(
                id: 2, title: "Save one for later, or mark it as read", source: "NewsFlux", feedId: 0,
                publishedAt: "", url: "", excerpt: "", image: "", starred: true, read: false),
            Story(
                id: 3, title: "Listen without opening the app", source: "NewsFlux", feedId: 0, publishedAt: "",
                url: "", excerpt: "", image: "", starred: false, read: false),
        ],
        unread: 12)
}

struct StoriesProvider: AppIntentTimelineProvider {
    private static let interval: TimeInterval = 30 * 60

    func placeholder(in context: Context) -> StoriesEntry { .sample }

    func snapshot(for configuration: StoriesConfiguration, in context: Context) async -> StoriesEntry {
        let entry = await entry(configuration, context)
        return context.isPreview && entry.stories.isEmpty ? .sample : entry
    }

    func timeline(for configuration: StoriesConfiguration, in context: Context) async -> Timeline<StoriesEntry> {
        // The system may run the widget more often than the app's own refresh.
        let updated = SharedStore.shared.snapshot?.updated ?? .distantPast
        if updated.timeIntervalSinceNow < -Self.interval { _ = await Refresher.run(seconds: 10) }
        return Timeline(
            entries: [await entry(configuration, context)],
            policy: .after(.now.addingTimeInterval(Self.interval)))
    }

    private func entry(_ configuration: StoriesConfiguration, _ context: Context) async -> StoriesEntry {
        guard let snapshot = SharedStore.shared.snapshot else {
            return StoriesEntry(date: .now, list: configuration.list, stories: [], unread: 0, signedIn: SessionVault.load() != nil)
        }
        let stories = Array(
            (configuration.list == .essentials ? snapshot.upNext : snapshot.latest.filter { !$0.read }).prefix(8))
        var entry = StoriesEntry(date: .now, list: configuration.list, stories: stories, unread: snapshot.unread)
        let wanted = switch context.family {
        case .systemSmall, .systemMedium: 1
        case .systemLarge, .systemExtraLarge: 5
        default: 0
        }
        entry.pictures = await withTaskGroup(of: (Int, UIImage?).self) { group in
            for (index, story) in stories.prefix(wanted).enumerated() {
                group.addTask { (story.id, await Pictures.load(story.image, side: index == 0 ? 700 : 200, timeout: 5)) }
            }
            return await group.reduce(into: [:]) { $0[$1.0] = $1.1 }
        }
        return entry
    }
}
