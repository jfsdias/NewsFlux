import CryptoKit
import ImageIO
import UIKit

/// Story pictures, reduced as they are read so that a widget stays within its memory.
enum Pictures {
    /// Pictures carry no credential, so unlike the server calls they may follow a redirect.
    private static let session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        return URLSession(configuration: configuration)
    }()

    static func load(_ address: String, side: Int, timeout: TimeInterval = 6) async -> UIImage? {
        guard let url = URL(string: address), url.scheme == "https" else { return nil }
        let folder = SharedStore.shared.folder.appendingPathComponent("images", isDirectory: true)
        let name = SHA256.hash(data: Data("\(side) \(address)".utf8)).map { String(format: "%02x", $0) }.joined()
        let file = folder.appendingPathComponent(name + ".jpg")
        if let saved = UIImage(contentsOfFile: file.path) { return saved }
        guard let (data, response) = try? await session.data(for: URLRequest(url: url, timeoutInterval: timeout)),
              (response as? HTTPURLResponse)?.statusCode == 200, data.count <= 8 * 1024 * 1024,
              let image = reduce(data, side: side) else { return nil }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try? image.jpegData(compressionQuality: 0.8)?.write(to: file, options: .atomic)
        clean(folder)
        return image
    }

    static func reduce(_ data: Data, side: Int) -> UIImage? {
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: side,
        ]
        guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
        return UIImage(cgImage: image)
    }

    private static func clean(_ folder: URL, keep: Int = 40) {
        let key = URLResourceKey.contentModificationDateKey
        guard let files = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: [key]),
              files.count > keep else { return }
        let dated = files.map { ($0, (try? $0.resourceValues(forKeys: [key]))?.contentModificationDate ?? .distantPast) }
        for (file, _) in dated.sorted(by: { $0.1 > $1.1 }).dropFirst(keep) {
            try? FileManager.default.removeItem(at: file)
        }
    }
}
