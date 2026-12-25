import BackgroundTasks
import UIKit
import WidgetKit

/// The refresh the system runs from time to time while the app is closed.
enum Background {
    private static let task = Bundle.main.object(forInfoDictionaryKey: "NFRefreshTask") as? String ?? ""
    private static let interval: TimeInterval = 30 * 60
    /// The saved stories change slowly: much less often while the app is closed.
    private static let savedInterval: TimeInterval = 6 * 3600

    static func register() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: task, using: nil) { task in
            schedule()
            let work = Task {
                let deadline = Date(timeIntervalSinceNow: 25)
                let result = await refresh(seconds: 25)
                // Saved comes after it, and only with time to spare.
                let left = deadline.timeIntervalSinceNow
                if result != nil, left > 8 { await Hub.shared.indexSaved(every: savedInterval, seconds: left - 5) }
                if let result { await keepPictures(result.stories, until: deadline) }
                task.setTaskCompleted(success: result != nil && !Task.isCancelled)
            }
            task.expirationHandler = { work.cancel() }
        }
    }

    static func schedule() {
        guard SessionVault.load() != nil else { return }
        let request = BGAppRefreshTaskRequest(identifier: task)
        request.earliestBeginDate = Date(timeIntervalSinceNow: interval)
        try? BGTaskScheduler.shared.submit(request)
    }

    static func cancel() { BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: task) }

    /// The saved stories for the phone's search, in the seconds the system grants an app just left.
    @MainActor static func indexSaved() {
        let grant = Grant()
        grant.id = UIApplication.shared.beginBackgroundTask(withName: "saved") { grant.end() }
        grant.work = Task {
            await Hub.shared.indexSaved(every: interval, seconds: 20)
            grant.end()
        }
    }

    /// The pictures of the kept stories, one for each, in the time that is left.
    private static func keepPictures(_ stories: [Story], until deadline: Date) async {
        let store = SharedStore.shared
        let work = Task {
            await store.pictures.keep(stories.map(\.image)) {
                !Task.isCancelled && store.read(.keep, as: Bool.self) == true
            }
        }
        let limit = Task {
            try await Task.sleep(for: .seconds(max(0, deadline.timeIntervalSinceNow)))
            work.cancel()
        }
        await withTaskCancellationHandler { await work.value } onCancel: { work.cancel() }
        limit.cancel()
    }

    @discardableResult
    static func refresh(seconds: TimeInterval) async -> RefreshResult? {
        guard let result = await Refresher.run(seconds: seconds) else { return nil }
        WidgetCenter.shared.reloadAllTimelines()
        await Hub.shared.reflect(result.snapshot)
        await Notifier.announce(result)
        return result
    }
}

/// A background task assertion, ended once: when the work is done or the time runs out.
@MainActor
private final class Grant {
    var id = UIBackgroundTaskIdentifier.invalid
    var work: Task<Void, Never>?

    func end() {
        work?.cancel()
        guard id != .invalid else { return }
        UIApplication.shared.endBackgroundTask(id)
        id = .invalid
    }
}
