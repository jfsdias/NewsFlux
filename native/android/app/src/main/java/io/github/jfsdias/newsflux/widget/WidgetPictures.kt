package io.github.jfsdias.newsflux.widget

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import io.github.jfsdias.newsflux.notify.Pictures
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.io.ByteArrayOutputStream
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * The small pictures of the story widgets, kept in cacheDir/widget-pictures (at
 * most [MAX_FILES], the oldest removed; deleted with the account). Only the
 * cache is read while a widget is drawn; the pictures that are missing are
 * fetched afterwards, off the main thread, and the widget is drawn again. No
 * picture may block or cancel the drawing of the widget.
 */
object WidgetPictures {
    const val MAX_FILES = 60
    const val MAX_PX = 160
    /** Only the first rows of a list carry a picture. */
    const val MAX_ROWS = 10

    private val inFlight = ConcurrentHashMap.newKeySet<String>()
    private val failed = ConcurrentHashMap.newKeySet<String>()

    fun dir(context: Context) = File(context.cacheDir, "widget-pictures")

    private fun file(context: Context, url: String): File {
        val hash = MessageDigest.getInstance("SHA-256").digest(url.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
        return File(dir(context), "$hash.png")
    }

    /** The cached picture of a story, decoded RGB_565; null when absent or undecodable. */
    fun cached(context: Context, url: String): Bitmap? {
        if (url.isEmpty() || !url.startsWith("https://")) return null
        val f = file(context, url)
        if (!f.exists()) return null
        return try {
            BitmapFactory.decodeFile(f.absolutePath, BitmapFactory.Options().apply { inPreferredConfig = Bitmap.Config.RGB_565 })
        } catch (_: Exception) {
            null
        }
    }

    /**
     * Fills the cache for the urls that are missing, off the main thread, then
     * calls [onReady] once when something arrived. A picture that fails is not
     * asked for again in this process.
     */
    fun ensure(context: Context, urls: List<String>, onReady: suspend () -> Unit) {
        val app = context.applicationContext
        val todo = urls.filter { it.startsWith("https://") }.distinct().filter { url ->
            !failed.contains(url) && !file(app, url).exists() && inFlight.add(url)
        }
        if (todo.isEmpty()) return
        CoroutineScope(Dispatchers.IO).launch {
            var changed = false
            for (url in todo) {
                try {
                    val small = Pictures.load(url, MAX_PX)?.let { shrink(it, MAX_PX) }
                    if (small != null) {
                        save(app, url, small)
                        changed = true
                    } else {
                        failed.add(url)
                    }
                } catch (_: Exception) {
                    failed.add(url)
                } finally {
                    inFlight.remove(url)
                }
            }
            if (changed) {
                try {
                    onReady()
                } catch (_: Exception) {
                    // A redraw that fails is retried on the next update.
                }
            }
        }
    }

    /** At most [maxPx] on both sides and RGB_565, so the RemoteViews stay far below the Binder limit. */
    private fun shrink(bmp: Bitmap, maxPx: Int): Bitmap {
        val scale = max(bmp.width, bmp.height).toFloat() / maxPx
        val out = if (scale > 1f) {
            Bitmap.createScaledBitmap(bmp, (bmp.width / scale).roundToInt().coerceAtLeast(1), (bmp.height / scale).roundToInt().coerceAtLeast(1), true)
        } else {
            bmp
        }
        return out.copy(Bitmap.Config.RGB_565, false) ?: out
    }

    private fun save(context: Context, url: String, bmp: Bitmap) {
        try {
            val dir = dir(context).apply { mkdirs() }
            val out = ByteArrayOutputStream()
            bmp.compress(Bitmap.CompressFormat.PNG, 100, out)
            file(context, url).writeBytes(out.toByteArray())
            evict(dir)
        } catch (_: Exception) {
            // A picture that cannot be kept is simply not shown.
        }
    }

    /** At most [MAX_FILES] files, the oldest removed. */
    private fun evict(dir: File) {
        val files = dir.listFiles()?.filter { it.isFile } ?: return
        if (files.size <= MAX_FILES) return
        files.sortedBy { it.lastModified() }.take(files.size - MAX_FILES).forEach { it.delete() }
    }
}
