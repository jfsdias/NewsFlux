package io.github.jfsdias.newsflux.widget

import android.content.Context
import android.content.Intent
import android.text.format.DateUtils
import androidx.annotation.DrawableRes
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.net.toUri
import androidx.glance.ColorFilter
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.glance.action.Action
import androidx.glance.action.ActionParameters
import androidx.glance.action.actionParametersOf
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.action.actionStartService
import androidx.glance.appwidget.appWidgetBackground
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.lazy.LazyColumn
import androidx.glance.appwidget.lazy.items
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import io.github.jfsdias.newsflux.intents.LinkActivity
import io.github.jfsdias.newsflux.R
import io.github.jfsdias.newsflux.core.Outside
import io.github.jfsdias.newsflux.core.Snapshot
import io.github.jfsdias.newsflux.core.Store
import io.github.jfsdias.newsflux.core.Story
import io.github.jfsdias.newsflux.listen.ListenService
import io.github.jfsdias.newsflux.notify.RefreshWorker
import java.time.Instant
import java.time.OffsetDateTime

/** A list of stories that scrolls, so that a title is never cut. */
abstract class StoriesWidget(
    private val titleRes: Int,
    private val route: String,
    private val stories: (Snapshot) -> List<Story>,
) : GlanceAppWidget() {

    override val sizeMode: SizeMode = SizeMode.Responsive(setOf(NARROW, WIDE))

    override suspend fun provideGlance(context: Context, id: GlanceId) = provideContent {
        GlanceTheme {
            val data = widgetData()
            Column(
                GlanceModifier.fillMaxSize().appWidgetBackground().background(GlanceTheme.colors.widgetBackground)
                    .cornerRadius(android.R.dimen.system_app_widget_background_radius).padding(horizontal = 4.dp),
            ) {
                Header(data)
                val list = data.snapshot?.let(stories).orEmpty()
                when {
                    !data.signedIn -> Message(R.string.widget_signed_out, openLink("home"))
                    list.isEmpty() -> Message(R.string.widget_empty, openLink("home"))
                    else -> LazyColumn(GlanceModifier.fillMaxSize()) {
                        items(list, itemId = { it.id }) { StoryRow(it, wide = LocalSize.current.width >= WIDE.width) }
                    }
                }
            }
        }
    }

    @Composable
    private fun Header(data: WidgetData) {
        val context = LocalContext.current
        Row(GlanceModifier.fillMaxWidth().padding(start = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(
                context.getString(titleRes),
                GlanceModifier.defaultWeight().padding(vertical = 12.dp).clickable(openLink(route)),
                TextStyle(GlanceTheme.colors.onSurface, 16.sp, FontWeight.Bold),
            )
            if (data.signedIn) {
                IconButton(R.drawable.ic_listen, R.string.tile_listen, listen(context))
                IconButton(R.drawable.ic_refresh, R.string.widget_refresh, actionRunCallback<RefreshAction>())
            }
        }
    }

    @Composable
    private fun StoryRow(story: Story, wide: Boolean) {
        Row(GlanceModifier.fillMaxWidth().padding(start = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(GlanceModifier.defaultWeight().padding(vertical = 8.dp).clickable(openLink("entry/${story.id}"))) {
                Text(story.title, style = TextStyle(GlanceTheme.colors.onSurface, 15.sp, FontWeight.Medium))
                Text(details(story), style = TextStyle(GlanceTheme.colors.onSurfaceVariant, 12.sp))
            }
            if (wide) {
                IconButton(
                    if (story.starred) R.drawable.ic_star else R.drawable.ic_star_border,
                    if (story.starred) R.string.action_unsave else R.string.action_save,
                    actionRunCallback<StoryAction>(actionParametersOf(ID to story.id, STARRED to !story.starred)),
                )
                IconButton(
                    R.drawable.ic_check, R.string.action_read,
                    actionRunCallback<StoryAction>(actionParametersOf(ID to story.id)),
                )
            }
        }
    }

    private companion object {
        val NARROW = DpSize(110.dp, 100.dp)
        val WIDE = DpSize(270.dp, 100.dp)
    }
}

class EssentialsWidget : StoriesWidget(
    R.string.list_essentials, "catch-up", { snapshot -> snapshot.essentials.filter { !it.read } },
)

class LatestWidget : StoriesWidget(
    R.string.list_latest, "all", { snapshot -> snapshot.latest.filter { !it.read } },
)

/** How many stories wait, and the button that reads the Essentials aloud. */
class UnreadWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) = provideContent {
        GlanceTheme {
            val data = widgetData()
            Row(
                GlanceModifier.fillMaxSize().appWidgetBackground().background(GlanceTheme.colors.widgetBackground)
                    .cornerRadius(android.R.dimen.system_app_widget_background_radius)
                    .padding(start = 16.dp, end = 8.dp).clickable(openLink("home")),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(GlanceModifier.defaultWeight()) {
                    if (data.signedIn) {
                        Text("${data.snapshot?.unread ?: 0}", style = TextStyle(GlanceTheme.colors.onSurface, 24.sp, FontWeight.Bold))
                        Text(context.getString(R.string.widget_unread_label), style = TextStyle(GlanceTheme.colors.onSurfaceVariant, 12.sp))
                    } else {
                        Text(context.getString(R.string.widget_signed_out), style = TextStyle(GlanceTheme.colors.onSurface, 13.sp))
                    }
                }
                if (data.signedIn) IconButton(R.drawable.ic_listen, R.string.tile_listen, listen(context))
            }
        }
    }
}

class EssentialsWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = EssentialsWidget()
}

class LatestWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = LatestWidget()
}

class UnreadWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = UnreadWidget()
}

// --- Shared pieces ---

internal class WidgetData(val snapshot: Snapshot?, val signedIn: Boolean)

@Composable
private fun widgetData(): WidgetData {
    val context = LocalContext.current
    val version by Widgets.version.collectAsState()
    return remember(version) {
        val store = Store.of(context)
        WidgetData(store.getSnapshot(), store.getSessionBlob() != null)
    }
}

@Composable
private fun Message(text: Int, action: Action) {
    Box(GlanceModifier.fillMaxSize().padding(12.dp).clickable(action), Alignment.Center) {
        Text(LocalContext.current.getString(text), style = TextStyle(GlanceTheme.colors.onSurfaceVariant, 14.sp))
    }
}

/** 48 dp to touch, as the rest of the system. */
@Composable
private fun IconButton(@DrawableRes icon: Int, label: Int, action: Action) {
    Box(GlanceModifier.size(48.dp).cornerRadius(24.dp).clickable(action), Alignment.Center) {
        Image(
            ImageProvider(icon), LocalContext.current.getString(label), GlanceModifier.size(22.dp),
            colorFilter = ColorFilter.tint(GlanceTheme.colors.onSurfaceVariant),
        )
    }
}

@Composable
private fun openLink(path: String): Action = actionStartActivity(
    Intent(Intent.ACTION_VIEW, "newsflux://open/$path".toUri(), LocalContext.current, LinkActivity::class.java),
)

private fun listen(context: Context): Action =
    actionStartService(Intent(context, ListenService::class.java).setAction(ListenService.ACTION_TOGGLE), isForegroundService = true)

private fun details(story: Story): String {
    val published = try {
        OffsetDateTime.parse(story.publishedAt).toInstant()
    } catch (_: Exception) {
        return story.source
    }
    val now = Instant.now()
    val age = DateUtils.getRelativeTimeSpanString(
        minOf(published, now).toEpochMilli(), now.toEpochMilli(), DateUtils.MINUTE_IN_MILLIS, DateUtils.FORMAT_ABBREV_RELATIVE,
    )
    return "${story.source} · $age"
}

private val ID = ActionParameters.Key<Long>("id")
private val STARRED = ActionParameters.Key<Boolean>("starred")

/** Saves a story, or marks it as read when nothing else is asked. */
class StoryAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val id = parameters[ID] ?: return
        val starred = parameters[STARRED]
        Outside.change(context, id, read = if (starred == null) true else null, starred = starred)
    }
}

class RefreshAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        RefreshWorker.enqueueNow(context)
    }
}
