import AppIntents
import SwiftUI
import WidgetKit

struct SourceConfiguration: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Source"
    static let description = IntentDescription("Choose the source to follow.")

    @Parameter(title: "Source") var source: SourceEntity?
}

/// The unread stories of the one source chosen for this widget.
struct SourceWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(
            kind: SharedStore.sourceWidget, intent: SourceConfiguration.self, provider: SourceProvider()
        ) { entry in StoriesView(entry: entry) }
        .configurationDisplayName("One source")
        .description("The unread stories of a source you choose. Tap its name to open it.")
        .supportedFamilies([
            .systemSmall, .systemMedium, .systemLarge, .systemExtraLarge, .accessoryRectangular, .accessoryInline,
            .accessoryCircular,
        ])
    }
}

struct SourceProvider: AppIntentTimelineProvider {
    private static let interval: TimeInterval = 30 * 60

    func placeholder(in context: Context) -> StoriesEntry { Self.sample }

    func snapshot(for configuration: SourceConfiguration, in context: Context) async -> StoriesEntry {
        context.isPreview && configuration.source == nil ? Self.sample : await entry(configuration, context)
    }

    func timeline(for configuration: SourceConfiguration, in context: Context) async -> Timeline<StoriesEntry> {
        Timeline(entries: [await entry(configuration, context)], policy: .after(.now.addingTimeInterval(Self.interval)))
    }

    private func entry(_ configuration: SourceConfiguration, _ context: Context) async -> StoriesEntry {
        let hideCounts = SharedStore.shared.hidesCounts
        guard SessionVault.load() != nil else {
            return StoriesEntry(heading: "Source", home: .home, hideCounts: hideCounts, status: .signedOut)
        }
        guard let source = configuration.source else {
            return StoriesEntry(
                heading: "Source", home: Launch(route: "/sources", action: ""), hideCounts: hideCounts, status: .choose)
        }
        async let icon = SourceStories.icon(source.id)
        let answer = await SourceStories.load(source.id)
        return await StoriesEntry(
            heading: source.name, home: .source(source.id), source: source, icon: icon,
            stories: Array((answer?.unread ?? []).prefix(8)), unread: answer?.total ?? 0,
            hideCounts: hideCounts, status: answer?.gone == true ? .gone : .ready
        ).illustrated(for: context.family)
    }

    private static let sample: StoriesEntry = {
        var entry = StoriesEntry.sample
        entry.source = SourceEntity(Source(id: 0, title: "Your source", category: ""))
        entry.heading = "Your source"
        return entry
    }()
}

struct SourceControlConfiguration: ControlConfigurationIntent {
    static let title: LocalizedStringResource = "Source"

    @Parameter(title: "Source") var source: SourceEntity?
}

/// Opens a chosen source from Control Center, the Lock Screen or the Action button.
struct SourceControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        AppIntentControlConfiguration(kind: "open-source", intent: SourceControlConfiguration.self) { configuration in
            ControlWidgetButton(action: SourceButtonIntent(configuration.source)) {
                Label(configuration.source?.name ?? "Choose a source", systemImage: "dot.radiowaves.up.forward")
            }
        }
        .displayName("Open source")
        .description("Opens a source you choose.")
        .promptsForUserConfiguration()
    }
}
