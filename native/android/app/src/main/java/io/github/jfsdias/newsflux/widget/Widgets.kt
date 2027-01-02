package io.github.jfsdias.newsflux.widget

import android.app.StatusBarManager
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.graphics.drawable.Icon
import android.os.Build
import android.widget.Toast
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.glance.GlanceId
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.updateAll
import io.github.jfsdias.newsflux.R
import io.github.jfsdias.newsflux.core.TroubleRecord
import io.github.jfsdias.newsflux.tile.ListenTileService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch

abstract class RecordedWidget : GlanceAppWidget() {
    override fun onCompositionError(context: Context, glanceId: GlanceId, appWidgetId: Int, throwable: Throwable) {
        TroubleRecord.failure(context, TroubleRecord.Area.widget, throwable)
        super.onCompositionError(context, glanceId, appWidgetId, throwable)
    }
}

object Widgets {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    /** A widget already on screen keeps its composition: this number tells it to read the stories again. */
    internal val version = MutableStateFlow(0)

    /** Tells every widget on screen to read what it shows again; only for real changes. */
    internal fun bump() {
        version.value += 1
    }

    private val RECEIVERS = mapOf(
        "essentials" to EssentialsWidgetReceiver::class.java,
        "latest" to LatestWidgetReceiver::class.java,
        "source" to SourceWidgetReceiver::class.java,
        "unread" to UnreadWidgetReceiver::class.java,
    )

    private const val TILE = "tile"
    private const val SHORTCUT = "shortcut"

    /** What the system can add to the Home screen or the quick settings when asked from the app, in this order. */
    fun addable(context: Context): List<String> {
        val kinds = mutableListOf<String>()
        if (AppWidgetManager.getInstance(context).isRequestPinAppWidgetSupported) kinds.addAll(RECEIVERS.keys)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) kinds.add(TILE)
        // "shortcut" means pinSource works; it is never sent to addItem.
        if (ShortcutManagerCompat.isRequestPinShortcutSupported(context)) kinds.add(SHORTCUT)
        return kinds
    }

    /** The system shows its own confirmation; the owner decides there. */
    fun add(context: Context, kind: String): Boolean {
        if (kind == SHORTCUT) return false
        if (kind == TILE && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.getSystemService(StatusBarManager::class.java).requestAddTileService(
                ComponentName(context, ListenTileService::class.java), context.getString(R.string.tile_listen),
                Icon.createWithResource(context, R.drawable.ic_stat_newsflux), context.mainExecutor,
            ) { result ->
                // The system says nothing when the button is already there.
                if (result == StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED) {
                    Toast.makeText(context, R.string.tile_already_added, Toast.LENGTH_SHORT).show()
                }
            }
            return true
        }
        val receiver = RECEIVERS[kind] ?: return false
        return AppWidgetManager.getInstance(context).requestPinAppWidget(ComponentName(context, receiver), null, null)
    }

    fun refreshAll(context: Context) {
        val app = context.applicationContext
        scope.launch { update(app) }
    }

    suspend fun update(context: Context) {
        version.value += 1
        for (widget in listOf(EssentialsWidget(), LatestWidget(), UnreadWidget())) {
            try {
                widget.updateAll(context)
            } catch (error: Exception) {
                TroubleRecord.failure(context, TroubleRecord.Area.widget, error)
            }
        }
        // The source widgets draw their kept answer at once; their composition loads
        // the fresh one itself, so no widget waits for the network here.
        try {
            val manager = GlanceAppWidgetManager(context)
            for (glanceId in manager.getGlanceIds(SourceWidget::class.java)) {
                try {
                    SourceWidget().update(context, glanceId)
                } catch (error: Exception) {
                    TroubleRecord.failure(context, TroubleRecord.Area.widget, error)
                }
            }
        } catch (error: Exception) {
            TroubleRecord.failure(context, TroubleRecord.Area.widget, error)
        }
    }
}
