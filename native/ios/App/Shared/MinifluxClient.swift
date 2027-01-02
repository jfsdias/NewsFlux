import Foundation

enum ServerError: Error, Equatable {
    /// 401 or 403: stop until the reader signs in again.
    case refused
    /// The server will never accept this request, such as a story it no longer has.
    case rejected
    /// The server answered, but could not do it now.
    case unavailable
    case httpStatus(Int)
    case failed
}

/// The few server calls the phone makes by itself.
struct MinifluxClient: Sendable {
    let session: Session
    /// Replaced by the tests.
    var transport: @Sendable (URLRequest, Int) async throws -> (Data, HTTPURLResponse) = {
        try await Network.send($0, limit: $1)
    }

    private static let newestUnread = "status=unread&order=published_at&direction=desc"

    /// The newest unread stories, and the answer as it came.
    func unread(timeout: TimeInterval) async throws -> (total: Int, stories: [Story], body: Data) {
        let query = "\(Self.newestUnread)&limit=100&globally_visible=true"
        let data = try await call("GET", "/v1/entries?\(query)", timeout: timeout)
        let answer = try Self.parse(data)
        return (answer.total, answer.stories, data)
    }

    func unread(source: Int, timeout: TimeInterval) async throws -> (total: Int, stories: [Story]) {
        try Self.parse(try await call("GET", "/v1/feeds/\(source)/entries?\(Self.newestUnread)&limit=20", timeout: timeout))
    }

    /// The last saved stories. Each comes with its full text: a large answer.
    func saved(timeout: TimeInterval) async throws -> [Story] {
        let query = "starred=true&order=changed_at&direction=desc&limit=\(SearchIndex.maxSaved)"
        let data = try await call("GET", "/v1/entries?\(query)", timeout: timeout, limit: 4 * Network.maxBytes)
        return try Self.parse(data).stories
    }

    /// One story in full, as plain text.
    func text(of story: Int, timeout: TimeInterval) async throws -> String {
        struct Entry: Decodable { let content: String? }
        let data = try await call("GET", "/v1/entries/\(story)", timeout: timeout)
        return PlainText.text(try JSONDecoder().decode(Entry.self, from: data).content ?? "")
    }

    /// The source's own picture; empty when it has none.
    func icon(source: Int, timeout: TimeInterval) async throws -> Data {
        struct Icon: Decodable { let data: String }
        do {
            let icon = try JSONDecoder().decode(
                Icon.self, from: try await call("GET", "/v1/feeds/\(source)/icon", timeout: timeout))
            return icon.data.split(separator: ",").last.flatMap { Data(base64Encoded: String($0)) } ?? Data()
        } catch ServerError.rejected { return Data() }
    }

    func send(_ change: StoryChange, timeout: TimeInterval) async throws {
        if let read = change.read {
            try await put(["entry_ids": [change.id], "status": read ? "read" : "unread"], timeout)
        }
        if let starred = change.starred {
            try await put(["entry_ids": [change.id], "starred": starred], timeout)
        }
    }

    static func parse(_ data: Data) throws -> (total: Int, stories: [Story]) {
        let list = try JSONDecoder().decode(EntryList.self, from: data)
        return (list.total, (list.entries ?? []).map(\.story))
    }

    private func put(_ body: [String: Any], _ timeout: TimeInterval) async throws {
        let data = try JSONSerialization.data(withJSONObject: body)
        // A 404 here comes from something in front of the server: Miniflux answers 204 for a story it lacks.
        _ = try await call("PUT", "/v1/entries", body: data, timeout: timeout, rejects: [400, 422])
    }

    private func call(
        _ method: String, _ path: String, body: Data? = nil, timeout: TimeInterval, limit: Int = Network.maxBytes,
        rejects: Set<Int> = [400, 404, 422]
    ) async throws -> Data {
        guard let url = URL(string: session.server + path) else { throw ServerError.failed }
        var request = URLRequest(url: url, timeoutInterval: timeout)
        request.httpMethod = method
        request.httpBody = body
        request.setValue(session.token, forHTTPHeaderField: "X-Auth-Token")
        if body != nil { request.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        let (data, response) = try await transport(request, limit)
        switch response.statusCode {
        case 200..<300: return data
        case 401, 403: throw ServerError.refused
        case let status where rejects.contains(status): throw ServerError.rejected
        default: throw ServerError.httpStatus(response.statusCode)
        }
    }

    private struct EntryList: Decodable {
        let total: Int
        let entries: [Entry]?
    }

    private struct Entry: Decodable {
        struct Feed: Decodable { let title: String? }
        struct Enclosure: Decodable {
            let url: String?
            let mime_type: String?
        }

        let id: Int
        let title: String?
        let url: String?
        let published_at: String?
        let content: String?
        let starred: Bool?
        let status: String?
        let feed_id: Int?
        let feed: Feed?
        let enclosures: [Enclosure]?

        var story: Story {
            let html = content ?? ""
            let attached = (enclosures ?? []).lazy
                .filter { $0.mime_type?.hasPrefix("image/") == true }
                .map { SafeAddress.image($0.url ?? "") }.first { !$0.isEmpty }
            let name = PlainText.text(title ?? "")
            return Story(
                id: id, title: name.isEmpty ? "Untitled story" : name, source: PlainText.decode(feed?.title ?? ""),
                feedId: feed_id ?? 0, publishedAt: published_at ?? "", url: url ?? "",
                excerpt: PlainText.excerpt(html), image: attached ?? PlainText.firstImage(html),
                starred: starred ?? false, read: status == "read")
        }
    }
}

/// HTTPS without cookies, cache or redirects.
enum Network {
    static let maxBytes = 12 * 1024 * 1024

    private final class NoRedirects: NSObject, URLSessionTaskDelegate, Sendable {
        func urlSession(
            _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
            newRequest request: URLRequest
        ) async -> URLRequest? { nil }
    }

    private static let session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        configuration.waitsForConnectivity = false
        return URLSession(configuration: configuration, delegate: NoRedirects(), delegateQueue: nil)
    }()

    static func send(_ request: URLRequest, limit: Int = maxBytes) async throws -> (Data, HTTPURLResponse) {
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, data.count <= limit else { throw ServerError.failed }
        return (data, http)
    }
}
