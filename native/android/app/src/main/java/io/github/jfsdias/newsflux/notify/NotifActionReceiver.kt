package io.github.jfsdias.newsflux.notify

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationManagerCompat
import io.github.jfsdias.newsflux.bridge.BridgeEvents
import io.github.jfsdias.newsflux.core.Changes
import io.github.jfsdias.newsflux.listen.ListenService

/**
 * Handles notification actions (Save, Mark as read, Listen) and dismissal.
 * Tapping or acting removes the notification.
 */
class NotifActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != "io.github.jfsdias.newsflux.NOTIF_ACTION") return
        val notifId = intent.getIntExtra(Notifier.EXTRA_NOTIF_ID, 0)
        NotificationManagerCompat.from(context).cancel(notifId)
        when (intent.getStringExtra(Notifier.EXTRA_ACT)) {
            Notifier.ACT_DISMISS -> {}
            Notifier.ACT_READ -> {
                val id = intent.getLongExtra(Notifier.EXTRA_ENTRY_ID, -1L)
                if (id > 0) {
                    Changes.apply(context, setOf(id), read = true) { ids, r, s ->
                        BridgeEvents.storiesChanged(ids, r, s)
                    }
                }
            }
            Notifier.ACT_SAVE -> {
                val id = intent.getLongExtra(Notifier.EXTRA_ENTRY_ID, -1L)
                if (id > 0) {
                    Changes.apply(context, setOf(id), starred = true) { ids, r, s ->
                        BridgeEvents.storiesChanged(ids, r, s)
                    }
                }
            }
            Notifier.ACT_LISTEN -> {
                val id = intent.getLongExtra(Notifier.EXTRA_ENTRY_ID, -1L)
                ListenService.startEntry(context, if (id > 0) id else null)
            }
        }
    }
}
