package io.github.jfsdias.newsflux.core

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

/** String key-value backing; SharedPreferences in the app, in-memory in tests. */
interface KeyValueStore {
    fun get(key: String): String?
    fun put(key: String, value: String?)
    fun clear()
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

    override fun clear() = prefs.edit().clear().apply()
}

/**
 * Shared storage for the snapshot, seen ids, notification settings, change
 * queue, outbox and the pending launch. One process-wide lock makes every
 * read-modify-write atomic. No credentials or article text are stored here.
 */
class Store(private val kv: KeyValueStore) {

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
        private const val K_NOTIF_BASELINE = "notif_baseline_done"
        private const val K_NOTIF_ASKED = "notif_asked"
        private const val K_WIDGET_LIST = "widget_list"

        fun of(context: Context) = Store(PrefsKeyValueStore(context))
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
        val next = Merge.applyChanges(snapshot, getQueue().toList())
        kv.put(K_SNAPSHOT, next.toJson().toString())
        next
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

    // ---------------------------------------------------------------- session

    fun saveSessionBlob(blob: String?) = synchronized(LOCK) { kv.put(K_SESSION, blob) }
    fun getSessionBlob(): String? = kv.get(K_SESSION)
    fun saveReaderUrl(url: String) = synchronized(LOCK) { kv.put(K_READER_URL, url) }
    fun getReaderUrl(): String = kv.get(K_READER_URL) ?: ""
    fun setAuthInvalid(v: Boolean) = synchronized(LOCK) { kv.put(K_AUTH_BAD, if (v) "1" else null) }
    fun isAuthInvalid(): Boolean = kv.get(K_AUTH_BAD) == "1"
    fun setNotifBaselineDone(v: Boolean) = synchronized(LOCK) { kv.put(K_NOTIF_BASELINE, if (v) "1" else null) }
    fun isNotifBaselineDone(): Boolean = kv.get(K_NOTIF_BASELINE) == "1"
    fun setNotifAsked(v: Boolean) = synchronized(LOCK) { kv.put(K_NOTIF_ASKED, if (v) "1" else null) }
    fun isNotifAsked(): Boolean = kv.get(K_NOTIF_ASKED) == "1"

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

    // ------------------------------------------------------------------ misc

    fun saveWidgetList(list: String) = synchronized(LOCK) { kv.put(K_WIDGET_LIST, list) }
    fun getWidgetList(): String = kv.get(K_WIDGET_LIST) ?: "essentials"

    /** Everything of the previous account; settings stay unless asked. */
    fun clearAccount(includingSettings: Boolean) = synchronized(LOCK) {
        kv.put(K_SNAPSHOT, null)
        kv.put(K_SEEN, null)
        kv.put(K_SEEN_PRIMED, null)
        kv.put(K_QUEUE, null)
        kv.put(K_OUTBOX, null)
        kv.put(K_LAUNCH, null)
        kv.put(K_AUTH_BAD, null)
        kv.put(K_NOTIF_BASELINE, null)
        if (includingSettings) kv.put(K_SETTINGS, null)
    }

    fun clearAll() = synchronized(LOCK) { kv.clear() }

    // Called with LOCK held.
    private fun saveSnapshotLocked(snapshot: Snapshot) {
        kv.put(K_SNAPSHOT, snapshot.toJson().toString())
    }

    private fun saveQueueLocked(queue: ChangeQueue) {
        kv.put(K_QUEUE, queue.toJson().toString())
    }
}
