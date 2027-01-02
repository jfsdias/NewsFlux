import UIKit
import UserNotifications

/// Local notifications only: nothing goes through a push server.
enum Notifier {
    enum Action { static let save = "save", read = "read", listen = "listen" }

    private static let story = "story"
    private static let digestPrefix = "digest-"
    private static let storyPrefix = "story-"
    private static let maxSingles = 3
    private static var center: UNUserNotificationCenter { .current() }
    private static var settings: NotificationSettings { SharedStore.shared.read(.notifications) ?? .init() }

    static func prepare() {
        center.setNotificationCategories([
            UNNotificationCategory(
                identifier: story,
                actions: [
                    UNNotificationAction(identifier: Action.save, title: "Save", icon: .init(systemImageName: "star")),
                    UNNotificationAction(
                        identifier: Action.read, title: "Mark as read", icon: .init(systemImageName: "checkmark.circle")),
                    UNNotificationAction(
                        identifier: Action.listen, title: "Listen", options: .foreground,
                        icon: .init(systemImageName: "headphones")),
                ],
                intentIdentifiers: [], hiddenPreviewsBodyPlaceholder: "New story"),
        ])
    }

    static func status() async -> [String: Any] {
        let permission = switch await center.notificationSettings().authorizationStatus {
        case .notDetermined: "prompt"
        case .denied: "denied"
        default: "granted"
        }
        let now = settings
        let status: SharedStore.Status? = SharedStore.shared.read(.status)
        return [
            "permission": permission,
            "background": await UIApplication.shared.backgroundRefreshStatus == .available,
            "lastCheck": status?.checkedAt ?? "",
            "settings": [
                "enabled": now.enabled, "newStories": now.newStories, "feedIds": now.feedIds,
                "digest": now.digest, "digestTimes": now.digestTimes,
            ] as [String: Any],
        ]
    }

    static func request() async {
        do {
            let allowed = try await center.requestAuthorization(options: [.alert, .sound, .badge])
            if !allowed {
                TroubleRecord.note(.notification, "REFUSED")
            }
        } catch { TroubleRecord.failure(.notification, error) }
    }

    static func save(_ next: NotificationSettings) async {
        let before = settings
        SharedStore.shared.save(.notifications, next)
        if next.enabled, next.newStories, !(before.enabled && before.newStories) {
            // Start from now: what is already on the server is not news. Recording it here, and not in
            // the first background run, lets that run already notify.
            SharedStore.shared.update(.seen, SharedStore.Seen()) { $0.primed = false }
            Task { await Background.refresh(seconds: 25, origin: "NOTIFICATION_REFRESH") }
        }
        await scheduleDigests(SharedStore.shared.snapshot)
        Background.schedule()
    }

    // MARK: New stories

    static func announce(_ result: RefreshResult) async {
        let ids = result.stories.map(\.id)
        await removeRead(unread: Set(ids), complete: result.stories.count >= result.snapshot.unread, oldest: ids.min())
        let fresh = SharedStore.shared.newIds(among: ids)
        let chosen = Self.chosen(result.stories, fresh: fresh, settings: settings)
        guard QuietFocus.current == .all, !chosen.isEmpty else { return }
        if chosen.count > maxSingles {
            let content = UNMutableNotificationContent()
            content.title = "\(chosen.count) new stories"
            content.body = chosen.prefix(maxSingles).map(\.title).joined(separator: "\n")
            content.sound = .default
            content.threadIdentifier = "new-stories"
            content.userInfo = ["route": Launch.catchUp.route]
            await add("group-\(chosen[0].id)", content)
        } else {
            for item in chosen { await add(storyPrefix + String(item.id), await content(item)) }
        }
    }

    static func chosen(_ stories: [Story], fresh: Set<Int>, settings: NotificationSettings) -> [Story] {
        guard settings.enabled, settings.newStories else { return [] }
        let feeds = Set(settings.feedIds)
        return stories.filter { fresh.contains($0.id) && feeds.contains($0.feedId) && !$0.read }
    }

    static func test() async -> Bool {
        guard let item = SharedStore.shared.snapshot?.latest.first ?? SharedStore.shared.snapshot?.essentials.first
        else {
            let content = UNMutableNotificationContent()
            content.title = "NewsFlux"
            content.body = "Notifications work on this phone."
            content.sound = .default
            return await add("test", content)
        }
        return await add(storyPrefix + String(item.id), await content(item))
    }

    private static func content(_ item: Story) async -> UNMutableNotificationContent {
        let content = UNMutableNotificationContent()
        content.title = item.source
        content.body = item.title
        content.sound = .default
        content.categoryIdentifier = story
        content.threadIdentifier = "feed-\(item.feedId)"
        content.userInfo = ["entry": item.id, "route": Launch.story(item.id).route]
        if let picture = await Pictures.load(item.image, side: 600, timeout: 4),
           let data = picture.jpegData(compressionQuality: 0.8) {
            let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".jpg")
            if (try? data.write(to: file)) != nil,
               let attachment = try? UNNotificationAttachment(identifier: "picture", url: file) {
                content.attachments = [attachment]
            }
        }
        return content
    }

    @discardableResult
    private static func add(_ id: String, _ content: UNNotificationContent, trigger: UNNotificationTrigger? = nil) async -> Bool {
        do {
            try await center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
            return true
        } catch {
            TroubleRecord.failure(.notification, error)
            return false
        }
    }

    private static func removeRead(unread: Set<Int>, complete: Bool, oldest: Int?) async {
        let shown = await center.deliveredNotifications().compactMap { $0.request.content.userInfo["entry"] as? Int }
        let gone = shown.filter { !unread.contains($0) && (complete || $0 > (oldest ?? .max)) }
        remove(gone)
    }

    static func remove(_ ids: [Int]) {
        center.removeDeliveredNotifications(withIdentifiers: ids.map { storyPrefix + String($0) })
    }

    static func setBadge(_ unread: Int) { center.setBadgeCount(unread) { _ in } }

    static func clear() {
        center.removeAllDeliveredNotifications()
        center.removeAllPendingNotificationRequests()
        setBadge(0)
    }

    // MARK: Digest

    /// The next digest tells what the snapshot holds; the ones after it make no promise about content
    /// the phone may not have by then. Every refresh replaces them all.
    static func scheduleDigests(_ snapshot: Snapshot?) async {
        let old = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(digestPrefix) }
        center.removePendingNotificationRequests(withIdentifiers: old)
        let now = settings
        guard now.enabled, now.digest, QuietFocus.current != .none else { return }
        let hideCounts = SharedStore.shared.hidesCounts
        let dates = digestDates(now.times, from: Date(), days: 7)
        for (index, date) in dates.enumerated() {
            let content = UNMutableNotificationContent()
            content.title = "Stories to catch up on"
            content.body = index == 0 ? DigestText.body(snapshot, hideCounts: hideCounts) : DigestText.fallback
            content.sound = .default
            content.threadIdentifier = "digest"
            content.userInfo = ["route": Launch.catchUp.route]
            let parts = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: date)
            await add("\(digestPrefix)\(index)", content, trigger: UNCalendarNotificationTrigger(dateMatching: parts, repeats: false))
        }
    }

    static func digestDates(_ times: [DateComponents], from now: Date, days: Int, calendar: Calendar = .current) -> [Date] {
        times.flatMap { time in
            (0..<days).compactMap { day -> Date? in
                guard let base = calendar.date(byAdding: .day, value: day, to: now),
                      let date = calendar.date(
                        bySettingHour: time.hour ?? 0, minute: time.minute ?? 0, second: 0, of: base)
                else { return nil }
                return date > now ? date : nil
            }
        }.sorted()
    }

    // MARK: Answers

    static func respond(_ response: UNNotificationResponse) async {
        let info = response.notification.request.content.userInfo
        let id = info["entry"] as? Int
        switch (response.actionIdentifier, id) {
        case (Action.save, let id?):
            await Outside.change(StoryChange(id: id, starred: true))
        case (Action.read, let id?):
            await Outside.change(StoryChange(id: id, read: true))
        case (Action.listen, let id?):
            Outside.open(.story(id))
            if let item = SharedStore.shared.snapshot?.story(id) {
                _ = await Speaker.shared.start([SpeechBuilder.item(item)])
            }
        case (UNNotificationDefaultActionIdentifier, _):
            Outside.open(Launch(route: info["route"] as? String ?? "/", action: ""))
        default: break
        }
        if let id { remove([id]) }
    }
}
