package io.github.jfsdias.newsflux.core

import java.io.ByteArrayOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Story pictures for reading without internet, just as the site sends them. The page may only read
 * the pictures of sites that allow it; the phone may read any. HTTPS only and never a credential.
 *
 * [folder] has one file per picture: its type, a line break and its bytes. An empty file says that
 * the reader already has it, so that the refresh does not download it again.
 */
class OfflinePictures(
    private val folder: File,
    private val connect: (URL) -> HttpURLConnection = { it.openConnection() as HttpURLConnection },
) {
    class Picture(val type: String, val bytes: ByteArray)

    /** From the site. Blocks; null whenever it is missing, late, too big or not a picture. */
    fun load(address: String, limitMs: Long = LIMIT_MS): Picture? {
        if (!address.startsWith("https://")) return null
        val deadline = System.nanoTime() + limitMs * 1_000_000
        return try {
            val connection = connect(URL(address))
            connection.connectTimeout = minOf(limitMs, STEP_MS).toInt()
            connection.readTimeout = minOf(limitMs, STEP_MS).toInt()
            try {
                val type = connection.contentType?.substringBefore(';')?.trim()?.lowercase() ?: ""
                if (connection.responseCode != HttpURLConnection.HTTP_OK || !type.startsWith("image/")) return null
                if (connection.contentLengthLong > MAX_BYTES) return null
                val out = ByteArrayOutputStream()
                val buffer = ByteArray(16 * 1024)
                connection.inputStream.use { input ->
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        out.write(buffer, 0, count)
                        if (out.size() > MAX_BYTES || System.nanoTime() > deadline) return null
                    }
                }
                if (out.size() == 0) null else Picture(type, out.toByteArray())
            } finally {
                connection.disconnect()
            }
        } catch (_: Exception) {
            null
        }
    }

    /** The one the refresh kept, if the reader does not have it yet. */
    fun kept(address: String): Picture? = try {
        val bytes = file(address).readBytes()
        val end = bytes.indexOf(LINE_BREAK)
        if (end < 0) null else Picture(String(bytes, 0, end, Charsets.UTF_8), bytes.copyOfRange(end + 1, bytes.size))
    } catch (_: Exception) {
        null
    }

    /** The reader has it now. */
    fun handedOver(address: String) = write(address, ByteArray(0))

    /**
     * Keeps the pictures of the newest stories, in this order, and lets go of all others. Those that
     * do not fit in [maxTotal], or come after [mayGoOn] says no, are left for the next refresh.
     */
    fun keep(addresses: List<String>, maxTotal: Long = MAX_TOTAL, mayGoOn: () -> Boolean) {
        val wanted = addresses.filter { it.isNotEmpty() }.distinct()
        val names = wanted.map { file(it).name }.toSet()
        folder.listFiles()?.forEach { if (it.name !in names) it.delete() }
        var total = folder.listFiles()?.sumOf { it.length() } ?: 0
        for (address in wanted) {
            if (file(address).exists()) continue
            if (total >= maxTotal || !mayGoOn()) return
            val picture = load(address, STEP_MS) ?: continue
            // The reader may have signed out, or in elsewhere, while the site answered.
            if (!mayGoOn()) return
            write(address, picture.type.toByteArray() + LINE_BREAK + picture.bytes)
            total += picture.bytes.size
        }
    }

    private fun write(address: String, bytes: ByteArray) {
        try {
            folder.mkdirs()
            // A file cut short by the system must never pass for a picture.
            val part = File(folder, "${file(address).name}.part")
            part.writeBytes(bytes)
            part.renameTo(file(address))
        } catch (_: Exception) {
            // A picture that cannot be kept is simply not there offline.
        }
    }

    private fun file(address: String): File {
        val digest = MessageDigest.getInstance("SHA-256").digest(address.toByteArray())
        return File(folder, digest.joinToString("") { "%02x".format(it) })
    }

    companion object {
        private const val LINE_BREAK = '\n'.code.toByte()
        private const val MAX_BYTES = 3 * 1024 * 1024
        private const val MAX_TOTAL = 40L * 1024 * 1024
        private const val LIMIT_MS = 30_000L
        private const val STEP_MS = 10_000L
    }
}
