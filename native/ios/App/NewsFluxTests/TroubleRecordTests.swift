import Foundation
import XCTest

final class TroubleRecordTests: XCTestCase {
    func testKeepsTheNewest80AcrossInstances() throws {
        try withFolder { folder in
            let record = TroubleRecord(in: folder)
            for sent in 0...80 { record.note(.refresh, "OK", sent: sent) }
            let notes = TroubleRecord(in: folder).read()
            XCTAssertEqual(notes.count, 80)
            XCTAssertEqual(notes.first?.sent, 1)
            XCTAssertEqual(notes.last?.sent, 80)
        }
    }

    func testExceptionKeepsOnlyItsClass() throws {
        struct WidgetError: Error { let details: String }
        try withFolder { folder in
            let record = TroubleRecord(in: folder)
            record.failure(.widget, WidgetError(details: "private text at https://example.invalid"))
            XCTAssertEqual(record.read().first?.code, "WidgetError")
            let text = try String(contentsOf: folder.appendingPathComponent("TroubleRecord/notes.json"), encoding: .utf8)
            XCTAssertFalse(text.contains("private"))
            XCTAssertFalse(text.contains("https"))
        }
    }

    func testLogoutErasesButRefusalKeepsTheRecord() throws {
        try withFolder { folder in
            let record = TroubleRecord(in: folder)
            record.note(.refresh, "REFUSED")
            record.sessionEnded(logout: false)
            XCTAssertEqual(TroubleRecord(in: folder).read().count, 1)
            record.sessionEnded(logout: true)
            XCTAssertTrue(TroubleRecord(in: folder).read().isEmpty)
        }
    }

    func testBridgeCountsTheSameMethodForOneMinute() throws {
        try withFolder { folder in
            let record = TroubleRecord(in: folder)
            record.bridge("getSnapshot", "UNAVAILABLE", time: 10_000)
            record.bridge("getSnapshot", "UNAVAILABLE", time: 69_999)
            record.bridge("getSnapshot", "UNAVAILABLE", time: 70_000)
            let notes = record.read()
            XCTAssertEqual(notes.count, 2)
            XCTAssertEqual(notes.first?.count, 2)
            XCTAssertNil(notes.last?.count)
        }
    }

    private func withFolder(_ test: (URL) throws -> Void) throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        try test(folder)
    }
}
