import AppIntents
import SwiftUI
import WidgetKit

struct StoriesWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "stories", intent: StoriesConfiguration.self, provider: StoriesProvider()) { entry in
            StoriesView(entry: entry)
        }
        .configurationDisplayName("Stories")
        .description("Your Essentials or the latest stories, with Save, Mark as read and Listen.")
        .supportedFamilies([
            .systemSmall, .systemMedium, .systemLarge, .systemExtraLarge, .accessoryRectangular, .accessoryInline,
            .accessoryCircular,
        ])
    }
}

struct StoriesView: View {
    @Environment(\.widgetFamily) private var family
    let entry: StoriesEntry

    var body: some View {
        switch family {
        case .systemSmall: SmallView(entry: entry)
        case .systemMedium: MediumView(entry: entry)
        case .systemLarge, .systemExtraLarge: LargeView(entry: entry)
        case .accessoryRectangular: RectangularView(entry: entry)
        case .accessoryInline: InlineView(entry: entry)
        default: CircularView(entry: entry)
        }
    }
}

/// A whole title, always: a smaller style before a cut one.
struct WholeTitle: View {
    let text: String
    var styles: [Font.TextStyle] = [.headline, .subheadline, .footnote, .caption, .caption2]

    var body: some View {
        ViewThatFits(in: .vertical) {
            ForEach(styles, id: \.self) { style in
                Text(text).font(.system(style, weight: .semibold)).fixedSize(horizontal: false, vertical: true)
            }
            Text(text).font(.system(.caption2, weight: .semibold)).minimumScaleFactor(0.5)
        }
        .multilineTextAlignment(.leading)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Where the story comes from; when that is known, how old it is.
private struct Origin: View {
    let entry: StoriesEntry
    let story: Story
    var onPicture = false

    /// The app speaks English whatever the phone's language.
    private static let age = Date.RelativeFormatStyle(presentation: .named, locale: Locale(identifier: "en_US"))

    private var text: String {
        guard entry.source != nil else { return story.source }
        return story.published.map(Self.age.format) ?? ""
    }

    var body: some View {
        Text(text)
            .font(.caption2.weight(.semibold))
            .foregroundStyle(onPicture ? AnyShapeStyle(.white.opacity(0.85)) : AnyShapeStyle(.secondary))
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
    }
}

private struct Buttons: View {
    let story: Story

    var body: some View {
        HStack(spacing: 8) {
            Button(intent: WidgetSaveIntent(story.id, saved: !story.starred)) {
                Image(systemName: story.starred ? "star.fill" : "star")
                    .frame(width: 44, height: 44).contentShape(Rectangle())
            }
            .accessibilityLabel(story.starred ? "Remove from Saved" : "Save")
            Button(intent: WidgetReadIntent(story.id)) {
                Image(systemName: "checkmark.circle")
                    .frame(width: 44, height: 44).contentShape(Rectangle())
            }
            .accessibilityLabel("Mark as read")
        }
        .font(.footnote.weight(.semibold))
        .buttonStyle(.plain)
        .foregroundStyle(Color.accentColor)
        .widgetAccentable()
    }
}

private struct ListenButton: View {
    let source: SourceEntity?

    var body: some View {
        Group {
            if let source {
                Button(intent: ListenSourceIntent(source)) { label }.accessibilityLabel("Listen to \(source.name)")
            } else {
                Button(intent: ListenIntent()) { label }.accessibilityLabel("Listen to the Essentials")
            }
        }
        .buttonStyle(.plain)
        .foregroundStyle(Color.accentColor)
        .widgetAccentable()
    }

    private var label: some View {
        Label("Listen", systemImage: "headphones")
            .font(.caption.weight(.semibold))
            .padding(.horizontal, 10)
            .frame(height: 30)
            .background(Color.accentColor.opacity(0.18), in: .capsule)
    }
}

private struct Heading: View {
    let entry: StoriesEntry
    var listens = false

    var body: some View {
        HStack {
            Link(destination: entry.home.link) {
                HStack(spacing: 6) {
                    SourceIcon(entry: entry)
                    if entry.hideCounts {
                        ViewThatFits(in: .horizontal) {
                            title(.subheadline).fixedSize()
                            title(.caption)
                        }
                    } else {
                        // The name of a source is never cut: the count gets shorter, then the letters smaller.
                        ViewThatFits(in: .horizontal) {
                            line("\(entry.unread) unread", .subheadline).fixedSize()
                            line("\(entry.unread)", .subheadline).fixedSize()
                            line("\(entry.unread)", .caption)
                        }
                    }
                }
            }
            Spacer(minLength: 4)
            if listens { ListenButton(source: entry.source).fixedSize() }
        }
    }

    private func title(_ style: Font.TextStyle) -> some View {
        Text(entry.heading).font(.system(style, weight: .bold)).foregroundStyle(Color.accentColor)
            .multilineTextAlignment(.leading).widgetAccentable()
    }

    private func line(_ count: String, _ style: Font.TextStyle) -> some View {
        HStack(spacing: 8) {
            title(style)
            Text(count).font(.caption2).foregroundStyle(.secondary).fixedSize()
                .accessibilityLabel("\(entry.unread) unread")
        }
    }
}

private struct SourceIcon: View {
    let entry: StoriesEntry
    var side: CGFloat = 18

    var body: some View {
        if let icon = entry.icon {
            Image(uiImage: icon).resizable().widgetAccentedRenderingMode(.desaturated)
                .scaledToFit().frame(width: side, height: side).clipShape(.rect(cornerRadius: side / 4))
                .accessibilityHidden(true)
        }
    }
}

private struct Empty: View {
    let entry: StoriesEntry

    private var symbol: String {
        switch entry.status {
        case .ready: "checkmark.circle"
        case .signedOut: "newspaper"
        case .choose, .gone: "slider.horizontal.3"
        }
    }

    var body: some View {
        VStack(spacing: 6) {
            Image(systemName: symbol).font(.title2).foregroundStyle(Color.accentColor).widgetAccentable()
            if entry.status == .ready, entry.source != nil {
                Text(entry.heading).font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Text(entry.message).font(.footnote.weight(.semibold)).minimumScaleFactor(0.7)
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

extension StoriesEntry {
    var message: String {
        switch status {
        case .ready: source == nil ? "Nothing to catch up on" : "Nothing unread here"
        case .signedOut: "Open NewsFlux to sign in"
        case .choose: "Touch and hold, then Edit Widget, to choose a source"
        case .gone: "This source is no longer available. Edit the widget to choose another"
        }
    }
}

private struct SmallView: View {
    @Environment(\.widgetRenderingMode) private var mode
    let entry: StoriesEntry

    var body: some View {
        if let story = entry.stories.first {
            // Tinted and clear Home Screens draw pictures as flat shapes: text alone reads better there.
            let picture = mode == .fullColor ? entry.pictures[story.id] : nil
            VStack(alignment: .leading, spacing: 3) {
                if entry.source != nil {
                    // One source: its name and count matter more than one story's age.
                    HStack(spacing: 6) {
                        SourceIcon(entry: entry)
                        if !entry.hideCounts {
                            Text("\(entry.unread) unread").font(.caption2.weight(.semibold))
                                .foregroundStyle(picture == nil ? AnyShapeStyle(Color.accentColor) : AnyShapeStyle(.white))
                                .widgetAccentable()
                        }
                    }
                }
                Spacer(minLength: 0)
                if entry.source == nil { Origin(entry: entry, story: story, onPicture: picture != nil) } else {
                    Text(entry.heading).font(.caption2.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
                        .foregroundStyle(picture == nil ? AnyShapeStyle(.secondary) : AnyShapeStyle(.white.opacity(0.85)))
                }
                WholeTitle(text: story.title, styles: [.subheadline, .footnote, .caption, .caption2])
                    .foregroundStyle(picture == nil ? AnyShapeStyle(.primary) : AnyShapeStyle(.white))
                    .layoutPriority(1)
            }
            .widgetURL(entry.link(story))
            .containerBackground(for: .widget) {
                if let picture {
                    Image(uiImage: picture).resizable().scaledToFill()
                        .overlay(LinearGradient(
                            stops: [
                                .init(color: .black.opacity(0.15), location: 0),
                                .init(color: .black.opacity(0.72), location: 0.45),
                                .init(color: .black.opacity(0.88), location: 1),
                            ], startPoint: .top, endPoint: .bottom))
                } else { Color("Background") }
            }
        } else {
            Empty(entry: entry).widgetURL(entry.home.link).containerBackground(Color("Background"), for: .widget)
        }
    }
}

private struct MediumView: View {
    let entry: StoriesEntry

    var body: some View {
        Group {
            if let story = entry.stories.first {
                VStack(alignment: .leading, spacing: 6) {
                    Heading(entry: entry, listens: true)
                    HStack(alignment: .top, spacing: 12) {
                        Link(destination: entry.link(story)) {
                            VStack(alignment: .leading, spacing: 2) {
                                Origin(entry: entry, story: story)
                                WholeTitle(text: story.title)
                                Spacer(minLength: 0)
                            }
                        }
                        VStack(spacing: 4) {
                            if let picture = entry.pictures[story.id] {
                                ViewThatFits(in: .vertical) {
                                    ForEach([58, 44, 32, 20], id: \.self) { side in
                                        Thumbnail(image: picture, side: CGFloat(side))
                                    }
                                }
                            }
                            Buttons(story: story).layoutPriority(1)
                        }
                    }
                }
            } else { Empty(entry: entry) }
        }
        .widgetURL(entry.home.link)
        .containerBackground(Color("Background"), for: .widget)
    }
}

private struct LargeView: View {
    let entry: StoriesEntry

    var body: some View {
        Group {
            if entry.stories.isEmpty { Empty(entry: entry) } else {
                VStack(alignment: .leading, spacing: 8) {
                    Heading(entry: entry, listens: true)
                    // As many stories as fit with their whole titles.
                    ViewThatFits(in: .vertical) {
                        ForEach(Array((2...6).reversed()), id: \.self) { count in rows(count) }
                        rows(2, fitTitles: true)
                    }
                    Spacer(minLength: 0)
                }
            }
        }
        .widgetURL(entry.home.link)
        .containerBackground(Color("Background"), for: .widget)
    }

    private func rows(_ count: Int, fitTitles: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(Array(entry.stories.prefix(count).enumerated()), id: \.element.id) { index, story in
                if index > 0 { Divider() }
                HStack(alignment: .center, spacing: 10) {
                    if let picture = entry.pictures[story.id] { Thumbnail(image: picture, side: 44) }
                    Link(destination: entry.link(story)) {
                        VStack(alignment: .leading, spacing: 1) {
                            Origin(entry: entry, story: story)
                            if fitTitles {
                                WholeTitle(text: story.title, styles: [.subheadline, .footnote, .caption, .caption2])
                            } else {
                                Text(story.title)
                                    .font(index == 0 ? .subheadline.weight(.semibold) : .footnote.weight(.semibold))
                                    .multilineTextAlignment(.leading)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    Buttons(story: story)
                }
            }
        }
    }
}

private struct Thumbnail: View {
    let image: UIImage?
    let side: CGFloat

    var body: some View {
        if let image {
            Image(uiImage: image).resizable().widgetAccentedRenderingMode(.desaturated)
                .scaledToFill().frame(width: side, height: side).clipShape(.rect(cornerRadius: 8))
                .accessibilityHidden(true)
        }
    }
}

// MARK: Lock Screen

private struct RectangularView: View {
    let entry: StoriesEntry

    var body: some View {
        Group {
            if let story = entry.stories.first {
                // The Lock Screen has three short lines: a title that needs more gives way to the count.
                ViewThatFits(in: .vertical) {
                    VStack(alignment: .leading, spacing: 0) {
                        Text(story.source).font(.caption2).widgetAccentable()
                        Text(story.title).font(.caption.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
                    }
                    Text(story.title).font(.caption2.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
                    VStack(alignment: .leading) {
                        Text(entry.heading).font(.headline).widgetAccentable()
                        Text(entry.hideCounts ? "Unread stories" : "\(entry.unread) unread stories").font(.caption)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .widgetURL(entry.link(story))
            } else {
                Text(entry.message).font(.caption.weight(.semibold)).minimumScaleFactor(0.6).widgetURL(entry.home.link)
            }
        }
        .containerBackground(.clear, for: .widget)
    }
}

private struct InlineView: View {
    let entry: StoriesEntry

    private var text: String {
        if entry.hideCounts { return entry.heading }
        return entry.source == nil ? "\(entry.unread) unread" : "\(entry.unread) · \(entry.heading)"
    }

    var body: some View {
        Label(text, systemImage: "newspaper")
            .widgetURL(entry.home.link)
    }
}

private struct CircularView: View {
    let entry: StoriesEntry

    private var accessibilityText: String {
        let state = entry.hideCounts
            ? (entry.unread > 0 ? "Unread stories" : "Nothing unread")
            : "\(entry.unread) unread stories"
        return entry.source == nil ? state : "\(entry.heading), \(state)"
    }

    var body: some View {
        ZStack {
            AccessoryWidgetBackground()
            if entry.hideCounts {
                Group {
                    if entry.icon == nil {
                        Image(systemName: "newspaper").font(.title3).widgetAccentable()
                    } else {
                        SourceIcon(entry: entry, side: 24)
                    }
                }
                .overlay(alignment: .topTrailing) {
                    if entry.unread > 0 {
                        Circle()
                            .fill(Color.accentColor)
                            .frame(width: 6, height: 6)
                            .offset(x: 3, y: -3)
                            .widgetAccentable()
                    }
                }
            } else {
                VStack(spacing: 0) {
                    if entry.icon == nil { Image(systemName: "newspaper").font(.caption).widgetAccentable() } else {
                        SourceIcon(entry: entry, side: 14)
                    }
                    Text(entry.unread, format: .number.notation(.compactName)).font(.headline).minimumScaleFactor(0.6)
                }
            }
        }
        .accessibilityElement()
        .accessibilityLabel(accessibilityText)
        .widgetURL(entry.home.link)
        .containerBackground(.clear, for: .widget)
    }
}

