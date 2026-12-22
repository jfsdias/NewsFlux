package io.github.jfsdias.newsflux.widget

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import androidx.glance.appwidget.updateAll
import kotlinx.coroutines.launch

/** Reloads every NewsFlux widget. */
object Widgets {

    fun refreshAll(context: Context) {
        CoroutineScope(Dispatchers.Default).launch {
            try {
                EssentialsWidget().updateAll(context)
            } catch (_: Exception) {}
            try {
                UnreadWidget().updateAll(context)
            } catch (_: Exception) {}
        }
    }
}
