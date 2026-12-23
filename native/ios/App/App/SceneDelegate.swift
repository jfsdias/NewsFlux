import Capacitor
import UIKit

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    /// An article of another server, opened once the app is in front.
    private var elsewhere: URL?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        if let item = options.shortcutItem { open(item) }
        open(options.urlContexts)
        options.userActivities.first { $0.activityType == ReaderController.reading }.map { resume($0) }
        let window = UIWindow(windowScene: scene)
        window.backgroundColor = UIColor(named: "Background")
        window.rootViewController = ReaderController()
        window.makeKeyAndVisible()
        self.window = window
    }

    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) { open(contexts) }

    func scene(_ scene: UIScene, continue activity: NSUserActivity) {
        guard activity.activityType == ReaderController.reading else {
            SceneDelegateProxy.shared.handle(userActivity: activity)
            return
        }
        resume(activity)
        if scene.activationState == .foregroundActive { openElsewhere() }
    }

    func windowScene(
        _ windowScene: UIWindowScene, performActionFor item: UIApplicationShortcutItem
    ) async -> Bool { open(item) }

    func sceneDidBecomeActive(_ scene: UIScene) {
        openElsewhere()
        Hub.shared.drain()
        Task { await Refresher.flush() }
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        Background.schedule()
        Background.indexSaved()
    }

    private func resume(_ activity: NSUserActivity) {
        switch Handoff.arrival(activity.userInfo, address: activity.webpageURL, server: SessionVault.load()?.server) {
        case .launch(let launch): Outside.open(launch)
        case .web(let url): elsewhere = url
        case .home: Outside.open(.home)
        }
    }

    private func openElsewhere() {
        guard let url = elsewhere else { return }
        elsewhere = nil
        UIApplication.shared.open(url)
    }

    @discardableResult
    private func open(_ item: UIApplicationShortcutItem) -> Bool {
        guard let launch = Launch(shortcut: item.type) else { return false }
        Outside.open(launch)
        return true
    }

    private func open(_ contexts: Set<UIOpenURLContext>) {
        guard let url = contexts.first?.url else { return }
        if let launch = Launch(url: url) {
            Outside.open(launch)
        } else {
            SceneDelegateProxy.shared.handle(openURL: url)
        }
    }
}
