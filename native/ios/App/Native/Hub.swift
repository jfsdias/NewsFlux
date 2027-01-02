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
    private var indexing: Task<Void, Never>?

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

    func setHideCounts(_ on: Bool) {
        guard SharedStore.shared.setHidesCounts(on) else { return }
        WidgetCenter.shared.reloadAllTimelines()
        let snapshot = SharedStore.shared.snapshot
        Task { await Notifier.scheduleDigests(snapshot) }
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
        search { index in
            try? await index.deleteAppEntities(ofType: SourceEntity.self)
            try? await index.indexAppEntities(sources.map(SourceEntity.init))
        }
    }

    /// Search, shortcuts, badge and the next digests follow the snapshot.
    func reflect(_ snapshot: Snapshot) {
        Notifier.setBadge(snapshot.unread)
        Task { await Notifier.scheduleDigests(snapshot) }
        let ids = Set(snapshot.stories.map(\.id))
        guard ids != indexed, SessionVault.load() != nil else { return }
        indexed = ids
        NewsFluxShortcuts.updateAppShortcutParameters()
        let (old, saved) = SharedStore.shared.update(.search, SearchIndex()) { index in
            defer { index.snapshot = ids.sorted() }
            return (index.snapshot, index.saved)
        }
        let change = SearchIndex.change(from: Set(old ?? []), to: ids, other: Set(saved.map(\.id)))
        search { index in
            if old == nil {
                // Nothing says what an older version left there.
                try? await index.deleteAppEntities(ofType: StoryEntity.self)
                try? await index.indexAppEntities(saved.map(StoryEntity.init))
            } else {
                try? await index.deleteAppEntities(identifiedBy: Array(change.delete), ofType: StoryEntity.self)
            }
            let added = snapshot.stories.filter { change.add.contains($0.id) }
            try? await index.indexAppEntities(added.map(StoryEntity.init))
        }
    }

    /// The saved stories in the phone's search, when it is time to ask for them again.
    func indexSaved(every pause: TimeInterval, seconds: TimeInterval) async {
        guard let answer = await Refresher.saved(every: pause, seconds: seconds),
              SessionVault.load() == answer.session else { return }
        let (old, snapshot) = SharedStore.shared.update(.search, SearchIndex()) { index in
            defer { index.saved = answer.stories }
            return (Set(index.saved.map(\.id)), Set(index.snapshot ?? []))
        }
        let change = SearchIndex.change(from: old, to: Set(answer.stories.map(\.id)), other: snapshot)
        search { index in
            try? await index.deleteAppEntities(identifiedBy: Array(change.delete), ofType: StoryEntity.self)
            let added = answer.stories.filter { change.add.contains($0.id) }
            try? await index.indexAppEntities(added.map(StoryEntity.init))
        }
        await indexing?.value
    }

    /// Changes to the search index happen one after the other: signing out has the last word.
    private func search(_ step: @escaping (CSSearchableIndex) async -> Void) {
        let last = indexing
        indexing = Task {
            await last?.value
            await step(.default())
        }
    }

    func signIn(_ session: Session) -> Bool {
        if SharedStore.shared.startAccount(on: session, after: SessionVault.load()) { forgetShown() }
        guard SessionVault.save(session) else { return false }
        SharedStore.shared.save(.status, SharedStore.Status())
        setMenu()
        Background.schedule()
        // What waited through a sign-out goes now.
        if !SharedStore.shared.waitingChanges.isEmpty { Task { await Refresher.flush() } }
        return true
    }

    /// With `keepWaiting` the server refused the key: what waits to be sent stays for that server.
    func signOut(keepWaiting: Bool) {
        let server = keepWaiting ? SessionVault.load()?.server ?? SharedStore.shared.keptServer : nil
        SessionVault.clear()
        SharedStore.shared.endAccount(keeping: server)
        forgetShown()
        Background.cancel()
    }

    /// What the system shows of an account that is gone.
    private func forgetShown() {
        Speaker.shared.stop()
        setMenu()
        Notifier.clear()
        indexed = []
        NewsFluxShortcuts.updateAppShortcutParameters()
        WidgetCenter.shared.reloadAllTimelines()
        search { try? await $0.deleteAllSearchableItems() }
    }
}
