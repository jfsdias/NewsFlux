import Capacitor
import UIKit

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        if let item = options.shortcutItem { open(item) }
        open(options.urlContexts)
        let window = UIWindow(windowScene: scene)
        window.backgroundColor = UIColor(named: "Background")
        window.rootViewController = ReaderController()
        window.makeKeyAndVisible()
        self.window = window
    }

    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) { open(contexts) }

    func scene(_ scene: UIScene, continue activity: NSUserActivity) {
        SceneDelegateProxy.shared.handle(userActivity: activity)
    }

    func windowScene(
        _ windowScene: UIWindowScene, performActionFor item: UIApplicationShortcutItem
    ) async -> Bool { open(item) }

    func sceneDidBecomeActive(_ scene: UIScene) {
        Hub.shared.drain()
        Task { await Refresher.flush() }
    }

    func sceneDidEnterBackground(_ scene: UIScene) { Background.schedule() }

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
