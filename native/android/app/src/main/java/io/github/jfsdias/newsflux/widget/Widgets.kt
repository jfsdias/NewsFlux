package io.github.jfsdias.newsflux.widget

import android.app.StatusBarManager
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.graphics.drawable.Icon
import android.os.Build
import android.widget.Toast
import androidx.glance.appwidget.updateAll
import io.github.jfsdias.newsflux.R
import io.github.jfsdias.newsflux.tile.ListenTileService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch

object Widgets {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    /** A widget already on screen keeps its composition: this number tells it to read the stories again. */
    internal val version = MutableStateFlow(0)

    private val RECEIVERS = mapOf(
        "essentials" to EssentialsWidgetReceiver::class.java,
        "latest" to LatestWidgetReceiver::class.java,
        "unread" to UnreadWidgetReceiver::class.java,
    )

    /** What the system can add to the Home screen or the quick settings when asked from the app. */
    fun addable(context: Context): List<String> {
        val widgets = if (AppWidgetManager.getInstance(context).isRequestPinAppWidgetSupported) RECEIVERS.keys.toList() else emptyList()
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) widgets + TILE else widgets
    }

    /** The system shows its own confirmation; the owner decides there. */
    fun add(context: Context, kind: String): Boolean {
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

    private const val TILE = "tile"

    fun refreshAll(context: Context) {
        val app = context.applicationContext
        scope.launch { update(app) }
    }

    suspend fun update(context: Context) {
        version.value += 1
        for (widget in listOf(EssentialsWidget(), LatestWidget(), UnreadWidget())) {
            try {
                widget.updateAll(context)
            } catch (_: Exception) {
                // One widget that cannot be drawn must not stop the others.
            }
        }
    }
}
