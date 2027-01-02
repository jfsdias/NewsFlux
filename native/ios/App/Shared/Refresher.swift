import Foundation

struct RefreshResult: Sendable {
    var snapshot: Snapshot
    /// Every story of the answer, newest first.
    var stories: [Story]
}

/// One refresh: send waiting changes, read the unread stories, keep the reader's Essentials order.
enum Refresher {
    private enum Interrupted: Error { case stopped, outOfTime }

    private static func outcome(for error: Error) -> String {
        switch error {
        case Interrupted.stopped, is CancellationError: return "STOPPED"
        case let url as URLError where url.code == .cancelled: return "STOPPED"
        case Interrupted.outOfTime: return "OUT_OF_TIME"
        default: return TroubleRecord.cause(error)
        }
    }

    static func run(
        store: SharedStore = .shared, account: () -> Session? = SessionVault.load, seconds: TimeInterval = 25,
        origin: String = "PERIODIC",
        client connect: (Session) -> MinifluxClient = { MinifluxClient(session: $0) }
    ) async -> RefreshResult? {
        let run = TroubleRecord.begin(.refresh, how: origin, in: store.folder)
        var outcome = "NO_SESSION"
        var sent = 0
        defer { TroubleRecord.finish(run, outcome, sent: sent, kept: store.waitingChanges.count) }
        guard let session = account() else { return nil }
        outcome = "REFUSED"
        guard store.read(.status, as: SharedStore.Status.self)?.refused != true else { return nil }
        outcome = "STOPPED"
        let deadline = Date().addingTimeInterval(seconds)
        let client = connect(session)
        do {
            _ = try await sendWaiting(client, store: store, until: deadline, account: account, sent: &sent)
            let waiting: [StoryChange] = store.read(.queue) ?? []
            let before = store.snapshot
            let answer = try await client.unread(timeout: max(1, deadline.timeIntervalSinceNow))
            // The reader may have signed out, or in elsewhere, while the server answered.
            guard account() == session, !Task.isCancelled else { return nil }
            store.update(.status, SharedStore.Status()) { $0.checkedAt = Dates.now() }
            store.keepArticles(answer.body)
            let next = store.publishAnswer(since: before, waiting: waiting) {
                merge($0, total: answer.total, unread: answer.stories)
            }
            // Signed out while this was written: it goes again, and nobody hears of it.
            guard account() == session else {
                store.remove(.snapshot)
                store.remove(.articles)
                return nil
            }
            outcome = "OK"
            return RefreshResult(snapshot: next, stories: answer.stories)
        } catch ServerError.refused {
            outcome = "REFUSED"
            // The answer to an account that is gone says nothing about the one signed in now.
            if account() == session { store.update(.status, SharedStore.Status()) { $0.refused = true } }
            return nil
        } catch {
            outcome = Self.outcome(for: error)
            return nil
        }
    }

    /// Sends only the waiting changes, soon after a tap in a widget or notification.
    static func flush(store: SharedStore = .shared, seconds: TimeInterval = 10) async {
        let run = TroubleRecord.begin(.queue, how: "CHANGE_WORK", in: store.folder)
        var sent = 0
        var outcome = "NO_SESSION"
        defer { TroubleRecord.finish(run, outcome, sent: sent, kept: store.waitingChanges.count) }
        guard let session = SessionVault.load() else { return }
        outcome = "REFUSED"
        guard store.read(.status, as: SharedStore.Status.self)?.refused != true else { return }
        do {
            outcome = try await sendWaiting(
                MinifluxClient(session: session), store: store, until: Date().addingTimeInterval(seconds),
                account: SessionVault.load, sent: &sent) ?? "OK"
        } catch ServerError.refused {
            outcome = "REFUSED"
            if SessionVault.load() == session { store.update(.status, SharedStore.Status()) { $0.refused = true } }
        } catch {
            outcome = Self.outcome(for: error)
        }
    }

    /// The saved stories for the phone's search, when it is time to ask for them again; nil before that
    /// and when the server does not answer within `seconds`.
    static func saved(
        every pause: TimeInterval, store: SharedStore = .shared, account: () -> Session? = SessionVault.load,
        seconds: TimeInterval, now: Date = .now,
        fetch: @escaping @Sendable (Session, TimeInterval) async throws -> [Story] = {
            try await MinifluxClient(session: $0).saved(timeout: $1)
        }
    ) async -> (session: Session, stories: [Story])? {
        guard let session = account(), store.read(.status, as: SharedStore.Status.self)?.refused != true,
              !Task.isCancelled, store.claimSaved(every: pause, now: now) else { return nil }
        let waiting: [StoryChange] = store.read(.queue) ?? []
        let asking = Task { try await fetch(session, seconds) }
        // The request's own timeout counts only silence.
        let limit = Task {
            try await Task.sleep(for: .seconds(seconds))
            asking.cancel()
        }
        defer { limit.cancel() }
        do {
            let stories = try await withTaskCancellationHandler { try await asking.value } onCancel: { asking.cancel() }
            guard account() == session, !Task.isCancelled else { return nil }
            // A story taken out of Saved here may not have reached the server yet.
            let changes = SharedStore.merge(waiting, store.read(.queue) ?? [])
            let unsaved = Set(changes.filter { $0.starred == false }.map(\.id))
            return (session, Array(stories.filter { !unsaved.contains($0.id) }.prefix(SearchIndex.maxSaved)))
        } catch ServerError.refused {
            if account() == session { store.update(.status, SharedStore.Status()) { $0.refused = true } }
            return nil
        } catch {
            return nil
        }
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

    /// The reader may change a story while the others are sent: its newer value then follows the older one.
    private static func sendWaiting(
        _ client: MinifluxClient, store: SharedStore, until deadline: Date, account: () -> Session?, sent: inout Int
    ) async throws -> String? {
        var tried: Set<StoryChange> = []
        var lastFailure: String?
        while let change = store.nextToSend(except: tried) {
            tried.insert(change)
            let left = deadline.timeIntervalSinceNow
            // What waits by now may belong to another account.
            guard left > 1 else { throw Interrupted.outOfTime }
            guard account() == client.session else { throw Interrupted.stopped }
            do {
                try await client.send(change, timeout: min(left, 10))
                store.sent([change])
                sent += 1
            } catch ServerError.rejected {
                TroubleRecord.note(.queue, "REJECTED", in: store.folder)
                store.sent([change])
            } catch ServerError.refused {
                TroubleRecord.note(.queue, "REFUSED", in: store.folder)
                throw ServerError.refused
            } catch {
                let cause = TroubleRecord.cause(error)
                lastFailure = cause
                TroubleRecord.note(.queue, cause, in: store.folder)
                // A change the server cannot take now, or does not answer, goes on waiting and holds
                // neither the others nor the stories.
                continue
            }
        }
        return lastFailure
    }
}
