package io.github.jfsdias.newsflux.core

import java.net.URI

/**
 * Address validation, ported from the iPhone SafeAddress. Pure logic,
 * unit-tested on the JVM.
 */
object Addresses {

    /** An HTTPS address without credentials, query or fragment, and without a final slash. */
    fun server(text: String): String? {
        val trimmed = text.trim()
        if (trimmed.length > 2048) return null
        val parts = try {
            URI(trimmed)
        } catch (_: Exception) {
            return null
        }
        if (parts.scheme?.lowercase() != "https") return null
        if (parts.rawUserInfo != null) return null
        if (parts.host.isNullOrEmpty()) return null
        if (parts.rawQuery != null || parts.rawFragment != null) return null
        var result = trimmed
        while (result.endsWith("/")) result = result.dropLast(1)
        return result.ifEmpty { null }
    }

    /** Any http(s) web address with a host. */
    fun web(text: String): String? {
        val trimmed = text.trim()
        if (trimmed.length > 2100) return null
        val parts = try {
            URI(trimmed)
        } catch (_: Exception) {
            return null
        }
        val scheme = parts.scheme?.lowercase()
        if (scheme != "http" && scheme != "https") return null
        if (parts.host.isNullOrEmpty()) return null
        return trimmed
    }

    /** The https address of an image, or "". */
    fun image(text: String): String {
        val url = web(text) ?: return ""
        val scheme = try {
            URI(url).scheme?.lowercase()
        } catch (_: Exception) {
            return ""
        }
        return if (scheme == "https") url else ""
    }

    /** scheme://host[:port] of an address, or null. */
    fun origin(address: String): String? {
        val parts = try {
            URI(address)
        } catch (_: Exception) {
            return null
        }
        val scheme = parts.scheme?.lowercase() ?: return null
        val host = parts.host ?: return null
        val port = parts.port
        return "$scheme://$host" + (if (port != -1) ":$port" else "")
    }

    /**
     * The optional services live under /api/ of the reader's own address.
     * Returns the resolved URL only when it stays on that origin.
     */
    fun serviceUrl(path: String, readerUrl: String): String? {
        if (!path.startsWith("/api/")) return null
        if (path.length > 4096) return null
        if (path.contains("\\")) return null
        val decoded = try {
            java.net.URLDecoder.decode(path, "UTF-8")
        } catch (_: Exception) {
            path
        }
        if (decoded.contains("..")) return null
        val base = origin(readerUrl) ?: return null
        val resolved = try {
            URI(base).resolve(path).toString()
        } catch (_: Exception) {
            return null
        }
        if (origin(resolved) != base) return null
        return resolved
    }
}
