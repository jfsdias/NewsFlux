package io.github.jfsdias.newsflux.core

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.Typeface
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * The icon of one source: GET /v1/feeds/<id>/icon, decoded with BitmapFactory to
 * at most [MAX_PX] and kept 30 days in cacheDir/source-icons (deleted with the
 * account). A failure or an undecodable picture is remembered as "none" for a
 * day. The fallback is the first letter of the title on a neutral round
 * background. Network and disk stay off the main thread.
 */
object SourceIcons {
    const val MAX_PX = 128
    private const val ICON_TTL_MS = 30L * 24 * 60 * 60 * 1000
    private const val NONE_TTL_MS = 24L * 60 * 60 * 1000
    private const val NEUTRAL = 0xFF454B54.toInt()
    private const val LETTER = 0xFFF2F4F6.toInt()

    private val inFlight = ConcurrentHashMap.newKeySet<Long>()

    fun dir(context: Context) = File(context.cacheDir, "source-icons")

    private fun iconFile(context: Context, id: Long) = File(dir(context), "$id.png")
    private fun noneFile(context: Context, id: Long) = File(dir(context), "$id.none")

    /** The cached icon when it is there and fresh; null otherwise. */
    fun cached(context: Context, id: Long): Bitmap? {
        if (id <= 0) return null
        if (noneRemembered(context, id)) return null
        val f = iconFile(context, id)
        if (!f.exists() || System.currentTimeMillis() - f.lastModified() > ICON_TTL_MS) return null
        return try {
            BitmapFactory.decodeFile(f.absolutePath)
        } catch (_: Exception) {
            null
        }
    }

    /** True when a failure was remembered less than a day ago. */
    fun noneRemembered(context: Context, id: Long): Boolean {
        val f = noneFile(context, id)
        return f.exists() && System.currentTimeMillis() - f.lastModified() < NONE_TTL_MS
    }

    /**
     * The source icon: the cache when fresh, else the server answer cached for
     * 30 days. Null when there is none (remembered for a day). Off the main thread.
     */
    suspend fun load(context: Context, session: Credentials.Session, id: Long): Bitmap? {
        cached(context, id)?.let { return it }
        if (noneRemembered(context, id)) return null
        val data = try {
            MinifluxClient().fetchFeedIcon(session.server, session.token, id)
        } catch (_: Exception) {
            null
        }
        val bmp = data?.let { parseData(it) }?.let { decode(it, MAX_PX) }
        dir(context).apply { mkdirs() }
        if (bmp != null) {
            noneFile(context, id).delete()
            val out = ByteArrayOutputStream()
            bmp.compress(Bitmap.CompressFormat.PNG, 100, out)
            iconFile(context, id).writeBytes(out.toByteArray())
            return bmp
        }
        // A missing or undecodable picture counts as none, not asked again at once.
        try {
            noneFile(context, id).writeBytes(ByteArray(0))
        } catch (_: Exception) {
            // The marker is best-effort; the next draw simply asks again.
        }
        return null
    }

    /**
     * Fills the icon cache after the widget is drawn, then calls [onReady] when a
     * picture arrived, so the widget is drawn again. Never blocks the drawing.
     */
    fun ensure(context: Context, id: Long, onReady: suspend () -> Unit) {
        if (id <= 0 || cached(context, id) != null || noneRemembered(context, id)) return
        if (!inFlight.add(id)) return
        val app = context.applicationContext
        CoroutineScope(Dispatchers.IO).launch {
            try {
                val session = Credentials(app).load()
                if (session != null) load(app, session, id)
                if (cached(app, id) != null) {
                    try {
                        onReady()
                    } catch (_: Exception) {
                        // A redraw that fails is retried on the next update.
                    }
                }
            } finally {
                inFlight.remove(id)
            }
        }
    }

    /** "image/png;base64,...." to the picture bytes, or null. Pure, unit-tested. */
    fun parseData(data: String): ByteArray? {
        val marker = "base64,"
        val comma = data.indexOf(marker)
        if (!data.startsWith("image/") || comma < 0) return null
        return try {
            java.util.Base64.getDecoder().decode(data.substring(comma + marker.length))
        } catch (_: Exception) {
            null
        }
    }

    /** Decodes to at most [maxPx] on both sides; null when it is not a picture. */
    fun decode(bytes: ByteArray, maxPx: Int): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        val bmp = BitmapFactory.decodeByteArray(
            bytes, 0, bytes.size,
            BitmapFactory.Options().apply { inSampleSize = sampleFor(bounds.outWidth, bounds.outHeight, maxPx) },
        ) ?: return null
        val scale = max(bmp.width, bmp.height).toFloat() / maxPx
        return if (scale > 1f) {
            Bitmap.createScaledBitmap(bmp, (bmp.width / scale).roundToInt().coerceAtLeast(1), (bmp.height / scale).roundToInt().coerceAtLeast(1), true)
        } else {
            bmp
        }
    }

    /** The smallest power of two that brings both sides under [maxPx]. Pure, unit-tested. */
    fun sampleFor(width: Int, height: Int, maxPx: Int): Int {
        var sample = 1
        while (max(width, height) / sample > maxPx) sample *= 2
        return sample
    }

    /** The first letter of the title on a neutral round background. */
    fun fallback(title: String, size: Int = MAX_PX * 2): Bitmap {
        val letter = title.trim().take(1).uppercase().ifEmpty { "?" }
        val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        canvas.drawCircle(size / 2f, size / 2f, size / 2f, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = NEUTRAL })
        val text = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = LETTER
            textAlign = Paint.Align.CENTER
            textSize = size * 0.5f
            typeface = Typeface.DEFAULT_BOLD
        }
        val bounds = Rect()
        text.getTextBounds(letter, 0, letter.length, bounds)
        canvas.drawText(letter, size / 2f, size / 2f - (bounds.top + bounds.bottom) / 2f, text)
        return bmp
    }

    /** An adaptive-icon bitmap: the picture in the safe center of a transparent square. */
    fun adaptive(bitmap: Bitmap, size: Int = 432): Bitmap {
        val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val side = size * 2 / 3
        val dst = Rect(0, 0, side, side)
        dst.offset((size - side) / 2, (size - side) / 2)
        Canvas(bmp).drawBitmap(bitmap, null, dst, null)
        return bmp
    }
}
