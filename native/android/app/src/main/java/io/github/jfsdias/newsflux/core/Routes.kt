package io.github.jfsdias.newsflux.core

import java.net.URI
import java.net.URLDecoder

/**
 * Fixed route templates and link parsing of the bridge contract, ported from
 * the iPhone Launch. Pure logic, unit-tested on the JVM. Nothing in a link
 * can change data without a tap in the app.
 */
object Routes {

    data class Launch(val route: String, val action: String)

    /** The share's title travels as plain text, cut like the reader cuts it. */
    const val MAX_SHARED_TITLE = 300

    val home = Launch("/", "")
    val catchUp = Launch("/catch-up", "")
    val starred = Launch("/starred", "")

    /** The listen and search launches keep the current page: route is empty. */
    val listen = Launch("", "listen")
    val search = Launch("", "search")

    fun entry(id: Long) = Launch("/entry/$id", "")

    fun feed(id: Long) = Launch("/feed/$id", "")

    fun feedEntry(feedId: Long, id: Long) = Launch("/feed/$feedId/entry/$id", "")

    /** A shared page: the address, and the share's subject (EXTRA_SUBJECT) as its title. */
    fun subscribe(address: String, title: String = ""): Launch? {
        val url = Addresses.web(address.trim()) ?: return null
        val route = StringBuilder("/subscribe?").append(query("url", url))
        val clean = cutTitle(title.trim())
        if (clean.isNotEmpty()) route.append('&').append(query("title", clean))
        return Launch(route.toString(), "")
    }

    /** At most [MAX_SHARED_TITLE], never through the middle of a character of two halves (an emoji). */
    private fun cutTitle(title: String): String {
        val cut = title.take(MAX_SHARED_TITLE)
        return if (cut.length < title.length && cut.last().isHighSurrogate()) cut.dropLast(1) else cut
    }

    fun searching(text: String): Launch {
        val words = text.trim().take(200)
        return if (words.isEmpty()) search else Launch("/all?" + query("search", words), "")
    }

    /** newsflux:, feed: and feeds: links; Home for any other scheme. */
    fun fromLink(raw: String?): Launch {
        if (raw.isNullOrBlank()) return home
        val url = try {
            URI(raw.trim())
        } catch (_: Exception) {
            return home
        }
        return when (url.scheme?.lowercase()) {
            "newsflux" -> link(url)
            "feed", "feeds" -> feedLink(raw.trim())
            else -> home
        }
    }

    /** The link form of a launch, for round-trip checks. */
    fun linkOf(launch: Launch): String {
        if (launch.route.startsWith("/subscribe?")) return "newsflux://" + launch.route.removePrefix("/")
        val path = when {
            launch.action == "listen" -> "listen"
            launch.action == "search" -> "search"
            launch.route == "/" || launch.route == "" -> "home"
            launch.route.startsWith("/feed/") && !feedRouteOk(launch.route) -> "home"
            else -> launch.route.removePrefix("/")
        }
        return "newsflux://open/$path"
    }

    /** A positive whole id as written in a link: digits only, no sign, no leading zero. */
    private fun wholeId(text: String): Long? {
        if (text.isEmpty() || text.length > 18 || text[0] == '0') return null
        for (c in text) if (c !in '0'..'9') return null
        return text.toLongOrNull()
    }

    private fun link(url: URI): Launch {
        if (url.host?.lowercase() == "subscribe") {
            // Another app wrote this link: what it adds beyond the two parameters is left out.
            val query = url.rawQuery ?: return home
            val address = parameter(query, "url") ?: return home
            return subscribe(address, parameter(query, "title") ?: "") ?: home
        }
        val parts = (url.path ?: "").split('/').filter { it.isNotEmpty() }
        if (url.host?.lowercase() == "open" && parts.isNotEmpty()) {
            val first = parts[0]
            if (parts.size == 2 && first == "entry") {
                val id = parts[1].toLongOrNull()
                if (id != null && id > 0) return entry(id)
                return home
            }
            if (first == "feed") {
                if (parts.size == 2) {
                    val id = wholeId(parts[1])
                    return if (id != null) feed(id) else home
                }
                if (parts.size == 4 && parts[2] == "entry") {
                    val feedId = wholeId(parts[1])
                    val entryId = wholeId(parts[3])
                    return if (feedId != null && entryId != null) feedEntry(feedId, entryId) else home
                }
                return home
            }
            if (parts.size == 1) {
                return when (first) {
                    "catch-up" -> catchUp
                    "starred" -> starred
                    "listen" -> listen
                    "search" -> search
                    "all" -> Launch("/all", "")
                    "sources" -> Launch("/sources", "")
                    else -> home
                }
            }
        }
        return home
    }

    private fun parameter(query: String, name: String): String? {
        val part = query.split('&').firstOrNull { it.startsWith("$name=") } ?: return null
        return try {
            URLDecoder.decode(part.substring(name.length + 1), "UTF-8")
        } catch (_: Exception) {
            null
        }
    }

    /// feed://host/path, feed:https://host/path and feeds://host/path.
    private fun feedLink(text: String): Launch {
        val colon = text.indexOf(':')
        if (colon < 0) return home
        val rest = text.substring(colon + 1)
        val address = if (rest.startsWith("//")) "https:$rest" else rest
        return subscribe(address) ?: home
    }

    /** Percent-encoding with only the unreserved characters left alone. */
    fun encode(value: String): String {
        val hex = "0123456789ABCDEF"
        val sb = StringBuilder()
        for (b in value.toByteArray(Charsets.UTF_8)) {
            val c = b.toInt() and 0xFF
            if (c in 48..57 || c in 65..90 || c in 97..122 || c == 45 || c == 46 || c == 95 || c == 126) {
                sb.append(c.toChar())
            } else {
                sb.append('%').append(hex[c shr 4]).append(hex[c and 15])
            }
        }
        return sb.toString()
    }

    private fun query(name: String, value: String) = "$name=${encode(value)}"

    /** First http(s) address inside an arbitrary shared text, or null. */
    fun firstHttpUrl(text: String?): String? {
        if (text.isNullOrBlank()) return null
        val m = Regex("https?://[^\\s\"'<>\\]\\)\u3001\u3002\uff0c\uff1b\uff1a]+", RegexOption.IGNORE_CASE)
            .find(text) ?: return null
        var url = m.value.trimEnd('.', ',', ';', ':', '!', '?', ')', ']', '"', '\'')
        if (!url.contains(Regex("[./?]"))) return null
        return url
    }

    /** Validates a route against the fixed templates; anything else becomes Home. */
    fun sanitize(route: String, action: String): Launch {
        val okRoute = when {
            route == "/" || route == "/catch-up" || route == "/starred" ||
                route == "/all" || route == "/sources" -> true
            route == "" -> action == "listen" || action == "search"
            route.startsWith("/entry/") -> route.removePrefix("/entry/").toLongOrNull()?.let { it > 0 } == true
            route.startsWith("/feed/") -> feedRouteOk(route)
            route.startsWith("/subscribe?") -> subscribeRouteOk(route)
            route.startsWith("/all?search=") -> route.length > "/all?search=".length
            else -> false
        }
        val okAction = action == "" || action == "listen" || action == "search"
        return if (okRoute && okAction) Launch(route, action) else home
    }

    /**
     * "/subscribe?url=<enc>", optionally with "&title=<enc>": only these two parameters, each
     * exactly as [encode] writes it, a web address, and a title of at most [MAX_SHARED_TITLE].
     */
    private fun subscribeRouteOk(route: String): Boolean {
        var url: String? = null
        var title: String? = null
        for (part in route.removePrefix("/subscribe?").split("&")) {
            val eq = part.indexOf('=')
            if (eq <= 0) return false
            val decoded = try {
                URLDecoder.decode(part.substring(eq + 1), "UTF-8")
            } catch (_: Exception) {
                return false
            }
            if (encode(decoded) != part.substring(eq + 1)) return false
            when (part.substring(0, eq)) {
                "url" -> if (url != null) return false else url = decoded
                "title" -> if (title != null) return false else title = decoded
                else -> return false
            }
        }
        if (url == null || Addresses.web(url) == null) return false
        return title == null || title.length <= MAX_SHARED_TITLE
    }

    /** "/feed/<id>" or "/feed/<id>/entry/<id>" with positive whole ids only. */
    private fun feedRouteOk(route: String): Boolean {
        val parts = route.removePrefix("/feed/").split('/')
        if (parts.size == 1) return wholeId(parts[0]) != null
        if (parts.size == 3 && parts[1] == "entry") return wholeId(parts[0]) != null && wholeId(parts[2]) != null
        return false
    }

    /** Kept for callers that only need the path check. */
    fun validateApiPath(path: String?): String? {
        if (path == null) return null
        if (!path.startsWith("/api/")) return null
        if (path.contains("..")) return null
        if (path.contains(Regex("[\\s\"'<>\\\\]"))) return null
        if (path.contains("://")) return null
        if (path.any { it < ' ' }) return null
        if (path.contains("%2e", ignoreCase = true)) return null
        return path
    }
}
