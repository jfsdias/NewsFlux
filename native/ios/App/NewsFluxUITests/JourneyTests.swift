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
            // On a short screen the bar above the keyboard covers the token field.
            let done = app.buttons["Done"].firstMatch
            if done.waitForExistence(timeout: 5) { done.tap() }
            let token = app.webViews.secureTextFields.firstMatch
            token.tap()
            token.typeText("e2e-token")
            if done.waitForExistence(timeout: 2) { done.tap() }
            app.webViews.buttons["Login"].firstMatch.tap()
        }
        // The first visit opens with a short tour.
        let skip = app.webViews.buttons["Skip"].firstMatch
        if appears(skip, within: 20) { skip.tap() }
        XCTAssertTrue(appears(listen), "Home did not load")
    }

    /// Whatever the page calls [name]; a button that opens a menu is not a plain button to the system.
    private func page(_ name: String) -> XCUIElement {
        app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
    }

    private var listen: XCUIElement {
        app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Listen'")).firstMatch
    }

    private func open(_ link: String) {
        XCUIDevice.shared.system.open(URL(string: link)!)
        let confirm = system("Open", "Abrir")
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

    /// Puts the open list in selection and takes its first [count] stories.
    private func selectStories(_ count: Int) {
        let options = page("More list options")
        XCTAssertTrue(appears(options, within: 60), "The list did not open")
        options.tap()
        let select = app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label == 'Select'")).firstMatch
        XCTAssertTrue(appears(select, within: 20), "Select is missing from the list options")
        select.tap()
        // The system calls a page's checkbox a switch.
        let rows = app.webViews.switches
        XCTAssertTrue(appears(rows.firstMatch, within: 20), "The stories did not become selectable")
        for row in 0..<count { rows.element(boundBy: row).tap() }
    }

    /// Two stories go to another app at once: the system sheet opens with the text, and Copy takes it.
    func testShareSeveralStories() {
        signIn()
        open("newsflux://open/feed/\(environment["NF_FEED"] ?? "1")")
        selectStories(2)
        shoot("30-two-selected")
        app.webViews.buttons["Share"].firstMatch.tap()
        let copy = app.descendants(matching: .any).matching(NSPredicate(format: "label IN {'Copy', 'Copiar'}")).firstMatch
        XCTAssertTrue(appears(copy, within: 30), "The share sheet did not open")
        sleep(1)
        shoot("31-share-sheet")
        copy.tap()
        sleep(2)
        shoot("32-after-share")
        XCTAssertTrue(page("Cancel").exists, "The selection was lost")
    }

    /// A page shared to NewsFlux ends where its feeds are chosen, with the address already there.
    func testFollowASharedPage() {
        signIn()
        open("newsflux://open/feed/\(environment["NF_FEED"] ?? "1")")
        selectStories(1)
        app.webViews.buttons["Share"].firstMatch.tap()
        let reader = app.cells.matching(NSPredicate(format: "label == 'NewsFlux'")).firstMatch
        XCTAssertTrue(appears(reader, within: 30), "NewsFlux is not in the share sheet")
        sleep(2)
        reader.tap()
        let find = app.buttons["Find sources"].firstMatch
        XCTAssertTrue(appears(find, within: 30), "The share screen did not open")
        shoot("33-share-to-newsflux")
        find.tap()
        sleep(6)
        shoot("34-follow")
        let address = app.webViews.textFields.matching(NSPredicate(format: "value CONTAINS 'example.invalid'")).firstMatch
        XCTAssertTrue(address.exists, "The shared address did not arrive")
    }

    /// Closed by the system with a story open, the app goes where a link says, not back to that story.
    func testALinkWinsOverTheStoryLeftOpen() {
        signIn()
        open("newsflux://open/entry/\(environment["NF_ENTRY"] ?? "14")")
        sleep(5)
        let skip = app.webViews.buttons["Skip"].firstMatch
        if appears(skip, within: 6) { skip.tap() }
        shoot("35-story")
        XCUIDevice.shared.press(.home)
        sleep(3)
        app.terminate()
        open("newsflux://open/feed/\(environment["NF_FEED"] ?? "1")")
        // Opened by the system, the app speaks the phone's language.
        let options = app.webViews.descendants(matching: .any)
            .matching(NSPredicate(format: "label IN {'More list options', 'Mais opções da lista'}")).firstMatch
        XCTAssertTrue(appears(options, within: 60), "The link did not open its list")
        sleep(4)
        shoot("36-from-the-link")
        XCTAssertTrue(options.exists, "The story left open came back over the link")
    }

    /// A system button by its name in English or Portuguese.
    private func system(_ names: String...) -> XCUIElement {
        let labels = names.map { NSPredicate(format: "label CONTAINS[c] %@", $0) }
        return springboard.buttons.matching(NSCompoundPredicate(orPredicateWithSubpredicates: labels)).firstMatch
    }

    private func editHomeScreen() {
        springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.62)).press(forDuration: 2)
        sleep(2)
        // The button at the top shows only a drawing.
        springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.17, dy: 0.043)).tap()
        let add = system("Add Widget", "Adicionar Widget")
        XCTAssertTrue(add.waitForExistence(timeout: 20), "The Home Screen did not enter editing")
        add.tap()
    }

    /// Adds the first widget from the system gallery, after the app has published its stories.
    func testWidget() {
        signIn()
        sleep(3)
        XCUIDevice.shared.press(.home)
        sleep(1)
        editHomeScreen()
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
        system("Add Widget", "Adicionar Widget").tap()
        sleep(3)
        XCUIDevice.shared.press(.home)
        sleep(3)
        shoot("10-home-screen")
        springboard.buttons["Mark as read"].firstMatch.tap()
        sleep(8)
        shoot("11-read-from-widget")
    }

    /// iPhone Duo: Home and a story folded, half open and open, without losing the place.
    func testFold() throws {
        guard let hinge = XCUIDevice.shared.hinge else { throw XCTSkip("This phone does not fold") }
        // Start from a folded simulator: closing the hinge here can stop the next app from opening.
        signIn()
        sleep(2)
        shoot("20-closed-home")
        open("newsflux://open/entry/14")
        sleep(5)
        let skip = app.webViews.buttons["Skip"].firstMatch
        if appears(skip, within: 6) { skip.tap() }
        shoot("21-closed-story")
        for (name, angle) in [("22-half", Double.pi / 2), ("23-open", Double.pi)] {
            hinge.angle = angle
            sleep(4)
            shoot(name + "-story")
        }
        XCUIDevice.shared.orientation = .landscapeLeft
        sleep(4)
        shoot("27-landscape-story")
        open("newsflux://open/catch-up")
        sleep(4)
        shoot("28-landscape-catch-up")
        XCUIDevice.shared.orientation = .portrait
        sleep(3)
        shoot("24-open-catch-up")
        // Flat and wide the phone is a book: the story opens on one page, and offers to take both.
        let web = app.webViews.firstMatch
        web.coordinate(withNormalizedOffset: CGVector(dx: 0.25, dy: 0.55)).tap()
        XCTAssertTrue(appears(page("Full screen"), within: 30), "The story did not open beside Catch up")
        shoot("29-open-catch-up-story")
        app.terminate()
        app.launch()
        XCTAssertTrue(appears(listen), "Home did not load on the open phone")
        sleep(2)
        shoot("25-open-home")
        hinge.angle = 0
        let end = Date().addingTimeInterval(30)
        while web.frame.width > 500, Date() < end { sleep(2) }
        sleep(2)
        shoot("26-closed-again")
        XCTAssertLessThan(web.frame.width, 500, "The page kept the open width")
    }

    /// Turns notifications on in Settings, asks for a test one and opens the story from it.
    func testNotification() throws {
        signIn()
        let account = page("Account and settings")
        XCTAssertTrue(appears(account, within: 60), "The account button is missing")
        account.tap()
        let row = page("Notifications and account")
        XCTAssertTrue(appears(row, within: 60), "Settings did not open")
        row.tap()
        let news = app.webViews.switches.firstMatch
        XCTAssertTrue(appears(news, within: 60), "The phone's settings are missing")
        shoot("12-settings")
        news.tap()
        let allow = springboard.alerts.buttons.element(boundBy: 1)
        if allow.waitForExistence(timeout: 10) { allow.tap() }
        sleep(2)
        shoot("13-notifications-on")
        guard news.value as? String == "1" else {
            throw XCTSkip("This simulator's notification service does not answer; try on a phone")
        }
        let test = app.webViews.buttons["Send test notification"].firstMatch
        for _ in 0..<4 where !test.isHittable { app.swipeUp(velocity: .slow) }
        test.tap()
        XCUIDevice.shared.press(.home)
        sleep(4)
        shoot("14-notification")
        let shade = springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.0))
        shade.press(forDuration: 0.1, thenDragTo: springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.8)))
        sleep(2)
        shoot("15-notification-center")
        let notice = springboard.otherElements.matching(identifier: "NotificationCell").firstMatch
        let short = springboard.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] 'NewsFlux'")).firstMatch
        (notice.exists ? notice : short).tap()
        sleep(6)
        shoot("16-opened-from-notification")
        XCTAssertEqual(app.state, .runningForeground)
    }
}
