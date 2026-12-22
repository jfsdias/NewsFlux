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
     * True for an address that is only reachable on a home or private network: the private
     * ranges, link-local, the shared range Tailscale uses and the IPv6 unique local range.
     */
    fun isPrivate(address: ByteArray): Boolean {
        val a = address[0].toInt() and 0xFF
        val b = address[1].toInt() and 0xFF
        if (address.size == 16) return a and 0xFE == 0xFC || (a == 0xFE && b and 0xC0 == 0x80)
        return a == 10 || (a == 172 && b in 16..31) || (a == 192 && b == 168) ||
            (a == 169 && b == 254) || (a == 100 && b in 64..127)
    }

    /**
     * The optional services live under /api/ of the reader's own address.
     * Returns the resolved URL only when it stays on that origin.
     */
    fun serviceUrl(path: String, readerUrl: String): String? {
        if (!path.startsWith("/api/")) return null
        if (path.length > 4096) return null
        if (path.contains("\\")) return null
        // Only the address may not climb out of /api/; a search may well hold two dots.
        val place = path.substringBefore('?').substringBefore('#')
        val decoded = try {
            java.net.URLDecoder.decode(place, "UTF-8")
        } catch (_: Exception) {
            place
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
