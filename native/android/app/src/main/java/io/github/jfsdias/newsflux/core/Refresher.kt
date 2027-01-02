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
class Refresher internal constructor(
    private val store: Store,
    private val account: () -> Credentials.Session?,
    private val client: MinifluxClient = MinifluxClient(),
    limitMs: Long = LIMIT_MS,
    private val writeRecord: (((TroubleRecord) -> Unit) -> Unit)? = null,
) {

    constructor(context: Context) : this(
        Store.of(context), Credentials(context)::load,
        writeRecord = { operation -> TroubleRecord.onDisk(context, operation) },
    )

    private class Progress(var code: String = "STOPPED", var sent: Int = 0)

    private inline fun <T> recordRun(area: TroubleRecord.Area, how: String, work: (Progress) -> T): T {
        val run = if (writeRecord != null) TroubleRecord.Run(area, how) else null
        if (run != null) writeRecord?.invoke { it.start(run) }
        val progress = Progress()
        try {
            return work(progress)
        } catch (error: Exception) {
            progress.code = TroubleRecord.cause(error)
            throw error
        } finally {
            if (run != null) {
                val sent = progress.sent
                val code = progress.code
                val kept = runCatching { store.getQueue().size() }.getOrDefault(0)
                writeRecord?.invoke { it.finish(run, code, sent, kept) }
            }
        }
    }

    private fun noteQueue(code: String) {
        writeRecord?.invoke { it.note(TroubleRecord.Area.queue, code) }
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
    private enum class Sent { ALL, SOME_WAIT, OUT_OF_TIME, NO_SESSION, REFUSED, STOPPED }

    /** Sends the queued changes. False while any of them still has to be tried again. */
    fun flushQueue(): Boolean = recordRun(TroubleRecord.Area.queue, "CHANGE_WORK") { progress ->
        val result = send(progress)
        progress.code = when (result) {
            Sent.ALL -> "OK"
            Sent.SOME_WAIT -> progress.code
            else -> result.name
        }
        result == Sent.ALL
    }

    /** One at a time: an older value may not reach the server after a newer one. */
    private fun send(progress: Progress): Sent = synchronized(SENDING) { sendQueue(progress) }

    private fun sendQueue(progress: Progress): Sent {
        val session = account() ?: return Sent.NO_SESSION
        if (store.isAuthInvalid()) return Sent.REFUSED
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
                progress.code = TroubleRecord.cause(error)
                noteQueue(progress.code)
                0
            }
            if (status in 100..599 && status !in 200..299) {
                noteQueue(status.toString())
            }
            when (status) {
                in 200..299 -> {
                    store.sent(listOf(change))
                    progress.sent++
                }
                // Never to be taken.
                400, 422 -> store.sent(listOf(change))
                401, 403 -> {
                    refused(session)
                    return if (store.isAuthInvalid()) Sent.REFUSED else Sent.STOPPED
                }
                else -> {
                    if (status != 0) progress.code = if (status in 100..599) status.toString() else "FAILED"
                    result = Sent.SOME_WAIT
                }
            }
        }
    }

    private fun isCurrent(session: Credentials.Session): Boolean =
        account()?.let { it.server == session.server && it.token == session.token } == true

    /** The answer to an account that is gone says nothing about the one signed in now. */
    private fun refused(session: Credentials.Session) {
        if (isCurrent(session)) store.setAuthInvalid(true)
    }

    fun refresh(origin: String = "PERIODIC"): Outcome = recordRun(TroubleRecord.Area.refresh, origin) { progress ->
        val result = refreshOnce(progress)
        if (result is Outcome.Ok) progress.code = "OK"
        result
    }

    private fun refreshOnce(progress: Progress): Outcome {
        val session = account()
        if (session == null) {
            progress.code = "NO_SESSION"
            return Outcome.NoSession
        }
        if (store.isAuthInvalid()) {
            progress.code = "REFUSED"
            return Outcome.AuthStopped
        }
        when (val result = send(progress)) {
            Sent.REFUSED, Sent.NO_SESSION, Sent.STOPPED -> {
                progress.code = result.name
                return if (store.isAuthInvalid()) Outcome.AuthStopped else Outcome.NoSession
            }
            Sent.OUT_OF_TIME -> {
                progress.code = result.name
                return Outcome.Failed
            }
            else -> Unit
        }
        val waiting = store.getQueue().toList()
        val before = store.getSnapshot()
        val fetched = try {
            client.fetchUnread(session.server, session.token, maxOf(leftMs(), 1_000))
        } catch (error: Exception) {
            progress.code = TroubleRecord.cause(error)
            return Outcome.Failed // any other failure keeps the old snapshot
        } ?: run {
            refused(session)
            progress.code = "REFUSED"
            return Outcome.AuthStopped
        }
        val (entries, total, body) = fetched
        val now = Instant.now().toString()
        // The account may have changed while the server answered, and one that goes now must find all
        // of this written, or none: looked at and written as one step (Store.endAccount).
        return synchronized(Store.LOCK) {
            if (!isCurrent(session)) {
                progress.code = "STOPPED"
                return Outcome.NoSession
            }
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
