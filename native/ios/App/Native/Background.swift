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
                let done = await refresh(seconds: 25)
                // Saved comes last, and only with time to spare.
                let left = deadline.timeIntervalSinceNow
                if done, left > 8 { await Hub.shared.indexSaved(every: savedInterval, seconds: left - 5) }
                task.setTaskCompleted(success: done && !Task.isCancelled)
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

    @discardableResult
    static func refresh(seconds: TimeInterval) async -> Bool {
        guard let result = await Refresher.run(seconds: seconds) else { return false }
        WidgetCenter.shared.reloadAllTimelines()
        await Hub.shared.reflect(result.snapshot)
        await Notifier.announce(result)
        return true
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
