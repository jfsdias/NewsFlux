import Foundation
import XCTest

final class TroubleRecordTests: XCTestCase {
    func testKeepsTheNewest80AcrossInstances() throws {
        try withFolder { folder in
            let record = TroubleRecord(in: folder)
            for sent in 0...80 { record.note(.refresh, "OK", sent: sent, kept: sent) }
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
            let run = TroubleRecord.Run(area: .refresh, how: "PERIODIC")
            record.start(run)
            record.sessionEnded(logout: true)
            record.finish(run, "OK", sent: 1, kept: 0)
            XCTAssertTrue(TroubleRecord(in: folder).read().isEmpty)
        }
    }

    func testBridgeCountsAcrossMinutesAndMovesToTheEnd() throws {
        try withFolder { folder in
            let record = TroubleRecord(in: folder)
            record.bridge("getSnapshot", "UNAVAILABLE", time: 10_000)
            record.note(.widget, "REFUSED")
            record.bridge("getSnapshot", "UNAVAILABLE", time: 70_000)
            let notes = record.read()
            XCTAssertEqual(notes.count, 2)
            XCTAssertEqual(notes.first?.area, "widget")
            XCTAssertEqual(notes.last?.count, 2)
            XCTAssertEqual(notes.last?.time, 70_000)
        }
    }

    func testFiveNetworkFailuresCollapseAndKeepTheirCode() throws {
        try withFolder { folder in
            let record = TroubleRecord(in: folder)
            for _ in 0..<5 { record.failure(.queue, URLError(.timedOut)) }
            record.failure(.queue, ServerError.httpStatus(503))
            let notes = record.read()
            XCTAssertEqual(notes.map(\.code), ["URL-1001", "503"])
            XCTAssertEqual(notes.first?.count, 5)
        }
    }

    func testAChangeTheServerRefusesInEveryRunTakesTwoLinesNotTwoPerRun() throws {
        try withFolder { folder in
            let record = TroubleRecord(in: folder)
            for _ in 0..<3 {
                let run = TroubleRecord.Run(area: .queue, how: "CHANGE_WORK")
                record.start(run)
                record.note(.queue, "503")
                record.finish(run, "503", sent: 0, kept: 1)
            }
            XCTAssertEqual(record.read().map(\.count), [3, 3])
        }
    }

    func testShowsServerCasesAndURLNumbers() {
        let causes: [Error] = [
            ServerError.refused, ServerError.rejected, ServerError.failed,
            ServerError.httpStatus(503), URLError(.notConnectedToInternet), URLError(.timedOut),
        ]
        XCTAssertEqual(causes.map(TroubleRecord.cause),
                       ["REFUSED", "REJECTED", "FAILED", "503", "URL-1009", "URL-1001"])
    }

    func testAHundredGoodRunsBecomeOneNoteWithTheirTotals() throws {
        try withFolder { folder in
            let record = TroubleRecord(in: folder)
            for _ in 0..<100 {
                let run = TroubleRecord.Run(area: .refresh, how: "PERIODIC")
                record.start(run)
                record.finish(run, "OK", sent: 1, kept: 0)
            }
            let notes = record.read()
            XCTAssertEqual(notes.count, 1)
            XCTAssertEqual(notes.first?.count, 100)
            XCTAssertEqual(notes.first?.sent, 100)
            XCTAssertEqual(notes.first?.how, "PERIODIC")
        }
    }

    func testAFailedRunSeparatesGoodRunsAndAnUnfinishedRunSurvivesRestart() throws {
        try withFolder { folder in
            let record = TroubleRecord(in: folder)
            for code in ["OK", "503", "OK"] {
                let run = TroubleRecord.Run(area: .refresh, how: "PERIODIC")
                record.start(run)
                record.finish(run, code, sent: 0, kept: 0)
            }
            for _ in 0..<2 { record.start(TroubleRecord.Run(area: .refresh, how: "IMMEDIATE")) }
            let notes = TroubleRecord(in: folder).read()
            XCTAssertEqual(notes.map(\.code), ["OK", "503", "OK", "STARTED", "STARTED"])
            XCTAssertEqual(notes.last?.how, "IMMEDIATE")
            XCTAssertFalse(String(decoding: try JSONEncoder().encode(notes), as: UTF8.self).contains("marker"))
        }
    }

    func testFinishingAnEarlierRunSkipsUnfinishedNotesWhenGrouping() throws {
        try withFolder { folder in
            let record = TroubleRecord(in: folder)
            let first = TroubleRecord.Run(area: .refresh, how: "PERIODIC")
            let second = TroubleRecord.Run(area: .refresh, how: "PERIODIC")
            let unfinished = TroubleRecord.Run(area: .refresh, how: "PERIODIC")
            record.start(first)
            record.finish(first, "OK", sent: 1, kept: 0)
            record.start(unfinished)
            record.start(second)
            record.finish(second, "OK", sent: 2, kept: 0)
            let notes = record.read()
            XCTAssertEqual(notes.map(\.code), ["STARTED", "OK"])
            XCTAssertEqual(notes.last?.sent, 3)
            XCTAssertEqual(notes.last?.count, 2)
        }
    }

    private func withFolder(_ test: (URL) throws -> Void) throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        try test(folder)
    }
}
