package io.github.jfsdias.newsflux.core

import android.content.Context

/**
 * Mark read / star from outside the reader (widget, notification, tile).
 * The snapshot changes at once; the change is queued (latest value per
 * story and field wins, at most 200) and sent right away when possible.
 */
object Changes {

    fun apply(
        context: Context,
        ids: Set<Long>,
        read: Boolean? = null,
        starred: Boolean? = null,
        emit: (ids: Set<Long>, read: Boolean?, starred: Boolean?) -> Unit = { _, _, _ -> },
    ) {
        if (ids.isEmpty() || (read == null && starred == null)) return
        val store = Store.of(context)
        synchronized(Store.LOCK) {
            for (id in ids) store.change(Change(id, read, starred))
        }
        Refresher(context).flushQueue()
        emit(ids, read, starred)
    }
}
