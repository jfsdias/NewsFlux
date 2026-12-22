package io.github.jfsdias.newsflux.widget

import android.content.Context
import androidx.glance.appwidget.updateAll
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch

object Widgets {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    /** A widget already on screen keeps its composition: this number tells it to read the stories again. */
    internal val version = MutableStateFlow(0)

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
