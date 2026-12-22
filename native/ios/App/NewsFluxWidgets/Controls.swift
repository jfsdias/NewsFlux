import AppIntents
import SwiftUI
import WidgetKit

/// Buttons for Control Center, the Lock Screen and the Action button.
struct CatchUpControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "catch-up") {
            ControlWidgetButton(action: OpenCatchUpIntent()) { Label("Catch up", systemImage: "newspaper") }
        }
        .displayName("Catch up")
        .description("Opens the stories to catch up on.")
    }
}

struct ListenControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "listen") {
            ControlWidgetButton(action: ListenIntent()) { Label("Listen", systemImage: "headphones") }
        }
        .displayName("Listen")
        .description("Reads your Essentials aloud.")
    }
}

struct SearchControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "search") {
            ControlWidgetButton(action: SearchStoriesIntent()) { Label("Search", systemImage: "magnifyingglass") }
        }
        .displayName("Search")
        .description("Opens the search in NewsFlux.")
    }
}
