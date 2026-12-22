import AppIntents

struct NewsFluxShortcuts: AppShortcutsProvider {
    static let shortcutTileColor: ShortcutTileColor = .red

    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: ListenIntent(),
            phrases: [
                "Listen to \(.applicationName)", "Read my news with \(.applicationName)",
                "Play the Essentials in \(.applicationName)",
            ],
            shortTitle: "Listen", systemImageName: "headphones")
        AppShortcut(
            intent: OpenCatchUpIntent(),
            phrases: ["Catch up in \(.applicationName)", "Open Catch up in \(.applicationName)"],
            shortTitle: "Catch up", systemImageName: "newspaper")
        AppShortcut(
            intent: EssentialsIntent(),
            phrases: ["What is new in \(.applicationName)", "What is in the Essentials of \(.applicationName)"],
            shortTitle: "Essentials", systemImageName: "list.star")
        AppShortcut(
            intent: PauseListeningIntent(),
            phrases: ["Pause \(.applicationName)", "Stop reading in \(.applicationName)"],
            shortTitle: "Pause", systemImageName: "pause.circle")
        AppShortcut(
            intent: SearchStoriesIntent(),
            phrases: ["Search \(.applicationName)", "Search stories in \(.applicationName)"],
            shortTitle: "Search", systemImageName: "magnifyingglass")
        AppShortcut(
            intent: OpenStarredIntent(),
            phrases: ["Open Starred in \(.applicationName)", "Show my saved stories in \(.applicationName)"],
            shortTitle: "Starred", systemImageName: "star")
        AppShortcut(
            intent: SaveStoryIntent(),
            phrases: ["Save \(\.$story) in \(.applicationName)", "Save a story in \(.applicationName)"],
            shortTitle: "Save story", systemImageName: "star.circle")
        AppShortcut(
            intent: OpenStoryIntent(),
            phrases: ["Open \(\.$target) in \(.applicationName)"],
            shortTitle: "Open story", systemImageName: "doc.text")
        AppShortcut(
            intent: RefreshStoriesIntent(),
            phrases: ["Refresh \(.applicationName)"],
            shortTitle: "Refresh", systemImageName: "arrow.clockwise")
    }
}
