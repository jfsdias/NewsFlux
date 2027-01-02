import CryptoKit
import Foundation

/// Where a link, widget, shortcut, notification or share takes the reader. Built from fixed parts.
struct Launch: Codable, Hashable, Sendable {
    var route: String
    var action: String

    static let home = Launch(route: "/", action: "")
    static let catchUp = Launch(route: "/catch-up", action: "")
    static let starred = Launch(route: "/starred", action: "")
    static let search = Launch(route: "", action: "search")
    static let listen = Launch(route: "", action: "listen")

    static func story(_ id: Int) -> Launch { Launch(route: "/entry/\(id)", action: "") }
    static func source(_ id: Int) -> Launch { Launch(route: "/feed/\(id)", action: "") }
    /// A story among the others of its source: the next one is the source's next one.
    static func story(_ id: Int, in source: Int) -> Launch { Launch(route: "/feed/\(source)/entry/\(id)", action: "") }

    /// The share's title travels as plain text, cut like the reader cuts it.
    static let maxSharedTitle = 300

    /// A shared page: the address, and the share's attributed title or content text as its title.
    static func subscribe(_ address: String, title: String = "") -> Launch? {
        guard let url = SafeAddress.web(address.trimmingCharacters(in: .whitespacesAndNewlines)) else { return nil }
        var route = "/subscribe?" + query("url", url.absoluteString)
        // By scalars: one visible character may be a family of many, and the reader counts them one by one.
        let clean = String(title.trimmingCharacters(in: .whitespacesAndNewlines).unicodeScalars.prefix(maxSharedTitle))
        if !clean.isEmpty { route += "&" + query("title", clean) }
        return Launch(route: route, action: "")
    }

    static func searching(_ text: String) -> Launch {
        let words = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(200))
        return words.isEmpty ? search : Launch(route: "/all?" + query("search", words), action: "")
    }

    /// `newsflux:`, `feed:` and `feeds:` links; nil for any other scheme.
    init?(url: URL) {
        switch url.scheme?.lowercased() {
        case "newsflux": self = Self.link(url)
        case "feed", "feeds": self = Self.feed(url) ?? .home
        default: return nil
        }
    }

    init(route: String, action: String) {
        self.route = route
        self.action = action
    }

    /// The name of a quick action on the app icon.
    init?(shortcut: String) {
        switch shortcut {
        case "catch-up": self = .catchUp
        case "starred": self = .starred
        case "search": self = .search
        case "listen": self = .listen
        default:
            let parts = shortcut.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
            guard parts.count == 2, parts[0] == "feed", let source = Self.numbered(parts) else { return nil }
            self = source
        }
    }

    var link: URL {
        let path = switch (route, action) {
        case (_, "listen"): "open/listen"
        case (_, "search"): "open/search"
        case ("/", _), ("", _): "open/home"
        case _ where route.hasPrefix("/subscribe?"): String(route.dropFirst())
        default: "open" + route
        }
        return URL(string: "newsflux://\(path)") ?? URL(string: "newsflux://open/home")!
    }

    private static func link(_ url: URL) -> Launch {
        if url.host() == "subscribe" {
            // Another app wrote this link: what it adds beyond the two parameters is left out.
            let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
            guard let address = items.first { $0.name == "url" }?.value else { return .home }
            let title = items.first { $0.name == "title" }?.value ?? ""
            return subscribe(address, title: title) ?? .home
        }
        let parts = url.pathComponents.filter { $0 != "/" }
        guard url.host() == "open", let first = parts.first else { return .home }
        if first == "entry" || first == "feed" { return numbered(parts) ?? .home }
        guard parts.count == 1 else { return .home }
        return Launch(shortcut: first)
            ?? (["all", "sources"].contains(first) ? Launch(route: "/\(first)", action: "") : .home)
    }

    /// entry/<id>, feed/<id> and feed/<id>/entry/<id>.
    private static func numbered(_ parts: [String]) -> Launch? {
        func id(_ index: Int) -> Int? { Int(parts[index]).flatMap { $0 > 0 ? $0 : nil } }
        switch parts.count {
        case 2: return id(1).map { parts[0] == "entry" ? story($0) : source($0) }
        case 4 where parts[0] == "feed" && parts[2] == "entry":
            guard let source = id(1), let entry = id(3) else { return nil }
            return story(entry, in: source)
        default: return nil
        }
    }

    /// feed://host/path, feed:https://host/path and feeds://host/path.
    private static func feed(_ url: URL) -> Launch? {
        let text = url.absoluteString
        guard let colon = text.firstIndex(of: ":") else { return nil }
        let rest = String(text[text.index(after: colon)...])
        return subscribe(rest.hasPrefix("//") ? "https:" + rest : rest, title: "")
    }

    private static func query(_ name: String, _ value: String) -> String {
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-._~")
        return "\(name)=\(value.addingPercentEncoding(withAllowedCharacters: allowed) ?? "")"
    }
}

/// An item the menu of the app's icon adds to the two fixed ones of Info.plist.
struct MenuItem: Equatable {
    static let maxSources = 2

    var type: String
    var title: String
    var symbol: String

    /// `known` is what the reader published: a source missing from it is gone; nil before the first time.
    static func dynamic(signedIn: Bool, quick: [Source], known: [Source]?) -> [MenuItem] {
        guard signedIn else { return [] }
        let ids = known.map { Set($0.map(\.id)) }
        let sources = quick.filter { ids?.contains($0.id) != false }.prefix(maxSources)
        guard sources.isEmpty else {
            return sources.map { MenuItem(type: "feed/\($0.id)", title: $0.title, symbol: "dot.radiowaves.up.forward") }
        }
        return [
            MenuItem(type: "catch-up", title: "Catch up", symbol: "book"),
            MenuItem(type: "starred", title: "Saved", symbol: "star"),
        ]
    }
}

/// A story continued from another iPhone: what travels, and where the receiving phone goes.
enum Handoff {
    enum Arrival: Equatable {
        case launch(Launch)
        case web(URL)
        case home
    }

    /// Tells two servers apart without saying any address.
    static func digest(_ server: String) -> String {
        String(SHA256.hash(data: Data(server.utf8)).map { String(format: "%02x", $0) }.joined().prefix(16))
    }

    /// A positive whole number; `true`, 1.5 and "3" are not one.
    static func id(_ value: Any?) -> Int? {
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(),
              let id = Int(exactly: number.doubleValue), id > 0 else { return nil }
        return id
    }

    static func info(entry: Int, source: Int?, server: String) -> [String: Any] {
        var info: [String: Any] = ["entry": entry, "server": digest(server)]
        if let source { info["feed"] = source }
        return info
    }

    /// Everything received is checked here: another phone wrote it.
    static func arrival(_ info: [AnyHashable: Any]?, address: URL?, server: String?) -> Arrival {
        if let server, info?["server"] as? String == digest(server), let entry = id(info?["entry"]) {
            let feed = info?["feed"]
            if feed == nil || (feed as? NSNumber) == 0 { return .launch(.story(entry)) }
            if let source = id(feed) { return .launch(.story(entry, in: source)) }
        }
        return address.flatMap { SafeAddress.web($0.absoluteString) }.map(Arrival.web) ?? .home
    }
}
