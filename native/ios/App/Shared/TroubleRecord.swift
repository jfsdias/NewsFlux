import Foundation

/// One small file shared by the app and widgets. Its dedicated directory stays out of backups.
struct TroubleRecord: Sendable {
    struct Note: Codable, Sendable {
        let time: Int64
        let area: String
        let code: String
        var how: String?
        var count: Int?
        var sent: Int?
        var kept: Int?
        fileprivate var marker: UUID?
    }

    enum Area: String, Sendable { case refresh, queue, widget, notification, worker }

    struct Run: Sendable {
        let area: Area
        let how: String
        let folder: URL?
        fileprivate let marker = UUID()

        init(area: Area, how: String, folder: URL? = nil) {
            self.area = area
            self.how = how
            self.folder = folder
        }
    }

    private static let io = DispatchQueue(label: "trouble-record", qos: .utility)
    private static let bridgeCodes: Set<String> = [
        "BACKGROUND", "BUSY", "CANCELLED", "INVALID_ARGUMENT", "LANGUAGE", "LIMIT",
        "SAME_LANGUAGE", "UNAVAILABLE", "UNSUPPORTED_LANGUAGE",
    ]

    private let folder: URL
    private var file: URL { folder.appendingPathComponent("notes.json") }

    init(in folder: URL) {
        self.folder = folder.appendingPathComponent("TroubleRecord", isDirectory: true)
    }

    static func note(_ area: Area, _ code: String, in folder: URL? = nil) {
        onDisk(in: folder) { $0.note(area, code) }
    }

    static func failure(_ area: Area, _ error: Error) {
        onDisk { $0.failure(area, error) }
    }

    static func onDisk(in folder: URL? = nil, _ operation: @escaping @Sendable (TroubleRecord) -> Void) {
        io.async { operation(TroubleRecord(in: folder ?? SharedStore.shared.folder)) }
    }

    static func begin(_ area: Area, how: String, in folder: URL) -> Run {
        let run = Run(area: area, how: how, folder: folder)
        onDisk(in: folder) { $0.start(run) }
        return run
    }

    /// Written before it returns: the system may suspend the app, or the widget, as soon as the run is over.
    static func finish(_ run: Run, _ code: String, sent: Int, kept: Int) {
        io.sync { TroubleRecord(in: run.folder ?? SharedStore.shared.folder).finish(run, code, sent: sent, kept: kept) }
    }

    private func load() -> [Note] {
        guard let data = try? Data(contentsOf: file) else { return [] }
        return (try? JSONDecoder().decode([Note].self, from: data)) ?? []
    }

    func read() -> [Note] {
        load().map { stored in
            var note = stored
            note.marker = nil
            return note
        }
    }

    func start(_ run: Run) { append(run.area.rawValue, "STARTED", how: run.how, marker: run.marker) }

    func finish(_ run: Run, _ code: String, sent: Int, kept: Int) {
        append(run.area.rawValue, code, sent: sent, kept: kept, how: run.how, replacing: run.marker)
    }

    func note(_ area: Area, _ code: String, sent: Int? = nil, kept: Int? = nil) {
        append(area.rawValue, code, sent: sent, kept: kept)
    }

    static func cause(_ error: Error) -> String {
        if let server = error as? ServerError {
            switch server {
            case .refused: return "REFUSED"
            case .rejected: return "REJECTED"
            case .failed: return "FAILED"
            case .httpStatus(let status): return String(status)
            }
        }
        if let url = error as? URLError { return "URL" + String(url.errorCode) }
        return String(describing: type(of: error))
    }

    func failure(_ area: Area, _ error: Error) { note(area, Self.cause(error)) }

    func bridge(_ method: String, _ code: String, time: Int64? = nil) {
        let status = code.range(of: "^[45][0-9]{2}$", options: .regularExpression) != nil
        append("bridge." + method, Self.bridgeCodes.contains(code) || status ? code : "FAILED", time: time)
    }

    private func append(
        _ area: String, _ code: String, sent: Int? = nil, kept: Int? = nil, how: String? = nil,
        marker: UUID? = nil, replacing: UUID? = nil, time: Int64? = nil
    ) {
        let time = time ?? Int64(Date().timeIntervalSince1970 * 1_000)
        exclusively {
            var notes = load()
            if let replacing {
                // A job that outlived Erase or Logout cannot put its note back.
                guard let index = notes.firstIndex(where: { $0.marker == replacing }) else { return }
                notes.remove(at: index)
            }
            var next = Note(time: time, area: area, code: code, how: how, sent: sent, kept: kept, marker: marker)
            // The last of its kind: a run and each change it sends are both of `queue`, and take turns.
            let last = notes.lastIndex { $0.area == area && $0.how == how && $0.code != "STARTED" }
            if code != "STARTED", let index = last, notes[index].code == code, notes[index].kept == kept {
                let previous = notes.remove(at: index)
                next.count = (previous.count ?? 1) + 1
                next.sent = sent.map { $0 + (previous.sent ?? 0) } ?? previous.sent
            }
            notes.append(next)
            if notes.count > 80 { notes.removeFirst(notes.count - 80) }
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
