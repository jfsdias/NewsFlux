import Foundation

struct RefreshResult: Sendable {
    var snapshot: Snapshot
    /// Every story of the answer, newest first.
    var stories: [Story]
}

/// One refresh: send waiting changes, read the unread stories, keep the reader's Essentials order.
enum Refresher {
    static func run(
        store: SharedStore = .shared, account: () -> Session? = SessionVault.load, seconds: TimeInterval = 25
    ) async -> RefreshResult? {
        guard let session = account(), store.read(.status, as: SharedStore.Status.self)?.refused != true else { return nil }
        let deadline = Date().addingTimeInterval(seconds)
        let client = MinifluxClient(session: session)
        do {
            try await sendWaiting(client, store: store, until: deadline)
            let answer = try await client.unread(timeout: max(1, deadline.timeIntervalSinceNow))
            // The reader may have signed out, or in elsewhere, while the server answered.
            guard account() == session, !Task.isCancelled else { return nil }
            store.update(.status, SharedStore.Status()) { $0.checkedAt = Dates.now() }
            store.keepArticles(answer.body)
            let next = merge(store.snapshot, total: answer.total, unread: answer.stories)
            return RefreshResult(snapshot: store.publish(next), stories: answer.stories)
        } catch ServerError.refused {
            // The answer to an account that is gone says nothing about the one signed in now.
            if account() == session { store.update(.status, SharedStore.Status()) { $0.refused = true } }
            return nil
        } catch {
            return nil
        }
    }

    /// Sends only the waiting changes, soon after a tap in a widget or notification.
    static func flush(store: SharedStore = .shared, seconds: TimeInterval = 10) async {
        guard let session = SessionVault.load(),
              store.read(.status, as: SharedStore.Status.self)?.refused != true else { return }
        do {
            try await sendWaiting(
                MinifluxClient(session: session), store: store, until: Date().addingTimeInterval(seconds))
        } catch ServerError.refused {
            if SessionVault.load() == session { store.update(.status, SharedStore.Status()) { $0.refused = true } }
        } catch {}
    }

    static func merge(_ old: Snapshot?, total: Int, unread: [Story]) -> Snapshot {
        let byId = Dictionary(unread.map { ($0.id, $0) }) { first, _ in first }
        // The answer holds the newest 100: an older story missing from it may still be unread.
        let oldest = unread.count < total ? unread.last?.published : nil
        let essentials = (old?.essentials ?? []).compactMap { story -> Story? in
            if let fresh = byId[story.id] {
                var kept = story
                kept.read = false
                kept.starred = fresh.starred
                return kept
            }
            guard let oldest, let published = story.published, published < oldest else { return nil }
            return story.read ? nil : story
        }
        return Snapshot(
            updatedAt: Dates.now(), unread: total, essentials: essentials,
            latest: Array(unread.prefix(Snapshot.maxLatest)))
    }

    private static func sendWaiting(_ client: MinifluxClient, store: SharedStore, until deadline: Date) async throws {
        for change in store.read(.queue, as: [StoryChange].self) ?? [] {
            let left = deadline.timeIntervalSinceNow
            guard left > 1 else { throw ServerError.failed }
            do {
                try await client.send(change, timeout: min(left, 10))
                store.sent([change])
            } catch ServerError.rejected {
                store.sent([change])
            } catch ServerError.unavailable {
                // One story the server cannot change now does not hold the others.
                continue
            }
        }
    }
}
