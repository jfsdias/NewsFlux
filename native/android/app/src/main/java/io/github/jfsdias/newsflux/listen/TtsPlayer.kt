package io.github.jfsdias.newsflux.listen

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.widget.Toast
import androidx.annotation.OptIn
import androidx.core.net.toUri
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import androidx.media3.common.util.UnstableApi
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import io.github.jfsdias.newsflux.R
import io.github.jfsdias.newsflux.core.SpeechItem
import io.github.jfsdias.newsflux.core.SpeechNav
import io.github.jfsdias.newsflux.core.SpeechReader
import io.github.jfsdias.newsflux.core.SpeechRequest
import io.github.jfsdias.newsflux.core.SpeechState
import io.github.jfsdias.newsflux.ml.MlKit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.util.Locale

/** A failed start matters only while the reader is still waiting to hear it. */
internal fun reportMissingEngine(status: Int, playing: Boolean) = playing && status != TextToSpeech.SUCCESS

/**
 * The phone's text-to-speech engine as a Media3 player, so that the lock screen, headphones, watch
 * and car control it like any other audio. A story is a media item; a paragraph is a short skip.
 * Lives on the main thread, like every Media3 player.
 */
@OptIn(UnstableApi::class)
class TtsPlayer(
    private val context: Context,
    /** Finds the stories behind media ids chosen in the car or by the system. */
    private val resolve: (List<MediaItem>, Int) -> SpeechNav?,
    private val onChange: (SpeechState) -> Unit,
    /** The queue did not reach its end: it was replaced, stopped or failed ([SpeechDesk.cut]). */
    private val onCut: () -> Unit,
) : SimpleBasePlayer(Looper.getMainLooper()), SpeechReader {

    private val main = Handler(Looper.getMainLooper())
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val audio = context.getSystemService(AudioManager::class.java)

    private var nav = SpeechNav(emptyList())
    private var playing = false
    private var rate = 1f

    private var engine: TextToSpeech? = null
    private var engineReady = false
    /** Changes with every new sentence, pause and stop: an old sentence's end must not move the queue. */
    private var turn = 0
    private var failures = 0
    private val languages = HashMap<Long, String>()
    private var spokenIn: Locale? = null
    /** When the voice began the current sentences: a story added meanwhile must not set the progress back. */
    private var spokenSince = 0L

    private val silence = Silence(ATTRIBUTES)
    private var focus: AudioFocusRequest? = null
    private var pausedByFocus = false

    override val hasQueue: Boolean get() = nav.item != null

    /** The queued stories, for speechQueue. */
    override fun navItems(): List<SpeechItem> = nav.items

    /** Puts stories at the end of the queue without touching the one being read. Returns how many were appended. */
    override fun addItems(items: List<SpeechItem>): Int {
        if (!hasQueue) return 0
        val added = nav.add(items)
        if (added > 0) changed()
        return added
    }

    /** Takes one story out; the one being read gives way to the next, and with none after it the player stops. */
    override fun removeItem(entryId: Long): Boolean {
        if (!hasQueue) return false
        val wasCurrent = nav.item?.entryId == entryId
        val wasLast = nav.index == nav.items.size - 1
        if (!nav.remove(entryId)) return false
        failures = 0
        if ((wasCurrent && wasLast) || nav.item == null) {
            finish()
        } else if (wasCurrent) {
            quiet()
            if (playing) speak() else changed()
        } else {
            changed()
        }
        return true
    }

    override fun end() = stop()

    fun load(request: SpeechRequest) {
        quiet()
        request.rate?.let { rate = it.coerceIn(MIN_RATE, MAX_RATE) }
        nav = request.nav
        failures = 0
        if (playing) speak() else changed()
    }

    fun skipBlocks(count: Int) = move { nav.skipBlocks(count) }
    fun skipItems(count: Int) = move { nav.skip(count) }

    private fun move(change: () -> Unit) {
        if (!hasQueue) return
        change()
        failures = 0
        if (playing) speak() else changed()
    }

    // --- What Media3 asks for ---

    override fun getState(): State {
        val state = State.Builder()
            .setAvailableCommands(if (hasQueue) COMMANDS else IDLE_COMMANDS)
            .setPlayWhenReady(playing, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
            .setPlaybackParameters(PlaybackParameters(rate))
            .setAudioAttributes(androidx.media3.common.AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_SPEECH).build())
            .setPlaybackState(if (hasQueue) Player.STATE_READY else Player.STATE_IDLE)
        if (hasQueue) {
            val heard = if (playing) ((SystemClock.elapsedRealtime() - spokenSince) * rate).toLong() else 0L
            val elapsed = nav.elapsedMs + minOf(heard, nav.chunkMs)
            state.setPlaylist(nav.items.mapIndexed { index, item -> entry(index, item) })
                .setCurrentMediaItemIndex(nav.index)
                .setContentPositionMs(
                    if (playing) PositionSupplier.getExtrapolating(elapsed, rate) else PositionSupplier.getConstant(elapsed),
                )
        }
        return state.build()
    }

    private fun entry(index: Int, item: SpeechItem): MediaItemData {
        val metadata = MediaMetadata.Builder()
            .setTitle(item.title)
            .setArtist(item.source)
            .setAlbumTitle("NewsFlux")
            .setIsPlayable(true)
            .setIsBrowsable(false)
            .setArtworkUri(item.image.takeIf { it.startsWith("https://") }?.toUri())
            .build()
        return MediaItemData.Builder("$index/${item.entryId}")
            .setMediaItem(MediaItem.Builder().setMediaId("entry/${item.entryId}").setMediaMetadata(metadata).build())
            .setDurationUs(nav.durationMs(item) * 1000)
            .setIsSeekable(false)
            .build()
    }

    override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> {
        if (playWhenReady) go() else hold()
        return DONE
    }

    override fun handlePrepare(): ListenableFuture<*> = DONE

    override fun handleStop(): ListenableFuture<*> {
        onCut()
        finish()
        return DONE
    }

    override fun handleRelease(): ListenableFuture<*> {
        quiet()
        leaveFocus()
        scope.cancel()
        silence.release()
        engine?.shutdown()
        engine = null
        return DONE
    }

    override fun handleSetPlaybackParameters(playbackParameters: PlaybackParameters): ListenableFuture<*> {
        rate = playbackParameters.speed.coerceIn(MIN_RATE, MAX_RATE)
        if (playing) speak() else changed()
        return DONE
    }

    override fun handleSetMediaItems(mediaItems: List<MediaItem>, startIndex: Int, startPositionMs: Long): ListenableFuture<*> {
        resolve(mediaItems, maxOf(startIndex, 0))?.let {
            onCut()
            load(SpeechRequest(it, null))
        }
        return DONE
    }

    override fun handleSeek(mediaItemIndex: Int, positionMs: Long, seekCommand: Int): ListenableFuture<*> {
        when (seekCommand) {
            Player.COMMAND_SEEK_BACK -> skipBlocks(-1)
            Player.COMMAND_SEEK_FORWARD -> skipBlocks(1)
            else -> if (mediaItemIndex in nav.items.indices) {
                move { nav = SpeechNav(nav.items, mediaItemIndex) }
            }
        }
        return DONE
    }

    // --- Speaking ---

    private fun go() {
        if (!hasQueue || playing) return
        if (!takeFocus()) return
        playing = true
        failures = 0
        silence.start()
        speak()
    }

    private fun hold(keepFocus: Boolean = false) {
        if (!playing) {
            // Paused by hand, or without headphones, during a call: do not go on by itself after it.
            if (!keepFocus) leaveFocus()
            return
        }
        playing = false
        quiet()
        silence.stop()
        if (!keepFocus) leaveFocus()
        changed()
    }

    private fun finish() {
        playing = false
        quiet()
        silence.stop()
        leaveFocus()
        nav = SpeechNav(emptyList())
        changed()
    }

    private fun quiet() {
        turn += 1
        if (engineReady) engine?.stop()
    }

    private fun speak() {
        quiet()
        spokenSince = SystemClock.elapsedRealtime()
        changed()
        val item = nav.item ?: return finish()
        val text = nav.text ?: return finish()
        if (!engineReady) return open()
        val mine = turn
        scope.launch {
            val language = item.lang.ifEmpty {
                languages.getOrPut(item.entryId) {
                    MlKit.detectLanguage(item.chunks.joinToString(" ") { it.text }.take(500))
                }
            }
            val engine = engine
            if (mine != turn || !playing || engine == null) return@launch
            val locale = voice(engine, language)
            if (locale != spokenIn && engine.setLanguage(locale) >= TextToSpeech.LANG_AVAILABLE) spokenIn = locale
            engine.setSpeechRate(rate)
            val spoken = text.take(TextToSpeech.getMaxSpeechInputLength() - 1)
            if (engine.speak(spoken, TextToSpeech.QUEUE_FLUSH, null, mine.toString()) != TextToSpeech.SUCCESS) {
                ended(mine.toString(), failed = true)
            }
        }
    }

    private fun ended(utterance: String?, failed: Boolean) {
        if (utterance != turn.toString() || !playing) return
        failures = if (failed) failures + 1 else 0
        if (failures >= MAX_FAILURES) onCut()
        if (failures < MAX_FAILURES && nav.advance()) speak() else finish()
    }

    private fun open() {
        if (engine != null) return
        engine = TextToSpeech(context.applicationContext) { status -> main.post { opened(status) } }
    }

    private fun opened(status: Int) {
        val engine = engine ?: return
        if (engineReady) return
        if (reportMissingEngine(status, playing)) {
            Toast.makeText(context.applicationContext, R.string.listen_no_engine, Toast.LENGTH_LONG).show()
        }
        if (status != TextToSpeech.SUCCESS) {
            engine.shutdown()
            this.engine = null
            onCut()
            finish()
            return
        }
        engine.setAudioAttributes(ATTRIBUTES)
        engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) = Unit
            override fun onDone(utteranceId: String?) {
                main.post { ended(utteranceId, failed = false) }
            }

            @Deprecated("Replaced by the version with an error code")
            override fun onError(utteranceId: String?) {
                main.post { ended(utteranceId, failed = true) }
            }

            override fun onError(utteranceId: String?, errorCode: Int) {
                main.post { ended(utteranceId, failed = true) }
            }
        })
        engineReady = true
        if (playing) speak()
    }

    /** "pt" alone means the region this person uses, or the most spoken one. */
    private fun voice(engine: TextToSpeech, tag: String): Locale {
        val mine = context.resources.configuration.locales
        val device = mine[0] ?: Locale.getDefault()
        val wanted = Locale.forLanguageTag(tag.ifEmpty { device.toLanguageTag() })
        val regional = when {
            wanted.country.isNotEmpty() -> wanted
            else -> (0 until mine.size()).map { mine[it] }
                .firstOrNull { it.language == wanted.language && it.country.isNotEmpty() }
                ?: Locale.forLanguageTag(REGIONS[wanted.language] ?: wanted.language)
        }
        return listOf(regional, Locale.forLanguageTag(wanted.language), device)
            .firstOrNull { engine.isLanguageAvailable(it) >= TextToSpeech.LANG_AVAILABLE } ?: Locale.getDefault()
    }

    private fun changed() {
        invalidateState()
        val item = nav.item
        onChange(
            if (item == null) SpeechState.IDLE.copy(rate = rate)
            else SpeechState(
                status = if (playing) "playing" else "paused",
                entryId = item.entryId, title = item.title,
                itemIndex = nav.index, itemCount = nav.items.size,
                chunk = nav.chunk, block = nav.block, blockCount = item.blockCount, rate = rate,
            ),
        )
    }

    // --- Calls and other apps ---

    private fun takeFocus(): Boolean {
        val request = focus ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(ATTRIBUTES)
            // Speech under a navigation voice cannot be followed: pause instead of getting quieter.
            .setWillPauseWhenDucked(true)
            .setOnAudioFocusChangeListener({ change -> focusChanged(change) }, main)
            .build()
        focus = request
        pausedByFocus = false
        return audio.requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
    }

    private fun leaveFocus() {
        pausedByFocus = false
        focus?.let { audio.abandonAudioFocusRequest(it) }
        focus = null
    }

    private fun focusChanged(change: Int) {
        when (change) {
            AudioManager.AUDIOFOCUS_GAIN -> if (pausedByFocus) go()
            AudioManager.AUDIOFOCUS_LOSS -> hold()
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT, AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> if (playing) {
                hold(keepFocus = true)
                pausedByFocus = true
            }
        }
    }

    private companion object {
        const val MIN_RATE = 0.5f
        const val MAX_RATE = 2f
        const val MAX_FAILURES = 3
        val DONE: ListenableFuture<*> = Futures.immediateVoidFuture()
        val REGIONS = mapOf("pt" to "pt-BR", "en" to "en-US", "es" to "es-MX", "fr" to "fr-FR", "de" to "de-DE", "it" to "it-IT")

        val ATTRIBUTES: AudioAttributes = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()

        val IDLE_COMMANDS: Player.Commands = Player.Commands.Builder()
            .addAll(
                Player.COMMAND_PLAY_PAUSE, Player.COMMAND_PREPARE, Player.COMMAND_STOP, Player.COMMAND_RELEASE,
                Player.COMMAND_SET_MEDIA_ITEM, Player.COMMAND_CHANGE_MEDIA_ITEMS, Player.COMMAND_SET_SPEED_AND_PITCH,
                Player.COMMAND_GET_CURRENT_MEDIA_ITEM, Player.COMMAND_GET_TIMELINE, Player.COMMAND_GET_METADATA,
                Player.COMMAND_GET_AUDIO_ATTRIBUTES,
            ).build()

        val COMMANDS: Player.Commands = IDLE_COMMANDS.buildUpon()
            .addAll(
                Player.COMMAND_SEEK_TO_NEXT, Player.COMMAND_SEEK_TO_PREVIOUS, Player.COMMAND_SEEK_TO_MEDIA_ITEM,
                Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM, Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
                Player.COMMAND_SEEK_BACK, Player.COMMAND_SEEK_FORWARD,
            ).build()
    }
}
