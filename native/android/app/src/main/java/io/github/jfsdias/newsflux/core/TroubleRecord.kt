package io.github.jfsdias.newsflux.core

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption.ATOMIC_MOVE
import java.nio.file.StandardCopyOption.REPLACE_EXISTING
import java.util.concurrent.Executors

/** One small device-only file. Storage work never runs on the caller's thread. */
internal class TroubleRecord(private val file: File) {
    enum class Area { refresh, queue, widget, notification, worker }

    fun read(): JSONArray = runCatching { JSONArray(file.readText()) }.getOrElse { JSONArray() }

    fun note(area: Area, code: String, sent: Int? = null, kept: Int? = null) =
        append(area.name, code, sent = sent, kept = kept)

    fun failure(area: Area, error: Throwable) =
        note(area, error.javaClass.simpleName.ifEmpty { "FAILED" })

    fun bridge(method: String, code: String, time: Long = System.currentTimeMillis()) =
        append("bridge.$method", code.takeIf { it in bridgeCodes || it.matches(httpStatus) } ?: "FAILED",
            repeated = true, time = time)

    private fun append(
        area: String, code: String, sent: Int? = null, kept: Int? = null,
        repeated: Boolean = false, time: Long = System.currentTimeMillis(),
    ) {
        runCatching {
            val notes = read()
            if (repeated) {
                for (i in notes.length() - 1 downTo 0) {
                    val note = notes.getJSONObject(i)
                    if (note.getString("area") != area) continue
                    if (time - note.getLong("time") in 0L until 60_000L) {
                        note.put("count", note.optInt("count", 1) + 1)
                        write(notes)
                        return
                    }
                    break
                }
            }
            val note = JSONObject().put("time", time).put("area", area).put("code", code)
            sent?.let { note.put("sent", it) }
            kept?.let { note.put("kept", it) }
            notes.put(note)
            while (notes.length() > 80) notes.remove(0)
            write(notes)
        }
    }

    fun erase() {
        runCatching { Files.deleteIfExists(file.toPath()) }
    }

    fun sessionEnded(logout: Boolean) {
        if (logout) erase()
    }

    private fun write(notes: JSONArray) {
        val temporary = File(file.parentFile, "trouble-record.tmp")
        try {
            temporary.writeText(notes.toString())
            Files.move(temporary.toPath(), file.toPath(), ATOMIC_MOVE, REPLACE_EXISTING)
        } finally {
            temporary.delete()
        }
    }

    companion object {
        private val io = Executors.newSingleThreadExecutor()
        private val httpStatus = Regex("[45][0-9]{2}")
        private val bridgeCodes = setOf(
            "BACKGROUND", "BUSY", "CANCELLED", "INVALID_ARGUMENT", "LANGUAGE", "LIMIT",
            "SAME_LANGUAGE", "UNAVAILABLE", "UNIMPLEMENTED", "UNSUPPORTED_LANGUAGE",
        )

        fun note(context: Context, area: Area, code: String, sent: Int? = null, kept: Int? = null) =
            onDisk(context) { it.note(area, code, sent, kept) }

        fun failure(context: Context, area: Area, error: Throwable) =
            onDisk(context) { it.failure(area, error) }

        fun onDisk(context: Context, operation: (TroubleRecord) -> Unit) {
            runCatching {
                val app = context.applicationContext
                io.execute {
                    runCatching { operation(TroubleRecord(File(app.noBackupFilesDir, "trouble-record.json"))) }
                }
            }
        }
    }
}
