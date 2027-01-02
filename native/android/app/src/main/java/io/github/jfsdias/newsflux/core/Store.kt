package io.github.jfsdias.newsflux.core

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** String key-value backing; SharedPreferences in the app, in-memory in tests. */
interface KeyValueStore {
    fun get(key: String): String?
    fun put(key: String, value: String?)
    fun clear(keep: Set<String> = emptySet())
}

class PrefsKeyValueStore(context: Context) : KeyValueStore {
    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences("newsflux_store", Context.MODE_PRIVATE)

    override fun get(key: String): String? = prefs.getString(key, null)
    override fun put(key: String, value: String?) {
        prefs.edit().apply {
            if (value == null) remove(key) else putString(key, value)
            apply()
        }
    }

    // In one edit, so that what stays is never gone from the disk.
    override fun clear(keep: Set<String>) {
        val editor = prefs.edit()
        prefs.all.keys.filter { it !in keep }.forEach { editor.remove(it) }
        editor.apply()
    }
}

/**
 * Shared storage for the snapshot, seen ids, notification settings, change
 * queue, outbox, sources (all and opened last), kept source answers, the kept articles for offline
 * reading and the pending launch. One process-wide lock makes every
 * read-modify-write atomic. No credentials or article text are stored here
 * (the kept articles live in a private file under noBackupFilesDir, never
 * backed up). [appContext] is only used to delete the widget caches and to
 * place that file with the account; tests pass none or a temporary folder.
 */
class Store(
    private val kv: KeyValueStore,
    private val appContext: Context? = null,
    private val noBackupDir: File? = appContext?.noBackupFilesDir,
) {

    companion object {
        /** One process-wide lock for every queue/snapshot/seen update. */
        val LOCK = Any()
        const val MAX_SEEN = 2000

        private const val K_SNAPSHOT = "snapshot"
        private const val K_SEEN = "seen_ids"
        private const val K_SEEN_PRIMED = "seen_primed"
        private const val K_SETTINGS = "notif_settings"
        private const val K_QUEUE = "change_queue"
        private const val K_OUTBOX = "outbox"
        private const val K_SESSION = "session_blob"
        private const val K_READER_URL = "reader_url"
        private const val K_LAUNCH = "pending_launch"
        private const val K_AUTH_BAD = "auth_invalid"
        private const val K_NOTIF_ASKED = "notif_asked"
        private const val K_LAST_CHECK = "last_check"
        private const val K_DIGEST_DUE = "digest_due"
        private const val K_SOURCES = "sources"
        private const val K_QUICK_SOURCES = "quick_sources"
        private const val K_ICON_MENU = "icon_menu"
        private const val K_SOURCE_ANSWERS = "source_answers"
        private const val K_KEEP_ARTICLES = "keep_articles"
        private const val K_HIDE_COUNTS = "hide_counts"
        private const val K_KEPT_SERVER = "kept_server"

        /** Cache folders that go with the account. */
        val ACCOUNT_CACHE_DIRS = listOf("source-icons", "widget-pictures")

        fun of(context: Context) = Store(PrefsKeyValueStore(context), context.applicationContext)
    }

    // -------------------------------------------------------------- snapshot

    fun getSnapshot(): Snapshot? = synchronized(LOCK) {
        val raw = kv.get(K_SNAPSHOT) ?: return@synchronized null
        try {
            Snapshot.fromJson(JSONObject(raw))
        } catch (_: Exception) {
            null
        }
    }

    fun saveSnapshot(snapshot: Snapshot) = synchronized(LOCK) {
        kv.put(K_SNAPSHOT, snapshot.toJson().toString())
    }

    /**
     * Stores a snapshot from the reader or the server; changes still waiting
     * to be sent win. Returns what was actually stored.
     */
    fun publish(snapshot: Snapshot): Snapshot = synchronized(LOCK) {
        store(snapshot, getQueue().toList())
    }

    /**
     * Stores what the server answered to a question asked when [before] was the
     * snapshot and [waiting] the queue: that queue, and what was read or saved
     * since then, are newer than the answer, even when already sent.
     */
    fun publishAnswer(before: Snapshot?, waiting: List<Change>, merge: (Snapshot?) -> Snapshot): Snapshot = synchronized(LOCK) {
        val current = getSnapshot()
        val since = ChangeQueue.merge(waiting, Merge.changesBetween(before, current))
        store(merge(current), ChangeQueue.merge(since, getQueue().toList()))
    }

    // Called with LOCK held.
    private fun store(snapshot: Snapshot, changes: List<Change>): Snapshot {
        val next = Merge.applyChanges(snapshot, changes)
        kv.put(K_SNAPSHOT, next.toJson().toString())
        return next
    }

    fun clearSnapshot() = synchronized(LOCK) { kv.put(K_SNAPSHOT, null) }

    // --------------------------------------------------------------- changes

    fun getQueue(): ChangeQueue = synchronized(LOCK) {
        val raw = kv.get(K_QUEUE) ?: return@synchronized ChangeQueue.empty()
        try {
            ChangeQueue.fromJson(JSONArray(raw))
        } catch (_: Exception) {
            ChangeQueue.empty()
        }
    }

    fun saveQueue(queue: ChangeQueue) = synchronized(LOCK) {
        kv.put(K_QUEUE, queue.toJson().toString())
    }

    /** Applies a change at once, queues it, and records it in the outbox. */
    fun change(change: Change) = synchronized(LOCK) {
        getSnapshot()?.let { saveSnapshotLocked(Merge.applyChanges(it, listOf(change))) }
        saveQueueLocked(getQueue().merge(listOf(change)))
        val outbox = getOutbox().toMutableList()
        outbox.add(change)
        kv.put(K_OUTBOX, JSONArray().also { a -> outbox.takeLast(ChangeQueue.MAX).forEach { c -> a.put(c.toJson()) } }.toString())
        // Save / Mark as read change the kept answers of one source at once too. A story
        // already read (here or in the snapshot) must not lower the total a second time.
        val answers = getSourceAnswersLocked()
        if (answers.isNotEmpty()) {
            val snap = getSnapshot()
            val next = HashMap<Long, SourceAnswer>(answers.size)
            for ((sourceId, answer) in answers) {
                val belongs = answer.stories.any { it.id == change.id } ||
                    snap?.story(change.id)?.let { it.feedId == sourceId && !it.read } == true
                next[sourceId] = SourceStories.applyChange(answer, change, belongs)
            }
            saveSourceAnswersLocked(next)
        }
    }

    /** The changes made outside the reader, consumed once. */
    fun takeOutbox(): List<Change> = synchronized(LOCK) {
        val raw = kv.get(K_OUTBOX) ?: return@synchronized emptyList()
        kv.put(K_OUTBOX, null)
        try {
            val a = JSONArray(raw)
            List(a.length()) { Change.fromJson(a.getJSONObject(it)) }
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun getOutbox(): List<Change> {
        val raw = kv.get(K_OUTBOX) ?: return emptyList()
        return try {
            val a = JSONArray(raw)
            List(a.length()) { Change.fromJson(a.getJSONObject(it)) }
        } catch (_: Exception) {
            emptyList()
        }
    }

    // ------------------------------------------------------------------ seen

    /** Records ids and returns the ones never seen before; none on the first run. */
    fun newIdsAmong(ids: List<Long>): Set<Long> = synchronized(LOCK) {
        val known = seenIds()
        val fresh = ids.filter { it !in known }
        val primed = kv.get(K_SEEN_PRIMED) == "1"
        val merged = (seenList() + fresh).distinct().takeLast(MAX_SEEN)
        kv.put(K_SEEN, merged.joinToString(","))
        kv.put(K_SEEN_PRIMED, "1")
        if (primed) fresh.toSet() else emptySet()
    }

    fun markSeen(ids: Collection<Long>) = synchronized(LOCK) {
        val known = seenIds()
        val merged = (seenList() + ids.filter { it !in known }).takeLast(MAX_SEEN)
        kv.put(K_SEEN, merged.joinToString(","))
    }

    fun seenIds(): Set<Long> = synchronized(LOCK) { LinkedHashSet(seenList()) }

    /** Removes what was sent, unless a newer choice for the same story replaced it. */
    fun sent(changes: List<Change>) = synchronized(LOCK) {
        saveQueueLocked(getQueue().sent(changes))
    }

    /** A choice made in the reader takes the place of older, opposite ones that wait here. Returns the stories that had one. */
    fun overrule(ids: Set<Long>, read: Boolean?, starred: Boolean?): List<Long> = synchronized(LOCK) {
        val queue = getQueue()
        val newer = queue.overruledBy(ids, read, starred)
        if (newer.isNotEmpty()) saveQueueLocked(queue.merge(newer))
        newer.map { it.id }
    }

    /** The next value to send, one at a time and as it is by now; null when all were [tried]. */
    fun nextToSend(tried: Set<Change>): Change? = getQueue().values().firstOrNull { it !in tried }

    private fun seenList(): List<Long> {
        val raw = kv.get(K_SEEN) ?: return emptyList()
        return raw.split(',').mapNotNull { it.toLongOrNull() }
    }

    fun clearSeen() = synchronized(LOCK) {
        kv.put(K_SEEN, null)
        kv.put(K_SEEN_PRIMED, null)
    }

    // -------------------------------------------------------------- settings

    fun saveSettings(settings: NotificationSettings) = synchronized(LOCK) {
        kv.put(K_SETTINGS, settings.toJson().toString())
    }

    fun getSettings(): NotificationSettings = synchronized(LOCK) {
        val raw = kv.get(K_SETTINGS) ?: return@synchronized NotificationSettings.DEFAULT
        try {
            NotificationSettings.fromJson(JSONObject(raw))
        } catch (_: Exception) {
            NotificationSettings.DEFAULT
        }
    }

    // -------------------------------------------------------------- sources

    /** The sources the reader can open, in its own order; at most [Source.MAX_SOURCES]. */
    fun saveSources(sources: List<Source>) = saveList(K_SOURCES, sources.take(Source.MAX_SOURCES))

    fun getSources(): List<Source> = getList(K_SOURCES)

    /** The sources opened last on this phone, newest first; at most [Source.MAX_QUICK]. */
    fun saveQuickSources(sources: List<Source>) = saveList(K_QUICK_SOURCES, sources.take(Source.MAX_QUICK))

    fun getQuickSources(): List<Source> = getList(K_QUICK_SOURCES)

    private fun saveList(key: String, sources: List<Source>) = synchronized(LOCK) {
        kv.put(key, JSONArray().also { a -> sources.forEach { a.put(it.toJson()) } }.toString())
    }

    private fun getList(key: String): List<Source> = synchronized(LOCK) {
        val raw = kv.get(key) ?: return@synchronized emptyList()
        try {
            val a = JSONArray(raw)
            List(a.length()) { Source.fromJson(a.getJSONObject(it)) }
        } catch (_: Exception) {
            emptyList()
        }
    }

    /** What the menu of the app's icon last received, to leave it alone when nothing changed. */
    fun getIconMenu(): String = kv.get(K_ICON_MENU) ?: ""
    fun setIconMenu(signature: String) = synchronized(LOCK) { kv.put(K_ICON_MENU, signature) }

    // ------------------------------------------------------ kept source answers

    fun getSourceAnswers(): Map<Long, SourceAnswer> = synchronized(LOCK) { getSourceAnswersLocked() }

    private fun getSourceAnswersLocked(): Map<Long, SourceAnswer> {
        val raw = kv.get(K_SOURCE_ANSWERS) ?: return emptyMap()
        return try {
            val o = JSONObject(raw)
            val out = HashMap<Long, SourceAnswer>()
            for (key in o.keys()) {
                val id = key.toLongOrNull() ?: continue
                val answer = SourceAnswer.fromJson(o.optJSONObject(key)) ?: continue
                out[id] = answer
            }
            out
        } catch (_: Exception) {
            emptyMap()
        }
    }

    /** Stores one kept answer; at most [SourceStories.MAX_SOURCES], the least recently fetched dropped. */
    fun saveSourceAnswer(sourceId: Long, answer: SourceAnswer) = synchronized(LOCK) {
        val next = getSourceAnswersLocked().toMutableMap()
        next[sourceId] = answer
        saveSourceAnswersLocked(next)
    }

    fun clearSourceAnswers() = synchronized(LOCK) { kv.put(K_SOURCE_ANSWERS, null) }

    // Called with LOCK held.
    private fun saveSourceAnswersLocked(map: Map<Long, SourceAnswer>) {
        val capped = if (map.size <= SourceStories.MAX_SOURCES) {
            map
        } else {
            map.toList().sortedBy { it.second.fetchedAt }.takeLast(SourceStories.MAX_SOURCES).toMap()
        }
        kv.put(K_SOURCE_ANSWERS, JSONObject().also { o -> capped.forEach { (id, a) -> o.put(id.toString(), a.toJson()) } }.toString())
    }

    // ------------------------------------------------- full texts for offline reading

    /** Whether the background refresh keeps the newest unread stories with their full text. */
    fun isKeepArticles(): Boolean = kv.get(K_KEEP_ARTICLES) == "1"

    /**
     * keepArticles of the contract: on false (and before the first call) nothing
     * is kept and what was kept is deleted.
     */
    fun setKeepArticles(on: Boolean) = synchronized(LOCK) {
        kv.put(K_KEEP_ARTICLES, if (on) "1" else null)
        if (!on) deleteArticles()
    }

    /** Whether widgets and the digest notification hide unread numbers. */
    fun isHideCounts(): Boolean = kv.get(K_HIDE_COUNTS) == "1"

    /**
     * hideCounts of the contract: false before the first call. Returns true when
     * the stored value changed.
     */
    fun setHideCounts(on: Boolean): Boolean = synchronized(LOCK) {
        if (isHideCounts() == on) return@synchronized false
        kv.put(K_HIDE_COUNTS, if (on) "1" else null)
        true
    }

    /**
     * Keeps the body of GET /v1/entries byte for byte, replacing the previous
     * one, but only when keeping is on. In a private file under noBackupFilesDir,
     * which is never backed up.
     */
    fun keepArticlesBody(body: ByteArray) = synchronized(LOCK) {
        if (!isKeepArticles()) return
        try {
            val file = articlesFile() ?: return
            file.parentFile?.mkdirs()
            file.writeBytes(body)
        } catch (_: Exception) {
            // A body that cannot be kept is simply not there offline.
        }
    }

    /**
     * The kept answer once: when it arrived (ISO 8601) and its JSON text exactly
     * as the server sent it, then the file is deleted. Null when there is none.
     */
    fun takeKeptArticles(): Pair<String, ByteArray>? = synchronized(LOCK) {
        val file = articlesFile() ?: return null
        if (!file.exists()) return null
        try {
            val receivedAt = java.time.Instant.ofEpochMilli(file.lastModified()).toString()
            val body = file.readBytes()
            file.delete()
            receivedAt to body
        } catch (_: Exception) {
            null
        }
    }

    private fun articlesFile(): File? = noBackupDir?.let { File(it, "articles.json") }

    /** The pictures of the kept articles, or null where nothing can be kept. */
    fun offlinePictures(): OfflinePictures? = picturesFolder()?.let { OfflinePictures(it) }

    private fun picturesFolder(): File? = noBackupDir?.let { File(it, "article-pictures") }

    private fun deleteArticles() {
        articlesFile()?.delete()
        picturesFolder()?.deleteRecursively()
    }

    // ---------------------------------------------------------------- session

    fun saveSessionBlob(blob: String?) = synchronized(LOCK) { kv.put(K_SESSION, blob) }
    fun getSessionBlob(): String? = kv.get(K_SESSION)
    fun saveReaderUrl(url: String) = synchronized(LOCK) { kv.put(K_READER_URL, url) }
    fun getReaderUrl(): String = kv.get(K_READER_URL) ?: ""
    fun setAuthInvalid(v: Boolean) = synchronized(LOCK) { kv.put(K_AUTH_BAD, if (v) "1" else null) }
    fun isAuthInvalid(): Boolean = kv.get(K_AUTH_BAD) == "1"
    fun setNotifAsked(v: Boolean) = synchronized(LOCK) { kv.put(K_NOTIF_ASKED, if (v) "1" else null) }
    fun isNotifAsked(): Boolean = kv.get(K_NOTIF_ASKED) == "1"

    /** When the digest that is waiting should come, in milliseconds; null when none is. */
    fun getDigestDue(): Long? = kv.get(K_DIGEST_DUE)?.toLongOrNull()
    fun setDigestDue(at: Long?) = synchronized(LOCK) { kv.put(K_DIGEST_DUE, at?.toString()) }

    /** When the server last answered a refresh made by the phone itself, or "". */
    fun getLastCheck(): String = kv.get(K_LAST_CHECK) ?: ""
    fun setLastCheck(at: String) = synchronized(LOCK) { kv.put(K_LAST_CHECK, at) }

    // ----------------------------------------------------------------- launch

    fun savePendingLaunch(route: String, action: String) = synchronized(LOCK) {
        kv.put(K_LAUNCH, JSONObject().put("route", route).put("action", action).toString())
    }

    fun takePendingLaunch(): Pair<String, String>? = synchronized(LOCK) {
        val raw = kv.get(K_LAUNCH) ?: return@synchronized null
        kv.put(K_LAUNCH, null)
        try {
            val o = JSONObject(raw)
            o.getString("route") to o.optString("action")
        } catch (_: Exception) {
            null
        }
    }

    /** The server that refused the key, while what waits for it is kept; null otherwise. */
    fun keptServer(): String? = kv.get(K_KEPT_SERVER)

    /**
     * The account goes. With [keeping], the server that refused its key, what waits to be sent and the
     * notification settings stay for it.
     */
    fun endAccount(keeping: String?) = synchronized(LOCK) {
        if (keeping == null) return@synchronized clearAll()
        kv.put(K_KEPT_SERVER, keeping)
        kv.clear(keep = setOf(K_KEPT_SERVER, K_QUEUE, K_SETTINGS))
        deleteArticles()
        deleteAccountCaches()
    }

    /** Before a session on [server] is stored: what the [previous] one left is kept or cleared. */
    fun startAccount(previous: Credentials.Session?, server: String, token: String) = synchronized(LOCK) {
        val from = previous?.server ?: keptServer()
        when {
            from != null && from != server -> clearAll()
            // A new key for the same server: the same person signing in again, as far as can be told.
            previous != null && previous.token != token -> clearAccount(includingSettings = false, keepQueue = true)
        }
        kv.put(K_KEPT_SERVER, null)
    }

    /** Everything of the previous account; settings stay unless asked. */
    fun clearAccount(includingSettings: Boolean, keepQueue: Boolean = false) = synchronized(LOCK) {
        kv.put(K_SNAPSHOT, null)
        kv.put(K_SEEN, null)
        kv.put(K_SEEN_PRIMED, null)
        if (!keepQueue) kv.put(K_QUEUE, null)
        kv.put(K_OUTBOX, null)
        kv.put(K_LAUNCH, null)
        kv.put(K_AUTH_BAD, null)
        kv.put(K_SOURCES, null)
        kv.put(K_QUICK_SOURCES, null)
        kv.put(K_ICON_MENU, null)
        kv.put(K_SOURCE_ANSWERS, null)
        kv.put(K_KEEP_ARTICLES, null)
        kv.put(K_HIDE_COUNTS, null)
        deleteArticles()
        if (includingSettings) kv.put(K_SETTINGS, null)
        deleteAccountCaches()
    }

    fun clearAll() = synchronized(LOCK) {
        kv.clear()
        deleteArticles()
        deleteAccountCaches()
    }

    /** The icon and picture caches of the widgets go with the account. */
    private fun deleteAccountCaches() {
        val ctx = appContext ?: return
        for (name in ACCOUNT_CACHE_DIRS) deleteRecursive(File(ctx.cacheDir, name))
    }

    private fun deleteRecursive(file: File) {
        if (file.isDirectory) file.listFiles()?.forEach { deleteRecursive(it) }
        file.delete()
    }

    // Called with LOCK held.
    private fun saveSnapshotLocked(snapshot: Snapshot) {
        kv.put(K_SNAPSHOT, snapshot.toJson().toString())
    }

    private fun saveQueueLocked(queue: ChangeQueue) {
        kv.put(K_QUEUE, queue.toJson().toString())
    }
}
