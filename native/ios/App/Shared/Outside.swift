import Foundation
import WidgetKit

/// Actions taken outside the reader: a widget, a notification, a shortcut or Siri.
enum Outside {
    /// Changes a story at once, tells the open reader, then the server.
    static func change(_ change: StoryChange) async {
        SharedStore.shared.change(change)
        Signal.post()
        WidgetCenter.shared.reloadAllTimelines()
        await Refresher.flush(seconds: 8)
    }

    /// Leaves a destination for the reader and wakes it if it is already open.
    static func open(_ launch: Launch) {
        SharedStore.shared.leaveLaunch(launch)
        Signal.post()
    }
}
