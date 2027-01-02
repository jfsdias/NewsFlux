package io.github.jfsdias.newsflux.core

import android.content.Context
import java.time.Instant

/**
 * One background refresh run: send queued changes, fetch unread entries, merge
 * the snapshot, reload widgets, post notifications. Requests
 * block, so the time limit is kept here: each one gets what is left of it. A 401/403 stops refreshing until the
 * next setSession; a 400/422 change will never succeed and is dropped; any other
 * failure keeps that change and goes on with the next ones and with the stories.
 */
class Refresher(
    private val store: Store,
    private val account: () -> Credentials.Session?,
    private val client: MinifluxClient = MinifluxClient(),
    limitMs: Long = LIMIT_MS,
) {

    constructor(context: Context) : this(Store.of(context), Credentials(context)::load) {
        recordContext = context.applicationContext
    }

    private var recordContext: Context? = null

    private fun note(area: TroubleRecord.Area, code: String, sent: Int? = null, kept: Int? = null) {
        recordContext?.let { TroubleRecord.note(it, area, code, sent, kept) }
    }

    private fun failure(area: TroubleRecord.Area, error: Exception) {
        recordContext?.let { TroubleRecord.failure(it, area, error) }
    }

    private val deadline = System.nanoTime() + limitMs * 1_000_000

    private fun leftMs(): Int = ((deadline - System.nanoTime()) / 1_000_000).toInt()

    sealed class Outcome {
        object NoSession : Outcome()
        object AuthStopped : Outcome()
        object Failed : Outcome()
        /** [entries] are the newest unread stories; [complete] when there are no others. */
        data class Ok(val newStories: List<Story>, val entries: List<Story>, val complete: Boolean) : Outcome()
    }

    /** How far the queue got: all gone, some kept for later, no time left, or no account to send to. */
    private enum class Sent { ALL, SOME_WAIT, OUT_OF_TIME, STOPPED }

    /** Sends the queued changes. False while any of them still has to be tried again. */
    fun flushQueue(): Boolean {
        note(TroubleRecord.Area.queue, "CHANGE_WORK")
        var sent = 0
        val result = send { sent++ }
        note(TroubleRecord.Area.queue, result.name, sent = sent, kept = store.getQueue().toList().size)
        return result == Sent.ALL
    }

    /** One at a time: an older value may not reach the server after a newer one. */
    private fun send(sent: () -> Unit): Sent = synchronized(SENDING) { sendQueue(sent) }

    private fun sendQueue(sent: () -> Unit): Sent {
        val session = account() ?: return Sent.STOPPED
        if (store.isAuthInvalid()) return Sent.STOPPED
        val tried = HashSet<Change>()
        var result = Sent.ALL
        while (true) {
            // The reader may change a story while the others are sent: its newer value then follows the older one.
            val change = store.nextToSend(tried) ?: return result
            tried.add(change)
            // What waits by now may belong to another account.
            if (!isCurrent(session)) return Sent.STOPPED
            if (leftMs() < 1_000) return Sent.OUT_OF_TIME
            val (field, value) = if (change.read != null) "status" to (if (change.read) "read" else "unread") else "starred" to (change.starred == true)
            val status = try {
                client.putEntries(session.server, session.token, listOf(change.id), field, value, minOf(leftMs(), ONE_CHANGE_MS))
            } catch (error: Exception) {
                failure(TroubleRecord.Area.queue, error)
                0
            }
            if (status in 400..599) note(TroubleRecord.Area.queue, status.toString())
            when (status) {
                in 200..299 -> {
                    store.sent(listOf(change))
                    sent()
                }
                // Never to be taken.
                400, 422 -> store.sent(listOf(change))
                401, 403 -> {
                    refused(session)
                    return Sent.STOPPED
                }
                else -> result = Sent.SOME_WAIT
            }
        }
    }

    private fun isCurrent(session: Credentials.Session): Boolean =
        account()?.let { it.server == session.server && it.token == session.token } == true

    /** The answer to an account that is gone says nothing about the one signed in now. */
    private fun refused(session: Credentials.Session) {
        if (isCurrent(session)) store.setAuthInvalid(true)
    }

    fun refresh(origin: String = "PERIODIC"): Outcome {
        note(TroubleRecord.Area.refresh, origin)
        var sent = 0
        val result = refreshOnce { sent++ }
        val code = when (result) {
            Outcome.NoSession -> "NO_SESSION"
            Outcome.AuthStopped -> "REFUSED"
            Outcome.Failed -> "FAILED"
            is Outcome.Ok -> "OK"
        }
        note(TroubleRecord.Area.refresh, code, sent = sent, kept = store.getQueue().toList().size)
        return result
    }

    private fun refreshOnce(sent: () -> Unit): Outcome {
        val session = account() ?: return Outcome.NoSession
        if (store.isAuthInvalid()) return Outcome.AuthStopped
        when (send(sent)) {
            Sent.STOPPED -> return if (store.isAuthInvalid()) Outcome.AuthStopped else Outcome.NoSession
            Sent.OUT_OF_TIME -> return Outcome.Failed
            else -> Unit
        }
        val waiting = store.getQueue().toList()
        val before = store.getSnapshot()
        val fetched = try {
            client.fetchUnread(session.server, session.token, maxOf(leftMs(), 1_000))
        } catch (error: Exception) {
            failure(TroubleRecord.Area.refresh, error)
            return Outcome.Failed // any other failure keeps the old snapshot
        } ?: run {
            refused(session)
            return Outcome.AuthStopped
        }
        val (entries, total, body) = fetched
        val now = Instant.now().toString()
        // The account may have changed while the server answered, and one that goes now must find all
        // of this written, or none: looked at and written as one step (Store.endAccount).
        return synchronized(Store.LOCK) {
            if (!isCurrent(session)) return Outcome.NoSession
            store.setLastCheck(now)
            // With keepArticles on, the raw answer is kept as it is, for reading without internet.
            if (store.isKeepArticles()) store.keepArticlesBody(body)
            val newStories = store.newIdsAmong(entries.map { it.id })
                .mapNotNull { id -> entries.firstOrNull { it.id == id } }
            store.publishAnswer(before, waiting) { Merge.mergeSnapshot(it, total, entries, now) }
            store.markSeen(entries.map { it.id })
            Outcome.Ok(newStories, entries, entries.size >= total)
        }
    }

    companion object {
        const val LIMIT_MS = 25_000L
        /** A change without an answer may not use up the time of the others and of the stories. */
        private const val ONE_CHANGE_MS = 10_000
        private val SENDING = Any()
    }
}
