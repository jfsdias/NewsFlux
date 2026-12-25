import Foundation

enum SafeAddress {
    /// An HTTPS address without credentials, query or fragment, and without a final slash.
    static func server(_ text: String) -> String? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count <= 2048, let parts = URLComponents(string: trimmed),
              let host = parts.host, !host.isEmpty, parts.user == nil, parts.password == nil,
              parts.query == nil, parts.fragment == nil, isAllowed(parts) else { return nil }
        var result = trimmed
        while result.hasSuffix("/") { result.removeLast() }
        return result
    }

    static func web(_ text: String) -> URL? {
        guard text.count <= 2100, let parts = URLComponents(string: text), let host = parts.host,
              !host.isEmpty, ["http", "https"].contains(parts.scheme?.lowercased() ?? "") else { return nil }
        return parts.url
    }

    /// What goes to the share sheet: an address, words (the links of several stories) or both. Nil
    /// without either, and for an address that is not one, whatever the words.
    static func shared(url: String, text: String) -> [Any]? {
        guard !url.isEmpty else { return text.isEmpty ? nil : [text] }
        guard let url = web(url) else { return nil }
        return text.isEmpty ? [url] : [text, url]
    }

    static func image(_ text: String) -> String {
        guard let url = web(text), url.scheme?.lowercased() == "https" else { return "" }
        return url.absoluteString
    }

    static func origin(_ address: String) -> String? {
        guard let parts = URLComponents(string: address), let scheme = parts.scheme, let host = parts.host
        else { return nil }
        return "\(scheme.lowercased())://\(host.lowercased())" + (parts.port.map { ":\($0)" } ?? "")
    }

    /// The optional services live under /api/ of the reader's own address.
    static func service(path: String, readerUrl: String) -> URL? {
        guard path.hasPrefix("/api/"), path.count <= 4096, !path.contains("\\"),
              let base = origin(readerUrl), let url = URL(string: base + path),
              origin(url.absoluteString) == base,
              // Only the address may not climb out of /api/; a search may well hold two dots.
              let place = path.prefix(while: { $0 != "?" && $0 != "#" }).removingPercentEncoding,
              !place.contains("..") else { return nil }
        return url
    }

    private static func isAllowed(_ parts: URLComponents) -> Bool {
        if parts.scheme?.lowercased() == "https" { return true }
        #if targetEnvironment(simulator)
        return parts.scheme?.lowercased() == "http" && parts.host == "localhost"
        #else
        return false
        #endif
    }
}
