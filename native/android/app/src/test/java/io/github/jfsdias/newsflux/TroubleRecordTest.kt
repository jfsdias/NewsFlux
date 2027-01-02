package io.github.jfsdias.newsflux

import io.github.jfsdias.newsflux.core.TroubleRecord
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class TroubleRecordTest {
    @get:Rule
    val temporary = TemporaryFolder()

    private fun file() = File(temporary.root, "notes.json")

    @Test fun keepsTheNewest80AcrossInstances() {
        val record = TroubleRecord(file())
        repeat(81) { record.note(TroubleRecord.Area.refresh, "OK", sent = it, kept = it) }
        val notes = TroubleRecord(file()).read()
        assertEquals(80, notes.length())
        assertEquals(1, notes.getJSONObject(0).getInt("sent"))
        assertEquals(80, notes.getJSONObject(79).getInt("sent"))
    }

    @Test fun exceptionKeepsOnlyItsClass() {
        val record = TroubleRecord(file())
        record.failure(TroubleRecord.Area.widget, IllegalStateException("private text at https://example.invalid"))
        assertEquals("IllegalStateException", record.read().getJSONObject(0).getString("code"))
        assertFalse(file().readText().contains("private"))
        assertFalse(file().readText().contains("https"))
    }

    @Test fun logoutErasesButRefusalKeepsTheRecord() {
        val record = TroubleRecord(file())
        record.note(TroubleRecord.Area.refresh, "REFUSED")
        record.sessionEnded(logout = false)
        assertEquals(1, TroubleRecord(file()).read().length())
        val run = TroubleRecord.Run(TroubleRecord.Area.refresh, "PERIODIC")
        record.start(run)
        record.sessionEnded(logout = true)
        record.finish(run, "OK", sent = 1, kept = 0)
        assertEquals(0, TroubleRecord(file()).read().length())
    }

    @Test fun bridgeCountsAcrossMinutesAndMovesToTheEnd() {
        val record = TroubleRecord(file())
        record.bridge("getSnapshot", "UNAVAILABLE", time = 10_000)
        record.note(TroubleRecord.Area.widget, "REFUSED")
        record.bridge("getSnapshot", "UNAVAILABLE", time = 70_000)
        val notes = record.read()
        assertEquals(2, notes.length())
        assertEquals("widget", notes.getJSONObject(0).getString("area"))
        assertEquals(2, notes.getJSONObject(1).getInt("count"))
        assertEquals(70_000L, notes.getJSONObject(1).getLong("time"))
    }

    @Test fun identicalFailuresMergeOnlyUntilTheNextOutcomeForThatArea() {
        val record = TroubleRecord(file())
        repeat(5) { record.note(TroubleRecord.Area.queue, "503") }
        record.note(TroubleRecord.Area.queue, "503", kept = 5)
        val notes = record.read()
        assertEquals(2, notes.length())
        assertEquals(5, notes.getJSONObject(0).getInt("count"))
        assertEquals(5, notes.getJSONObject(1).getInt("kept"))
    }

    @Test fun aChangeTheServerRefusesInEveryRunTakesTwoLinesNotTwoPerRun() {
        val record = TroubleRecord(file())
        repeat(3) {
            val run = TroubleRecord.Run(TroubleRecord.Area.queue, "CHANGE_WORK")
            record.start(run)
            record.note(TroubleRecord.Area.queue, "503")
            record.finish(run, "503", sent = 0, kept = 1)
        }
        val notes = record.read()
        assertEquals(2, notes.length())
        assertEquals(listOf(3, 3), (0..1).map { notes.getJSONObject(it).getInt("count") })
    }

    @Test fun aHundredGoodRunsBecomeOneNoteWithTheirTotals() {
        val record = TroubleRecord(file())
        repeat(100) {
            val run = TroubleRecord.Run(TroubleRecord.Area.refresh, "PERIODIC")
            record.start(run)
            record.finish(run, "OK", sent = 1, kept = 0)
        }
        val notes = record.read()
        assertEquals(1, notes.length())
        val note = notes.getJSONObject(0)
        assertEquals(100, note.getInt("count"))
        assertEquals(100, note.getInt("sent"))
        assertEquals("PERIODIC", note.getString("how"))
    }

    @Test fun aFailedRunSeparatesGoodRunsAndAnUnfinishedRunSurvivesRestart() {
        val record = TroubleRecord(file())
        for (code in listOf("OK", "503", "OK")) {
            val run = TroubleRecord.Run(TroubleRecord.Area.refresh, "PERIODIC")
            record.start(run)
            record.finish(run, code, sent = 0, kept = 0)
        }
        repeat(2) { record.start(TroubleRecord.Run(TroubleRecord.Area.refresh, "IMMEDIATE")) }
        val notes = TroubleRecord(file()).read()
        assertEquals(listOf("OK", "503", "OK", "STARTED", "STARTED"),
            (0 until notes.length()).map { notes.getJSONObject(it).getString("code") })
        assertEquals("IMMEDIATE", notes.getJSONObject(4).getString("how"))
        assertFalse(notes.getJSONObject(4).has("marker"))
    }

    @Test fun finishingAnEarlierRunSkipsUnfinishedNotesWhenGrouping() {
        val record = TroubleRecord(file())
        val first = TroubleRecord.Run(TroubleRecord.Area.refresh, "PERIODIC")
        val second = TroubleRecord.Run(TroubleRecord.Area.refresh, "PERIODIC")
        val unfinished = TroubleRecord.Run(TroubleRecord.Area.refresh, "PERIODIC")
        record.start(first)
        record.finish(first, "OK", sent = 1, kept = 0)
        record.start(unfinished)
        record.start(second)
        record.finish(second, "OK", sent = 2, kept = 0)
        val notes = record.read()
        assertEquals(2, notes.length())
        assertEquals("STARTED", notes.getJSONObject(0).getString("code"))
        assertEquals(3, notes.getJSONObject(1).getInt("sent"))
        assertEquals(2, notes.getJSONObject(1).getInt("count"))
    }
}
