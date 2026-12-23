import AppIntents
import CoreSpotlight
import Network
import UIKit
import WidgetKit

/// Keeps everything the system shows about the stories in step with the shared snapshot.
@MainActor
final class Hub {
    static let shared = Hub()

    var onChanges: (([StoryChange]) -> Void)?
    var onLaunch: (() -> Void)?

    private let network = NWPathMonitor()
    private var online = true
    private var indexed: Set<Int>?

    func start() {
        Listening.start = { await Speaker.shared.start($0) }
        Listening.pause = { Speaker.shared.pause() }
        CFNotificationCenterAddObserver(
            CFNotificationCenterGetDarwinNotifyCenter(), nil,
            { _, _, _, _, _ in Task { @MainActor in Hub.shared.drain() } },
            Signal.changed as CFString, nil, .deliverImmediately)
        network.pathUpdateHandler = { path in
            let online = path.status == .satisfied
            Task { @MainActor in
                let hub = Hub.shared
                if online, !hub.online { await Refresher.flush() }
                hub.online = online
            }
        }
        network.start(queue: .global(qos: .utility))
        NewsFluxShortcuts.updateAppShortcutParameters()
        setMenu()
    }

    /// The sources opened last, for the menu of the app's icon.
    func keepQuick(_ sources: [Source]) {
        SharedStore.shared.save(.quick, sources)
        setMenu()
    }

    private func setMenu() {
        let store = SharedStore.shared
        let items = MenuItem.dynamic(
            signedIn: SessionVault.load() != nil, quick: store.read(.quick) ?? [], known: store.read(.sources))
        UIApplication.shared.shortcutItems = items.map {
            UIApplicationShortcutItem(
                type: $0.type, localizedTitle: $0.title, localizedSubtitle: nil,
                icon: UIApplicationShortcutIcon(systemImageName: $0.symbol))
        }
    }

    /// Hands what other parts of the phone did to the reader, if it is open.
    func drain() {
        if let onChanges {
            let changes = SharedStore.shared.takeOutbox()
            if !changes.isEmpty { onChanges(changes) }
        }
        if let snapshot = SharedStore.shared.snapshot { Notifier.setBadge(snapshot.unread) }
        onLaunch?()
    }

    func publish(_ snapshot: Snapshot) {
        let saved = SharedStore.shared.publish(snapshot)
        SharedStore.shared.markSeen(saved.stories.map(\.id))
        reflect(saved)
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// The choices of the source widget, of Shortcuts and of the system search.
    func publish(_ sources: [Source]) {
        SharedStore.shared.save(.sources, sources)
        setMenu()
        NewsFluxShortcuts.updateAppShortcutParameters()
        WidgetCenter.shared.reloadTimelines(ofKind: SharedStore.sourceWidget)
        Task {
            let index = CSSearchableIndex.default()
            try? await index.deleteAppEntities(ofType: SourceEntity.self)
            try? await index.indexAppEntities(sources.map(SourceEntity.init))
        }
    }

    /// Search, shortcuts, badge and the next digests follow the snapshot.
    func reflect(_ snapshot: Snapshot) {
        Notifier.setBadge(snapshot.unread)
        Task { await Notifier.scheduleDigests(snapshot) }
        let ids = Set(snapshot.stories.map(\.id))
        guard ids != indexed else { return }
        let gone = indexed
        indexed = ids
        NewsFluxShortcuts.updateAppShortcutParameters()
        Task {
            let index = CSSearchableIndex.default()
            if let gone {
                try? await index.deleteAppEntities(identifiedBy: Array(gone.subtracting(ids)), ofType: StoryEntity.self)
            } else {
                try? await index.deleteAppEntities(ofType: StoryEntity.self)
            }
            try? await index.indexAppEntities(snapshot.stories.map(StoryEntity.init))
        }
    }

    func signIn(_ session: Session) -> Bool {
        let old = SessionVault.load()
        if let old, old.server != session.server || old.token != session.token {
            forget(includingSettings: old.server != session.server)
        }
        guard SessionVault.save(session) else { return false }
        SharedStore.shared.save(.status, SharedStore.Status())
        setMenu()
        Background.schedule()
        return true
    }

    func signOut() {
        SessionVault.clear()
        forget(includingSettings: true)
        Background.cancel()
    }

    private func forget(includingSettings: Bool) {
        Speaker.shared.stop()
        SharedStore.shared.clearAccount(includingSettings: includingSettings)
        setMenu()
        Notifier.clear()
        indexed = []
        NewsFluxShortcuts.updateAppShortcutParameters()
        WidgetCenter.shared.reloadAllTimelines()
        Task { try? await CSSearchableIndex.default().deleteAllSearchableItems() }
    }
}
