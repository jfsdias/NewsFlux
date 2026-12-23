package io.github.jfsdias.newsflux.widget

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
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
import androidx.glance.LocalSize
import androidx.glance.currentState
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
import androidx.glance.layout.ContentScale
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.state.PreferencesGlanceStateDefinition
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import io.github.jfsdias.newsflux.R
import io.github.jfsdias.newsflux.core.Credentials
import io.github.jfsdias.newsflux.core.SourceAnswer
import io.github.jfsdias.newsflux.core.SourceIcons
import io.github.jfsdias.newsflux.core.SourceStories
import io.github.jfsdias.newsflux.core.Store
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * The Home screen widget of ONE source the owner picks, as docs/native-bridge.md.
 * The choice lives in the widget's own Glance state (id and title). Everything is
 * read inside the composition, keyed on [Widgets.version], so a widget already
 * on screen sees a new choice, answer, icon or picture without provideGlance
 * running again. The fresh answer is loaded inside the composition's own session,
 * which the system keeps alive while the widget is drawn; the kept answer is on
 * screen at once.
 */
class SourceWidget : GlanceAppWidget() {

    override val sizeMode: SizeMode = SizeMode.Responsive(setOf(WidgetSizes.NARROW, WidgetSizes.WIDE))
    override val stateDefinition = PreferencesGlanceStateDefinition

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        provideContent {
            GlanceTheme {
                // While a Glance session is alive, update() only recomposes: read the
                // choice and everything from the Store here, not before provideContent.
                val prefs = currentState<Preferences>()
                val sourceId = prefs[STATE_ID]?.takeIf { it > 0 } ?: 0L
                val savedTitle = prefs[STATE_TITLE] ?: ""
                val version by Widgets.version.collectAsState()
                val data = remember(version, sourceId) {
                    val store = Store.of(context)
                    SourceData(
                        signedIn = store.getSessionBlob() != null,
                        answer = if (sourceId > 0) SourceStories.kept(store, sourceId) else null,
                        // The title published now, else the one saved with the choice.
                        title = store.getSources().firstOrNull { it.id == sourceId }?.title ?: savedTitle,
                    )
                }
                var failed by remember(sourceId) { mutableStateOf(false) }
                LaunchedEffect(sourceId, version) {
                    if (sourceId <= 0 || !data.signedIn) return@LaunchedEffect
                    failed = false
                    // This cannot loop: the version rises only when the kept answer, the
                    // icon or a picture really changed, and a kept answer younger than
                    // 10 seconds is returned as it is, so the run after a change
                    // changes nothing. With no network, a refused session, many widgets
                    // (one request per source per window) or pictures that fail,
                    // nothing changes and the effect ends by itself.
                    val loaded = withContext(Dispatchers.IO) { loadSource(context, sourceId) }
                    failed = loaded.answer == null
                    if (loaded.changed) Widgets.bump()
                }
                Column(
                    GlanceModifier.fillMaxSize().appWidgetBackground().background(GlanceTheme.colors.widgetBackground)
                        .cornerRadius(android.R.dimen.system_app_widget_background_radius).padding(horizontal = 4.dp),
                ) {
                    when {
                        sourceId <= 0 -> Message(
                            if (data.signedIn) R.string.widget_choose_source else R.string.widget_signed_out,
                            if (data.signedIn) configureAction(context, id) else openLink("home"),
                        )
                        else -> {
                            // The heading says which source this is in every state.
                            SourceHeader(context, sourceId, data.title, data.answer)
                            when {
                                !data.signedIn -> Message(R.string.widget_signed_out, openLink("home"))
                                data.answer == null && failed -> Message(R.string.widget_not_updated, actionRunCallback<SourceRefreshAction>())
                                data.answer == null -> Message(R.string.widget_loading, openLink("feed/$sourceId"))
                                data.answer.gone -> Message(R.string.widget_source_gone, configureAction(context, id))
                                data.answer.stories.isEmpty() -> Message(R.string.widget_nothing_unread, openLink("feed/$sourceId"))
                                else -> StoryRows(context, data.answer.stories, { "feed/${it.feedId}/entry/${it.id}" }, showSource = false)
                            }
                        }
                    }
                }
            }
        }
    }

    /** What the Store held while drawing, read again when [Widgets.version] changes. */
    private data class SourceData(val signedIn: Boolean, val answer: SourceAnswer?, val title: String)

    /**
     * Icon, whole source title and unread total in one touch target that opens the
     * source; the refresh button stands beside it in the wide size. In the narrow
     * size only the title and the total, so that the title has room.
     */
    @Composable
    private fun SourceHeader(context: Context, sourceId: Long, title: String, answer: SourceAnswer?) {
        val wide = LocalSize.current.width >= WidgetSizes.WIDE.width
        val version by Widgets.version.collectAsState()
        // Read again when the version changes: an icon that arrived meanwhile appears.
        val icon = remember(version, sourceId) {
            SourceIcons.cached(context, sourceId) ?: SourceIcons.fallback(title)
        }
        Row(GlanceModifier.fillMaxWidth().padding(start = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Row(
                GlanceModifier.defaultWeight().clickable(openLink("feed/$sourceId")).padding(vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (wide) {
                    Image(
                        ImageProvider(icon), null,
                        GlanceModifier.size(28.dp).cornerRadius(14.dp),
                        contentScale = ContentScale.Crop,
                    )
                    Spacer(GlanceModifier.width(8.dp))
                }
                Text(title, style = TextStyle(GlanceTheme.colors.onSurface, 16.sp, FontWeight.Bold))
                if (answer != null) {
                    Spacer(GlanceModifier.width(8.dp))
                    Text("${answer.total}", style = TextStyle(GlanceTheme.colors.onSurfaceVariant, 14.sp))
                }
            }
            if (wide) IconButton(R.drawable.ic_refresh, R.string.widget_refresh, actionRunCallback<SourceRefreshAction>())
        }
    }

    companion object {
        val STATE_ID = longPreferencesKey("source_id")
        val STATE_TITLE = stringPreferencesKey("source_title")
    }
}

/** What one load of a source widget produced. */
internal data class SourceLoad(val answer: SourceAnswer?, val changed: Boolean)

/**
 * Loads what the widget shows — the stories, then the icon, then the pictures —
 * off the main thread, inside the caller's session. [SourceLoad.changed] is true
 * only when something the widget shows really changed: a different kept answer,
 * a new icon or a new picture.
 */
internal suspend fun loadSource(context: Context, sourceId: Long): SourceLoad {
    val store = Store.of(context)
    val before = SourceStories.kept(store, sourceId)
    val iconBefore = SourceIcons.cached(context, sourceId) != null
    val answer = SourceStories.load(store, sourceId, session = { Credentials(context).load() })
    var changed = before != SourceStories.kept(store, sourceId)
    val session = Credentials(context).load()
    if (session != null && !iconBefore && !SourceIcons.noneRemembered(context, sourceId)) {
        SourceIcons.load(context, session, sourceId)
        if (SourceIcons.cached(context, sourceId) != null) changed = true
    }
    val urls = (SourceStories.kept(store, sourceId)?.stories ?: answer?.stories.orEmpty())
        .take(WidgetPictures.MAX_ROWS).map { it.image }
    if (WidgetPictures.loadMissing(context, urls) > 0) changed = true
    return SourceLoad(answer, changed)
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

/** Saves the choice of a widget instance and redraws it; its composition loads the stories. */
suspend fun chooseSource(context: Context, glanceId: GlanceId, id: Long, title: String) {
    updateAppWidgetState(context, glanceId) { prefs ->
        prefs[SourceWidget.STATE_ID] = id
        prefs[SourceWidget.STATE_TITLE] = title
    }
    SourceWidget().update(context, glanceId)
}

class SourceWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = SourceWidget()
}

/** The refresh button of a source widget: await its work, then read everything again. */
class SourceRefreshAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val chosen = chosenSource(context, glanceId) ?: return
        withContext(Dispatchers.IO) { loadSource(context, chosen.first) }
        Widgets.update(context)
    }
}
