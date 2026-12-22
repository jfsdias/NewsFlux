package io.github.jfsdias.newsflux.core

import android.content.Context
import io.github.jfsdias.newsflux.bridge.BridgeEvents
import io.github.jfsdias.newsflux.notify.Notifier
import io.github.jfsdias.newsflux.notify.RefreshWorker
import io.github.jfsdias.newsflux.widget.Widgets
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Reading and saving from a widget or a notification, with the reader closed or open. */
object Outside {

    suspend fun change(context: Context, id: Long, read: Boolean? = null, starred: Boolean? = null) {
        withContext(Dispatchers.IO) { Store.of(context).change(Change(id, read, starred)) }
        if (read == true) Notifier(context).cancelFor(id)
        BridgeEvents.deliverChanges(context)
        Widgets.update(context)
        // Sent now, or as soon as there is a connection.
        RefreshWorker.sendChanges(context)
    }
}
