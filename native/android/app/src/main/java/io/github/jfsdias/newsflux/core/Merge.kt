package io.github.jfsdias.newsflux.core

import java.time.Instant
import java.time.OffsetDateTime

/**
 * Snapshot merge and change application, ported from the iPhone
 * Refresher.merge / Snapshot.applying. Pure logic, unit-tested on the JVM.
 */
object Merge {

    /**
     * Keeps [Snapshot.essentials] in order: a story present in the answer keeps
     * its own text and image and takes only `starred` from the fresh one; a
     * story missing from an answer that holds fewer than [total] stories may
     * still be unread when it is older than the oldest story of the answer.
     */
    fun mergeSnapshot(old: Snapshot?, total: Int, unread: List<Story>, nowIso: String): Snapshot {
        val byId = HashMap<Long, Story>()
        for (s in unread) if (!byId.containsKey(s.id)) byId[s.id] = s
        val oldest = if (unread.size < total) unread.lastOrNull()?.publishedAt else null
        val essentials = old?.essentials?.mapNotNull { story ->
            byId[story.id]?.let { fresh -> story.copy(read = false, starred = fresh.starred) }
                ?: if (oldest != null && olderThan(story.publishedAt, oldest)) {
                    if (story.read) null else story
                } else null
        } ?: emptyList()
        return Snapshot(nowIso, total.coerceAtLeast(0), essentials, unread.take(Snapshot.MAX_LATEST))
    }

    private fun olderThan(a: String, b: String): Boolean {
        val da = parseInstant(a)
        val db = parseInstant(b)
        return if (da != null && db != null) da < db else a < b
    }

    private fun parseInstant(text: String): Instant? = try {
        OffsetDateTime.parse(text).toInstant()
    } catch (_: Exception) {
        try {
            Instant.parse(text)
        } catch (_: Exception) {
            null
        }
    }

    /** Entry ids never seen before, in the order they arrived. */
    fun newIds(entries: List<Story>, seen: Set<Long>): List<Long> =
        entries.map { it.id }.filter { it !in seen }

    /**
     * The same snapshot with changes applied, keeping the unread count honest:
     * one adjustment per story whose read state really changed; read and
     * starred are applied together.
     */
    fun applyChanges(snapshot: Snapshot, changes: List<Change>): Snapshot {
        var copy = snapshot.copy(
            unread = snapshot.unread.coerceAtLeast(0),
            essentials = snapshot.essentials.take(Snapshot.MAX_ESSENTIALS),
            latest = snapshot.latest.take(Snapshot.MAX_LATEST),
        )
        fun story(id: Long): Story? =
            copy.essentials.firstOrNull { it.id == id } ?: copy.latest.firstOrNull { it.id == id }
        for (change in changes) {
            if (change.read != null) {
                val current = story(change.id)
                if (current != null && current.read != change.read) {
                    copy = copy.copy(unread = (copy.unread + (if (change.read) -1 else 1)).coerceAtLeast(0))
                }
            }
            fun patch(s: Story): Story {
                if (s.id != change.id) return s
                return s.copy(read = change.read ?: s.read, starred = change.starred ?: s.starred)
            }
            copy = copy.copy(
                essentials = copy.essentials.map { patch(it) },
                latest = copy.latest.map { patch(it) },
            )
        }
        return copy
    }

    /** What was read or saved between two states of the same stories, also when it was sent meanwhile. */
    fun changesBetween(before: Snapshot?, after: Snapshot?): List<Change> {
        if (before == null || after == null) return emptyList()
        return (after.essentials + after.latest).distinctBy { it.id }.mapNotNull { now ->
            val then = before.story(now.id) ?: return@mapNotNull null
            Change(now.id, now.read.takeIf { it != then.read }, now.starred.takeIf { it != then.starred })
                .takeIf { it.read != null || it.starred != null }
        }
    }

    fun applyChange(snapshot: Snapshot, ids: Set<Long>, read: Boolean?, starred: Boolean?): Snapshot =
        applyChanges(snapshot, ids.map { Change(it, read, starred) })
}
