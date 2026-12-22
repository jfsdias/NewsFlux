package io.github.jfsdias.newsflux.widget

import android.content.Context
import android.content.Intent
import androidx.glance.GlanceId
import androidx.glance.action.ActionParameters
import androidx.glance.appwidget.action.ActionCallback
import io.github.jfsdias.newsflux.MainActivity
import io.github.jfsdias.newsflux.bridge.BridgeEvents
import io.github.jfsdias.newsflux.core.Changes
import io.github.jfsdias.newsflux.listen.ListenService
import io.github.jfsdias.newsflux.notify.Notifier
import io.github.jfsdias.newsflux.notify.RefreshWorker

/** Opens a story in the reader. */
class OpenStoryAction(private val entryId: Long) : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val intent = Intent(context, MainActivity::class.java).apply {
            setAction(Intent.ACTION_VIEW)
            putExtra(Notifier.EXTRA_ROUTE, "/entry/$entryId")
            putExtra(Notifier.EXTRA_ACTION, "")
            setFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        context.startActivity(intent)
    }
}

class OpenHomeAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val intent = Intent(context, MainActivity::class.java).apply {
            setAction(Intent.ACTION_VIEW)
            setFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        context.startActivity(intent)
    }
}

/** Marks a story as read: snapshot changes at once, request is queued if offline. */
class MarkReadAction(private val entryId: Long) : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        Changes.apply(context, setOf(entryId), read = true) { ids, r, s -> BridgeEvents.storiesChanged(ids, r, s) }
        Notifier(context).cancelFor(entryId)
        Widgets.refreshAll(context)
    }
}

/** Saves (stars) a story. */
class SaveStoryAction(private val entryId: Long) : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        Changes.apply(context, setOf(entryId), starred = true) { ids, r, s -> BridgeEvents.storiesChanged(ids, r, s) }
        Widgets.refreshAll(context)
    }
}

/** Starts listening to the Essentials. */
class ListenAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        ListenService.startEssentials(context)
    }
}

/** Triggers a background refresh now. */
class RefreshAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        RefreshWorker.enqueueNow(context)
        Widgets.refreshAll(context)
    }
}
