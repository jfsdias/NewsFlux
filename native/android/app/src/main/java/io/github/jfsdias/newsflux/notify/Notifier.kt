package io.github.jfsdias.newsflux.notify

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import android.annotation.SuppressLint
import androidx.core.app.NotificationManagerCompat
import io.github.jfsdias.newsflux.intents.LinkActivity
import io.github.jfsdias.newsflux.R
import io.github.jfsdias.newsflux.core.Refresher
import io.github.jfsdias.newsflux.core.Snapshot
import io.github.jfsdias.newsflux.core.SpeechItems.upNext
import io.github.jfsdias.newsflux.core.Store
import io.github.jfsdias.newsflux.core.TroubleRecord
import io.github.jfsdias.newsflux.core.Story

/**
 * Local notifications per the bridge contract: channels new-stories, digest and
 * listen (low importance), actions Save / Mark as read / Listen, grouping with
 * a summary, tap opens /entry/<id>.
 */
@SuppressLint("MissingPermission") // canPost() checks areNotificationsEnabled()
class Notifier(private val context: Context) {

    companion object {
        const val CH_NEW = "new-stories"
        const val CH_DIGEST = "digest"
        const val CH_LISTEN = "listen"
        const val GROUP_NEW = "newsflux_new_stories"
        const val EXTRA_ROUTE = "nf_route"
        const val EXTRA_ACTION = "nf_action"
        const val EXTRA_ENTRY_ID = "nf_entry_id"
        const val EXTRA_NOTIF_ID = "nf_notif_id"
        const val EXTRA_ACT = "nf_act"
        const val EXTRA_STORY = "nf_story"
        const val ACT_SAVE = "save"
        const val ACT_READ = "read"
        const val ACT_LISTEN = "listen"
        const val ACT_DISMISS = "dismiss"
        private const val MAX_SINGLE = 3
        private const val MAX_TITLES = 6
        private const val PICTURE_SIDE = 192
        private const val FIRST_STORY_ID = 100_000
        private const val GROUP_ID = 99_999
        private const val MORE_ID = 99_996

        private fun notificationId(entryId: Long) = FIRST_STORY_ID + entryId.toInt()

        /** A short answer says nothing about stories older than its oldest one. */
        fun noLongerUnread(shown: List<Long>, unread: Set<Long>, complete: Boolean): List<Long> {
            val oldest = unread.minOrNull()
            return shown.filter { it !in unread && (complete || (oldest != null && it > oldest)) }
        }

        /** Content text and expanded titles for the digest notification. */
        fun digestText(snapshot: Snapshot, hideCounts: Boolean): Pair<String, String> {
            val invitation = "Open NewsFlux to see what is new."
            val content = if (hideCounts) invitation else "${snapshot.unread} unread"
            // The stories the iPhone lists too: the unread Essentials, else the newest unread.
            val titles = snapshot.upNext().take(3).joinToString("\n") { it.title }
            // The phone holds only some of the unread stories: without one to name, it still says so.
            return content to titles.ifEmpty { if (snapshot.unread > 0) invitation else "Nothing new" }
        }
    }

    fun ensureChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH_NEW, "New stories", NotificationManager.IMPORTANCE_DEFAULT))
        nm.createNotificationChannel(NotificationChannel(CH_DIGEST, "Digest", NotificationManager.IMPORTANCE_DEFAULT))
        nm.createNotificationChannel(NotificationChannel(CH_LISTEN, "Listen", NotificationManager.IMPORTANCE_LOW))
    }

    private fun contentIntent(route: String, action: String, entryId: Long? = null, notifId: Int = 0): PendingIntent {
        val intent = Intent(context, LinkActivity::class.java).apply {
            setAction(Intent.ACTION_VIEW)
            putExtra(EXTRA_ROUTE, route)
            putExtra(EXTRA_ACTION, action)
            if (entryId != null) putExtra(EXTRA_ENTRY_ID, entryId)
            setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        return PendingIntent.getActivity(
            context, notifId + route.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    /** One per button and notification: the system tells them apart by the action and the number. */
    private fun actionIntent(act: String, notifId: Int, story: Story? = null): PendingIntent {
        val intent = Intent(context, NotifActionReceiver::class.java).apply {
            action = "io.github.jfsdias.newsflux.NOTIF_ACTION.$act"
            putExtra(EXTRA_ACT, act)
            putExtra(EXTRA_NOTIF_ID, notifId)
            if (story != null) putExtra(EXTRA_ENTRY_ID, story.id)
            // It may be read long after newer stories took its place in the snapshot.
            if (story != null && act == ACT_LISTEN) putExtra(EXTRA_STORY, story.toJson().toString())
        }
        return PendingIntent.getBroadcast(
            context, notifId, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun canPost(): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            NotificationManagerCompat.from(context).areNotificationsEnabled()

    private fun storyNotification(story: Story, notifId: Int): android.app.Notification {
        val b = NotificationCompat.Builder(context, CH_NEW)
            .setSmallIcon(R.drawable.ic_stat_newsflux)
            .setContentTitle(story.title)
            .setContentText(story.source)
            .setStyle(NotificationCompat.BigTextStyle().bigText(story.excerpt.take(300)))
            .setContentIntent(contentIntent("/entry/${story.id}", "", story.id, notifId))
            .setDeleteIntent(actionIntent(ACT_DISMISS, notifId))
            .setAutoCancel(true)
            .setGroup(GROUP_NEW)
            .setLargeIcon(Pictures.load(story.image, PICTURE_SIDE))
            .addAction(0, "Save", actionIntent(ACT_SAVE, notifId, story))
            .addAction(0, "Mark as read", actionIntent(ACT_READ, notifId, story))
            .addAction(0, "Listen", actionIntent(ACT_LISTEN, notifId, story))
        return b.build()
    }

    /** What a refresh brought: new stories to tell, and stories read elsewhere to take back. */
    fun announce(refresh: Refresher.Outcome.Ok) {
        val settings = Store.of(context).getSettings()
        cancelRead(refresh.entries.map { it.id }.toSet(), refresh.complete)
        if (settings.enabled && settings.newStories) {
            notifyNewStories(refresh.newStories, settings.feedIds.toSet())
        }
    }

    /** At most 3 single notifications; the others share one with their titles. */
    @SuppressLint("MissingPermission")
    fun notifyNewStories(stories: List<Story>, feedIds: Set<Long>) {
        val filtered = stories.filter { it.feedId in feedIds }
        if (filtered.isEmpty() || !canPostWithNote()) return
        val rest = filtered.drop(MAX_SINGLE)
        if (rest.isNotEmpty()) {
            val titles = NotificationCompat.InboxStyle()
            rest.take(MAX_TITLES).forEach { titles.addLine(it.title) }
            post(
                MORE_ID,
                base(if (rest.size == 1) "1 more new story" else "${rest.size} more new stories")
                    .setContentText(rest.first().title)
                    .setStyle(titles)
                    .build(),
            )
        }
        // The last one sent shows first: the newest story.
        for (story in filtered.take(MAX_SINGLE).reversed()) {
            val id = notificationId(story.id)
            post(id, storyNotification(story, id))
        }
        if (filtered.size > 1) {
            post(
                GROUP_ID,
                base("${filtered.size} new stories")
                    .setSubText("${filtered.size} new stories")
                    .setGroupSummary(true)
                    .build(),
            )
        }
    }

    private fun base(title: String) = NotificationCompat.Builder(context, CH_NEW)
        .setSmallIcon(R.drawable.ic_stat_newsflux)
        .setContentTitle(title)
        .setContentIntent(contentIntent("/catch-up", ""))
        .setGroup(GROUP_NEW)
        .setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN)
        .setAutoCancel(true)

    /** One summary notification: "Stories to catch up on", unread count, up to 3 Essentials titles. */
    @SuppressLint("MissingPermission")
    fun notifyDigest(snapshot: Snapshot) {
        if (!canPostWithNote()) return
        val (contentText, bigText) = digestText(snapshot, Store.of(context).isHideCounts())
        val b = NotificationCompat.Builder(context, CH_DIGEST)
            .setSmallIcon(R.drawable.ic_stat_newsflux)
            .setContentTitle("Stories to catch up on")
            .setContentText(contentText)
            .setStyle(NotificationCompat.BigTextStyle().bigText(bigText))
            .setContentIntent(contentIntent("/catch-up", ""))
            .setAutoCancel(true)
        post(99_998, b.build())
    }

    /** One local notification now with the newest story of the snapshot. */
    @SuppressLint("MissingPermission")
    fun testNotification(snapshot: Snapshot) {
        if (!canPostWithNote()) return
        val newest = snapshot.latest.firstOrNull() ?: snapshot.essentials.firstOrNull()
        if (newest != null) {
            post(99_997, storyNotification(newest, 99_997))
        } else {
            val b = NotificationCompat.Builder(context, CH_NEW)
                .setSmallIcon(R.drawable.ic_stat_newsflux)
                .setContentTitle("NewsFlux")
                .setContentText("No stories yet")
                .setContentIntent(contentIntent("/", ""))
                .setAutoCancel(true)
            post(99_997, b.build())
        }
    }

    private fun canPostWithNote(): Boolean {
        val allowed = canPost()
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) {
            TroubleRecord.note(context, TroubleRecord.Area.notification, "REFUSED")
        }
        return allowed
    }

    @SuppressLint("MissingPermission")
    private fun post(id: Int, notification: android.app.Notification) {
        try {
            NotificationManagerCompat.from(context).notify(id, notification)
        } catch (error: Exception) {
            TroubleRecord.failure(context, TroubleRecord.Area.notification, error)
            throw error
        }
    }

    fun cancelFor(entryId: Long) = cancel(notificationId(entryId))

    fun cancel(id: Int) {
        val manager = NotificationManagerCompat.from(context)
        manager.cancel(id)
        // The group's own line must not outlive its stories.
        val group = manager.activeNotifications.filter { it.notification.group == GROUP_NEW }
        if (group.none { it.id != GROUP_ID && it.id != id }) manager.cancel(GROUP_ID)
    }

    /** Removes the notifications of stories that are no longer among the [unread] ones. */
    fun cancelRead(unread: Set<Long>, complete: Boolean) {
        val shown = NotificationManagerCompat.from(context).activeNotifications
            .map { it.id }.filter { it >= FIRST_STORY_ID }.map { (it - FIRST_STORY_ID).toLong() }
        noLongerUnread(shown, unread, complete).forEach { cancelFor(it) }
    }

    fun cancelAll() {
        NotificationManagerCompat.from(context).cancelAll()
    }
}
