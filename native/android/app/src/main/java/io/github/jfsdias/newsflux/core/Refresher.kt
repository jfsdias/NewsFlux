package io.github.jfsdias.newsflux.core

import android.content.Context
import java.time.Instant

/**
 * One background refresh run: send queued changes, fetch unread entries, merge
 * the snapshot, reload widgets, post notifications. Requests
 * block, so the time limit is kept here: each one gets what is left of it. A 401/403 stops refreshing until the
 * next setSession; a 400/404/422 change will never succeed and is dropped; a
 * 5xx or network failure keeps the change and stops the run.
 */
class Refresher(private val context: Context, limitMs: Long = LIMIT_MS) {

    private val store = Store.of(context)
    private val creds = Credentials(context)
    private val client = MinifluxClient()
    private val deadline = System.nanoTime() + limitMs * 1_000_000

    private fun leftMs(): Int = ((deadline - System.nanoTime()) / 1_000_000).toInt()

    sealed class Outcome {
        object NoSession : Outcome()
        object AuthStopped : Outcome()
        object Failed : Outcome()
        /** [entries] are the newest unread stories; [complete] when there are no others. */
        data class Ok(val newStories: List<Story>, val entries: List<Story>, val complete: Boolean) : Outcome()
    }

    /**
     * Sends the queued changes. Returns false when stopped (auth) or no session.
     * One at a time: an older value may not reach the server after a newer one.
     */
    fun flushQueue(): Boolean = synchronized(SENDING) { sendQueue() }

    private fun sendQueue(): Boolean {
        val session = creds.load() ?: return false
        if (store.isAuthInvalid()) return false
        val tried = HashSet<Change>()
        while (true) {
            // The reader may change a story while the others are sent: its newer value then follows the older one.
            val change = store.nextToSend(tried) ?: return true
            tried.add(change)
            // What waits by now may belong to another account.
            if (leftMs() < 1_000 || !isCurrent(session)) return false
            val (field, value) = if (change.read != null) "status" to (if (change.read) "read" else "unread") else "starred" to (change.starred == true)
            val status = try {
                client.putEntries(session.server, session.token, listOf(change.id), field, value, leftMs())
            } catch (_: Exception) {
                0
            }
            if (!classify(status, listOf(change), session)) return false
        }
    }

    /**
     * 2xx and 400/404/422 remove the sent value; 5xx or network failure keeps
     * it and stops the run; 401/403 marks the account refused and stops.
     * Returns false when the run must stop.
     */
    private fun classify(status: Int, sent: List<Change>, session: Credentials.Session): Boolean {
        when {
            status in 200..299 -> store.sent(sent)
            status == 401 || status == 403 -> {
                refused(session)
                return false
            }
            status == 400 || status == 404 || status == 422 -> store.sent(sent) // will never succeed: drop
            else -> return false // 5xx or network failure: keep it, stop the rest of this run
        }
        return true
    }

    private fun isCurrent(session: Credentials.Session): Boolean =
        creds.load()?.let { it.server == session.server && it.token == session.token } == true

    /** The answer to an account that is gone says nothing about the one signed in now. */
    private fun refused(session: Credentials.Session) {
        if (isCurrent(session)) store.setAuthInvalid(true)
    }

    fun refresh(): Outcome {
        val session = creds.load() ?: return Outcome.NoSession
        if (store.isAuthInvalid()) return Outcome.AuthStopped
        if (!flushQueue()) return Outcome.AuthStopped
        val waiting = store.getQueue().toList()
        val before = store.getSnapshot()
        val fetched = try {
            client.fetchUnread(session.server, session.token, maxOf(leftMs(), 1_000))
        } catch (_: Exception) {
            return Outcome.Failed // any other failure keeps the old snapshot
        } ?: run {
            refused(session)
            return Outcome.AuthStopped
        }
        // The account may have changed while the server answered.
        if (!isCurrent(session)) return Outcome.NoSession
        val (entries, total, body) = fetched
        val now = Instant.now().toString()
        store.setLastCheck(now)
        // With keepArticles on, the raw answer is kept as it is, for reading without internet.
        if (store.isKeepArticles()) store.keepArticlesBody(body)
        val newStories = store.newIdsAmong(entries.map { it.id })
            .mapNotNull { id -> entries.firstOrNull { it.id == id } }
        store.publishAnswer(before, waiting) { Merge.mergeSnapshot(it, total, entries, now) }
        store.markSeen(entries.map { it.id })
        return Outcome.Ok(newStories, entries, entries.size >= total)
    }

    companion object {
        const val LIMIT_MS = 25_000L
        private val SENDING = Any()
    }
}
