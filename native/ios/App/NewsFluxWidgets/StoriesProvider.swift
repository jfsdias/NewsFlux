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
    enum Status { case ready, signedOut, choose, gone }

    var date: Date = .now
    var heading: String
    var home: Launch = .catchUp
    /// Set when every story comes from this source.
    var source: SourceEntity?
    var icon: UIImage?
    var stories: [Story] = []
    var unread = 0
    var hideCounts = false
    var pictures: [Int: UIImage] = [:]
    var status = Status.ready

    func link(_ story: Story) -> URL { (source.map { .story(story.id, in: $0.id) } ?? Launch.story(story.id)).link }

    /// The pictures this widget has room for.
    func illustrated(for family: WidgetFamily) async -> StoriesEntry {
        let wanted = switch family {
        case .systemSmall, .systemMedium: 1
        case .systemLarge, .systemExtraLarge: 5
        default: 0
        }
        var copy = self
        copy.pictures = await withTaskGroup(of: (Int, UIImage?).self) { group in
            for (index, story) in stories.prefix(wanted).enumerated() {
                group.addTask {
                    let picture = await Pictures.load(story.image, side: index == 0 ? 700 : 200, timeout: 5)
                    if picture == nil, !story.image.isEmpty { TroubleRecord.note(.widget, "PICTURE_FAILED") }
                    return (story.id, picture)
                }
            }
            return await group.reduce(into: [:]) { $0[$1.0] = $1.1 }
        }
        return copy
    }

    /// The gallery shows what the reader would get, numbers hidden or not.
    static var sample: StoriesEntry {
        StoriesEntry(
            heading: "Essentials",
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
            unread: 12, hideCounts: SharedStore.shared.hidesCounts)
    }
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
        if updated.timeIntervalSinceNow < -Self.interval { _ = await Refresher.run(seconds: 10, origin: "WIDGET_REFRESH") }
        return Timeline(
            entries: [await entry(configuration, context)],
            policy: .after(.now.addingTimeInterval(Self.interval)))
    }

    private func entry(_ configuration: StoriesConfiguration, _ context: Context) async -> StoriesEntry {
        let heading = configuration.list == .essentials ? "Essentials" : "Latest"
        let hideCounts = SharedStore.shared.hidesCounts
        guard let snapshot = SharedStore.shared.snapshot else {
            if SessionVault.load() != nil { TroubleRecord.note(.widget, "NO_SNAPSHOT") }
            return StoriesEntry(
                heading: heading, hideCounts: hideCounts, status: SessionVault.load() == nil ? .signedOut : .ready)
        }
        let stories = configuration.list == .essentials ? snapshot.upNext : snapshot.latest.filter { !$0.read }
        return await StoriesEntry(
            heading: heading, stories: Array(stories.prefix(8)), unread: snapshot.unread, hideCounts: hideCounts
        ).illustrated(for: context.family)
    }
}
