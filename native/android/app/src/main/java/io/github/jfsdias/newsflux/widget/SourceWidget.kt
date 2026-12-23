package io.github.jfsdias.newsflux.widget

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.glance.layout.ContentScale
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.action.Action
import androidx.glance.action.ActionParameters
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.provideContent
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.appWidgetBackground
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.state.getAppWidgetState
import androidx.glance.appwidget.state.updateAppWidgetState
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.state.PreferencesGlanceStateDefinition
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import io.github.jfsdias.newsflux.R
import io.github.jfsdias.newsflux.core.Credentials
import io.github.jfsdias.newsflux.core.SourceIcons
import io.github.jfsdias.newsflux.core.SourceStories
import io.github.jfsdias.newsflux.core.Store
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * The Home screen widget of ONE source the owner picks, as docs/native-bridge.md.
 * The choice lives in the widget's own Glance state (id and title). The kept
 * answer is drawn at once; the fresh one comes after, off the drawing path.
 */
class SourceWidget : GlanceAppWidget() {

    override val sizeMode: SizeMode = SizeMode.Responsive(setOf(WidgetSizes.NARROW, WidgetSizes.WIDE))
    override val stateDefinition = PreferencesGlanceStateDefinition

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val prefs = getAppWidgetState<Preferences>(context, PreferencesGlanceStateDefinition, id)
        val sourceId = prefs[STATE_ID]?.takeIf { it > 0 } ?: 0L
        val title = prefs[STATE_TITLE] ?: ""
        val store = Store.of(context)
        val signedIn = store.getSessionBlob() != null
        val answer = if (sourceId > 0) SourceStories.kept(store, sourceId) else null
        // The icon is asked for after the widget is drawn, never before it.
        if (sourceId > 0) SourceIcons.ensure(context, sourceId) { update(context, id) }
        val widget = this
        provideContent {
            GlanceTheme {
                Column(
                    GlanceModifier.fillMaxSize().appWidgetBackground().background(GlanceTheme.colors.widgetBackground)
                        .cornerRadius(android.R.dimen.system_app_widget_background_radius).padding(horizontal = 4.dp),
                ) {
                    when {
                        !signedIn -> Message(R.string.widget_signed_out, openLink("home"))
                        sourceId <= 0 -> Message(R.string.widget_choose_source, configureAction(context, id))
                        answer == null -> Message(R.string.widget_loading, openLink("feed/$sourceId"))
                        answer.gone -> Message(R.string.widget_source_gone, configureAction(context, id))
                        answer.stories.isEmpty() -> Message(R.string.widget_nothing_unread, openLink("feed/$sourceId"))
                        else -> {
                            SourceHeader(context, sourceId, title, answer.total)
                            StoryRows(context, id, widget, answer.stories, { "feed/${it.feedId}/entry/${it.id}" }, showSource = false)
                        }
                    }
                }
            }
        }
    }

    /** Icon, whole source title and unread total; a tap opens the source. */
    @Composable
    private fun SourceHeader(context: Context, sourceId: Long, title: String, total: Int) {
        val icon = remember(sourceId, title) {
            SourceIcons.cached(context, sourceId) ?: SourceIcons.fallback(title)
        }
        Row(GlanceModifier.fillMaxWidth().padding(start = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Image(
                ImageProvider(icon), null,
                GlanceModifier.size(28.dp).cornerRadius(14.dp).padding(end = 8.dp),
                contentScale = ContentScale.Crop,
            )
            Text(
                title,
                GlanceModifier.defaultWeight().padding(vertical = 12.dp).clickable(openLink("feed/$sourceId")),
                TextStyle(GlanceTheme.colors.onSurface, 16.sp, FontWeight.Bold),
            )
            Text("$total", GlanceModifier.padding(end = 4.dp), TextStyle(GlanceTheme.colors.onSurfaceVariant, 14.sp))
            IconButton(R.drawable.ic_refresh, R.string.widget_refresh, actionRunCallback<SourceRefreshAction>())
        }
    }

    companion object {
        val STATE_ID = longPreferencesKey("source_id")
        val STATE_TITLE = stringPreferencesKey("source_title")
    }
}

/** Opens the configuration screen of this widget instance. */
private fun configureAction(context: Context, glanceId: GlanceId): Action {
    val appWidgetId = GlanceAppWidgetManager(context).getAppWidgetId(glanceId)
    return actionStartActivity(
        Intent(context, SourceWidgetActivity::class.java).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId),
    )
}

/** The source a widget instance shows, or null when none was chosen. */
suspend fun chosenSource(context: Context, glanceId: GlanceId): Pair<Long, String>? {
    val prefs = getAppWidgetState<Preferences>(context, PreferencesGlanceStateDefinition, glanceId)
    val id = prefs[SourceWidget.STATE_ID]?.takeIf { it > 0 } ?: return null
    return id to (prefs[SourceWidget.STATE_TITLE] ?: "")
}

/** Saves the choice of a widget instance, redraws it and asks for fresh stories. */
suspend fun chooseSource(context: Context, glanceId: GlanceId, id: Long, title: String) {
    updateAppWidgetState(context, glanceId) { prefs ->
        prefs[SourceWidget.STATE_ID] = id
        prefs[SourceWidget.STATE_TITLE] = title
    }
    SourceWidget().update(context, glanceId)
    refreshSource(context, glanceId)
}

/** Loads the fresh answer of this widget's source, off the drawing path, then redraws. */
fun refreshSource(context: Context, glanceId: GlanceId) {
    val app = context.applicationContext
    CoroutineScope(Dispatchers.Default).launch {
        val chosen = chosenSource(app, glanceId) ?: return@launch
        val store = Store.of(app)
        SourceStories.load(store, chosen.first, session = { Credentials(app).load() })
        SourceWidget().update(app, glanceId)
    }
}

class SourceWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = SourceWidget()

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        super.onUpdate(context, appWidgetManager, appWidgetIds)
        // Fresh stories after the system drew the widget; the kept answer is already on screen.
        val app = context.applicationContext
        CoroutineScope(Dispatchers.Default).launch {
            for (appWidgetId in appWidgetIds) {
                refreshSource(app, GlanceAppWidgetManager(app).getGlanceIdBy(appWidgetId))
            }
        }
    }
}

/** The refresh button of a source widget: reload this source. */
class SourceRefreshAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        refreshSource(context, glanceId)
    }
}
