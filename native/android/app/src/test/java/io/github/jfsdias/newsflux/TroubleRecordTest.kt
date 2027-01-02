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
        repeat(81) { record.note(TroubleRecord.Area.refresh, "OK", sent = it) }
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
        record.sessionEnded(logout = true)
        assertEquals(0, TroubleRecord(file()).read().length())
    }

    @Test fun bridgeCountsTheSameMethodForOneMinute() {
        val record = TroubleRecord(file())
        record.bridge("getSnapshot", "UNAVAILABLE", time = 10_000)
        record.bridge("getSnapshot", "UNAVAILABLE", time = 69_999)
        record.bridge("getSnapshot", "UNAVAILABLE", time = 70_000)
        val notes = record.read()
        assertEquals(2, notes.length())
        assertEquals(2, notes.getJSONObject(0).getInt("count"))
        assertEquals(1, notes.getJSONObject(1).optInt("count", 1))
    }
}
