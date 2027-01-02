package io.github.jfsdias.newsflux.listen

import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.widget.Toast
import androidx.annotation.OptIn
import androidx.core.content.ContextCompat
import androidx.media3.common.util.UnstableApi
import io.github.jfsdias.newsflux.R
import io.github.jfsdias.newsflux.bridge.BridgeEvents
import io.github.jfsdias.newsflux.core.SpeechItem
import io.github.jfsdias.newsflux.core.SpeechItems
import io.github.jfsdias.newsflux.core.SpeechNav
import io.github.jfsdias.newsflux.core.SpeechState
import io.github.jfsdias.newsflux.core.Store
import io.github.jfsdias.newsflux.core.Story
import io.github.jfsdias.newsflux.tile.ListenTileService
import org.json.JSONObject

/** The one door to the player. Every function may be called from any thread. */
@OptIn(UnstableApi::class)
object Listen {

    internal class Request(val nav: SpeechNav, val rate: Float?)

    private val main = Handler(Looper.getMainLooper())
    private var waiting: Request? = null

    /** The running player; only touched on the main thread. */
    internal var player: TtsPlayer? = null

    @Volatile
    var state: SpeechState = SpeechState.IDLE
        private set

    /** False when there is nothing to read. */
    fun start(context: Context, items: List<SpeechItem>, index: Int = 0, chunk: Int = 0, rate: Float? = null): Boolean {
        val nav = SpeechNav(items, index, chunk)
        if (nav.item == null) return false
        val app = context.applicationContext
        main.post { startOnMain(app, Request(nav, rate)) }
        return true
    }

    /**
     * Runs on the main thread: loads the request into the running player, or starts the service
     * for it. False when the system refuses the start.
     */
    private fun startOnMain(app: Context, request: Request): Boolean {
        val running = player
        if (running != null) {
            running.load(request)
            running.play()
        }
        if (running == null || !running.playWhenReady) {
            waiting = request
            return try {
                ContextCompat.startForegroundService(
                    app, Intent(app, ListenService::class.java).setAction(ListenService.ACTION_PLAY),
                )
                true
            } catch (_: IllegalStateException) {
                // The system does not allow a start from here (long in the background).
                waiting = null
                Toast.makeText(app, R.string.listen_refused, Toast.LENGTH_LONG).show()
                false
            }
        }
        return true
    }

    /**
     * Puts stories at the end of the queue without touching the one being read; idle, the first
     * one starts reading. [onDone] gets how many were appended (0 when the system refuses to
     * start the service).
     */
    fun add(context: Context, items: List<SpeechItem>, onDone: ((Int) -> Unit)? = null) {
        val app = context.applicationContext
        main.post {
            val running = player
            val request = waiting
            if (running != null && running.hasQueue) {
                onDone?.invoke(running.addItems(items))
            } else if (request != null) {
                // The service is still starting: its request takes the new stories.
                onDone?.invoke(request.nav.add(items))
            } else {
                val merged = SpeechNav.merge(emptyList(), items)
                if (merged.isEmpty()) {
                    onDone?.invoke(0)
                } else {
                    val accepted = startOnMain(app, Request(SpeechNav(merged), null))
                    onDone?.invoke(if (accepted) merged.size else 0)
                }
            }
        }
    }

    /** Takes one story out of the queue; the one being read gives way to the next, and with none after it the player stops. */
    fun remove(entryId: Long, onDone: ((Boolean) -> Unit)? = null) {
        main.post {
            val running = player
            val request = waiting
            if (running != null && running.hasQueue) {
                val before = running.navItems().size
                running.removeItem(entryId)
                onDone?.invoke(running.navItems().size < before)
            } else if (request != null) {
                onDone?.invoke(request.nav.remove(entryId))
            } else {
                onDone?.invoke(false)
            }
        }
    }

    /** The queue in reading order, whether the player runs or not; answered from the main thread. */
    fun queue(onDone: (List<SpeechItem>) -> Unit) {
        main.post {
            val running = player
            onDone(if (running != null && running.hasQueue) running.navItems() else waiting?.nav?.items ?: emptyList())
        }
    }

    /** The unread Essentials, or the newest stories. */
    fun essentials(context: Context): Boolean {
        val snapshot = Store.of(context).getSnapshot() ?: return false
        return start(context, SpeechItems.fromSnapshot(snapshot))
    }

    /** [kept] is the story as its notification had it, for when newer ones took its place. */
    fun story(context: Context, id: Long, kept: String? = null): Boolean {
        val story = Store.of(context).getSnapshot()?.story(id)
            ?: runCatching { Story.fromJson(JSONObject(kept.orEmpty())) }.getOrNull()
            ?: return false
        return start(context, listOf(SpeechItems.item(story, "")))
    }

    fun toggle(context: Context) {
        val app = context.applicationContext
        main.post {
            val running = player
            when {
                running == null || !running.hasQueue -> essentials(app)
                running.playWhenReady -> running.pause()
                else -> running.play()
            }
        }
    }

    fun pause() = with { it.pause() }
    fun resume() = with { it.play() }
    fun stop() = with { it.stop() }
    fun skip(blocks: Int, items: Int) = with { if (items != 0) it.skipItems(items) else it.skipBlocks(blocks) }
    fun rate(value: Float) = with { it.setPlaybackSpeed(value) }

    private fun with(action: (TtsPlayer) -> Unit) {
        main.post { player?.takeIf { it.hasQueue }?.let(action) }
    }

    internal fun take(): Request? = waiting.also { waiting = null }

    internal fun changed(context: Context, next: SpeechState) {
        val statusChanged = next.status != state.status
        state = next
        BridgeEvents.speechState(next)
        if (statusChanged) ListenTileService.update(context)
    }
}
