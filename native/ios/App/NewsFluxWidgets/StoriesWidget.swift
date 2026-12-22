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
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct Source: View {
    let story: Story
    var onPicture = false

    var body: some View {
        Text(story.source)
            .font(.caption2.weight(.semibold))
            .foregroundStyle(onPicture ? AnyShapeStyle(.white.opacity(0.85)) : AnyShapeStyle(.secondary))
            .lineLimit(1)
    }
}

private struct Buttons: View {
    let story: Story

    var body: some View {
        HStack(spacing: 8) {
            Button(intent: WidgetSaveIntent(story.id, saved: !story.starred)) {
                Image(systemName: story.starred ? "star.fill" : "star").frame(width: 30, height: 30)
            }
            .accessibilityLabel(story.starred ? "Remove from Starred" : "Save")
            Button(intent: WidgetReadIntent(story.id)) {
                Image(systemName: "checkmark").frame(width: 30, height: 30)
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
    var body: some View {
        Button(intent: ListenIntent()) {
            Label("Listen", systemImage: "headphones")
                .font(.caption.weight(.semibold))
                .padding(.horizontal, 10)
                .frame(height: 30)
                .background(Color.accentColor.opacity(0.18), in: .capsule)
        }
        .buttonStyle(.plain)
        .foregroundStyle(Color.accentColor)
        .widgetAccentable()
        .accessibilityLabel("Listen to the Essentials")
    }
}

private struct Heading: View {
    let entry: StoriesEntry
    var listens = false

    var body: some View {
        HStack {
            Text(entry.heading).font(.subheadline.weight(.bold)).foregroundStyle(Color.accentColor).widgetAccentable()
            Text("\(entry.unread) unread").font(.caption2).foregroundStyle(.secondary)
            Spacer(minLength: 4)
            if listens { ListenButton() }
        }
    }
}

private struct Empty: View {
    let entry: StoriesEntry

    var body: some View {
        VStack(spacing: 6) {
            Image(systemName: entry.signedIn ? "checkmark.circle" : "newspaper")
                .font(.title2).foregroundStyle(Color.accentColor).widgetAccentable()
            Text(entry.signedIn ? "Nothing to catch up on" : "Open NewsFlux to sign in")
                .font(.footnote.weight(.semibold)).multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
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
                Spacer(minLength: 0)
                Source(story: story, onPicture: picture != nil)
                WholeTitle(text: story.title, styles: [.subheadline, .footnote, .caption, .caption2])
                    .foregroundStyle(picture == nil ? AnyShapeStyle(.primary) : AnyShapeStyle(.white))
                    .layoutPriority(1)
            }
            .widgetURL(Launch.story(story.id).link)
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
            Empty(entry: entry).containerBackground(Color("Background"), for: .widget)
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
                        Link(destination: Launch.story(story.id).link) {
                            VStack(alignment: .leading, spacing: 2) {
                                Source(story: story)
                                WholeTitle(text: story.title)
                                Spacer(minLength: 0)
                            }
                        }
                        VStack(spacing: 4) {
                            Thumbnail(image: entry.pictures[story.id], side: 58)
                            Buttons(story: story)
                        }
                    }
                }
            } else { Empty(entry: entry) }
        }
        .widgetURL(Launch.catchUp.link)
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
                        VStack { WholeTitle(text: entry.stories[0].title) }
                    }
                    Spacer(minLength: 0)
                }
            }
        }
        .widgetURL(Launch.catchUp.link)
        .containerBackground(Color("Background"), for: .widget)
    }

    private func rows(_ count: Int) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(Array(entry.stories.prefix(count).enumerated()), id: \.element.id) { index, story in
                if index > 0 { Divider() }
                HStack(alignment: .center, spacing: 10) {
                    if let picture = entry.pictures[story.id] { Thumbnail(image: picture, side: 44) }
                    Link(destination: Launch.story(story.id).link) {
                        VStack(alignment: .leading, spacing: 1) {
                            Source(story: story)
                            Text(story.title)
                                .font(index == 0 ? .subheadline.weight(.semibold) : .footnote.weight(.semibold))
                                .fixedSize(horizontal: false, vertical: true)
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
                        Text("\(entry.unread) unread stories").font(.caption)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .widgetURL(Launch.story(story.id).link)
            } else {
                Text(entry.signedIn ? "Nothing to catch up on" : "Open NewsFlux").font(.caption.weight(.semibold))
            }
        }
        .containerBackground(.clear, for: .widget)
    }
}

private struct InlineView: View {
    let entry: StoriesEntry

    var body: some View {
        Label("\(entry.unread) unread", systemImage: "newspaper").widgetURL(Launch.catchUp.link)
    }
}

private struct CircularView: View {
    let entry: StoriesEntry

    var body: some View {
        ZStack {
            AccessoryWidgetBackground()
            VStack(spacing: 0) {
                Image(systemName: "newspaper").font(.caption).widgetAccentable()
                Text(entry.unread, format: .number.notation(.compactName)).font(.headline).minimumScaleFactor(0.6)
            }
        }
        .accessibilityElement()
        .accessibilityLabel("\(entry.unread) unread stories")
        .widgetURL(Launch.catchUp.link)
        .containerBackground(.clear, for: .widget)
    }
}

