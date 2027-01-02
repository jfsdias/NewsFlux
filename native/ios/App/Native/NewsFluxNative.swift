import Capacitor
import LinkPresentation
import os
import UIKit

/// docs/native-bridge.md on the iPhone.
@objc(NewsFluxNative)
final class NewsFluxNative: CAPPlugin, CAPBridgedPlugin {
    let identifier = "NewsFluxNative"
    let jsName = "NewsFluxNative"
    let pluginMethods: [CAPPluginMethod] = [
        "setSession", "clearSession", "publishSnapshot", "getSnapshot", "getWaitingChanges", "overruleChanges",
        "publishSources", "setQuickSources", "keepArticles", "hideCounts", "takeArticles",
        "fetchImage", "request", "speechStart", "speechAdd", "speechRemove", "speechQueue", "speechPause",
        "speechResume", "speechStop", "speechSkip", "speechSetRate", "speechState", "share", "saveFile", "haptic",
        "keepAwake", "setReading", "setAppearance", "notificationStatus", "requestNotifications", "setNotifications",
        "testNotification", "openNotificationSettings", "intelligence", "summarize", "cancelSummary", "setSummaryStyle",
        "translate", "takeLaunch", "foldPosture", "recordBridgeFailure", "getTroubleRecord", "eraseTroubleRecord",
    ].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    private static let maxBody = 4 * 1024 * 1024
    private var awake = false
    private let writing = OSAllocatedUnfairLock<(id: String, work: Task<Void, Never>)?>(uncheckedState: nil)
    private var reader: ReaderController? { bridge?.viewController as? ReaderController }

    override func load() {
        Task { @MainActor [weak self] in
            Speaker.shared.onChange = { [weak self] in self?.notifyListeners("speechState", data: $0.data) }
            Hub.shared.onChanges = { [weak self] in self?.tell($0) }
            Hub.shared.onLaunch = { [weak self] in self?.deliverLaunch() }
        }
        let center = NotificationCenter.default
        center.addObserver(
            self, selector: #selector(sleepAgain), name: UIApplication.didEnterBackgroundNotification, object: nil)
        center.addObserver(
            self, selector: #selector(wakeAgain), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    override func addListener(_ call: CAPPluginCall) {
        super.addListener(call)
        // Anything that arrived while nobody listened.
        if ["launch", "storiesChanged"].contains(call.getString("eventName") ?? "") {
            Task { @MainActor in Hub.shared.drain() }
        }
    }

    // MARK: Account and stories

    @objc func setSession(_ call: CAPPluginCall) {
        let reader = call.getString("readerUrl") ?? ""
        guard let server = SafeAddress.server(call.getString("server") ?? ""),
              let token = call.getString("token"), !token.isEmpty, token.count <= 4096,
              !token.contains(where: \.isNewline), reader.isEmpty || SafeAddress.server(reader) != nil
        else { return invalid(call) }
        let session = Session(server: server, token: token, readerUrl: SafeAddress.server(reader) ?? "")
        Task { @MainActor in
            Hub.shared.signIn(session) ? call.resolve() : self.fail(call, "UNAVAILABLE")
        }
    }

    @objc func clearSession(_ call: CAPPluginCall) {
        let keepWaiting = call.getBool("keepWaiting") ?? false
        let logout = call.getBool("logout") ?? false
        Task { @MainActor in
            Hub.shared.signOut(keepWaiting: keepWaiting)
            if logout {
                TroubleRecord.onDisk { record in
                    record.sessionEnded(logout: logout)
                    call.resolve()
                }
            } else {
                call.resolve()
            }
        }
    }

    @objc func recordBridgeFailure(_ call: CAPPluginCall) {
        let androidMethods = ["addableItems", "addItem", "pinSource", "prepareIntelligence", "prepareServer"]
        if let method = call.getString("method"), let code = call.getString("code") {
            let known = androidMethods.contains(method) || pluginMethods.contains(where: { $0.name == method })
            TroubleRecord.onDisk { $0.bridge(known ? method : "unknown", code) }
        }
        call.resolve()
    }

    @objc func getTroubleRecord(_ call: CAPPluginCall) {
        let app = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
        let os = ProcessInfo.processInfo.operatingSystemVersion
        TroubleRecord.onDisk { record in
            call.resolve([
                "notes": self.json(record.read()) ?? [],
                "appVersion": app,
                "systemVersion": "iOS \(os.majorVersion).\(os.minorVersion).\(os.patchVersion)",
            ])
        }
    }

    @objc func eraseTroubleRecord(_ call: CAPPluginCall) {
        TroubleRecord.onDisk {
            $0.erase()
            call.resolve()
        }
    }

    @objc func publishSnapshot(_ call: CAPPluginCall) {
        guard let snapshot: Snapshot = decode(call), snapshot.v == 1 else { return invalid(call) }
        guard SessionVault.load() != nil else { return call.resolve() }
        var safe = snapshot
        for list in [\Snapshot.essentials, \Snapshot.latest] {
            safe[keyPath: list] = safe[keyPath: list].filter { $0.id > 0 && !$0.title.isEmpty }.map { story in
                var story = story
                story.image = SafeAddress.image(story.image)
                story.excerpt = String(story.excerpt.prefix(600))
                return story
            }
        }
        Task { @MainActor in
            Hub.shared.publish(safe)
            call.resolve()
        }
    }

    @objc func getSnapshot(_ call: CAPPluginCall) {
        call.resolve(["snapshot": SharedStore.shared.snapshot.flatMap(json) ?? NSNull()])
    }

    @objc func getWaitingChanges(_ call: CAPPluginCall) {
        let changes = SessionVault.load() == nil ? [] : SharedStore.shared.waitingChanges
        call.resolve(["changes": json(changes) ?? []])
    }

    @objc func overruleChanges(_ call: CAPPluginCall) {
        struct Request: Decodable {
            var ids: [Int]
            var read: Bool?
            var starred: Bool?
        }
        guard let request: Request = decode(call) else { return invalid(call) }
        let ids = SharedStore.shared.overrule(Set(request.ids), read: request.read, starred: request.starred)
        call.resolve(["ids": ids])
    }

    @objc func publishSources(_ call: CAPPluginCall) {
        take(call, atMost: Source.maxCount) { Hub.shared.publish($0) }
    }

    @objc func setQuickSources(_ call: CAPPluginCall) {
        take(call, atMost: SharedStore.maxQuick) { Hub.shared.keepQuick($0) }
    }

    private func take(_ call: CAPPluginCall, atMost limit: Int, _ keep: @escaping @MainActor ([Source]) -> Void) {
        struct Request: Decodable { var sources: [Source] }
        guard let request: Request = decode(call), request.sources.count <= limit else { return invalid(call) }
        guard SessionVault.load() != nil else { return call.resolve() }
        let sources = request.sources.filter { $0.id > 0 && !$0.title.isEmpty }.map { source in
            Source(id: source.id, title: String(source.title.prefix(500)), category: String(source.category.prefix(500)))
        }
        Task { @MainActor in
            keep(sources)
            call.resolve()
        }
    }

    @objc func keepArticles(_ call: CAPPluginCall) {
        guard let on = call.getBool("on") else { return invalid(call) }
        // After a change of account that was sent first, which forgets this choice.
        Task { @MainActor in
            SharedStore.shared.save(.keep, on)
            if !on {
                Background.cancelPictures()
                SharedStore.shared.remove(.articles)
                SharedStore.shared.pictures.clear()
            }
            call.resolve()
        }
    }

    @objc func hideCounts(_ call: CAPPluginCall) {
        guard let raw = call.dictionaryRepresentation["on"] as? NSNumber,
              CFGetTypeID(raw) == CFBooleanGetTypeID(),
              let on = call.getBool("on")
        else { return invalid(call) }
        Task { @MainActor in
            Hub.shared.setHideCounts(on)
            call.resolve()
        }
    }

    @objc func takeArticles(_ call: CAPPluginCall) {
        let kept = SharedStore.shared.takeArticles()
        call.resolve([
            "receivedAt": kept?.received.formatted(.iso8601) ?? "",
            "body": kept.map { String(decoding: $0.body, as: UTF8.self) } ?? "",
        ])
    }

    /// A picture of a story for the offline copy: the one the refresh kept, else from its site. With
    /// `kept` only the first, and it stays kept.
    @objc func fetchImage(_ call: CAPPluginCall) {
        guard let url = call.getString("url") else { return invalid(call) }
        let onlyKept = call.getBool("kept") ?? false
        Task {
            let store = SharedStore.shared
            var picture = store.pictures.kept(url)
            if picture == nil, !onlyKept { picture = await OfflinePictures.load(url) }
            guard let picture else { return self.fail(call, "UNAVAILABLE") }
            if !onlyKept, store.read(.keep, as: Bool.self) == true { store.pictures.handedOver(url) }
            call.resolve(["type": picture.type, "data": picture.data.base64EncodedString()])
        }
    }

    @objc func request(_ call: CAPPluginCall) {
        guard let session = SessionVault.load(), !session.readerUrl.isEmpty else { return fail(call, "UNAVAILABLE") }
        let method = (call.getString("method") ?? "GET").uppercased()
        let body = call.getString("body").map { Data($0.utf8) }
        guard ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"].contains(method), (body?.count ?? 0) <= Self.maxBody,
              let url = SafeAddress.service(path: call.getString("path") ?? "", readerUrl: session.readerUrl)
        else { return invalid(call) }
        let wait = min(180, max(1, (call.getDouble("timeoutMs") ?? 30_000) / 1000))
        var request = URLRequest(url: url, timeoutInterval: wait)
        request.httpMethod = method
        request.httpBody = method == "GET" || method == "HEAD" ? nil : body
        let own: Set<String> = ["host", "origin", "referer", "cookie", "content-length", "connection"]
        for (name, value) in call.getObject("headers") ?? [:] where !own.contains(name.lowercased()) {
            if let value = value as? String { request.setValue(value, forHTTPHeaderField: name) }
        }
        request.setValue(SafeAddress.origin(session.readerUrl), forHTTPHeaderField: "Origin")
        Task {
            // What the reader sends on leaving the app, such as the place in a story, still arrives.
            let grant = request.httpBody == nil ? nil : await Grant.take("request")
            do {
                let (data, response) = try await Network.send(request, limit: Self.maxBody)
                var headers: [String: String] = [:]
                for (name, value) in response.allHeaderFields {
                    let name = "\(name)".lowercased()
                    if name != "set-cookie" { headers[name] = "\(value)" }
                }
                call.resolve([
                    "status": response.statusCode, "headers": headers, "body": String(decoding: data, as: UTF8.self),
                ])
            } catch { self.fail(call, "UNAVAILABLE") }
            await grant?.end()
        }
    }

    // MARK: Listen

    @objc func speechStart(_ call: CAPPluginCall) {
        struct Request: Decodable {
            var items: [SpeechItem]
            var itemIndex: Int?
            var chunk: Int?
            var rate: Double?
        }
        guard let start: Request = decode(call), !start.items.isEmpty, start.items.count <= 100 else {
            return invalid(call)
        }
        Task { @MainActor in
            let started = await Speaker.shared.start(
                start.items, itemIndex: start.itemIndex ?? 0, chunk: start.chunk ?? 0, rate: start.rate ?? 1)
            if started { call.resolve() } else { self.fail(call, "UNAVAILABLE") }
        }
    }

    @objc func speechAdd(_ call: CAPPluginCall) {
        struct Request: Decodable {
            var items: [SpeechItem]
            var run: Int?
        }
        guard let request: Request = decode(call), !request.items.isEmpty, request.items.count <= 100 else {
            return invalid(call)
        }
        Task { @MainActor in
            let speaker = Speaker.shared
            let added = await speaker.add(request.items, of: request.run)
            call.resolve(["added": added, "queue": speaker.queueData().count, "run": speaker.run])
        }
    }

    @objc func speechRemove(_ call: CAPPluginCall) {
        guard let entryId = call.getInt("entryId"), entryId > 0 else { return invalid(call) }
        Task { @MainActor in
            call.resolve(["removed": Speaker.shared.remove(entryId: entryId)])
        }
    }

    @objc func speechQueue(_ call: CAPPluginCall) {
        Task { @MainActor in
            call.resolve(["queue": Speaker.shared.queueData(), "run": Speaker.shared.run])
        }
    }

    @objc func speechPause(_ call: CAPPluginCall) { speak(call) { $0.pause() } }
    @objc func speechResume(_ call: CAPPluginCall) { speak(call) { $0.resume() } }
    @objc func speechStop(_ call: CAPPluginCall) { speak(call) { $0.stop() } }
    @objc func speechSkip(_ call: CAPPluginCall) {
        let (blocks, items) = (call.getInt("blocks") ?? 0, call.getInt("items") ?? 0)
        speak(call) { $0.skip(blocks: blocks, items: items) }
    }
    @objc func speechSetRate(_ call: CAPPluginCall) {
        guard let rate = call.getDouble("rate") else { return invalid(call) }
        speak(call) { $0.setRate(rate) }
    }
    @objc func speechState(_ call: CAPPluginCall) {
        Task { @MainActor in call.resolve(Speaker.shared.state.data) }
    }

    private func speak(_ call: CAPPluginCall, _ action: @escaping @MainActor (Speaker) -> Void) {
        Task { @MainActor in
            action(Speaker.shared)
            call.resolve()
        }
    }

    // MARK: System

    @objc func share(_ call: CAPPluginCall) {
        let title = call.getString("title") ?? ""
        guard let items = SafeAddress.shared(url: call.getString("url") ?? "", text: call.getString("text") ?? "")
        else { return invalid(call) }
        // For a link the sheet shows the page itself. A text alone would show only its first line.
        if !title.isEmpty, items.count == 1, let text = items[0] as? String {
            return present(call, [TitledText(title: title, text: text)])
        }
        present(call, items)
    }

    @objc func saveFile(_ call: CAPPluginCall) {
        guard let name = call.getString("name"), let text = call.getString("text"), !name.isEmpty, name.count <= 200,
              !name.hasPrefix("."), !name.contains("/"), !name.contains("\\"), text.utf8.count <= Self.maxBody
        else { return invalid(call) }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let file = folder.appendingPathComponent(name)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try Data(text.utf8).write(to: file, options: .completeFileProtection)
        } catch { return fail(call, "UNAVAILABLE") }
        present(call, [file]) { try? FileManager.default.removeItem(at: folder) }
    }

    private func present(_ call: CAPPluginCall, _ items: [Any], then: @escaping () -> Void = {}) {
        Task { @MainActor in
            guard let reader = self.reader else {
                then()
                return self.fail(call, "UNAVAILABLE")
            }
            // Over a page opened inside the app, at most. With one more thing on top, iOS would show
            // nothing and tell nobody.
            let top = reader.presentedViewController ?? reader
            guard top.presentedViewController == nil else {
                then()
                return self.fail(call, "UNAVAILABLE")
            }
            let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
            sheet.completionWithItemsHandler = { _, completed, _, error in
                then()
                guard error == nil else { return self.fail(call, "UNAVAILABLE") }
                call.resolve(["completed": completed])
            }
            sheet.popoverPresentationController?.sourceView = reader.view
            sheet.popoverPresentationController?.sourceRect = CGRect(
                x: reader.view.bounds.midX, y: reader.view.bounds.maxY - 80, width: 1, height: 1)
            top.present(sheet, animated: true)
        }
    }

    @objc func haptic(_ call: CAPPluginCall) {
        let kind = call.getString("kind") ?? ""
        Task { @MainActor in
            switch kind {
            case "selection": UISelectionFeedbackGenerator().selectionChanged()
            case "light": UIImpactFeedbackGenerator(style: .light).impactOccurred()
            case "success": UINotificationFeedbackGenerator().notificationOccurred(.success)
            case "warning": UINotificationFeedbackGenerator().notificationOccurred(.warning)
            default: return self.invalid(call)
            }
            call.resolve()
        }
    }

    @objc func keepAwake(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        Task { @MainActor in
            self.awake = on
            UIApplication.shared.isIdleTimerDisabled = on
            call.resolve()
        }
    }

    @objc private func sleepAgain() { UIApplication.shared.isIdleTimerDisabled = false }
    @objc private func wakeAgain() { UIApplication.shared.isIdleTimerDisabled = awake }

    @objc func setReading(_ call: CAPPluginCall) {
        let id = call.getInt("entryId")
        let feed = call.dictionaryRepresentation["feedId"]
        let from = Handoff.id(feed)
        guard from != nil || feed == nil || feed is NSNull else { return invalid(call) }
        let title = String((call.getString("title") ?? "").prefix(500))
        let url = SafeAddress.web(call.getString("url") ?? "")
        let source = String((call.getString("source") ?? "").prefix(200))
        let text = String((call.getString("text") ?? "").prefix(SummaryText.maxText))
        Task { @MainActor in
            Reading.now = id.map { Reading(id: $0, title: title, source: source, address: url, text: text) }
            self.reader?.setReading(id, source: from, title: title, url: url)
            if let id { Notifier.remove([id]) }
            call.resolve()
        }
    }

    @objc func setAppearance(_ call: CAPPluginCall) {
        guard let dark = call.getBool("dark") else { return invalid(call) }
        Task { @MainActor in
            self.reader?.setStatusBarStyle(dark ? .lightContent : .darkContent)
            call.resolve()
        }
    }

    // MARK: Notifications

    @objc func notificationStatus(_ call: CAPPluginCall) { Task { call.resolve(await Notifier.status()) } }

    @objc func requestNotifications(_ call: CAPPluginCall) {
        Task {
            await Notifier.request()
            call.resolve(await Notifier.status())
        }
    }

    @objc func setNotifications(_ call: CAPPluginCall) {
        guard var settings: NotificationSettings = decode(call) else { return invalid(call) }
        settings.feedIds = Array(settings.feedIds.filter { $0 > 0 }.prefix(2000))
        settings.digestTimes = Array(settings.digestTimes.filter { NotificationSettings.time($0) != nil }.prefix(3))
        Task { [settings] in
            await Notifier.save(settings)
            call.resolve()
        }
    }

    @objc func testNotification(_ call: CAPPluginCall) {
        Task { await Notifier.test() ? call.resolve() : self.fail(call, "UNAVAILABLE") }
    }

    @objc func openNotificationSettings(_ call: CAPPluginCall) {
        Task { @MainActor in
            if let url = URL(string: UIApplication.openNotificationSettingsURLString) {
                await UIApplication.shared.open(url)
            }
            call.resolve()
        }
    }

    // MARK: On-device intelligence

    @objc func intelligence(_ call: CAPPluginCall) {
        Task { @MainActor in
            let reason = Summarizer.reason
            call.resolve([
                "summarize": reason.isEmpty, "translate": Translator.isSupported, "name": Summarizer.name,
                "reason": reason, "progress": NSNull(),
            ])
        }
    }

    @objc func summarize(_ call: CAPPluginCall) {
        guard let text = call.getString("text"), !text.isEmpty, let style = style(call),
              let id = call.getString("requestId"), !id.isEmpty, id.count <= 100 else { return invalid(call) }
        let title = call.getString("title") ?? ""
        let work = think(call) { [weak self] in
            let written = try await Summarizer.summarize(
                title: title, text: text, language: style.language, length: style.length, focus: style.focus ?? []
            ) {
                self?.notifyListeners("summaryProgress", data: ["requestId": id, "text": $0])
            }
            return ["text": written]
        }
        // The reader shows one summary at a time: the newest request wins.
        writing.withLock { current in
            current?.work.cancel()
            current = (id, work)
        }
    }

    @objc func cancelSummary(_ call: CAPPluginCall) {
        let id = call.getString("requestId")
        writing.withLock { if $0?.id == id { $0?.work.cancel() } }
        call.resolve()
    }

    @objc func setSummaryStyle(_ call: CAPPluginCall) {
        guard let style = style(call) else { return invalid(call) }
        SharedStore.shared.save(.summary, style)
        call.resolve()
    }

    private func style(_ call: CAPPluginCall) -> SummaryStyle? {
        guard let length = SummaryLength(rawValue: call.getString("length") ?? ""),
              let language = call.getString("language"), language.count <= 35 else { return nil }
        return SummaryStyle(
            language: language, length: length, focus: SummaryFocus.of(call.getArray("focus") as? [String] ?? []))
    }

    @objc func translate(_ call: CAPPluginCall) {
        guard let texts = call.getArray("texts") as? [String], !texts.isEmpty, texts.count <= 2000,
              let target = call.getString("target"), !target.isEmpty else { return invalid(call) }
        let source = call.getString("source") ?? ""
        think(call) {
            let result = try await Translator.shared.translate(texts, source: source, target: target)
            return ["texts": result.texts, "source": result.source]
        }
    }

    @discardableResult
    private func think(_ call: CAPPluginCall, _ work: @escaping () async throws -> [String: Any]) -> Task<Void, Never> {
        Task {
            do { call.resolve(try await work()) } catch {
                self.fail(call, (error as? DeviceError ?? .unavailable).rawValue)
            }
        }
    }

    // MARK: Launches and fold

    @objc func takeLaunch(_ call: CAPPluginCall) {
        let launch = SharedStore.shared.takeLaunch()
        call.resolve(["route": launch?.route ?? "", "action": launch?.action ?? ""])
    }

    private func deliverLaunch() {
        // Without a listener the launch stays for takeLaunch.
        guard hasListeners("launch"), let launch = SharedStore.shared.takeLaunch() else { return }
        notifyListeners("launch", data: ["route": launch.route, "action": launch.action])
    }

    private func tell(_ changes: [StoryChange]) {
        for change in changes {
            var data: [String: Any] = ["ids": [change.id]]
            if let read = change.read { data["read"] = read }
            if let starred = change.starred { data["starred"] = starred }
            notifyListeners("storiesChanged", data: data, retainUntilConsumed: true)
        }
    }

    @objc func foldPosture(_ call: CAPPluginCall) {
        Task { @MainActor in call.resolve((self.reader?.fold ?? .none).data) }
    }

    func foldChanged(_ fold: Fold) { notifyListeners("foldPosture", data: fold.data) }

    // MARK: Helpers

    private func decode<T: Decodable>(_ call: CAPPluginCall) -> T? {
        guard let data = try? JSONSerialization.data(withJSONObject: call.dictionaryRepresentation) else { return nil }
        return try? JSONDecoder().decode(T.self, from: data)
    }

    private func json<T: Encodable>(_ value: T) -> Any? {
        (try? JSONEncoder().encode(value)).flatMap { try? JSONSerialization.jsonObject(with: $0) }
    }

    private func invalid(_ call: CAPPluginCall) { fail(call, "INVALID_ARGUMENT") }
    private func fail(_ call: CAPPluginCall, _ code: String) { call.reject(code, code) }
}

/// Text for another app, with the name the share sheet shows above it and Mail uses as the subject.
final class TitledText: NSObject, UIActivityItemSource {
    let title: String
    let text: String

    init(title: String, text: String) {
        self.title = title
        self.text = text
    }

    func activityViewControllerPlaceholderItem(_ sheet: UIActivityViewController) -> Any { text }

    func activityViewController(_ sheet: UIActivityViewController, itemForActivityType type: UIActivity.ActivityType?) -> Any? { text }

    func activityViewController(_ sheet: UIActivityViewController, subjectForActivityType type: UIActivity.ActivityType?) -> String { title }

    func activityViewControllerLinkMetadata(_ sheet: UIActivityViewController) -> LPLinkMetadata? {
        let about = LPLinkMetadata()
        about.title = title
        // Without a picture the sheet draws an empty square. Xcode puts the icon in the app under this name.
        about.imageProvider = UIImage(named: "AppIcon60x60").map(NSItemProvider.init(object:))
        return about
    }
}
