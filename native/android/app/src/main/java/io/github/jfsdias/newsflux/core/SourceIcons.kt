package io.github.jfsdias.newsflux.core

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.Typeface
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * The icon of one source: GET /v1/feeds/<id>/icon, decoded with BitmapFactory to
 * at most [MAX_PX] and kept 30 days in cacheDir/source-icons (deleted with the
 * account). Only an answer of the server — no icon, or a picture the system
 * cannot draw — is remembered as "none" for a day; a network failure is not. The
 * fallback is the first letter of the title on a neutral background. Network and
 * disk stay off the main thread.
 */
object SourceIcons {
    const val MAX_PX = 128
    private const val ICON_TTL_MS = 30L * 24 * 60 * 60 * 1000
    private const val NONE_TTL_MS = 24L * 60 * 60 * 1000
    private const val NEUTRAL = 0xFF454B54.toInt()
    private const val LETTER = 0xFFF2F4F6.toInt()

    fun dir(context: Context) = File(context.cacheDir, "source-icons")

    private fun iconFile(context: Context, id: Long) = File(dir(context), "$id.png")
    private fun noneFile(context: Context, id: Long) = File(dir(context), "$id.none")

    /** Whether a fresh icon is kept. */
    fun has(context: Context, id: Long): Boolean {
        if (id <= 0 || noneRemembered(context, id)) return false
        val f = iconFile(context, id)
        return f.exists() && System.currentTimeMillis() - f.lastModified() <= ICON_TTL_MS
    }

    /** The cached icon when it is there and fresh; null otherwise. */
    fun cached(context: Context, id: Long): Bitmap? = try {
        if (has(context, id)) BitmapFactory.decodeFile(iconFile(context, id).absolutePath) else null
    } catch (_: Exception) {
        null
    }

    /**
     * The icon on disk even when it is due for a new fetch, so that a shortcut
     * does not fall back to the letter while the server does not answer.
     */
    fun kept(context: Context, id: Long): Bitmap? = try {
        val f = iconFile(context, id)
        if (f.exists() && !noneRemembered(context, id)) BitmapFactory.decodeFile(f.absolutePath) else null
    } catch (_: Exception) {
        null
    }

    /** Changes whenever the picture of [kept] does. */
    fun stamp(context: Context, id: Long): Long =
        if (noneRemembered(context, id)) 0 else iconFile(context, id).lastModified()

    /** True when a failure was remembered less than a day ago. */
    fun noneRemembered(context: Context, id: Long): Boolean {
        val f = noneFile(context, id)
        return f.exists() && System.currentTimeMillis() - f.lastModified() < NONE_TTL_MS
    }

    /**
     * The source icon: the cache when fresh, else the server answer cached for
     * 30 days. Null when there is none. Only an answer of the server (no icon,
     * or a picture that cannot be decoded) is remembered as "none"; a network
     * failure is not, so the next draw asks again. After the request the session
     * is checked again before anything is written, as SourceStories.load does.
     * Off the main thread.
     */
    suspend fun load(context: Context, session: Credentials.Session, id: Long): Bitmap? {
        cached(context, id)?.let { return it }
        if (noneRemembered(context, id)) return null
        val data = try {
            MinifluxClient().fetchFeedIcon(session.server, session.token, id)
        } catch (_: Exception) {
            // No answer of the server: not remembered, the next draw asks again.
            return null
        }
        // The account may have changed while the server answered: write nothing.
        val still = Credentials(context).load()
        if (still == null || still.server != session.server || still.token != session.token) return null
        val bmp = data?.let { parseData(it) }?.let { decode(it, MAX_PX) }
        dir(context).apply { mkdirs() }
        if (bmp != null) {
            noneFile(context, id).delete()
            val out = ByteArrayOutputStream()
            bmp.compress(Bitmap.CompressFormat.PNG, 100, out)
            iconFile(context, id).writeBytes(out.toByteArray())
            return bmp
        }
        // The server answered and there is no picture, or it cannot be drawn: none.
        try {
            noneFile(context, id).writeBytes(ByteArray(0))
        } catch (_: Exception) {
            // The marker is best-effort; the next draw simply asks again.
        }
        return null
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

    /**
     * The largest power of two that still keeps both sides at or above [maxPx]:
     * halving stops as soon as the half would drop under [maxPx], and decode()
     * then scales down exactly. Pure, unit-tested.
     */
    fun sampleFor(width: Int, height: Int, maxPx: Int): Int {
        var sample = 1
        while (maxOf(width, height) / (sample * 2) >= maxPx) sample *= 2
        return sample
    }

    /** The first letter of the title on a neutral round background. */
    fun fallback(title: String, size: Int = MAX_PX * 2): Bitmap {
        val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        canvas.drawCircle(size / 2f, size / 2f, size / 2f, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = NEUTRAL })
        drawLetter(canvas, title, size)
        return bmp
    }

    /**
     * An adaptive-icon bitmap: the whole square is opaque, white behind a real
     * icon and the neutral colour behind the letter, and the real icon is drawn at
     * half of the side, so that a round mask does not cut it.
     */
    fun adaptive(icon: Bitmap?, title: String, size: Int = 432): Bitmap {
        val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        if (icon != null) {
            canvas.drawColor(0xFFFFFFFF.toInt())
            val side = size / 2
            val dst = Rect(0, 0, side, side)
            dst.offset((size - side) / 2, (size - side) / 2)
            canvas.drawBitmap(icon, null, dst, null)
        } else {
            canvas.drawColor(NEUTRAL)
            drawLetter(canvas, title, size)
        }
        return bmp
    }

    private fun drawLetter(canvas: Canvas, title: String, size: Int) {
        val letter = title.trim().take(1).uppercase().ifEmpty { "?" }
        val text = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = LETTER
            textAlign = Paint.Align.CENTER
            textSize = size * 0.5f
            typeface = Typeface.DEFAULT_BOLD
        }
        val bounds = Rect()
        text.getTextBounds(letter, 0, letter.length, bounds)
        canvas.drawText(letter, size / 2f, size / 2f - (bounds.top + bounds.bottom) / 2f, text)
    }
}
