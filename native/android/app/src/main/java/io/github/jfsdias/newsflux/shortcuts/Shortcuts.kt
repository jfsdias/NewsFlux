package io.github.jfsdias.newsflux.shortcuts

import android.content.Context
import android.content.Intent
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import io.github.jfsdias.newsflux.MainActivity
import io.github.jfsdias.newsflux.R
import io.github.jfsdias.newsflux.core.Snapshot
import io.github.jfsdias.newsflux.core.Store
import io.github.jfsdias.newsflux.notify.Notifier

/**
 * Static shortcuts Catch up, Listen, Starred, Search and dynamic shortcuts
 * for the top 2 Essentials stories.
 */
object Shortcuts {

    private const val ID_CATCH_UP = "catch_up"
    private const val ID_LISTEN = "listen"
    private const val ID_STARRED = "starred"
    private const val ID_SEARCH = "search"
    private const val ID_DYNAMIC_PREFIX = "story_"

    private fun launchIntent(context: Context, route: String, action: String): Intent =
        Intent(context, MainActivity::class.java).apply {
            setAction(Intent.ACTION_VIEW)
            putExtra(Notifier.EXTRA_ROUTE, route)
            putExtra(Notifier.EXTRA_ACTION, action)
            setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }

    fun installStatic(context: Context) {
        val manager = ShortcutManagerCompat.getShortcuts(context, 0)
        val existing = manager.map { it.id }.toSet()
        fun add(id: String, label: String, route: String, action: String) {
            if (id in existing) return
            val info = ShortcutInfoCompat.Builder(context, id)
                .setShortLabel(label)
                .setLongLabel(label)
                .setIcon(IconCompat.createWithResource(context, R.drawable.ic_stat_newsflux))
                .setIntent(launchIntent(context, route, action))
                .build()
            ShortcutManagerCompat.addDynamicShortcuts(context, listOf(info))
        }
        add(ID_CATCH_UP, "Catch up", "/catch-up", "")
        add(ID_LISTEN, "Listen", "/", "listen")
        add(ID_STARRED, "Starred", "/starred", "")
        add(ID_SEARCH, "Search", "/", "search")
    }

    /** Dynamic shortcuts for the top 2 Essentials stories; refreshed on each snapshot. */
    fun refresh(context: Context) {
        installStatic(context)
        val snapshot = Store.of(context).getSnapshot()
        val top = snapshot?.essentials?.filter { !it.read }?.take(2) ?: emptyList()
        val dynamic = top.mapIndexed { i, story ->
            ShortcutInfoCompat.Builder(context, ID_DYNAMIC_PREFIX + story.id)
                .setShortLabel(story.title.take(25))
                .setLongLabel(story.title)
                .setIcon(IconCompat.createWithResource(context, R.drawable.ic_stat_newsflux))
                .setIntent(launchIntent(context, "/entry/${story.id}", ""))
                .setRank(i)
                .build()
        }
        val manager = ShortcutManagerCompat.getShortcuts(context, 0)
        val staleDynamic = manager.filter { it.id.startsWith(ID_DYNAMIC_PREFIX) }.map { it.id }
        val keep = dynamic.map { it.id }
        ShortcutManagerCompat.removeDynamicShortcuts(context, (staleDynamic - keep.toSet()).toList())
        if (dynamic.isNotEmpty()) ShortcutManagerCompat.addDynamicShortcuts(context, dynamic)
    }

    fun clearDynamic(context: Context) {
        val manager = ShortcutManagerCompat.getShortcuts(context, 0)
        val stale = manager.filter { it.id.startsWith(ID_DYNAMIC_PREFIX) }.map { it.id }
        if (stale.isNotEmpty()) ShortcutManagerCompat.removeDynamicShortcuts(context, stale)
    }
}
