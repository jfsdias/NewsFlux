package io.github.jfsdias.newsflux.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.LocalSize
import androidx.glance.action.actionParametersOf
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.provideContent
import androidx.compose.ui.unit.DpSize
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import androidx.glance.GlanceModifier
import androidx.glance.action.clickable
import androidx.glance.action.actionParametersOf
import androidx.glance.action.ActionParameters
import io.github.jfsdias.newsflux.core.Store
import io.github.jfsdias.newsflux.core.Story

/**
 * Home screen widget "Essentials" (or "Latest", reconfigurable): resizable
 * 2x1 to 5x5, responsive sizes, dynamic colours with the dark palette as
 * fallback, per-story open / mark as read / save, Listen and refresh buttons,
 * empty and signed-out states. Story titles are never ellipsized: when a
 * title does not fit, fewer stories are shown.
 */
class EssentialsWidget : GlanceAppWidget() {

    /** Resizable from 2x1 to 5x5, with responsive sizes. */
    override val sizeMode: SizeMode = SizeMode.Responsive(
        setOf(
            DpSize(110.dp, 60.dp), DpSize(180.dp, 110.dp), DpSize(250.dp, 180.dp),
            DpSize(320.dp, 250.dp), DpSize(440.dp, 360.dp), DpSize(550.dp, 550.dp),
        ),
    )

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        provideContent { Content(context) }
    }

    @Composable
    private fun Content(context: Context) {
        val colors = WidgetColors.of(context)
        val heightDp = LocalSize.current.height.value
        // Responsive: fewer stories in small sizes; titles keep their full text.
        val maxStories = when {
            heightDp < 140f -> 2
            heightDp < 240f -> 4
            else -> 8
        }
        val store = Store.of(context)
        val snapshot = store.getSnapshot()
        val signedOut = store.getSessionBlob() == null
        val stories = when (store.getWidgetList()) {
            "latest" -> snapshot?.latest?.filter { !it.read } ?: emptyList()
            else -> snapshot?.essentials?.filter { !it.read } ?: emptyList()
        }.take(maxStories)
        val listName = if (store.getWidgetList() == "latest") "Latest" else "Essentials"

        Column(
            modifier = GlanceModifier
                .fillMaxSize()
                .background(ColorProvider(Color(colors.background)))
                .padding(10.dp),
        ) {
            Row(
                modifier = GlanceModifier.fillMaxWidth(),
                verticalAlignment = Alignment.Vertical.CenterVertically,
            ) {
                Text(
                    "$listName · ${snapshot?.unread ?: 0} unread",
                    style = TextStyle(color = ColorProvider(Color(colors.text)), fontSize = 13.sp),
                )
                Spacer(GlanceModifier.defaultWeight())
                Text(
                    "Listen",
                    style = TextStyle(color = ColorProvider(Color(colors.accent)), fontSize = 13.sp),
                    modifier = GlanceModifier
                        .padding(horizontal = 6.dp)
                        .clickable(actionRunCallback<ListenAction>()),
                )
                Text(
                    "Refresh",
                    style = TextStyle(color = ColorProvider(Color(colors.accent)), fontSize = 13.sp),
                    modifier = GlanceModifier
                        .padding(horizontal = 6.dp)
                        .clickable(actionRunCallback<RefreshAction>()),
                )
            }
            Spacer(GlanceModifier.height(6.dp))
            when {
                signedOut -> {
                    Text(
                        "Sign in to NewsFlux to see your stories",
                        style = TextStyle(color = ColorProvider(Color(colors.textSecondary)), fontSize = 13.sp),
                        modifier = GlanceModifier.clickable(actionRunCallback<OpenHomeAction>()),
                    )
                }
                stories.isEmpty() -> {
                    Text(
                        "No stories to catch up on",
                        style = TextStyle(color = ColorProvider(Color(colors.textSecondary)), fontSize = 13.sp),
                        modifier = GlanceModifier.clickable(actionRunCallback<OpenHomeAction>()),
                    )
                }
                else -> {
                    stories.forEach { story ->
                        StoryRow(context, story, colors)
                    }
                }
            }
        }
    }

    @Composable
    private fun StoryRow(context: Context, story: Story, colors: WidgetColors) {
        Column(
            modifier = GlanceModifier
                .fillMaxWidth()
                .padding(vertical = 4.dp)
                .clickable(actionRunCallback<OpenStoryAction>(actionParametersOf(entryIdKey to story.id))),
        ) {
            // No maxLines: titles are never cut with an ellipsis.
            Text(
                story.title,
                style = TextStyle(color = ColorProvider(Color(colors.text)), fontSize = 14.sp),
            )
            Row(verticalAlignment = Alignment.Vertical.CenterVertically) {
                Text(
                    story.source,
                    style = TextStyle(color = ColorProvider(Color(colors.textSecondary)), fontSize = 11.sp),
                )
                Spacer(GlanceModifier.defaultWeight())
                Text(
                    "Read",
                    style = TextStyle(color = ColorProvider(Color(colors.accent)), fontSize = 11.sp),
                    modifier = GlanceModifier
                        .padding(horizontal = 6.dp)
                        .clickable(actionRunCallback<MarkReadAction>(actionParametersOf(entryIdKey to story.id))),
                )
                Text(
                    if (story.starred) "Saved" else "Save",
                    style = TextStyle(color = ColorProvider(Color(colors.accent)), fontSize = 11.sp),
                    modifier = GlanceModifier
                        .clickable(actionRunCallback<SaveStoryAction>(actionParametersOf(entryIdKey to story.id))),
                )
            }
        }
    }

    companion object {
        val entryIdKey = ActionParameters.Key<Long>("entryId")
    }
}

class EssentialsWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget = EssentialsWidget()
}
