package io.github.jfsdias.newsflux.core

import org.json.JSONArray
import org.json.JSONObject

/**
 * One pending change per story; the latest value per field wins, at most
 * [MAX] entries (the newest are kept). Pure logic, unit-tested on the JVM.
 */
data class Change(val id: Long, val read: Boolean? = null, val starred: Boolean? = null) {
    fun toJson(): JSONObject = JSONObject()
        .put("id", id)
        .put("read", read ?: JSONObject.NULL)
        .put("starred", starred ?: JSONObject.NULL)

    companion object {
        fun fromJson(o: JSONObject) = Change(
            o.getLong("id"),
            if (o.isNull("read")) null else o.getBoolean("read"),
            if (o.isNull("starred")) null else o.getBoolean("starred"),
        )
    }
}

class ChangeQueue private constructor(private val entries: MutableList<Change>) {

    companion object {
        const val MAX = 200

        fun empty(): ChangeQueue = ChangeQueue(mutableListOf())

        fun of(changes: List<Change>): ChangeQueue = empty().merge(changes)

        fun fromJson(a: JSONArray?): ChangeQueue {
            var q = empty()
            if (a != null) for (i in 0 until a.length()) q = q.merge(listOf(Change.fromJson(a.getJSONObject(i))))
            return q
        }

        /** Latest value per story and field wins; keeps the newest [MAX]. */
        fun merge(queue: List<Change>, changes: List<Change>): List<Change> {
            val result = queue.toMutableList()
            for (change in changes) {
                val index = result.indexOfFirst { it.id == change.id }
                if (index >= 0) {
                    val merged = result[index]
                    result[index] = Change(
                        change.id,
                        change.read ?: merged.read,
                        change.starred ?: merged.starred,
                    )
                } else {
                    result.add(change)
                }
            }
            return result.takeLast(MAX)
        }

        /** The stories by the last value chosen for them: several quick choices are told as one. */
        fun lastChoices(changes: List<Change>): Map<Change, Set<Long>> =
            of(changes).entries.groupBy({ it.copy(id = 0) }, { it.id }).mapValues { it.value.toSet() }
    }

    fun isEmpty(): Boolean = entries.isEmpty()
    fun size(): Int = entries.size
    fun toList(): List<Change> = entries.toList()

    fun merge(changes: List<Change>): ChangeQueue =
        ChangeQueue(Companion.merge(entries, changes).toMutableList())

    /**
     * Removes what was sent, unless a newer choice for the same story
     * replaced it meanwhile.
     */
    fun sent(changes: List<Change>): ChangeQueue {
        val result = entries.map { item ->
            val done = changes.firstOrNull { it.id == item.id } ?: return@map item
            var rest = item
            if (done.read != null && done.read == item.read) rest = rest.copy(read = null)
            if (done.starred != null && done.starred == item.starred) rest = rest.copy(starred = null)
            rest
        }.filter { it.read != null || it.starred != null }
        return ChangeQueue(result.toMutableList())
    }

    /**
     * The reader chose for these stories: the changes that take the place of the older,
     * opposite ones that wait here, which may be on their way to the server.
     */
    fun overruledBy(ids: Set<Long>, read: Boolean?, starred: Boolean?): List<Change> =
        entries.filter { it.id in ids }.map { item ->
            Change(
                item.id,
                read.takeIf { item.read != null && item.read != it },
                starred.takeIf { item.starred != null && item.starred != it },
            )
        }.filter { it.read != null || it.starred != null }

    /** Each value on its own. */
    fun values(): List<Change> = entries.flatMap { item ->
        listOfNotNull(item.read?.let { Change(item.id, read = it) }, item.starred?.let { Change(item.id, starred = it) })
    }

    /** The reader needs only the fields that still wait, including the one being sent. */
    fun waitingChanges(): JSONArray = JSONArray().also { changes ->
        for (item in entries) {
            val change = JSONObject().put("id", item.id)
            item.read?.let { change.put("read", it) }
            item.starred?.let { change.put("starred", it) }
            changes.put(change)
        }
    }

    fun toJson(): JSONArray = JSONArray().also { a -> entries.forEach { a.put(it.toJson()) } }
}
