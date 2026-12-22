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

    static func subscribe(_ address: String) -> Launch? {
        guard let url = SafeAddress.web(address.trimmingCharacters(in: .whitespacesAndNewlines)) else { return nil }
        return Launch(route: "/subscribe?" + query("url", url.absoluteString), action: "")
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
        default: return nil
        }
    }

    var link: URL {
        let path = switch (route, action) {
        case (_, "listen"): "listen"
        case (_, "search"): "search"
        case ("/", _), ("", _): "home"
        default: String(route.dropFirst())
        }
        return URL(string: "newsflux://open/\(path)") ?? URL(string: "newsflux://open/home")!
    }

    private static func link(_ url: URL) -> Launch {
        if url.host() == "subscribe" {
            let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems
            return items?.first { $0.name == "url" }?.value.flatMap(subscribe) ?? .home
        }
        let parts = url.pathComponents.filter { $0 != "/" }
        guard url.host() == "open", let first = parts.first else { return .home }
        if parts.count == 2, first == "entry", let id = Int(parts[1]), id > 0 { return story(id) }
        guard parts.count == 1 else { return .home }
        return Launch(shortcut: first)
            ?? (["all", "sources"].contains(first) ? Launch(route: "/\(first)", action: "") : .home)
    }

    /// feed://host/path, feed:https://host/path and feeds://host/path.
    private static func feed(_ url: URL) -> Launch? {
        let text = url.absoluteString
        guard let colon = text.firstIndex(of: ":") else { return nil }
        let rest = String(text[text.index(after: colon)...])
        return subscribe(rest.hasPrefix("//") ? "https:" + rest : rest)
    }

    private static func query(_ name: String, _ value: String) -> String {
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-._~")
        return "\(name)=\(value.addingPercentEncoding(withAllowedCharacters: allowed) ?? "")"
    }
}
