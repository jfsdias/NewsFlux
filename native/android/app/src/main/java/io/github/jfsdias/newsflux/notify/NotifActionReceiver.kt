package io.github.jfsdias.newsflux.notify

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationManagerCompat
import io.github.jfsdias.newsflux.core.Outside
import io.github.jfsdias.newsflux.listen.Listen
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** The buttons of a story notification. */
class NotifActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        NotificationManagerCompat.from(context).cancel(intent.getIntExtra(Notifier.EXTRA_NOTIF_ID, 0))
        val id = intent.getLongExtra(Notifier.EXTRA_ENTRY_ID, 0)
        if (id <= 0) return
        when (intent.getStringExtra(Notifier.EXTRA_ACT)) {
            Notifier.ACT_LISTEN -> Listen.story(context, id)
            Notifier.ACT_READ -> later { Outside.change(context, id, read = true) }
            Notifier.ACT_SAVE -> later { Outside.change(context, id, starred = true) }
        }
    }

    private fun later(work: suspend () -> Unit) {
        val pending = goAsync()
        CoroutineScope(Dispatchers.Default).launch {
            try {
                work()
            } finally {
                pending.finish()
            }
        }
    }
}
