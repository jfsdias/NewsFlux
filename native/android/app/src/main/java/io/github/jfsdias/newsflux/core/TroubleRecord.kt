package io.github.jfsdias.newsflux.core

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption.ATOMIC_MOVE
import java.nio.file.StandardCopyOption.REPLACE_EXISTING
import java.util.UUID
import java.util.concurrent.Executors

/** One small device-only file. Storage work never runs on the caller's thread. */
internal class TroubleRecord(private val file: File) {
    enum class Area { refresh, queue, widget, notification, worker }

    class Run(val area: Area, val how: String) {
        val marker = UUID.randomUUID().toString()
    }

    private fun load(): JSONArray = runCatching { JSONArray(file.readText()) }.getOrElse { JSONArray() }

    fun read(): JSONArray = load().also { notes ->
        for (i in 0 until notes.length()) notes.optJSONObject(i)?.remove("marker")
    }

    fun start(run: Run) = append(run.area.name, "STARTED", how = run.how, marker = run.marker)

    fun finish(run: Run, code: String, sent: Int, kept: Int) =
        append(run.area.name, code, how = run.how, sent = sent, kept = kept, replacing = run.marker)

    fun note(area: Area, code: String, sent: Int? = null, kept: Int? = null) =
        append(area.name, code, sent = sent, kept = kept)

    fun failure(area: Area, error: Throwable) = note(area, cause(error))

    fun bridge(method: String, code: String, time: Long = System.currentTimeMillis()) =
        append("bridge.$method", code.takeIf { it in bridgeCodes || it.matches(httpStatus) } ?: "FAILED",
            time = time)

    private fun append(
        area: String, code: String, sent: Int? = null, kept: Int? = null, how: String? = null,
        marker: String? = null, replacing: String? = null, time: Long = System.currentTimeMillis(),
    ) {
        runCatching {
            val notes = load()
            if (replacing != null) {
                // A run that outlived Erase or Logout cannot put its note back.
                val index = (0 until notes.length()).firstOrNull {
                    notes.getJSONObject(it).optString("marker") == replacing
                } ?: return
                notes.remove(index)
            }
            // The last of its kind: a run and each change it sends are both of `queue`, and take turns.
            val last = if (code == "STARTED") null else (notes.length() - 1 downTo 0).firstOrNull {
                val note = notes.getJSONObject(it)
                note.optString("area") == area && note.optString("how") == how.orEmpty() &&
                    note.optString("code") != "STARTED"
            }
            val matching = last?.takeIf { index ->
                val note = notes.getJSONObject(index)
                note.optString("code") == code && note.optInt("kept", -1) == (kept ?: -1)
            }
            val note = if (matching == null) {
                JSONObject().put("area", area).put("code", code)
                    .put("how", how).put("sent", sent).put("kept", kept).put("marker", marker)
            } else {
                val previous = notes.remove(matching) as JSONObject
                previous.put("count", previous.optLong("count", 1L) + 1)
                if (sent != null) previous.put("sent", previous.optLong("sent") + sent)
                previous
            }
            notes.put(note.put("time", time))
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
            "SAME_LANGUAGE", "UNAVAILABLE", "UNSUPPORTED_LANGUAGE",
        )

        fun cause(error: Throwable): String = when (error) {
            is HttpStatusError -> error.status.toString()
            else -> error.javaClass.simpleName.ifEmpty { "FAILED" }
        }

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
