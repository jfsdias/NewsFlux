import Foundation

/// One small file shared by the app and widgets. Its dedicated directory stays out of backups.
struct TroubleRecord: Sendable {
    struct Note: Codable, Sendable {
        let time: Int64
        let area: String
        let code: String
        var count: Int?
        var sent: Int?
        var kept: Int?
    }

    enum Area: String { case refresh, queue, widget, notification, worker }

    private static let io = DispatchQueue(label: "trouble-record", qos: .utility)
    private static let bridgeCodes: Set<String> = [
        "BACKGROUND", "BUSY", "CANCELLED", "INVALID_ARGUMENT", "LANGUAGE", "LIMIT",
        "SAME_LANGUAGE", "UNAVAILABLE", "UNIMPLEMENTED", "UNSUPPORTED_LANGUAGE",
    ]

    private let folder: URL
    private var file: URL { folder.appendingPathComponent("notes.json") }

    init(in folder: URL) {
        self.folder = folder.appendingPathComponent("TroubleRecord", isDirectory: true)
    }

    static func note(_ area: Area, _ code: String, sent: Int? = nil, kept: Int? = nil) {
        onDisk { $0.note(area, code, sent: sent, kept: kept) }
    }

    static func failure(_ area: Area, _ error: Error) {
        onDisk { $0.failure(area, error) }
    }

    static func onDisk(_ operation: @escaping @Sendable (TroubleRecord) -> Void) {
        io.async { operation(TroubleRecord(in: SharedStore.shared.folder)) }
    }

    func read() -> [Note] {
        guard let data = try? Data(contentsOf: file) else { return [] }
        return (try? JSONDecoder().decode([Note].self, from: data)) ?? []
    }

    func note(_ area: Area, _ code: String, sent: Int? = nil, kept: Int? = nil) {
        append(area.rawValue, code, sent: sent, kept: kept)
    }

    func failure(_ area: Area, _ error: Error) {
        note(area, String(describing: type(of: error)))
    }

    func bridge(_ method: String, _ code: String, time: Int64? = nil) {
        let status = code.range(of: "^[45][0-9]{2}$", options: .regularExpression) != nil
        append("bridge." + method, Self.bridgeCodes.contains(code) || status ? code : "FAILED",
               repeated: true, time: time)
    }

    private func append(
        _ area: String, _ code: String, sent: Int? = nil, kept: Int? = nil,
        repeated: Bool = false, time: Int64? = nil
    ) {
        let time = time ?? Int64(Date().timeIntervalSince1970 * 1_000)
        exclusively {
            var notes = read()
            if repeated, let index = notes.lastIndex(where: { $0.area == area }),
               (0..<60_000).contains(time - notes[index].time) {
                notes[index].count = (notes[index].count ?? 1) + 1
            } else {
                notes.append(Note(time: time, area: area, code: code, sent: sent, kept: kept))
                if notes.count > 80 { notes.removeFirst(notes.count - 80) }
            }
            if let data = try? JSONEncoder().encode(notes) {
                try? data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            }
        }
    }

    func erase() { exclusively { try? FileManager.default.removeItem(at: file) } }

    func sessionEnded(logout: Bool) {
        if logout { erase() }
    }

    // The app and widget are separate processes, so the serial queue alone cannot protect a write.
    private func exclusively(_ operation: () -> Void) {
        var folder = folder
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            var resource = URLResourceValues()
            resource.isExcludedFromBackup = true
            try folder.setResourceValues(resource)
        } catch { return }
        let lock = open(folder.appendingPathComponent("lock").path, O_CREAT | O_RDWR, 0o600)
        guard lock >= 0 else { return }
        defer { close(lock) }
        guard flock(lock, LOCK_EX) == 0 else { return }
        defer { flock(lock, LOCK_UN) }
        operation()
    }
}
