import BackgroundTasks
import UIKit
import WidgetKit

/// Work the system grants while the app is closed.
enum Background {
    private enum Job: String, CaseIterable {
        case refresh = "NFRefreshTask"
        case pictures = "NFPicturesTask"

        var identifier: String { Bundle.main.object(forInfoDictionaryKey: rawValue) as? String ?? "" }

        func cancel() { BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: identifier) }

        func schedule() {
            guard SessionVault.load() != nil else { return }
            let request: BGTaskRequest
            switch self {
            case .refresh:
                request = BGAppRefreshTaskRequest(identifier: identifier)
                request.earliestBeginDate = Date(timeIntervalSinceNow: interval)
            case .pictures:
                guard SharedStore.shared.keepsArticles else { return cancel() }
                let processing = BGProcessingTaskRequest(identifier: identifier)
                processing.requiresNetworkConnectivity = true
                processing.requiresExternalPower = false
                processing.earliestBeginDate = Date(timeIntervalSinceNow: 3600)
                request = processing
            }
            do { try BGTaskScheduler.shared.submit(request) }
            catch { TroubleRecord.failure(.worker, error) }
        }
    }

    private static let interval: TimeInterval = 30 * 60
    private static let savedInterval: TimeInterval = 6 * 3600

    static func register() {
        for job in Job.allCases {
            let registered = BGTaskScheduler.shared.register(forTaskWithIdentifier: job.identifier, using: nil) { task in
                job.schedule()
                let work = Task {
                    let success: Bool
                    switch job {
                    case .refresh: success = await runRefresh()
                    case .pictures: success = await runPictures()
                    }
                    let completed = success && !Task.isCancelled
                    task.setTaskCompleted(success: completed)
                }
                task.expirationHandler = {
                    TroubleRecord.note(.worker, "CANCELLED")
                    work.cancel()
                }
            }
            if !registered { TroubleRecord.note(.worker, "REFUSED") }
        }
    }

    static func schedule() { for job in Job.allCases { job.schedule() } }
    static func cancel() { for job in Job.allCases { job.cancel() } }
    static func cancelPictures() { Job.pictures.cancel() }

    private static func runRefresh() async -> Bool {
        let deadline = Date(timeIntervalSinceNow: 25)
        guard let result = await refresh(seconds: 25) else { return false }
        // Saved comes after it, and only with time to spare.
        let left = deadline.timeIntervalSinceNow
        if left > 8 { await Hub.shared.indexSaved(every: savedInterval, seconds: left - 5) }
        await keepPictures(result.stories, until: deadline)
        return true
    }

    private static func runPictures() async -> Bool {
        let store = SharedStore.shared
        guard !Task.isCancelled, SessionVault.load() != nil, store.keepsArticles,
              let stories = store.keptStories else { return false }
        return await keepPictures(stories)
    }

    /// The saved stories for the phone's search, in the seconds the system grants an app just left.
    @MainActor static func indexSaved() {
        let grant = Grant.take("saved")
        grant.work = Task {
            await Hub.shared.indexSaved(every: interval, seconds: 20)
            grant.end()
        }
    }

    /// Only the refresh has a deadline of its own and a complete list for pruning.
    @discardableResult
    private static func keepPictures(_ stories: [Story], until deadline: Date? = nil) async -> Bool {
        let store = SharedStore.shared
        let work = Task {
            await store.pictures.keep(stories.map(\.image), prune: deadline != nil, allowed: { store.keepsArticles })
        }
        let limit = Task {
            guard let deadline else { return }
            try await Task.sleep(for: .seconds(max(0, deadline.timeIntervalSinceNow)))
            work.cancel()
        }
        defer { limit.cancel() }
        return await withTaskCancellationHandler { await work.value } onCancel: { work.cancel() }
    }

    @discardableResult
    static func refresh(seconds: TimeInterval, origin: String = "PERIODIC") async -> RefreshResult? {
        guard let result = await Refresher.run(seconds: seconds, origin: origin) else { return nil }
        WidgetCenter.shared.reloadAllTimelines()
        await Hub.shared.reflect(result.snapshot)
        await Notifier.announce(result)
        return result
    }
}

/// A background task assertion, ended once: when the work is done or the time runs out.
@MainActor
final class Grant {
    private var id = UIBackgroundTaskIdentifier.invalid
    var work: Task<Void, Never>?

    static func take(_ name: String) -> Grant {
        let grant = Grant()
        grant.id = UIApplication.shared.beginBackgroundTask(withName: name) { grant.end() }
        return grant
    }

    func end() {
        work?.cancel()
        guard id != .invalid else { return }
        UIApplication.shared.endBackgroundTask(id)
        id = .invalid
    }
}
