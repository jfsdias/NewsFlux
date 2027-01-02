package io.github.jfsdias.newsflux.core

import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

internal class HttpStatusError(val status: Int) : IOException("HTTP $status")

/**
 * Miniflux client over HttpURLConnection. HTTPS only, no cookies, no cache, no
 * redirects; a redirect to another origin is refused and never carries the
 * credential. All calls block and must run off the main thread.
 */
class MinifluxClient(
    private val connect: (URL) -> HttpURLConnection = { it.openConnection() as HttpURLConnection },
) {

    companion object {
        const val MAX_BODY = 4 * 1024 * 1024
        const val MAX_ENTRIES_BODY = 12 * 1024 * 1024
        const val CONNECT_TIMEOUT_MS = 10_000
        const val TIMEOUT_MS = 20_000
        const val MAX_TIMEOUT_MS = 180_000
        /** The feed requests of one source widget: 8 seconds in total. */
        const val FEED_TIMEOUT_MS = 8_000
        private const val CONNECT_FEED_MS = 3_000

        /** Parses the entries answer; pure logic, unit-tested on the JVM. */
        fun parseEntries(body: String): Pair<Int, List<Story>> {
            val o = JSONObject(body)
            val total = o.optInt("total")
            val arr = o.optJSONArray("entries") ?: JSONArray()
            val stories = List(arr.length()) { i -> storyFromMiniflux(arr.getJSONObject(i)) }
            return total to stories
        }

        private fun storyFromMiniflux(o: JSONObject): Story {
            val html = o.optString("content")
            // The picture is the first https image enclosure, else the first <img>.
            val enclosures = o.optJSONArray("enclosures")
            var attached = ""
            if (enclosures != null) {
                for (i in 0 until enclosures.length()) {
                    val e = enclosures.optJSONObject(i) ?: continue
                    val mime = e.optString("mime_type")
                    if (mime.startsWith("image/")) {
                        val url = Addresses.image(Html.decode(e.optString("url")))
                        if (url.isNotEmpty()) {
                            attached = url
                            break
                        }
                    }
                }
            }
            if (attached.isEmpty()) attached = Html.firstImage(html)
            val title = Html.decode(Html.text(o.optString("title")))
            val source = Html.decode(
                o.optJSONObject("feed")?.optString("title") ?: o.optString("feed_title"),
            )
            return Story(
                id = o.getLong("id"),
                title = title.ifEmpty { "Untitled story" },
                source = source,
                feedId = o.optLong("feed_id"),
                publishedAt = o.optString("published_at"),
                url = o.optString("url"),
                excerpt = Html.excerpt(html),
                image = attached,
                starred = o.optBoolean("starred"),
                read = o.optString("status") == "read",
            )
        }
    }

    data class Response(val status: Int, val headers: Map<String, String>, val body: String)

    /** The answer of GET /v1/entries: the stories, the total, and the body byte for byte as the server sent it. */
    data class UnreadAnswer(val stories: List<Story>, val total: Int, val body: ByteArray)

    /** The answer of GET /v1/feeds/<id>/entries. */
    sealed class FeedAnswer {
        data class Ok(val total: Int, val stories: List<Story>) : FeedAnswer()
        /** 400 or 404: the source is gone (Miniflux answers either). */
        object Gone : FeedAnswer()
        /** 401/403: refused, as in Refresher. */
        object Refused : FeedAnswer()
    }

    /**
     * The failure answers of GET /v1/feeds/<id>/entries, before any body is
     * read: 400 and 404 both mean the source is gone, 401/403 refused. Null for
     * every other status. Pure, unit-tested on the JVM.
     */
    fun feedError(status: Int): FeedAnswer? = when (status) {
        400, 404 -> FeedAnswer.Gone
        401, 403 -> FeedAnswer.Refused
        else -> null
    }

    /** Validates a server address: HTTPS, no credentials, no query/fragment, no final slash. */
    fun isValidServer(value: String): Boolean = Addresses.server(value) != null

    fun isValidHttpsAddress(value: String): Boolean = Addresses.server(value) != null

    private fun open(
        server: String,
        path: String,
        method: String,
        token: String?,
        headers: Map<String, String> = emptyMap(),
        body: ByteArray? = null,
        readTimeoutMs: Int = TIMEOUT_MS,
        maxBody: Int = MAX_BODY,
        connectTimeoutMs: Int = CONNECT_TIMEOUT_MS,
        deadlineNanos: Long? = null,
    ): HttpURLConnection {
        val url = URL(server.trimEnd('/') + path)
        check(url.protocol == "https") { "only https" }
        val conn = connect(url).apply {
            requestMethod = method
            connectTimeout = connectTimeoutMs
            readTimeout = readTimeoutMs
            instanceFollowRedirects = false
            useCaches = false
            setRequestProperty("Accept", "application/json")
            if (token != null) setRequestProperty("X-Auth-Token", token)
            headers.forEach { (k, v) -> setRequestProperty(k, v) }
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
        }
        return conn
    }

    private fun readBytes(conn: HttpURLConnection, maxBody: Int, deadlineNanos: Long? = null): ByteArray {
        val stream = if (conn.responseCode in 200..299) conn.inputStream else conn.errorStream
        if (stream == null) return ByteArray(0)
        val out = ByteArrayOutputStream()
        val buf = ByteArray(16 * 1024)
        var total = 0
        stream.use { s ->
            while (true) {
                val n = s.read(buf)
                if (n < 0) break
                total += n
                if (total > maxBody) throw IllegalStateException("body too large")
                if (deadlineNanos != null && System.nanoTime() > deadlineNanos) throw java.io.IOException("time limit reached")
                out.write(buf, 0, n)
            }
        }
        return out.toByteArray()
    }

    private fun readBody(conn: HttpURLConnection, maxBody: Int, deadlineNanos: Long? = null): String =
        String(readBytes(conn, maxBody, deadlineNanos), Charsets.UTF_8)

    /**
     * GET {server}/v1/entries?... with X-Auth-Token. Returns null on 401/403
     * (refused); throws on any other non-2xx answer or network failure. The raw
     * body comes back with the stories, for keepArticles.
     */
    fun fetchUnread(server: String, token: String, timeoutMs: Int = TIMEOUT_MS): UnreadAnswer? {
        val path = "/v1/entries?status=unread&order=published_at&direction=desc&limit=100&globally_visible=true"
        val conn = open(server, path, "GET", token, readTimeoutMs = minOf(timeoutMs, TIMEOUT_MS), maxBody = MAX_ENTRIES_BODY)
        return try {
            val status = conn.responseCode
            if (status == 401 || status == 403) return null
            if (status !in 200..299) throw HttpStatusError(status)
            val body = readBytes(conn, MAX_ENTRIES_BODY)
            val (total, stories) = parseEntries(String(body, Charsets.UTF_8))
            UnreadAnswer(stories, total, body)
        } finally {
            conn.disconnect()
        }
    }

    /**
     * GET {server}/v1/feeds/<id>/entries?status=unread...limit=20 with X-Auth-Token.
     * Same rules as fetchUnread (https, no redirects, 12 MB) but with a limit of
     * 8 seconds in total: the connect and read timeouts and the body reading
     * share one deadline. Returns Gone on 400 or 404, Refused on 401/403; throws
     * on any other non-2xx answer or network failure.
     */
    fun fetchFeedEntries(server: String, token: String, feedId: Long, timeoutMs: Int = FEED_TIMEOUT_MS): FeedAnswer? {
        check(feedId > 0) { "feed id must be positive" }
        val path = "/v1/feeds/$feedId/entries?status=unread&order=published_at&direction=desc&limit=20"
        val deadline = System.nanoTime() + timeoutMs * 1_000_000L
        val conn = open(
            server, path, "GET", token,
            connectTimeoutMs = CONNECT_FEED_MS, readTimeoutMs = (timeoutMs - CONNECT_FEED_MS).coerceAtLeast(1_000),
            maxBody = MAX_ENTRIES_BODY, deadlineNanos = deadline,
        )
        return try {
            when (val status = conn.responseCode) {
                in 200..299 -> {
                    val (total, stories) = parseEntries(readBody(conn, MAX_ENTRIES_BODY, deadline))
                    FeedAnswer.Ok(total, stories.take(20))
                }
                else -> feedError(status) ?: throw HttpStatusError(status)
            }
        } finally {
            conn.disconnect()
        }
    }

    /**
     * GET {server}/v1/feeds/<id>/icon with X-Auth-Token: the "data" field of the
     * answer, or null on 401/403/404. Throws on any other failure.
     */
    fun fetchFeedIcon(server: String, token: String, feedId: Long, timeoutMs: Int = FEED_TIMEOUT_MS): String? {
        check(feedId > 0) { "feed id must be positive" }
        val deadline = System.nanoTime() + timeoutMs * 1_000_000L
        val conn = open(
            server, "/v1/feeds/$feedId/icon", "GET", token,
            connectTimeoutMs = CONNECT_FEED_MS, readTimeoutMs = (timeoutMs - CONNECT_FEED_MS).coerceAtLeast(1_000),
            maxBody = MAX_BODY, deadlineNanos = deadline,
        )
        return try {
            when (val status = conn.responseCode) {
                401, 403, 404 -> null
                in 200..299 -> JSONObject(readBody(conn, MAX_BODY, deadline)).optString("data").takeIf { it.isNotEmpty() }
                else -> throw HttpStatusError(status)
            }
        } finally {
            conn.disconnect()
        }
    }

    /** PUT {server}/v1/entries with {"entry_ids":[...], "status"/"starred": ...}. Returns the status code. */
    fun putEntries(
        server: String, token: String, ids: List<Long>, field: String, value: Any, timeoutMs: Int = TIMEOUT_MS,
    ): Int {
        val body = JSONObject()
            .put("entry_ids", JSONArray().also { a -> ids.forEach { a.put(it) } })
            .put(field, value)
        val conn = open(
            server, "/v1/entries", "PUT", token,
            headers = mapOf("Content-Type" to "application/json"),
            body = body.toString().toByteArray(Charsets.UTF_8),
            readTimeoutMs = timeoutMs.coerceIn(1_000, TIMEOUT_MS),
        )
        return try {
            conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            conn.responseCode
        } finally {
            conn.disconnect()
        }
    }

    /**
     * Optional-service request resolved against readerUrl. Only /api/ paths
     * that stay on the reader origin, at most 4 MB each way, no cookies, no
     * redirects. The caller's Host/Origin/Referer/Cookie/Content-Length/
     * Connection are ignored and Origin is set after them; the caller's
     * Content-Type is kept unless none was sent. The read timeout allows the
     * requested value up to 180 s. PATCH is rejected clearly.
     */
    fun request(readerUrl: String, path: String, method: String, headers: Map<String, String>, body: String?, timeoutMs: Int): Response {
        val m = method.uppercase()
        if (m == "PATCH") throw UnsupportedOperationException("PATCH is not supported by this transport; use POST/PUT/DELETE")
        if (m !in listOf("GET", "POST", "PUT", "DELETE", "HEAD", "OPTIONS")) {
            throw IllegalArgumentException("unsupported method $m")
        }
        val url = Addresses.serviceUrl(path, readerUrl)
            ?: throw IllegalArgumentException("path must stay on the reader origin under /api/")
        val origin = Addresses.origin(readerUrl)!!
        // The page sends an empty body with GET too, and HttpURLConnection turns a GET with a body into a POST.
        val payload = body?.takeUnless { m == "GET" || m == "HEAD" }?.toByteArray(Charsets.UTF_8)
        val conn = connect(URL(url)).apply {
            requestMethod = m
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = timeoutMs.coerceIn(1_000, MAX_TIMEOUT_MS)
            instanceFollowRedirects = false
            useCaches = false
            val ignored = setOf("host", "origin", "referer", "cookie", "content-length", "connection")
            for ((k, v) in headers) {
                if (k.lowercase() in ignored) continue
                setRequestProperty(k, v)
            }
            // Origin is set after the caller's headers and cannot be overridden.
            setRequestProperty("Origin", origin)
            if (payload != null) {
                doOutput = true
                val hasContentType = headers.keys.any { it.lowercase() == "content-type" }
                if (!hasContentType) setRequestProperty("Content-Type", "text/plain;charset=utf-8")
            }
        }
        return try {
            if (payload != null) {
                check(payload.size <= MAX_BODY) { "body too large" }
                conn.outputStream.use { it.write(payload) }
            }
            val status = conn.responseCode
            val text = readBody(conn, MAX_BODY)
            val flat = HashMap<String, String>()
            for ((k, v) in conn.headerFields) {
                if (k == null) continue
                val lk = k.lowercase()
                if (lk == "set-cookie") continue
                flat[lk] = v?.joinToString(", ") ?: ""
            }
            Response(status, flat, text)
        } finally {
            conn.disconnect()
        }
    }
}
