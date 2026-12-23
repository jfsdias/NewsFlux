import AppIntents
import Capacitor
import SwiftUI
import UIKit

/// Where the fold is, in the CSS pixels of the web view.
struct Fold: Equatable {
    static let none = Fold(posture: "none", axis: "", bounds: .zero)

    var posture: String
    var axis: String
    var bounds: CGRect

    var data: [String: Any] {
        [
            "posture": posture, "axis": axis,
            "bounds": [
                "left": bounds.minX, "top": bounds.minY, "right": bounds.maxX, "bottom": bounds.maxY,
            ],
        ]
    }
}

final class ReaderController: CAPBridgeViewController {
    private(set) var fold = Fold.none
    private let native = NewsFluxNative()
    private var half = false

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(native)
        webView?.allowsBackForwardNavigationGestures = true
        webView?.isOpaque = false
        webView?.backgroundColor = UIColor(named: "Background")
        webView?.scrollView.backgroundColor = UIColor(named: "Background")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        let host = UIHostingController(rootView: TranslationHost(translator: .shared))
        host.view.backgroundColor = .clear
        host.view.isUserInteractionEnabled = false
        host.view.frame = CGRect(x: 0, y: 0, width: 1, height: 1)
        addChild(host)
        view.addSubview(host.view)
        host.didMove(toParent: self)
        if #available(iOS 27.1, *) {
            view.addInteraction(UIHingeInteraction { [weak self] _, update in
                self?.half = update.hinge?.status == .partiallyOpen
                self?.view.setNeedsLayout()
            })
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let next = currentFold()
        guard next != fold else { return }
        fold = next
        native.foldChanged(next)
    }

    /// The article open now: Handoff opens it on another iPhone or in the browser of a nearby computer,
    /// and Siri knows which story "this" is.
    func setReading(_ id: Int?, source: Int?, title: String, url: URL?) {
        guard let id else {
            userActivity?.invalidate()
            userActivity = nil
            return
        }
        let activity = NSUserActivity(activityType: Self.reading)
        activity.title = title
        activity.webpageURL = url
        var info: [String: Any] = [:]
        if id > 0, let server = SessionVault.load()?.server {
            info = Handoff.info(entry: id, source: source, server: server)
            activity.userInfo = info
            activity.requiredUserInfoKeys = Set(info.keys)
        }
        activity.isEligibleForHandoff = url != nil || !info.isEmpty
        activity.isEligibleForSearch = false
        activity.appEntityIdentifier = EntityIdentifier(for: StoryEntity.self, identifier: id)
        userActivity = activity
        activity.becomeCurrent()
    }

    static let reading = "\(Bundle.main.bundleIdentifier ?? "newsflux").reading"

    private func currentFold() -> Fold {
        guard #available(iOS 27.1, *), let web = webView,
              let region = web.reservedRegions(kind: .division, options: .includeInactive).first else { return .none }
        let frame = region.frame
        return Fold(
            posture: half ? "half-opened" : "flat", axis: frame.height >= frame.width ? "vertical" : "horizontal",
            bounds: frame)
    }
}
