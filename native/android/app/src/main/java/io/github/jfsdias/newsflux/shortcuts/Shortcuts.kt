package io.github.jfsdias.newsflux.shortcuts

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import androidx.core.net.toUri
import io.github.jfsdias.newsflux.core.Credentials
import io.github.jfsdias.newsflux.core.MenuEntry
import io.github.jfsdias.newsflux.core.SourceIcons
import io.github.jfsdias.newsflux.intents.LinkActivity
import io.github.jfsdias.newsflux.R
import io.github.jfsdias.newsflux.core.Store
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray

/** The dynamic part of the menu of the app's icon, after res/xml/shortcuts.xml. */
object Shortcuts {

    /** Listen and Search of res/xml/shortcuts.xml count against the system's limit. */
    private const val FIXED = 2

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /**
     * Returns at once. The menu is set with the icons the phone has; missing or
     * old ones are fetched next and set again. Signed out, nothing dynamic stays.
     */
    fun refresh(context: Context) {
        val app = context.applicationContext
        scope.launch {
            try {
                val feeds = apply(app).filterIsInstance<MenuEntry.Feed>()
                val session = Credentials(app).load() ?: return@launch
                if (feeds.isEmpty()) return@launch
                for (feed in feeds) SourceIcons.load(app, session, feed.id)
                apply(app)
            } catch (_: Exception) {
                // The letter icon, or the menu as it was, until the next call.
            }
        }
    }

    // One at a time and reading the store inside, so a slower older call cannot undo a newer one.
    @Synchronized
    private fun apply(context: Context): List<MenuEntry> {
        val store = Store.of(context)
        val present = ShortcutManagerCompat.getDynamicShortcuts(context).sortedBy { it.rank }.map { it.id }
        if (store.getSessionBlob() == null) {
            if (present.isNotEmpty()) ShortcutManagerCompat.removeAllDynamicShortcuts(context)
            return emptyList()
        }
        val limit = ShortcutManagerCompat.getMaxShortcutCountPerActivity(context) - FIXED
        val entries = MenuEntry.choose(store.getQuickSources(), store.getSources(), limit)
        val ids = entries.map { idOf(it) }
        val signature = JSONArray(
            entries.map { if (it is MenuEntry.Feed) "${it.id}:${SourceIcons.stamp(context, it.id)}:${it.title}" else idOf(it) },
        ).toString()
        // The system limits how often the menu may change.
        if (ids == present && signature == store.getIconMenu()) return entries
        val infos = entries.mapIndexed { rank, entry ->
            when (entry) {
                is MenuEntry.Feed -> source(context, entry.id, entry.title, SourceIcons.kept(context, entry.id)).setRank(rank).build()
                MenuEntry.CatchUp -> fixedPlace(context, idOf(entry), R.string.shortcut_catch_up, R.drawable.shortcut_catch_up, "catch-up", rank)
                MenuEntry.Saved -> fixedPlace(context, idOf(entry), R.string.list_starred, R.drawable.shortcut_starred, "starred", rank)
            }
        }
        if (ShortcutManagerCompat.setDynamicShortcuts(context, infos)) store.setIconMenu(signature)
        return entries
    }

    // Not "catch_up" and "starred": those were fixed shortcuts, which the system refuses to change.
    private fun idOf(entry: MenuEntry) = when (entry) {
        MenuEntry.CatchUp -> "go_catch_up"
        MenuEntry.Saved -> "go_saved"
        is MenuEntry.Feed -> "feed_${entry.id}"
    }

    private fun fixedPlace(context: Context, id: String, label: Int, icon: Int, path: String, rank: Int) =
        ShortcutInfoCompat.Builder(context, id)
            .setShortLabel(context.getString(label))
            .setIcon(IconCompat.createWithResource(context, icon))
            .setIntent(open(context, path))
            .setRank(rank)
            .build()

    // Shared with pinSource: the same id has to stay the same shortcut.
    private fun source(context: Context, id: Long, title: String, icon: Bitmap?) =
        ShortcutInfoCompat.Builder(context, "feed_$id")
            .setShortLabel(title)
            .setLongLabel(title)
            .setIcon(IconCompat.createWithAdaptiveBitmap(SourceIcons.adaptive(icon, title)))
            .setIntent(open(context, "feed/$id"))

    private fun open(context: Context, path: String) =
        Intent(Intent.ACTION_VIEW, "newsflux://open/$path".toUri(), context, LinkActivity::class.java)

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
        val info = source(context, id, title, bitmap).build()
        return withContext(Dispatchers.Main) {
            ShortcutManagerCompat.requestPinShortcut(context, info, null)
        }
    }
}
