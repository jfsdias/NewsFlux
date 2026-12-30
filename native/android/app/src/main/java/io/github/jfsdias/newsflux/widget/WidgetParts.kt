package io.github.jfsdias.newsflux.widget

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.text.format.DateUtils
import androidx.annotation.DrawableRes
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.glance.layout.ContentScale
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
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.action.actionStartService
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.lazy.LazyColumn
import androidx.glance.appwidget.lazy.items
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
import io.github.jfsdias.newsflux.R
import io.github.jfsdias.newsflux.core.Outside
import io.github.jfsdias.newsflux.core.Snapshot
import io.github.jfsdias.newsflux.core.Store
import io.github.jfsdias.newsflux.core.Story
import io.github.jfsdias.newsflux.intents.LinkActivity
import io.github.jfsdias.newsflux.listen.ListenService
import io.github.jfsdias.newsflux.notify.RefreshWorker
import java.time.Instant
import java.time.OffsetDateTime

// --- Shared pieces of the story list widgets (Essentials, Latest, one source) ---

internal object WidgetSizes {
    val NARROW = DpSize(110.dp, 100.dp)
    val WIDE = DpSize(270.dp, 100.dp)
}

internal class WidgetData(val snapshot: Snapshot?, val signedIn: Boolean)

@Composable
internal fun widgetData(): WidgetData {
    val context = LocalContext.current
    val version by Widgets.version.collectAsState()
    return remember(version) {
        val store = Store.of(context)
        WidgetData(store.getSnapshot(), store.getSessionBlob() != null)
    }
}

@Composable
internal fun Message(text: Int, action: Action) {
    Box(GlanceModifier.fillMaxSize().padding(12.dp).clickable(action), Alignment.Center) {
        Text(LocalContext.current.getString(text), style = TextStyle(GlanceTheme.colors.onSurfaceVariant, 14.sp))
    }
}

/** 48 dp to touch, as the rest of the system. */
@Composable
internal fun IconButton(@DrawableRes icon: Int, label: Int, action: Action) {
    Box(GlanceModifier.size(48.dp).cornerRadius(24.dp).clickable(action), Alignment.Center) {
        Image(
            ImageProvider(icon), LocalContext.current.getString(label), GlanceModifier.size(22.dp),
            colorFilter = ColorFilter.tint(GlanceTheme.colors.onSurfaceVariant),
        )
    }
}

@Composable
internal fun openLink(path: String): Action = actionStartActivity(
    Intent(Intent.ACTION_VIEW, "newsflux://open/$path".toUri(), LocalContext.current, LinkActivity::class.java),
)

internal fun listen(context: Context): Action =
    actionStartService(Intent(context, ListenService::class.java).setAction(ListenService.ACTION_TOGGLE), isForegroundService = true)

/** The second line of a row: the source and the age, or only the age in a source widget. */
internal fun details(story: Story, showSource: Boolean): String {
    val published = try {
        OffsetDateTime.parse(story.publishedAt).toInstant()
    } catch (_: Exception) {
        return if (showSource) story.source else ""
    }
    val now = Instant.now()
    val age = DateUtils.getRelativeTimeSpanString(
        minOf(published, now).toEpochMilli(), now.toEpochMilli(), DateUtils.MINUTE_IN_MILLIS, DateUtils.FORMAT_ABBREV_RELATIVE,
    )
    return if (showSource) "${story.source} · $age" else "$age"
}

/**
 * One story row. In the wide layout the picture (56 dp, 8 dp corners) stands at
 * the end of the row before the buttons; there is no gap when there is none.
 * [link] is the route the row opens.
 */
@Composable
internal fun StoryRow(story: Story, wide: Boolean, link: String, showSource: Boolean, image: Bitmap?) {
    Row(GlanceModifier.fillMaxWidth().padding(start = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(GlanceModifier.defaultWeight().padding(vertical = 8.dp).clickable(openLink(link))) {
            Text(story.title, style = TextStyle(GlanceTheme.colors.onSurface, 15.sp, FontWeight.Medium))
            Text(details(story, showSource), style = TextStyle(GlanceTheme.colors.onSurfaceVariant, 12.sp))
        }
        if (wide) {
            if (image != null) {
                Image(
                    ImageProvider(image), null,
                    GlanceModifier.size(56.dp).cornerRadius(8.dp),
                    contentScale = ContentScale.Crop,
                )
            }
            IconButton(
                if (story.starred) R.drawable.ic_star else R.drawable.ic_star_border,
                if (story.starred) R.string.action_unsave else R.string.action_save,
                actionRunCallback<StoryAction>(actionParametersOf(ID to story.id, STARRED to !story.starred)),
            )
            IconButton(
                R.drawable.ic_check_circle, R.string.action_read,
                actionRunCallback<StoryAction>(actionParametersOf(ID to story.id)),
            )
        }
    }
}

/**
 * The scrolling list of a story widget. The text is drawn first, from the
 * cache only; the pictures of the first [WidgetPictures.MAX_ROWS] rows are
 * fetched afterwards and the widget is drawn again.
 */
@Composable
internal fun StoryRows(
    context: Context,
    stories: List<Story>,
    linkOf: (Story) -> String,
    showSource: Boolean = true,
) {
    val wide = LocalSize.current.width >= WidgetSizes.WIDE.width
    val version by Widgets.version.collectAsState()
    val withPictures = if (wide) stories.take(WidgetPictures.MAX_ROWS) else emptyList()
    // Read the cached pictures again when the version changes: one that arrived meanwhile appears.
    val images = remember(version, stories) { withPictures.associate { it.id to WidgetPictures.cached(context, it.image) } }
    if (wide) {
        WidgetPictures.ensure(context, withPictures.map { it.image }) { Widgets.bump() }
    }
    LazyColumn(GlanceModifier.fillMaxSize()) {
        items(stories, itemId = { it.id }) { story ->
            StoryRow(story, wide, linkOf(story), showSource, images[story.id])
        }
    }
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
