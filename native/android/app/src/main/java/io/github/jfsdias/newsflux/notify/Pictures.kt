package io.github.jfsdias.newsflux.notify

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL

/** A story's picture for its notification: HTTPS, no credential, small, and never worth waiting for. */
object Pictures {
    private const val MAX_BYTES = 6 * 1024 * 1024
    private const val TIMEOUT_MS = 4_000

    /** Blocks; null whenever the picture is missing, late, too big or not a picture. */
    fun load(address: String, side: Int): Bitmap? {
        if (!address.startsWith("https://")) return null
        return try {
            val connection = URL(address).openConnection() as HttpURLConnection
            connection.connectTimeout = TIMEOUT_MS
            connection.readTimeout = TIMEOUT_MS
            try {
                if (connection.responseCode != HttpURLConnection.HTTP_OK) return null
                val bytes = read(connection) ?: return null
                val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, size)
                val options = BitmapFactory.Options().apply {
                    inSampleSize = sample(size.outWidth, size.outHeight, side)
                }
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
            } finally {
                connection.disconnect()
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun read(connection: HttpURLConnection): ByteArray? {
        val deadline = System.nanoTime() + TIMEOUT_MS * 1_000_000L
        val out = ByteArrayOutputStream()
        val buffer = ByteArray(16 * 1024)
        connection.inputStream.use { input ->
            while (true) {
                val count = input.read(buffer)
                if (count < 0) return out.toByteArray()
                out.write(buffer, 0, count)
                if (out.size() > MAX_BYTES || System.nanoTime() > deadline) return null
            }
        }
    }

    /** The largest power of two that keeps the shorter side at least [side] pixels. */
    fun sample(width: Int, height: Int, side: Int): Int {
        var sample = 1
        while (minOf(width, height) / (sample * 2) >= side) sample *= 2
        return sample
    }
}
