import XCTest

/// Uses the app as a person would, against a synthetic server. Skipped without one:
/// TEST_RUNNER_NF_SERVER=https://127.0.0.1:8443 (see native/README.md).
@MainActor
final class JourneyTests: XCTestCase {
    private let app = XCUIApplication()
    private let environment = ProcessInfo.processInfo.environment
    private lazy var springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    override func setUp() async throws {
        continueAfterFailure = false
        guard environment["NF_SERVER"] != nil else { throw XCTSkip("No synthetic server") }
    }

    private func shoot(_ name: String) {
        let shot = XCUIScreen.main.screenshot()
        let attachment = XCTAttachment(screenshot: shot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        if let folder = environment["NF_SHOTS"] {
            let device = UIDevice.current.name.replacingOccurrences(of: " ", with: "-")
            try? shot.pngRepresentation.write(to: URL(fileURLWithPath: "\(folder)/\(device)-\(name).png"))
        }
    }

    /// Looks every few seconds instead of all the time: reading a web page's elements is expensive.
    private func appears(_ element: XCUIElement, within seconds: TimeInterval = 240) -> Bool {
        let end = Date().addingTimeInterval(seconds)
        while Date() < end {
            if element.exists { return true }
            Thread.sleep(forTimeInterval: 3)
        }
        return false
    }

    private func signIn() {
        app.launchArguments += ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        let server = app.webViews.textFields.firstMatch
        XCTAssertTrue(appears(app.webViews.buttons.firstMatch), "The reader did not open")
        if server.exists {
            server.tap()
            server.typeText(environment["NF_SERVER"] ?? "")
            let token = app.webViews.secureTextFields.firstMatch
            token.tap()
            token.typeText("e2e-token")
            app.webViews.buttons["Login"].firstMatch.tap()
        }
        // The first visit opens with a short tour.
        let skip = app.webViews.buttons["Skip"].firstMatch
        if appears(skip, within: 20) { skip.tap() }
        XCTAssertTrue(appears(listen), "Home did not load")
    }

    private var listen: XCUIElement {
        app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Listen'")).firstMatch
    }

    private func open(_ link: String) {
        XCUIDevice.shared.system.open(URL(string: link)!)
        let confirm = springboard.buttons["Open"]
        if confirm.waitForExistence(timeout: 2) { confirm.tap() }
    }

    func testReadAndListen() {
        signIn()
        sleep(2)
        shoot("1-home")
        listen.tap()
        sleep(3)
        shoot("2-listening")
        open("newsflux://open/catch-up")
        sleep(3)
        shoot("3-catch-up")
        open("newsflux://open/search")
        sleep(3)
        shoot("4-search")
        open("newsflux://subscribe?url=https%3A%2F%2Fexample.org%2Ffeed")
        sleep(3)
        shoot("5-subscribe")
    }

    /// Adds the first widget from the system gallery, after the app has published its stories.
    func testWidget() {
        signIn()
        sleep(3)
        XCUIDevice.shared.press(.home)
        sleep(1)
        let page = springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.62))
        page.press(forDuration: 2)
        let edit = springboard.buttons["Edit"].firstMatch
        XCTAssertTrue(edit.waitForExistence(timeout: 20), "The Home Screen did not enter editing")
        edit.tap()
        springboard.buttons["Add Widget"].firstMatch.tap()
        let search = springboard.searchFields.firstMatch
        XCTAssertTrue(search.waitForExistence(timeout: 20), "The widget gallery did not open")
        search.tap()
        search.typeText("NewsFlux")
        sleep(2)
        shoot("6-gallery")
        springboard.cells.containing(NSPredicate(format: "label CONTAINS[c] 'NewsFlux'")).firstMatch.tap()
        sleep(3)
        shoot("7-widget-small")
        for name in ["8-widget-medium", "9-widget-large"] {
            springboard.swipeLeft()
            sleep(2)
            shoot(name)
        }
        let add = springboard.buttons.containing(NSPredicate(format: "label CONTAINS 'Add Widget'")).firstMatch
        add.tap()
        sleep(3)
        XCUIDevice.shared.press(.home)
        sleep(3)
        shoot("10-home-screen")
    }
}
