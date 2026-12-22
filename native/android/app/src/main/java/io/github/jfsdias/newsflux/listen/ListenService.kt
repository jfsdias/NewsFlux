package io.github.jfsdias.newsflux.listen

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes as MediaAudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Bundle
import android.os.Looper
import android.os.PowerManager
import androidx.annotation.OptIn
import androidx.core.content.ContextCompat
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.CommandButton
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import io.github.jfsdias.newsflux.MainActivity
import io.github.jfsdias.newsflux.R
import io.github.jfsdias.newsflux.bridge.BridgeEvents
import io.github.jfsdias.newsflux.core.Snapshot
import io.github.jfsdias.newsflux.core.SpeechItem
import io.github.jfsdias.newsflux.core.SpeechState
import io.github.jfsdias.newsflux.core.SpeechItems
import io.github.jfsdias.newsflux.core.Store
import io.github.jfsdias.newsflux.core.Story
import io.github.jfsdias.newsflux.ml.MlKit
import io.github.jfsdias.newsflux.notify.Notifier
import io.github.jfsdias.newsflux.tile.ListenTileService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONArray

/**
 * MediaLibraryService that reads stories aloud with TextToSpeech. Provides
 * the Android Auto browse tree "Essentials" / "Latest" / "Starred", a media
 * notification and lock-screen controls, audio focus, headphone-removal and
 * Bluetooth button handling (Media3 media buttons), and custom commands for
 * paragraph skip and speed.
 */
@OptIn(UnstableApi::class)
class ListenService : MediaLibraryService() {

    companion object {
        const val ACTION_START = "io.github.jfsdias.newsflux.action.START"
        const val ACTION_TOGGLE = "io.github.jfsdias.newsflux.action.TOGGLE"
        const val ACTION_STOP = "io.github.jfsdias.newsflux.action.STOP"
        const val ACTION_SKIP_BLOCKS = "io.github.jfsdias.newsflux.action.SKIP_BLOCKS"
        const val ACTION_SET_RATE = "io.github.jfsdias.newsflux.action.SET_RATE"
        const val EXTRA_ITEMS = "items"
        const val EXTRA_INDEX = "index"
        const val EXTRA_CHUNK = "chunk"
        const val EXTRA_RATE = "rate"
        const val EXTRA_BLOCKS = "blocks"
        const val CMD_SKIP_BLOCKS = "nf.skipBlocks"
        const val CMD_SKIP_ITEMS = "nf.skipItems"
        const val CMD_SET_RATE = "nf.setRate"
        const val NOTIF_ID = 4242
        const val ROOT = "nf_root"
        const val FOLDER_ESSENTIALS = "nf_essentials"
        const val FOLDER_LATEST = "nf_latest"
        const val FOLDER_STARRED = "nf_starred"

        @Volatile
        var instance: ListenService? = null

        fun state(): SpeechState = instance?.player?.currentState() ?: SpeechState.IDLE

        fun isPlaying(): Boolean = instance?.player?.currentState()?.status == "playing"

        fun start(context: Context, items: List<SpeechItem>, index: Int, chunk: Int, rate: Float) {
            val intent = Intent(context, ListenService::class.java).apply {
                action = ACTION_START
                putExtra(EXTRA_ITEMS, JSONArray().also { a -> items.forEach { a.put(it.toJson()) } }.toString())
                putExtra(EXTRA_INDEX, index)
                putExtra(EXTRA_CHUNK, chunk)
                putExtra(EXTRA_RATE, rate)
            }
            ContextCompat.startForegroundService(context, intent)
        }

        /** Builds SpeechItems from the snapshot (Essentials, falling back to latest) and starts. */
        fun startEssentials(context: Context) {
            val snapshot = Store.of(context).getSnapshot()
            if (snapshot == null) return
            CoroutineScope(Dispatchers.Default).launch {
                val items = SpeechItems.fromSnapshot(snapshot).map { item ->
                    if (item.lang.isEmpty()) {
                        val detected = MlKit.detectLanguage(item.chunks.joinToString(" ") { it.text }.take(500))
                        item.copy(lang = detected)
                    } else item
                }
                start(context, items, 0, 0, 1f)
            }
        }

        fun startEntry(context: Context, entryId: Long?) {
            val snapshot = Store.of(context).getSnapshot() ?: return
            CoroutineScope(Dispatchers.Default).launch {
                val all = snapshot.essentials + snapshot.latest
                val story = if (entryId != null) all.firstOrNull { it.id == entryId } else all.firstOrNull { !it.read }
                if (story != null) {
                    val item = SpeechItems.fromSnapshot(
                        snapshot.copy(
                            essentials = listOf(story),
                            latest = emptyList(),
                        ),
                    ).firstOrNull() ?: return@launch
                    val withLang = if (item.lang.isEmpty()) {
                        item.copy(lang = MlKit.detectLanguage(item.chunks.joinToString(" ") { it.text }.take(500)))
                    } else item
                    start(context, listOf(withLang), 0, 0, 1f)
                } else startEssentials(context)
            }
        }

        /** Tile / shortcut toggle: play/pause when running, otherwise start the Essentials. */
        fun toggle(context: Context) {
            val inst = instance
            if (inst != null && inst.player.nav.items.isNotEmpty()) {
                if (inst.player.currentState().status == "playing") inst.player.pause() else inst.player.play()
            } else {
                startEssentials(context)
            }
        }

        fun stop(context: Context) {
            ContextCompat.startForegroundService(context, Intent(context, ListenService::class.java).setAction(ACTION_STOP))
        }
    }

    lateinit var player: TtsPlayer
    private var session: MediaLibrarySession? = null
    private var audioManager: AudioManager? = null
    private var focusRequest: AudioFocusRequest? = null
    private var pausedByFocus = false
    private var wakeLock: PowerManager.WakeLock? = null

    private val noisyReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) player.pause()
        }
    }

    private val libraryCallback = object : MediaLibrarySession.Callback {
        override fun onGetLibraryRoot(
            session: MediaLibrarySession,
            controller: MediaSession.ControllerInfo,
            params: MediaLibraryService.LibraryParams?,
        ): ListenableFuture<LibraryResult<MediaItem>> {
            val root = MediaItem.Builder()
                .setMediaId(ROOT)
                .setMediaMetadata(
                    MediaMetadata.Builder()
                        .setTitle("NewsFlux")
                        .setIsBrowsable(true)
                        .setIsPlayable(false)
                        .build(),
                )
                .build()
            return Futures.immediateFuture(LibraryResult.ofItem(root, null))
        }

        override fun onGetItem(
            session: MediaLibrarySession,
            controller: MediaSession.ControllerInfo,
            mediaId: String,
        ): ListenableFuture<LibraryResult<MediaItem>> {
            val item = itemFor(mediaId) ?: folderFor(mediaId) ?: rootItem()
            return Futures.immediateFuture(LibraryResult.ofItem(item, null))
        }

        override fun onGetChildren(
            session: MediaLibrarySession,
            controller: MediaSession.ControllerInfo,
            parentId: String,
            page: Int,
            pageSize: Int,
            params: MediaLibraryService.LibraryParams?,
        ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> {
            val children = when (parentId) {
                ROOT -> listOf(folderFor(FOLDER_ESSENTIALS)!!, folderFor(FOLDER_LATEST)!!, folderFor(FOLDER_STARRED)!!)
                FOLDER_ESSENTIALS -> snapshot()?.essentials?.filter { !it.read }?.map { storyItem(it) } ?: emptyList()
                FOLDER_LATEST -> snapshot()?.latest?.map { storyItem(it) } ?: emptyList()
                FOLDER_STARRED -> snapshot()?.let { s -> (s.essentials + s.latest).filter { it.starred }.map { storyItem(it) } } ?: emptyList()
                else -> emptyList()
            }
            return Futures.immediateFuture(LibraryResult.ofItemList(ImmutableList.copyOf(children), null))
        }

        override fun onSetMediaItems(
            session: MediaSession,
            controller: MediaSession.ControllerInfo,
            mediaItems: List<MediaItem>,
            startIndex: Int,
            startPositionMs: Long,
        ): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
            val snap = snapshot()
            val ids = mediaItems.mapNotNull { it.mediaId.removePrefix("entry/").toLongOrNull() }
            val stories = snap?.let { s -> (s.essentials + s.latest).filter { it.id in ids } } ?: emptyList()
            val items = SpeechItems.fromSnapshot(
                Snapshot("", snap?.unread ?: 0, stories, emptyList()),
            )
            CoroutineScope(Dispatchers.Default).launch {
                val withLang = items.map { item ->
                    if (item.lang.isEmpty()) item.copy(lang = MlKit.detectLanguage(item.chunks.joinToString(" ") { it.text }.take(500))) else item
                }
                start(this@ListenService, withLang, startIndex.coerceAtLeast(0), 0, 1f)
            }
            return Futures.immediateFuture(
                MediaSession.MediaItemsWithStartPosition(mediaItems, startIndex, startPositionMs),
            )
        }

        override fun onCustomCommand(
            session: MediaSession,
            controller: MediaSession.ControllerInfo,
            customCommand: SessionCommand,
            args: Bundle,
        ): ListenableFuture<SessionResult> {
            when (customCommand.customAction) {
                CMD_SKIP_BLOCKS -> player.skipBlocks(args.getInt("blocks", 1))
                CMD_SKIP_ITEMS -> player.skipItems(args.getInt("items", 1))
                CMD_SET_RATE -> player.setRate(args.getFloat("rate", 1f))
            }
            return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
        }
    }

    private fun rootItem(): MediaItem = MediaItem.Builder()
        .setMediaId(ROOT)
        .setMediaMetadata(MediaMetadata.Builder().setTitle("NewsFlux").setIsBrowsable(true).build())
        .build()

    private fun folderFor(id: String): MediaItem? {
        val name = when (id) {
            FOLDER_ESSENTIALS -> "Essentials"
            FOLDER_LATEST -> "Latest"
            FOLDER_STARRED -> "Starred"
            else -> return null
        }
        return MediaItem.Builder()
            .setMediaId(id)
            .setMediaMetadata(MediaMetadata.Builder().setTitle(name).setIsBrowsable(true).setIsPlayable(false).build())
            .build()
    }

    private fun itemFor(mediaId: String): MediaItem? {
        val id = mediaId.removePrefix("entry/").toLongOrNull() ?: return null
        val story = snapshot()?.let { s -> (s.essentials + s.latest).firstOrNull { it.id == id } } ?: return null
        return storyItem(story)
    }

    private fun storyItem(story: Story): MediaItem = MediaItem.Builder()
        .setMediaId("entry/${story.id}")
        .setMediaMetadata(
            MediaMetadata.Builder()
                .setTitle(story.title)
                .setArtist(story.source)
                .setIsBrowsable(false)
                .setIsPlayable(true)
                .build(),
        )
        .build()

    private fun snapshot(): Snapshot? = Store.of(this).getSnapshot()

    override fun onCreate() {
        super.onCreate()
        instance = this
        Notifier(this).ensureChannels()
        setMediaNotificationProvider(ListenNotificationProvider(this))
        player = TtsPlayer(this, Looper.getMainLooper())
        player.onStateChanged = { state ->
            BridgeEvents.speechState(state)
            ListenTileService.refreshTile(this)
            if (state.status == "idle") stopForeground(STOP_FOREGROUND_REMOVE)
            updateWakeLock(state.status == "playing")
        }
        audioManager = getSystemService(AUDIO_SERVICE) as AudioManager
        registerReceiver(noisyReceiver, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession {
        val pi = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java).apply {
                setAction(Intent.ACTION_VIEW)
                putExtra(Notifier.EXTRA_ROUTE, "/")
                putExtra(Notifier.EXTRA_ACTION, "listen")
                setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val s = MediaLibrarySession.Builder(this, player, libraryCallback)
            .setSessionActivity(pi)
            .build()
        session = s
        return s
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START -> {
                val itemsJson = intent.getStringExtra(EXTRA_ITEMS) ?: "[]"
                val arr = JSONArray(itemsJson)
                val items = List(arr.length()) { SpeechItem.fromJson(arr.getJSONObject(it)) }
                player.setQueue(
                    items,
                    intent.getIntExtra(EXTRA_INDEX, 0),
                    intent.getIntExtra(EXTRA_CHUNK, 0),
                    true,
                )
                player.setRate(intent.getFloatExtra(EXTRA_RATE, 1f))
                requestFocus()
            }
            ACTION_TOGGLE -> toggle(this)
            ACTION_STOP -> player.stopAll()
            ACTION_SKIP_BLOCKS -> player.skipBlocks(intent.getIntExtra(EXTRA_BLOCKS, 1))
            ACTION_SET_RATE -> player.setRate(intent.getFloatExtra(EXTRA_RATE, 1f))
            else -> {}
        }
        return super.onStartCommand(intent, flags, startId)
    }

    private fun requestFocus() {
        val am = audioManager ?: return
        if (android.os.Build.VERSION.SDK_INT >= 26) {
            val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(
                    MediaAudioAttributes.Builder()
                        .setUsage(MediaAudioAttributes.USAGE_MEDIA)
                        .setContentType(MediaAudioAttributes.CONTENT_TYPE_SPEECH)
                        .build(),
                )
                .setOnAudioFocusChangeListener { change ->
                    when (change) {
                        AudioManager.AUDIOFOCUS_LOSS -> player.pause()
                        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                            pausedByFocus = player.currentState().status == "playing"
                            player.pause()
                        }
                        AudioManager.AUDIOFOCUS_GAIN -> if (pausedByFocus) { pausedByFocus = false; player.play() }
                    }
                }
                .build()
            focusRequest = req
            am.requestAudioFocus(req)
        } else {
            @Suppress("DEPRECATION")
            am.requestAudioFocus(
                { change ->
                    when (change) {
                        AudioManager.AUDIOFOCUS_LOSS -> player.pause()
                        AudioManager.AUDIOFOCUS_GAIN -> if (pausedByFocus) { pausedByFocus = false; player.play() }
                    }
                },
                AudioManager.STREAM_MUSIC,
                AudioManager.AUDIOFOCUS_GAIN,
            )
        }
    }

    private fun updateWakeLock(on: Boolean) {
        if (on) {
            if (wakeLock == null) {
                wakeLock = (getSystemService(POWER_SERVICE) as PowerManager)
                    .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "newsflux:listen")
            }
            if (!wakeLock!!.isHeld) wakeLock!!.acquire()
        } else {
            wakeLock?.let { if (it.isHeld) it.release() }
        }
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        if (player.currentState().status != "playing") stopSelf()
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        instance = null
        try {
            unregisterReceiver(noisyReceiver)
        } catch (_: Exception) {}
        if (android.os.Build.VERSION.SDK_INT >= 26) {
            focusRequest?.let { audioManager?.abandonAudioFocusRequest(it) }
        } else {
            @Suppress("DEPRECATION")
            audioManager?.abandonAudioFocus(null)
        }
        updateWakeLock(false)
        player.shutdownPlayer()
        session = null
        super.onDestroy()
    }
}
