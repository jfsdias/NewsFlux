package io.github.jfsdias.newsflux.listen

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.annotation.OptIn
import androidx.core.app.NotificationCompat
import androidx.core.graphics.drawable.IconCompat
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.CommandButton
import androidx.media3.session.MediaNotification
import androidx.media3.session.MediaSession
import com.google.common.collect.ImmutableList
import io.github.jfsdias.newsflux.MainActivity
import io.github.jfsdias.newsflux.R
import io.github.jfsdias.newsflux.notify.Notifier

/**
 * Media notification for the Listen service on the low-importance "listen"
 * channel, with lock-screen controls: previous story, paragraph back,
 * play/pause, paragraph forward, next story and speed. Paragraph skip and
 * speed are custom commands; they are also delivered to the session.
 */
@OptIn(UnstableApi::class)
class ListenNotificationProvider(private val context: Context) : MediaNotification.Provider {

    override fun createNotification(
        mediaSession: MediaSession,
        mediaButtonPreferences: ImmutableList<CommandButton>,
        actionFactory: MediaNotification.ActionFactory,
        onNotificationChangedCallback: MediaNotification.Provider.Callback,
    ): MediaNotification {
        val player = mediaSession.player
        val tts = player as? TtsPlayer
        val state = tts?.currentState()
        val playing = state?.status == "playing"
        val title = state?.title?.ifEmpty { "NewsFlux" } ?: "NewsFlux"
        val contentIntent = PendingIntent.getActivity(
            context, 1,
            Intent(context, MainActivity::class.java).apply {
                action = Intent.ACTION_VIEW
                putExtra(Notifier.EXTRA_ROUTE, "/")
                putExtra(Notifier.EXTRA_ACTION, "listen")
                setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val icon = IconCompat.createWithResource(context, R.drawable.ic_stat_newsflux)
        val skipBack = actionFactory.createCustomAction(mediaSession, icon, "Previous paragraph", "nf.skipBackBlock", Bundle.EMPTY)
        val prev = actionFactory.createMediaAction(mediaSession, icon, "Previous story", Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
        val playPause = actionFactory.createMediaAction(mediaSession, icon, if (playing) "Pause" else "Play", Player.COMMAND_PLAY_PAUSE)
        val skipForward = actionFactory.createCustomAction(mediaSession, icon, "Next paragraph", "nf.skipForwardBlock", Bundle.EMPTY)
        val next = actionFactory.createMediaAction(mediaSession, icon, "Next story", Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
        val speed = actionFactory.createCustomAction(mediaSession, icon, "Speed", "nf.cycleRate", Bundle.EMPTY)

        val style = androidx.media.app.NotificationCompat.MediaStyle()
            .setShowActionsInCompactView(1, 2, 3)

        val notification = NotificationCompat.Builder(context, Notifier.CH_LISTEN)
            .setSmallIcon(R.drawable.ic_stat_newsflux)
            .setContentTitle(title)
            .setContentText("NewsFlux")
            .setContentIntent(contentIntent)
            .setOngoing(playing)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(true)
            .addAction(skipBack)
            .addAction(prev)
            .addAction(playPause)
            .addAction(skipForward)
            .addAction(next)
            .addAction(speed)
            .setStyle(style)
            .build()
        return MediaNotification(ListenService.NOTIF_ID, notification)
    }

    override fun getNotificationChannelInfo(): MediaNotification.Provider.NotificationChannelInfo =
        MediaNotification.Provider.NotificationChannelInfo(Notifier.CH_LISTEN, "Listen")

    override fun handleCustomCommand(session: MediaSession, action: String, extras: Bundle): Boolean {
        // Custom commands from the notification are delivered to the session callback.
        return false
    }
}
