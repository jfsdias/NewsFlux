package io.github.jfsdias.newsflux.listen

import android.app.Notification
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.media.AudioManager
import android.os.Bundle
import androidx.annotation.OptIn
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.CommandButton
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionError
import androidx.media3.session.SessionResult
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import io.github.jfsdias.newsflux.MainActivity
import io.github.jfsdias.newsflux.R
import io.github.jfsdias.newsflux.core.SpeechItems
import io.github.jfsdias.newsflux.core.SpeechNav
import io.github.jfsdias.newsflux.core.SpeechState
import io.github.jfsdias.newsflux.core.Store
import io.github.jfsdias.newsflux.core.Story
import io.github.jfsdias.newsflux.notify.Notifier

/**
 * Keeps the reading voice alive with the screen off, and offers it to the lock screen, headphones,
 * watch and Android Auto. [Listen] starts it; Media3 keeps the notification.
 */
@OptIn(UnstableApi::class)
class ListenService : MediaLibraryService() {

    private lateinit var player: TtsPlayer
    private lateinit var session: MediaLibrarySession

    private val unplugged = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) player.pause()
        }
    }

    override fun onCreate() {
        super.onCreate()
        Notifier(this).ensureChannels()
        setMediaNotificationProvider(
            DefaultMediaNotificationProvider.Builder(this)
                .setChannelId(Notifier.CH_LISTEN)
                .setNotificationId(NOTIFICATION)
                .build()
                .apply { setSmallIcon(R.drawable.ic_stat_newsflux) },
        )
        player = TtsPlayer(this, ::find, ::changed)
        session = MediaLibrarySession.Builder(this, player, Library())
            .setSessionActivity(openReader())
            .setMediaButtonPreferences(buttons(1f))
            .build()
        // Started without a controller (widget, tile, notification): Media3 must know the session.
        addSession(session)
        Listen.player = player
        ContextCompat.registerReceiver(
            this, unplugged, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED,
        )
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession = session

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action
        if (action != ACTION_PLAY && action != ACTION_TOGGLE) return super.onStartCommand(intent, flags, startId)
        // The system wants a notification at once; Media3 replaces it with the player's.
        ServiceCompat.startForeground(this, NOTIFICATION, starting(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
        when {
            action == ACTION_PLAY -> play(Listen.take())
            !player.hasQueue -> play(upNext()?.let { Listen.Request(it, null) })
            player.playWhenReady -> player.pause()
            else -> player.play()
        }
        if (!player.hasQueue) end()
        return START_NOT_STICKY
    }

    private fun play(request: Listen.Request?) {
        if (request == null) return
        player.load(request)
        player.play()
        // Another app kept the sound, a call for instance.
        if (!player.playWhenReady) player.stop()
    }

    private fun upNext(): SpeechNav? =
        Store.of(this).getSnapshot()?.let { SpeechNav(SpeechItems.fromSnapshot(it)) }?.takeIf { it.item != null }

    override fun onTaskRemoved(rootIntent: Intent?) {
        if (!player.playWhenReady) end()
    }

    override fun onDestroy() {
        unregisterReceiver(unplugged)
        Listen.player = null
        Listen.changed(this, SpeechState.IDLE)
        player.release()
        session.release()
        super.onDestroy()
    }

    private fun changed(state: SpeechState) {
        if (state.rate != Listen.state.rate) session.setMediaButtonPreferences(buttons(state.rate))
        Listen.changed(this, state)
        if (state.status == "idle") end()
    }

    private fun end() {
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun starting(): Notification = NotificationCompat.Builder(this, Notifier.CH_LISTEN)
        .setSmallIcon(R.drawable.ic_stat_newsflux)
        .setContentTitle(getString(R.string.app_name))
        .setContentIntent(openReader())
        .setSilent(true)
        .build()

    private fun openReader(): PendingIntent = PendingIntent.getActivity(
        this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    private fun buttons(rate: Float): List<CommandButton> = listOf(
        CommandButton.Builder(CommandButton.ICON_SKIP_BACK)
            .setDisplayName(getString(R.string.listen_paragraph_back))
            .setPlayerCommand(Player.COMMAND_SEEK_BACK)
            .setSlots(CommandButton.SLOT_BACK_SECONDARY, CommandButton.SLOT_OVERFLOW)
            .build(),
        CommandButton.Builder(CommandButton.ICON_SKIP_FORWARD)
            .setDisplayName(getString(R.string.listen_paragraph_forward))
            .setPlayerCommand(Player.COMMAND_SEEK_FORWARD)
            .setSlots(CommandButton.SLOT_FORWARD_SECONDARY, CommandButton.SLOT_OVERFLOW)
            .build(),
        CommandButton.Builder(CommandButton.ICON_PLAYBACK_SPEED)
            .setDisplayName(getString(R.string.listen_speed, rate.toString()))
            .setSessionCommand(SPEED)
            .setSlots(CommandButton.SLOT_OVERFLOW)
            .build(),
    )

    // --- Stories for the car and for "play" with nothing chosen ---

    private fun lists(): Map<String, List<Story>> {
        val snapshot = Store.of(this).getSnapshot()
        val all = snapshot?.let { (it.essentials + it.latest).distinctBy(Story::id) }.orEmpty()
        return linkedMapOf(
            ESSENTIALS to snapshot?.essentials.orEmpty().filter { !it.read },
            LATEST to snapshot?.latest.orEmpty(),
            STARRED to all.filter { it.starred },
        )
    }

    /** One story chosen in a list goes on with the ones after it, as in a music album. */
    private fun find(chosen: List<MediaItem>, startIndex: Int): SpeechNav? {
        val ids = chosen.mapNotNull { storyId(it.mediaId) }
        val lists = lists().values
        val stories = when (ids.size) {
            0 -> return null
            1 -> lists.firstOrNull { list -> list.any { it.id == ids[0] } }.orEmpty()
            else -> ids.mapNotNull { id -> lists.firstNotNullOfOrNull { list -> list.firstOrNull { it.id == id } } }
        }
        val start = ids.getOrNull(startIndex) ?: ids[0]
        val index = stories.indexOfFirst { it.id == start }
        if (index < 0) return null
        return SpeechNav(stories.map { SpeechItems.item(it, "") }, index)
    }

    private fun storyId(mediaId: String): Long? = mediaId.removePrefix(STORY).toLongOrNull()

    private fun folder(id: String, title: String): MediaItem = MediaItem.Builder().setMediaId(id).setMediaMetadata(
        MediaMetadata.Builder().setTitle(title).setIsBrowsable(true).setIsPlayable(false)
            .setMediaType(MediaMetadata.MEDIA_TYPE_FOLDER_MIXED).build(),
    ).build()

    private fun playable(story: Story): MediaItem = MediaItem.Builder().setMediaId("$STORY${story.id}").setMediaMetadata(
        MediaMetadata.Builder().setTitle(story.title).setArtist(story.source).setIsBrowsable(false).setIsPlayable(true)
            .setMediaType(MediaMetadata.MEDIA_TYPE_NEWS).build(),
    ).build()

    private inner class Library : MediaLibrarySession.Callback {

        override fun onConnect(session: MediaSession, controller: MediaSession.ControllerInfo): MediaSession.ConnectionResult {
            // The system, headphones and the car: yes. Any other app: no, it would see what is being read.
            val known = controller.isTrusted || controller.packageName == packageName || controller.packageName in CARS
            if (!known) return MediaSession.ConnectionResult.reject()
            return MediaSession.ConnectionResult.AcceptedResultBuilder(session)
                .setAvailableSessionCommands(
                    MediaSession.ConnectionResult.DEFAULT_SESSION_AND_LIBRARY_COMMANDS.buildUpon().add(SPEED).build(),
                )
                .build()
        }

        override fun onCustomCommand(
            session: MediaSession, controller: MediaSession.ControllerInfo, customCommand: SessionCommand, args: Bundle,
        ): ListenableFuture<SessionResult> {
            if (customCommand != SPEED) return Futures.immediateFuture(SessionResult(SessionError.ERROR_NOT_SUPPORTED))
            val now = player.playbackParameters.speed
            player.setPlaybackSpeed(RATES.firstOrNull { it > now + 0.01f } ?: RATES.first())
            return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
        }

        override fun onGetLibraryRoot(
            session: MediaLibrarySession, browser: MediaSession.ControllerInfo, params: LibraryParams?,
        ): ListenableFuture<LibraryResult<MediaItem>> =
            Futures.immediateFuture(LibraryResult.ofItem(folder(ROOT, getString(R.string.app_name)), params))

        override fun onGetItem(
            session: MediaLibrarySession, browser: MediaSession.ControllerInfo, mediaId: String,
        ): ListenableFuture<LibraryResult<MediaItem>> {
            val story = lists().values.firstNotNullOfOrNull { list -> list.firstOrNull { it.id == storyId(mediaId) } }
            return Futures.immediateFuture(
                if (story == null) LibraryResult.ofError(SessionError.ERROR_BAD_VALUE) else LibraryResult.ofItem(playable(story), null),
            )
        }

        override fun onGetChildren(
            session: MediaLibrarySession, browser: MediaSession.ControllerInfo, parentId: String, page: Int, pageSize: Int,
            params: LibraryParams?,
        ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> {
            val children = if (parentId == ROOT) {
                listOf(
                    folder(ESSENTIALS, getString(R.string.list_essentials)),
                    folder(LATEST, getString(R.string.list_latest)),
                    folder(STARRED, getString(R.string.list_starred)),
                )
            } else {
                lists()[parentId]?.map(::playable)
                    ?: return Futures.immediateFuture(LibraryResult.ofError(SessionError.ERROR_BAD_VALUE))
            }
            val shown = children.drop((page.toLong() * pageSize).coerceIn(0, Int.MAX_VALUE.toLong()).toInt()).take(pageSize)
            return Futures.immediateFuture(LibraryResult.ofItemList(shown, params))
        }

        /** The player itself finds the stories behind the ids. */
        override fun onAddMediaItems(
            mediaSession: MediaSession, controller: MediaSession.ControllerInfo, mediaItems: List<MediaItem>,
        ): ListenableFuture<List<MediaItem>> = Futures.immediateFuture(mediaItems.toList())

        /** "Play" on headphones or in the car with nothing chosen: the Essentials. */
        override fun onPlaybackResumption(
            mediaSession: MediaSession, controller: MediaSession.ControllerInfo, isForPlayback: Boolean,
        ): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
            val lists = lists()
            val next = lists.getValue(ESSENTIALS).ifEmpty { lists.getValue(LATEST).filter { !it.read } }
            if (next.isEmpty()) return Futures.immediateFailedFuture(UnsupportedOperationException("Nothing to read"))
            return Futures.immediateFuture(
                MediaSession.MediaItemsWithStartPosition(next.map(::playable), 0, C.TIME_UNSET),
            )
        }
    }

    companion object {
        const val ACTION_PLAY = "io.github.jfsdias.newsflux.LISTEN"
        const val ACTION_TOGGLE = "io.github.jfsdias.newsflux.TOGGLE"
        private const val NOTIFICATION = 4242
        private const val ROOT = "root"
        private const val ESSENTIALS = "essentials"
        private const val LATEST = "latest"
        private const val STARRED = "starred"
        private const val STORY = "entry/"
        private val SPEED = SessionCommand("io.github.jfsdias.newsflux.SPEED", Bundle.EMPTY)
        private val RATES = listOf(0.75f, 1f, 1.25f, 1.5f, 1.75f, 2f)
        private val CARS = setOf("com.google.android.projection.gearhead", "com.google.android.carassistant")
    }
}
