package io.github.jfsdias.newsflux.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.LocalContext
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.provideContent
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.appWidgetBackground
import androidx.glance.appwidget.cornerRadius
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.padding
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import io.github.jfsdias.newsflux.R
import io.github.jfsdias.newsflux.core.Snapshot
import io.github.jfsdias.newsflux.core.Story

/** A list of stories that scrolls, so that a title is never cut. */
abstract class StoriesWidget(
    private val titleRes: Int,
    private val route: String,
    private val stories: (Snapshot) -> List<Story>,
) : GlanceAppWidget() {

    override val sizeMode: SizeMode = SizeMode.Responsive(setOf(WidgetSizes.NARROW, WidgetSizes.WIDE))

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val widget = this
        provideContent {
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
                        else -> StoryRows(context, id, widget, list, { "entry/${it.id}" })
                    }
                }
            }
        }
    }

    @Composable
    private fun Header(data: WidgetData) {
        Row(GlanceModifier.fillMaxWidth().padding(start = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(
                LocalContext.current.getString(titleRes),
                GlanceModifier.defaultWeight().padding(vertical = 12.dp).clickable(openLink(route)),
                TextStyle(GlanceTheme.colors.onSurface, 16.sp, FontWeight.Bold),
            )
            if (data.signedIn) {
                IconButton(R.drawable.ic_listen, R.string.tile_listen, listen(LocalContext.current))
                IconButton(R.drawable.ic_refresh, R.string.widget_refresh, actionRunCallback<RefreshAction>())
            }
        }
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
