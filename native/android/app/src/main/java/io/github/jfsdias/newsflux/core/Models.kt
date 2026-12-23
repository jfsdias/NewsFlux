package io.github.jfsdias.newsflux.core

import com.getcapacitor.JSObject
import org.json.JSONArray
import org.json.JSONObject

/** Miniflux entry as defined by docs/native-bridge.md. */
data class Story(
    val id: Long,
    val title: String,
    val source: String,
    val feedId: Long,
    val publishedAt: String,
    val url: String,
    val excerpt: String,
    val image: String,
    val starred: Boolean,
    val read: Boolean,
) {
    fun toJson(): JSObject = JSObject()
        .put("id", id)
        .put("title", title)
        .put("source", source)
        .put("feedId", feedId)
        .put("publishedAt", publishedAt)
        .put("url", url)
        .put("excerpt", excerpt)
        .put("image", image)
        .put("starred", starred)
        .put("read", read)

    companion object {
        const val MAX_EXCERPT = 600

        fun fromJson(o: JSONObject): Story = Story(
            id = o.getLong("id"),
            title = o.optString("title"),
            source = o.optString("source"),
            feedId = o.optLong("feedId"),
            publishedAt = o.optString("publishedAt"),
            url = o.optString("url"),
            excerpt = o.optString("excerpt").take(MAX_EXCERPT),
            image = if (o.optString("image").startsWith("https://")) o.getString("image") else "",
            starred = o.optBoolean("starred"),
            read = o.optBoolean("read"),
        )
    }
}

/** A source (Miniflux feed) as defined by docs/native-bridge.md. */
data class Source(
    val id: Long,
    val title: String,
    val category: String,
) {
    fun toJson(): JSObject = JSObject()
        .put("id", id)
        .put("title", title)
        .put("category", category)

    companion object {
        const val MAX_TITLE = 500
        const val MAX_CATEGORY = 500
        const val MAX_SOURCES = 2000
        /** Of setQuickSources. */
        const val MAX_QUICK = 3

        fun fromJson(o: JSONObject): Source = Source(
            id = o.getLong("id"),
            title = o.optString("title"),
            category = o.optString("category"),
        )

        /**
         * Validates the `sources` argument of publishSources and setQuickSources:
         * an array of at most [max] objects, each with a positive numeric id and a non-blank
         * string title. Returns null when the argument is malformed; titles and
         * categories are cut at their limits. Pure logic, unit-tested on the JVM.
         */
        fun parseList(a: JSONArray?, max: Int = MAX_SOURCES): List<Source>? {
            if (a == null || a.length() > max) return null
            val out = ArrayList<Source>(a.length())
            for (i in 0 until a.length()) {
                val o = a.optJSONObject(i) ?: return null
                val idRaw = o.opt("id") ?: return null
                if (idRaw !is Number) return null
                val id = idRaw.toLong()
                if (id <= 0) return null
                if (o.isNull("title")) return null
                val title = o.optString("title")
                if (title.isBlank()) return null
                out.add(Source(id, title.take(MAX_TITLE), o.optString("category").take(MAX_CATEGORY)))
            }
            return out
        }
    }
}

/** One dynamic entry of the menu of the app's icon. */
sealed interface MenuEntry {
    object CatchUp : MenuEntry
    object Saved : MenuEntry
    data class Feed(val id: Long, val title: String) : MenuEntry

    companion object {
        /**
         * The sources opened last that the reader can still open, with their
         * current titles; Catch up and Saved while there is none.
         */
        fun choose(quick: List<Source>, published: List<Source>, limit: Int): List<MenuEntry> {
            val titles = published.associate { it.id to it.title }
            val feeds = quick.distinctBy { it.id }.mapNotNull { source -> titles[source.id]?.let { Feed(source.id, it) } }
            return feeds.ifEmpty { listOf(CatchUp, Saved) }.take(limit.coerceAtLeast(0))
        }
    }
}

data class Snapshot(
    val updatedAt: String,
    val unread: Int,
    val essentials: List<Story>,
    val latest: List<Story>,
) {
    fun story(id: Long): Story? =
        essentials.firstOrNull { it.id == id } ?: latest.firstOrNull { it.id == id }
    fun toJson(): JSObject = JSObject()
        .put("v", 1)
        .put("updatedAt", updatedAt)
        .put("unread", unread)
        .put("essentials", JSONArray().also { a -> essentials.forEach { a.put(it.toJson()) } })
        .put("latest", JSONArray().also { a -> latest.forEach { a.put(it.toJson()) } })

    companion object {
        const val MAX_ESSENTIALS = 8
        const val MAX_LATEST = 40

        fun fromJson(o: JSONObject): Snapshot? {
            if (o.optInt("v", 0) != 1) return null
            fun stories(key: String, max: Int): List<Story> {
                val a = o.optJSONArray(key) ?: return emptyList()
                val out = ArrayList<Story>(minOf(a.length(), max))
                for (i in 0 until minOf(a.length(), max)) {
                    out.add(Story.fromJson(a.getJSONObject(i)))
                }
                return out
            }
            return Snapshot(
                updatedAt = o.optString("updatedAt"),
                unread = o.optInt("unread"),
                essentials = stories("essentials", MAX_ESSENTIALS),
                latest = stories("latest", MAX_LATEST),
            )
        }
    }
}

data class NotificationSettings(
    val enabled: Boolean,
    val newStories: Boolean,
    val feedIds: List<Long>,
    val digest: Boolean,
    val digestTimes: List<String>,
) {
    fun toJson(): JSObject = JSObject()
        .put("enabled", enabled)
        .put("newStories", newStories)
        .put("feedIds", JSONArray().also { a -> feedIds.forEach { a.put(it) } })
        .put("digest", digest)
        .put("digestTimes", JSONArray().also { a -> digestTimes.forEach { a.put(it) } })

    /** Only valid "HH:MM" times, in order, distinct, at most three. */
    val times: List<Pair<Int, Int>>
        get() = digestTimes.toSet().sorted().mapNotNull { time(it) }.take(3)

    companion object {
        val DEFAULT = NotificationSettings(false, false, emptyList(), false, emptyList())

        fun time(text: String): Pair<Int, Int>? {
            if (text.length != 5) return null
            val parts = text.split(":")
            if (parts.size != 2) return null
            val hour = parts[0].toIntOrNull() ?: return null
            val minute = parts[1].toIntOrNull() ?: return null
            if (hour !in 0..23 || minute !in 0..59) return null
            return hour to minute
        }

        fun fromJson(o: JSONObject?): NotificationSettings {
            if (o == null) return DEFAULT
            val ids = o.optJSONArray("feedIds")
            val times = o.optJSONArray("digestTimes")
            return NotificationSettings(
                enabled = o.optBoolean("enabled"),
                newStories = o.optBoolean("newStories"),
                feedIds = if (ids == null) emptyList() else List(ids.length()) { ids.getLong(it) },
                digest = o.optBoolean("digest"),
                digestTimes = if (times == null) emptyList() else List(times.length()) { times.getString(it) }.take(3),
            )
        }
    }
}

data class SpeechChunk(val text: String, val block: Int) {
    fun toJson(): JSObject = JSObject().put("text", text).put("block", block)

    companion object {
        fun fromJson(o: JSONObject) = SpeechChunk(o.getString("text"), o.getInt("block"))
    }
}

data class SpeechItem(
    val entryId: Long,
    val title: String,
    val source: String,
    val image: String,
    val lang: String,
    val chunks: List<SpeechChunk>,
) {
    val blockCount: Int get() = (chunks.lastOrNull()?.block ?: -1) + 1
    fun toJson(): JSObject = JSObject()
        .put("entryId", entryId)
        .put("title", title)
        .put("source", source)
        .put("image", image)
        .put("lang", lang)
        .put("chunks", JSONArray().also { a -> chunks.forEach { a.put(it.toJson()) } })

    companion object {
        fun fromJson(o: JSONObject): SpeechItem {
            val a = o.optJSONArray("chunks") ?: JSONArray()
            return SpeechItem(
                entryId = o.getLong("entryId"),
                title = o.optString("title"),
                source = o.optString("source"),
                image = o.optString("image"),
                lang = o.optString("lang"),
                chunks = List(a.length()) { SpeechChunk.fromJson(a.getJSONObject(it)) },
            )
        }
    }
}

data class SpeechState(
    val status: String, // "idle" | "playing" | "paused"
    val entryId: Long?,
    val title: String,
    val itemIndex: Int,
    val itemCount: Int,
    val chunk: Int,
    val block: Int,
    val blockCount: Int,
    val rate: Float,
) {
    fun toJson(): JSObject = JSObject()
        .put("status", status)
        .put("entryId", entryId ?: JSONObject.NULL)
        .put("title", title)
        .put("itemIndex", itemIndex)
        .put("itemCount", itemCount)
        .put("chunk", chunk)
        .put("block", block)
        .put("blockCount", blockCount)
        .put("rate", rate.toDouble())

    companion object {
        val IDLE = SpeechState("idle", null, "", 0, 0, 0, 0, 0, 1f)

        fun fromJson(o: JSONObject) = SpeechState(
            status = o.optString("status", "idle"),
            entryId = if (o.isNull("entryId")) null else o.getLong("entryId"),
            title = o.optString("title"),
            itemIndex = o.optInt("itemIndex"),
            itemCount = o.optInt("itemCount"),
            chunk = o.optInt("chunk"),
            block = o.optInt("block"),
            blockCount = o.optInt("blockCount"),
            rate = o.optDouble("rate", 1.0).toFloat(),
        )
    }
}
