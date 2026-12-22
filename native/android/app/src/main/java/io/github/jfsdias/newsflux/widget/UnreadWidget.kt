package io.github.jfsdias.newsflux.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.padding
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import androidx.glance.GlanceModifier
import androidx.glance.action.clickable
import io.github.jfsdias.newsflux.core.Store

/** Small widget: unread count plus a Listen button. */
class UnreadWidget : GlanceAppWidget() {

    override val sizeMode: SizeMode = SizeMode.Exact

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        provideContent { Content(context) }
    }

    @Composable
    private fun Content(context: Context) {
        val colors = WidgetColors.of(context)
        val store = Store.of(context)
        val unread = store.getSnapshot()?.unread ?: 0
        val signedOut = store.getSessionBlob() == null
        Row(
            modifier = GlanceModifier
                .fillMaxSize()
                .background(ColorProvider(Color(colors.background)))
                .padding(10.dp),
            verticalAlignment = Alignment.Vertical.CenterVertically,
        ) {
            Column(modifier = GlanceModifier.defaultWeight()) {
                Text(
                    "NewsFlux",
                    style = TextStyle(color = ColorProvider(Color(colors.text)), fontSize = 12.sp),
                )
                Text(
                    if (signedOut) "Sign in" else "$unread unread",
                    style = TextStyle(color = ColorProvider(Color(colors.textSecondary)), fontSize = 13.sp),
                    modifier = GlanceModifier.clickable(actionRunCallback<OpenHomeAction>()),
                )
            }
            Text(
                "Listen",
                style = TextStyle(color = ColorProvider(Color(colors.accent)), fontSize = 13.sp),
                modifier = GlanceModifier
                    .padding(horizontal = 6.dp)
                    .clickable(actionRunCallback<ListenAction>()),
            )
        }
    }
}

class UnreadWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget = UnreadWidget()
}
