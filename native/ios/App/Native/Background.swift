import BackgroundTasks
import WidgetKit

/// The refresh the system runs from time to time while the app is closed.
enum Background {
    private static let task = Bundle.main.object(forInfoDictionaryKey: "NFRefreshTask") as? String ?? ""
    private static let interval: TimeInterval = 30 * 60

    static func register() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: task, using: nil) { task in
            schedule()
            let work = Task {
                let done = await refresh(seconds: 25)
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

    @discardableResult
    static func refresh(seconds: TimeInterval) async -> Bool {
        guard let result = await Refresher.run(seconds: seconds) else { return false }
        WidgetCenter.shared.reloadAllTimelines()
        await Hub.shared.reflect(result.snapshot)
        await Notifier.announce(result)
        return true
    }
}
