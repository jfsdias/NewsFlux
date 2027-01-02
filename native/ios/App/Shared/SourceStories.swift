import UIKit

/// The unread stories of one source, asked each time its widget is drawn.
enum SourceStories {
    /// Several changes in a row redraw the widget several times: one question is enough.
    static let pause: TimeInterval = 10
    static let iconAge: TimeInterval = 30 * 24 * 3600
    static let noIconAge: TimeInterval = 24 * 3600

    typealias Fetch = @Sendable (Session, Int, TimeInterval) async throws -> (total: Int, stories: [Story])

    /// The server's answer, or the last one when it does not answer.
    static func load(
        _ source: Int, store: SharedStore = .shared, account: () -> Session? = SessionVault.load,
        seconds: TimeInterval = 8, now: Date = .now,
        fetch: Fetch = { try await MinifluxClient(session: $0).unread(source: $1, timeout: $2) }
    ) async -> SourceAnswer? {
        guard let session = account() else { return nil }
        let kept = store.answer(source)
        if let kept, abs(now.timeIntervalSince(kept.fetched)) < pause { return kept }
        guard store.read(.status, as: SharedStore.Status.self)?.refused != true else { return kept }
        let waiting: [StoryChange] = store.read(.queue) ?? []
        do {
            let answer = try await fetch(session, source, seconds)
            guard account() == session else { return nil }
            return store.keep(
                SourceAnswer(source: source, fetched: now, total: answer.total, stories: answer.stories),
                waiting: waiting, since: kept)
        } catch ServerError.rejected {
            TroubleRecord.note(.widget, "REJECTED")
            guard account() == session else { return nil }
            return store.keep(SourceAnswer(source: source, fetched: now, total: 0, gone: true, stories: []), waiting: [])
        } catch ServerError.refused {
            TroubleRecord.note(.widget, "REFUSED")
            if account() == session { store.update(.status, SharedStore.Status()) { $0.refused = true } }
            return kept
        } catch {
            TroubleRecord.failure(.widget, error)
            return kept
        }
    }

    static func icon(_ source: Int, store: SharedStore = .shared) async -> UIImage? {
        let folder = store.folder.appendingPathComponent("icons", isDirectory: true)
        let file = folder.appendingPathComponent("\(source).png")
        if let saved = try? Data(contentsOf: file),
           let date = (try? FileManager.default.attributesOfItem(atPath: file.path))?[.modificationDate] as? Date,
           -date.timeIntervalSinceNow < (saved.isEmpty ? noIconAge : iconAge) {
            return UIImage(data: saved)
        }
        guard let session = SessionVault.load(),
              let data = try? await MinifluxClient(session: session).icon(source: source, timeout: 4) else { return nil }
        let image = Pictures.reduce(data, side: 128)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        // An empty file remembers that there is no picture to draw.
        try? (image?.pngData() ?? Data()).write(to: file, options: .atomic)
        return image
    }
}
