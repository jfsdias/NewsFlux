package io.github.jfsdias.newsflux.shortcuts

import android.content.Context
import android.content.Intent
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import androidx.core.net.toUri
import io.github.jfsdias.newsflux.core.Credentials
import io.github.jfsdias.newsflux.core.SourceIcons
import io.github.jfsdias.newsflux.intents.LinkActivity
import io.github.jfsdias.newsflux.R
import io.github.jfsdias.newsflux.core.Store
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The two next stories, after the fixed shortcuts of res/xml/shortcuts.xml. */
object Shortcuts {

    fun refresh(context: Context) {
        val stories = Store.of(context).getSnapshot()?.essentials.orEmpty().filter { !it.read }.take(2)
        ShortcutManagerCompat.setDynamicShortcuts(
            context,
            stories.mapIndexed { rank, story ->
                ShortcutInfoCompat.Builder(context, "story_${story.id}")
                    .setShortLabel(story.title.ifEmpty { story.source })
                    .setIcon(IconCompat.createWithResource(context, R.drawable.shortcut_story))
                    .setIntent(Intent(Intent.ACTION_VIEW, "newsflux://open/entry/${story.id}".toUri(), context, LinkActivity::class.java))
                    .setRank(rank)
                    .build()
            },
        )
    }

    fun clearDynamic(context: Context) = ShortcutManagerCompat.removeAllDynamicShortcuts(context)

    /**
     * Asks the launcher to pin a Home screen icon that opens the source, as
     * docs/native-bridge.md: id "feed_<id>", the source's own icon as an
     * adaptive bitmap (its first letter when there is none), opening
     * newsflux://open/feed/<id> through LinkActivity. Off the main thread except
     * the system's own request.
     */
    suspend fun pinSource(context: Context, id: Long, title: String): Boolean {
        if (id <= 0 || !ShortcutManagerCompat.isRequestPinShortcutSupported(context)) return false
        val session = Credentials(context).load()
        val bitmap = if (session != null) SourceIcons.load(context, session, id) else SourceIcons.cached(context, id)
        val icon = SourceIcons.adaptive(bitmap ?: SourceIcons.fallback(title))
        val info = ShortcutInfoCompat.Builder(context, "feed_$id")
            .setShortLabel(title)
            .setLongLabel(title)
            .setIcon(IconCompat.createWithAdaptiveBitmap(icon))
            .setIntent(Intent(Intent.ACTION_VIEW, "newsflux://open/feed/$id".toUri(), context, LinkActivity::class.java))
            .build()
        return withContext(Dispatchers.Main) {
            ShortcutManagerCompat.requestPinShortcut(context, info, null)
        }
    }
}
