package io.github.jfsdias.newsflux.core

import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject

/**
 * The kept answer of one source's unread stories: what the widget shows at
 * once and what it falls back to when the server does not answer.
 */
data class SourceAnswer(
    val fetchedAt: Long,
    val total: Int,
    val gone: Boolean,
    val stories: List<Story>,
) {
    fun toJson(): JSONObject = JSONObject()
        .put("fetchedAt", fetchedAt)
        .put("total", total)
        .put("gone", gone)
        .put("stories", JSONArray().also { a -> stories.forEach { a.put(it.toJson()) } })

    companion object {
        fun fromJson(o: JSONObject?): SourceAnswer? {
            if (o == null) return null
            val arr = o.optJSONArray("stories") ?: return null
            return SourceAnswer(
                fetchedAt = o.optLong("fetchedAt"),
                total = o.optInt("total"),
                gone = o.optBoolean("gone"),
                stories = List(arr.length()) { Story.fromJson(arr.getJSONObject(it)) }.take(SourceStories.MAX_STORIES),
            )
        }
    }
}

/**
 * The unread stories of ONE source, as docs/native-bridge.md. The last answer of
 * each source (at most [MAX_SOURCES] sources, [MAX_STORIES] stories each) is kept
 * in the Store under Store.LOCK and removed with the account. load() runs off
 * the main thread; its clock and fetcher are injected for the unit tests.
 */
object SourceStories {
    const val MAX_SOURCES = 20
    const val MAX_STORIES = 20
    /** A kept answer younger than this is used as it is, without a request. */
    const val FRESH_MS = 10_000L

    fun kept(store: Store, sourceId: Long): SourceAnswer? = store.getSourceAnswers()[sourceId]

    /** True when the kept answer is less than 10 seconds old. */
    fun fresh(answer: SourceAnswer, now: Long): Boolean = now - answer.fetchedAt < FRESH_MS

    /**
     * One change from outside the reader applied to a kept answer: Mark as read
     * takes the story out and lowers the total (never below 0), Save only
     * changes the star. [belongsToSource] says the changed story is of this
     * source even when it is not among the kept stories. Pure logic, unit-tested.
     */
    fun applyChange(answer: SourceAnswer, change: Change, belongsToSource: Boolean = answer.stories.any { it.id == change.id }): SourceAnswer {
        var total = answer.total
        var stories = answer.stories
        val present = stories.any { it.id == change.id }
        if (change.read == true) {
            if (present) stories = stories.filter { it.id != change.id }
            if (present || belongsToSource) total -= 1
        }
        if (change.starred != null) {
            stories = stories.map { if (it.id == change.id) it.copy(starred = change.starred!!) else it }
        }
        return answer.copy(total = total.coerceAtLeast(0), stories = stories)
    }

    /** The changes still in the queue win over a fresh answer of the server. */
    private fun withQueue(store: Store, sourceId: Long, answer: SourceAnswer): SourceAnswer {
        val queue = store.getQueue().toList()
        if (queue.isEmpty()) return answer
        val snap = store.getSnapshot()
        return queue.fold(answer) { a, c ->
            applyChange(a, c, a.stories.any { it.id == c.id } || belongs(snap, sourceId, c.id))
        }
    }

    /** The changed story is of this source and still unread somewhere: its read lowers the total once. */
    private fun belongs(snap: Snapshot?, sourceId: Long, id: Long): Boolean =
        snap?.story(id)?.let { it.feedId == sourceId && !it.read } == true

    /**
     * The unread stories of one source, off the main thread. The kept answer is
     * used as it is while it is less than 10 seconds old (the changes made outside
     * the reader were already applied to it by Store.change, so applying the queue
     * again would count them twice); otherwise the server is asked (GET
     * /v1/feeds/<id>/entries, at most once every 10 seconds per source, also when
     * many widgets ask at once) and the queued changes are applied to the fresh
     * answer. A 400 or a 404 marks the source gone; a 401/403 is refused as in
     * Refresher; any other failure keeps the kept answer. Nothing is stored when
     * the account changed while the server answered. Returns the answer to show,
     * or null when there is none.
     */
    suspend fun load(
        store: Store,
        sourceId: Long,
        session: () -> Credentials.Session?,
        now: () -> Long = { System.currentTimeMillis() },
        fetch: suspend (Credentials.Session, Long) -> MinifluxClient.FeedAnswer? = { s, id ->
            MinifluxClient().fetchFeedEntries(s.server, s.token, id)
        },
    ): SourceAnswer? {
        if (sourceId <= 0) return null
        // Many widgets may ask for the same source at once: one request per window.
        val lock = locks.computeIfAbsent(sourceId) { Mutex() }
        return lock.withLock {
            val kept = kept(store, sourceId)
            if (kept != null && fresh(kept, now())) return@withLock kept
            val current = session() ?: return@withLock kept
            if (store.isAuthInvalid()) return@withLock kept
            val answer = try {
                fetch(current, sourceId)
            } catch (_: Exception) {
                null // any other failure keeps the kept answer
            }
            // The account may have changed while the server answered: store nothing.
            val still = session()
            if (still == null || still.server != current.server || still.token != current.token) return@withLock kept
            when (answer) {
                is MinifluxClient.FeedAnswer.Ok -> {
                    val fresh = SourceAnswer(now(), answer.total.coerceAtLeast(0), false, answer.stories.take(MAX_STORIES))
                    val stored = withQueue(store, sourceId, fresh)
                    store.saveSourceAnswer(sourceId, stored)
                    stored
                }
                is MinifluxClient.FeedAnswer.Gone -> {
                    val gone = SourceAnswer(now(), kept?.total ?: 0, true, emptyList())
                    store.saveSourceAnswer(sourceId, gone)
                    gone
                }
                is MinifluxClient.FeedAnswer.Refused -> {
                    // Same as Refresher.refused: stop until the next setSession.
                    store.setAuthInvalid(true)
                    kept
                }
                null -> kept
            }
        }
    }

    private val locks = java.util.concurrent.ConcurrentHashMap<Long, Mutex>()
}
