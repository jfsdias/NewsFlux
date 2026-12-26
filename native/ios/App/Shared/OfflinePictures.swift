import CryptoKit
import Foundation

/// Story pictures for reading without internet, just as the site sends them. The page may only read
/// the pictures of sites that allow it; the phone may read any. HTTPS only and never a credential.
///
/// `folder` has one file per picture: its type, a line break and its bytes. An empty file says that
/// the reader already has it, so that the refresh does not download it again.
struct OfflinePictures: Sendable {
    struct Picture: Equatable, Sendable {
        var type: String
        var data: Data
    }

    static let maxBytes = 3 * 1024 * 1024
    private static let lineBreak = UInt8(ascii: "\n")

    /// Pictures carry no credential, so unlike the server calls they may follow a redirect, though
    /// never to a plain address, not even at home.
    private final class SecureRedirects: NSObject, URLSessionTaskDelegate, Sendable {
        func urlSession(
            _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
            newRequest request: URLRequest
        ) async -> URLRequest? { request.url?.scheme?.lowercased() == "https" ? request : nil }
    }

    private static let session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.urlCache = nil
        configuration.timeoutIntervalForResource = 30
        return URLSession(configuration: configuration)
    }()

    let folder: URL

    /// From the site; nil whenever it is missing, late, too big or not a picture. With `free` only
    /// over a connection that does not cost by the megabyte.
    static func load(_ address: String, free: Bool = false, session: URLSession = session) async -> Picture? {
        guard let url = URL(string: address), url.scheme?.lowercased() == "https" else { return nil }
        var request = URLRequest(url: url, timeoutInterval: 10)
        request.allowsExpensiveNetworkAccess = !free
        request.allowsConstrainedNetworkAccess = !free
        guard let (bytes, response) = try? await session.bytes(for: request, delegate: SecureRedirects()) else { return nil }
        guard let http = response as? HTTPURLResponse, http.statusCode == 200,
              let type = http.mimeType?.lowercased(), type.hasPrefix("image/"),
              http.expectedContentLength <= Int64(maxBytes)
        else {
            bytes.task.cancel()
            return nil
        }
        var body: [UInt8] = []
        body.reserveCapacity(max(0, Int(http.expectedContentLength)))
        do {
            for try await byte in bytes {
                body.append(byte)
                if Task.isCancelled || body.count > maxBytes {
                    bytes.task.cancel()
                    return nil
                }
            }
        } catch { return nil }
        return body.isEmpty ? nil : Picture(type: type, data: Data(body))
    }

    /// The one the refresh kept, if the reader does not have it yet.
    func kept(_ address: String) -> Picture? {
        guard let data = try? Data(contentsOf: file(address)), let end = data.firstIndex(of: Self.lineBreak)
        else { return nil }
        return Picture(type: String(decoding: data[..<end], as: UTF8.self), data: Data(data[(end + 1)...]))
    }

    /// The reader has it now.
    func handedOver(_ address: String) { write(address, Data()) }

    /// Keeps the pictures of the newest stories, in this order, and lets go of all others. Once past
    /// `maxTotal` or cancelled it asks for no more: the next refresh goes on from there. Once they are
    /// not `allowed` any more, not even those on their way stay.
    @discardableResult
    func keep(
        _ addresses: [String], maxTotal: Int = 40 * 1024 * 1024, atOnce: Int = 4, prune: Bool = true,
        allowed: @Sendable () -> Bool,
        load: @escaping @Sendable (String) async -> Picture? = { await Self.load($0, free: true) }
    ) async -> Bool {
        guard !Task.isCancelled, allowed() else { return false }
        var seen = Set<String>()
        let wanted = addresses.filter { !$0.isEmpty }.map(Self.spelled).filter { seen.insert($0).inserted }
        let names = Set(wanted.map { file($0).lastPathComponent })
        var total = 0
        for file in files() {
            guard !Task.isCancelled else { return false }
            if !prune || names.contains(file.lastPathComponent) {
                total += (try? file.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0
            } else {
                try? FileManager.default.removeItem(at: file)
            }
        }
        var missing = wanted.filter { !FileManager.default.fileExists(atPath: file($0).path) }[...]
        var complete = true
        await withTaskGroup(of: (String, Picture?).self) { group in
            func askForNext() {
                guard total < maxTotal, !Task.isCancelled, allowed(), let address = missing.popFirst() else { return }
                group.addTask { (address, await load(address)) }
            }
            for _ in 0..<atOnce { askForNext() }
            for await (address, picture) in group {
                guard !Task.isCancelled, allowed() else {
                    group.cancelAll()
                    return
                }
                if let picture {
                    let data = Data(picture.type.utf8) + [Self.lineBreak] + picture.data
                    if !write(address, data) { complete = false }
                    total += picture.data.count
                    // Signing out first forbids them, then deletes them: this one may have come in between.
                    if !allowed() { try? FileManager.default.removeItem(at: file(address)) }
                } else { complete = false }
                askForNext()
            }
        }
        return complete && missing.isEmpty && !Task.isCancelled && allowed()
    }

    /// One spelling for the site's and the page's: the host in small letters, and percent-encoded where
    /// `URL` wants it, which is in more places than the page does it.
    private static func spelled(_ address: String) -> String {
        let plain = URL(string: address)?.absoluteString ?? address
        guard let host = plain.range(of: "://"), let path = plain[host.upperBound...].firstIndex(of: "/") else { return plain }
        return plain[..<path].lowercased() + plain[path...]
    }

    func clear() { try? FileManager.default.removeItem(at: folder) }

    private func files() -> [URL] {
        (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.fileSizeKey])) ?? []
    }

    @discardableResult
    private func write(_ address: String, _ data: Data) -> Bool {
        if !FileManager.default.fileExists(atPath: folder.path) {
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            var target = folder
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? target.setResourceValues(values)
        }
        return (try? data.write(to: file(address), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])) != nil
    }

    private func file(_ address: String) -> URL {
        folder.appendingPathComponent(SHA256.hash(data: Data(Self.spelled(address).utf8)).map { String(format: "%02x", $0) }.joined())
    }
}
