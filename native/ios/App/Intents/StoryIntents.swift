import AppIntents
import Foundation

/// The app's own player. Only the app process sets it: audio intents always run there.
@MainActor
enum Listening {
    static var start: (([SpeechItem]) async -> Bool)?
    static var pause: (() -> Void)?
}

enum IntentProblem: Error, CustomLocalizedStringResourceConvertible {
    case nothingToRead
    case nothingUnread
    case noSound

    var localizedStringResource: LocalizedStringResource {
        switch self {
        case .nothingToRead: "There are no stories on this phone yet. Open NewsFlux first."
        case .nothingUnread: "There is nothing unread in this source."
        case .noSound: "The phone could not start reading aloud. Open NewsFlux and try again."
        }
    }
}

struct OpenCatchUpIntent: AppIntent {
    static let title: LocalizedStringResource = "Open Catch up"
    static let description = IntentDescription("Opens the stories to catch up on.")
    static var supportedModes: IntentModes { .foreground }

    func perform() async throws -> some IntentResult {
        Outside.open(.catchUp)
        return .result()
    }
}

struct OpenStarredIntent: AppIntent {
    static let title: LocalizedStringResource = "Open Saved"
    static let description = IntentDescription("Opens the stories you saved.")
    static var supportedModes: IntentModes { .foreground }

    func perform() async throws -> some IntentResult {
        Outside.open(.starred)
        return .result()
    }
}

struct SearchStoriesIntent: AppIntent {
    static let title: LocalizedStringResource = "Search stories"
    static let description = IntentDescription("Searches your stories.")
    static var supportedModes: IntentModes { .foreground }
    static var parameterSummary: some ParameterSummary { Summary("Search stories for \(\.$text)") }

    @Parameter(title: "Words") var text: String?

    func perform() async throws -> some IntentResult {
        Outside.open(.searching(text ?? ""))
        return .result()
    }
}

struct OpenStoryIntent: OpenIntent {
    static let title: LocalizedStringResource = "Open story"
    static let description = IntentDescription("Opens one story in the reader.")
    static var supportedModes: IntentModes { .foreground }

    @Parameter(title: "Story") var target: StoryEntity

    func perform() async throws -> some IntentResult {
        Outside.open(.story(target.id))
        return .result()
    }
}

struct ListenIntent: AudioPlaybackIntent {
    static let title: LocalizedStringResource = "Listen to the Essentials"
    static let description = IntentDescription("Reads your unread Essentials aloud, without opening the app.")

    func perform() async throws -> some IntentResult {
        let items = SpeechBuilder.items(SharedStore.shared.snapshot?.upNext ?? [])
        guard !items.isEmpty else { throw IntentProblem.nothingToRead }
        guard await Listening.start?(items) == true else { throw IntentProblem.noSound }
        return .result()
    }
}

struct PauseListeningIntent: AudioPlaybackIntent {
    static let title: LocalizedStringResource = "Pause reading aloud"
    static let description = IntentDescription("Pauses the story being read aloud.")

    func perform() async throws -> some IntentResult {
        await Listening.pause?()
        return .result()
    }
}

struct EssentialsIntent: AppIntent {
    static let title: LocalizedStringResource = "What is in the Essentials"
    static let description = IntentDescription("Says the titles of your unread Essentials.")

    func perform() async throws -> some IntentResult & ReturnsValue<[StoryEntity]> & ProvidesDialog {
        let stories = Array((SharedStore.shared.snapshot?.upNext ?? []).prefix(5))
        guard !stories.isEmpty else { throw IntentProblem.nothingToRead }
        let titles = stories.map(\.title).joined(separator: ". ")
        return .result(value: stories.map(StoryEntity.init), dialog: "\(titles)")
    }
}

struct MarkStoryReadIntent: AppIntent {
    static let title: LocalizedStringResource = "Mark story as read"
    static let description = IntentDescription("Marks one story as read.")
    static var parameterSummary: some ParameterSummary { Summary("Mark \(\.$story) as read") }

    @Parameter(title: "Story") var story: StoryEntity

    func perform() async throws -> some IntentResult {
        await Outside.change(StoryChange(id: story.id, read: true))
        return .result()
    }
}

struct SaveStoryIntent: AppIntent {
    static let title: LocalizedStringResource = "Save story"
    static let description = IntentDescription("Adds one story to Saved.")
    static var parameterSummary: some ParameterSummary { Summary("Save \(\.$story)") }

    @Parameter(title: "Story") var story: StoryEntity

    func perform() async throws -> some IntentResult {
        await Outside.change(StoryChange(id: story.id, starred: true))
        return .result()
    }
}

struct RefreshStoriesIntent: AppIntent {
    static let title: LocalizedStringResource = "Refresh stories"
    static let description = IntentDescription("Gets the newest stories for the widgets.")

    func perform() async throws -> some IntentResult & ReturnsValue<Int> {
        let result = await Refresher.run(seconds: 20, origin: "SHORTCUT")
        return .result(value: result?.snapshot.unread ?? SharedStore.shared.snapshot?.unread ?? 0)
    }
}

// MARK: Buttons inside widgets, not offered in Shortcuts

struct WidgetReadIntent: AppIntent {
    static let title: LocalizedStringResource = "Mark as read"
    static let isDiscoverable = false

    @Parameter(title: "Story") var id: Int

    init() {}
    init(_ id: Int) { self.id = id }

    func perform() async throws -> some IntentResult {
        await Outside.change(StoryChange(id: id, read: true))
        return .result()
    }
}

struct WidgetSaveIntent: AppIntent {
    static let title: LocalizedStringResource = "Save"
    static let isDiscoverable = false

    @Parameter(title: "Story") var id: Int
    @Parameter(title: "Saved") var saved: Bool

    init() {}
    init(_ id: Int, saved: Bool) {
        self.id = id
        self.saved = saved
    }

    func perform() async throws -> some IntentResult {
        await Outside.change(StoryChange(id: id, starred: saved))
        return .result()
    }
}
