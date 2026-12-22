package io.github.jfsdias.newsflux.listen

import android.annotation.SuppressLint
import android.content.Context
import android.os.Bundle
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.annotation.OptIn
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import androidx.media3.common.util.UnstableApi
import io.github.jfsdias.newsflux.core.SpeechItem
import io.github.jfsdias.newsflux.core.SpeechNav
import io.github.jfsdias.newsflux.core.SpeechState
import java.util.Locale
import java.util.UUID

/**
 * A Media3 [SimpleBasePlayer] on top of [TextToSpeech]. Position handling is
 * the pure [SpeechNav]; the language is set per item (the caller detects it
 * when empty). Nothing slow runs on the main thread except the TTS calls.
 */
@OptIn(UnstableApi::class)
@SuppressLint("RestrictedApi")
class TtsPlayer(private val context: Context, looper: Looper) : SimpleBasePlayer(looper) {

    var nav: SpeechNav = SpeechNav(emptyList())
        private set
    var playing: Boolean = false
        private set
    var rate: Float = 1f
        private set
    var ttsAvailable: Boolean = true
        private set

    var onStateChanged: ((SpeechState) -> Unit)? = null

    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var initializing = false
    private var ended = false
    private var currentUtterance: String? = null
    private val itemLang = HashMap<Long, Locale?>()

    private val commands = Player.Commands.Builder()
        .add(Player.COMMAND_PLAY_PAUSE)
        .add(Player.COMMAND_PREPARE)
        .add(Player.COMMAND_STOP)
        .add(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
        .add(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
        .add(Player.COMMAND_SEEK_TO_MEDIA_ITEM)
        .add(Player.COMMAND_SET_SPEED_AND_PITCH)
        .build()

    private fun ensureTts() {
        if (tts != null || initializing) return
        initializing = true
        tts = TextToSpeech(context.applicationContext) { status ->
            ttsReady = status == TextToSpeech.SUCCESS
            ttsAvailable = ttsReady
            initializing = false
            if (ttsReady) {
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String) {}
                    override fun onDone(utteranceId: String) {
                        if (utteranceId == currentUtterance) onChunkDone()
                    }
                    override fun onError(utteranceId: String) {
                        if (utteranceId == currentUtterance) onChunkDone()
                    }
                })
                if (playing) speakCurrent()
            } else {
                playing = false
            }
            invalidateState()
            emit()
        }
    }

    private fun localeFor(item: SpeechItem): Locale {
        itemLang[item.entryId]?.let { if (it != null) return it }
        val tag = item.lang.ifEmpty { Locale.getDefault().toLanguageTag() }
        val locale = try {
            Locale.forLanguageTag(tag)
        } catch (_: Exception) {
            Locale.getDefault()
        }
        var resolved: Locale? = locale
        tts?.let { t ->
            val res = t.setLanguage(locale)
            if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                resolved = Locale.getDefault()
                t.setLanguage(resolved)
            }
        }
        itemLang[item.entryId] = resolved
        return resolved ?: Locale.getDefault()
    }

    private fun speakCurrent() {
        val t = tts ?: return
        if (!ttsReady) {
            ensureTts()
            return
        }
        val item = nav.item ?: run { finishQueue(); return }
        val chunk = item.chunks.getOrNull(nav.chunk) ?: run { onChunkDone(); return }
        localeFor(item)
        val utteranceId = UUID.randomUUID().toString()
        currentUtterance = utteranceId
        val params = Bundle()
        @Suppress("DEPRECATION")
        t.speak(chunk.text, TextToSpeech.QUEUE_FLUSH, params, utteranceId)
    }

    private fun onChunkDone() {
        if (nav.advance()) {
            emit()
            if (playing) speakCurrent() else invalidateState()
        } else {
            finishQueue()
        }
    }

    private fun finishQueue() {
        playing = false
        ended = true
        currentUtterance = null
        invalidateState()
        emit()
    }

    /** Replaces the queue, replacing the previous one (speechStart). */
    fun setQueue(newItems: List<SpeechItem>, startIndex: Int, startChunk: Int, play: Boolean) {
        tts?.stop()
        nav = SpeechNav(newItems, startIndex, startChunk)
        ended = nav.items.isEmpty()
        playing = play && nav.items.isNotEmpty()
        if (nav.items.isNotEmpty() && playing) {
            ensureTts()
            speakCurrent()
        }
        invalidateState()
        emit()
    }

    fun currentState(): SpeechState {
        val item = nav.item
        return SpeechState(
            status = when {
                nav.items.isEmpty() || ended -> "idle"
                playing -> "playing"
                else -> "paused"
            },
            entryId = item?.entryId,
            title = item?.title ?: "",
            itemIndex = nav.index,
            itemCount = nav.items.size,
            chunk = nav.chunk,
            block = nav.block,
            blockCount = item?.chunks?.size ?: 0,
            rate = rate,
        )
    }

    private fun emit() {
        onStateChanged?.invoke(currentState())
    }

    override fun getState(): State {
        val playbackState = when {
            nav.items.isEmpty() || ended -> Player.STATE_ENDED
            !ttsReady && initializing -> Player.STATE_BUFFERING
            else -> Player.STATE_READY
        }
        return State.Builder()
            .setAvailableCommands(commands)
            .setPlayWhenReady(playing, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
            .setPlaybackState(playbackState)
            .setPlaybackParameters(PlaybackParameters(rate, 1f))
            .setIsLoading(initializing)
            .build()
    }

    override fun handleSetPlayWhenReady(playing: Boolean): com.google.common.util.concurrent.ListenableFuture<*> {
        this.playing = playing && nav.items.isNotEmpty()
        if (this.playing) {
            ensureTts()
            speakCurrent()
        } else {
            tts?.stop()
            currentUtterance = null
        }
        invalidateState()
        emit()
        return com.google.common.util.concurrent.Futures.immediateVoidFuture()
    }

    override fun handlePrepare(): com.google.common.util.concurrent.ListenableFuture<*> {
        ensureTts()
        invalidateState()
        emit()
        return com.google.common.util.concurrent.Futures.immediateVoidFuture()
    }

    override fun handleStop(): com.google.common.util.concurrent.ListenableFuture<*> {
        playing = false
        tts?.stop()
        currentUtterance = null
        invalidateState()
        emit()
        return com.google.common.util.concurrent.Futures.immediateVoidFuture()
    }

    override fun handleSeek(mediaItemIndex: Int, positionMs: Long, seekCommand: Int): com.google.common.util.concurrent.ListenableFuture<*> {
        when (seekCommand) {
            Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM, Player.COMMAND_SEEK_TO_NEXT ->
                nav.skip(itemsCount = 1)
            Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM, Player.COMMAND_SEEK_TO_PREVIOUS ->
                nav.skip(itemsCount = -1)
            Player.COMMAND_SEEK_TO_MEDIA_ITEM -> {
                if (mediaItemIndex in nav.items.indices) {
                    nav.skip(itemsCount = mediaItemIndex - nav.index)
                    ended = false
                }
            }
        }
        if (playing) {
            tts?.stop()
            speakCurrent()
        }
        invalidateState()
        emit()
        return com.google.common.util.concurrent.Futures.immediateVoidFuture()
    }

    override fun handleSetPlaybackParameters(playbackParameters: PlaybackParameters): com.google.common.util.concurrent.ListenableFuture<*> {
        rate = playbackParameters.speed.coerceIn(0.5f, 2f)
        tts?.setSpeechRate(rate)
        // speechSetRate restarts the current chunk.
        if (playing) {
            tts?.stop()
            speakCurrent()
        }
        invalidateState()
        emit()
        return com.google.common.util.concurrent.Futures.immediateVoidFuture()
    }

    /** Sets the rate (0.5..2) and restarts the current chunk, per the contract. */
    fun setRate(newRate: Float) {
        setPlaybackParameters(PlaybackParameters(newRate.coerceIn(0.5f, 2f), 1f))
    }

    /** Paragraph skip: moves by blocks, clamped. */
    fun skipBlocks(blocks: Int) {
        nav.skipBlocks(blocks)
        if (playing) {
            tts?.stop()
            speakCurrent()
        }
        invalidateState()
        emit()
    }

    /** Story skip: moves by items, clamped. */
    fun skipItems(count: Int) {
        nav.skip(itemsCount = count)
        ended = false
        if (playing) {
            tts?.stop()
            speakCurrent()
        }
        invalidateState()
        emit()
    }

    fun stopAll() {
        playing = false
        tts?.stop()
        currentUtterance = null
        invalidateState()
        emit()
    }

    fun shutdownPlayer() {
        try {
            tts?.stop()
            tts?.shutdown()
        } catch (_: Exception) {}
        tts = null
        release()
    }
}
