import XCTest

/// Uses the app as a person would, against a synthetic server. Skipped without one:
/// TEST_RUNNER_NF_SERVER=https://localhost:8443 (see native/README.md).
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

    private func signIn() {
        app.launchArguments += ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        let server = app.webViews.textFields.firstMatch
        if server.waitForExistence(timeout: 90) {
            server.tap()
            server.typeText(environment["NF_SERVER"] ?? "")
            let token = app.webViews.secureTextFields.firstMatch
            token.tap()
            token.typeText("e2e-token")
            app.webViews.buttons["Login"].firstMatch.tap()
        }
    }

    private func open(_ link: String) {
        XCUIDevice.shared.system.open(URL(string: link)!)
        let confirm = springboard.buttons["Open"]
        if confirm.waitForExistence(timeout: 2) { confirm.tap() }
    }

    func testReadAndListen() {
        signIn()
        let listen = app.webViews.buttons["Listen"].firstMatch
        shoot("0-login")
        XCTAssertTrue(listen.waitForExistence(timeout: 90), "Home did not load")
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
}
