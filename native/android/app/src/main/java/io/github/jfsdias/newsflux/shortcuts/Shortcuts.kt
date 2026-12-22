package io.github.jfsdias.newsflux.shortcuts

import android.content.Context
import android.content.Intent
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import androidx.core.net.toUri
import io.github.jfsdias.newsflux.intents.LinkActivity
import io.github.jfsdias.newsflux.R
import io.github.jfsdias.newsflux.core.Store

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
}
