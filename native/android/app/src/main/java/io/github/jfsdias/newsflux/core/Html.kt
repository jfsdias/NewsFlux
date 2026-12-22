package io.github.jfsdias.newsflux.core

/**
 * Feed HTML as plain text and its first image, without a web view. Ported
 * from the iPhone PlainText. Pure logic, unit-tested on the JVM.
 */
object Html {

    private val PATTERNS = listOf(
        Regex("<!--[\\s\\S]*?-->", setOf(RegexOption.IGNORE_CASE)) to " ",
        Regex("<(script|style|figcaption|svg|iframe)\\b[\\s\\S]*?</\\1\\s*>", setOf(RegexOption.IGNORE_CASE)) to " ",
        Regex("</?(p|div|br|li|ul|ol|h[1-6]|tr|td|blockquote|figure|section|article)\\b[^>]*>", setOf(RegexOption.IGNORE_CASE)) to " ",
        Regex("<[^>]*>") to "",
        Regex("<[^>]*$") to "",
    )
    private val WS = Regex("\\s+")
    private val IMG = Regex("<img[^>]+?src\\s*=\\s*[\"'](https:[^\"']+)[\"']", setOf(RegexOption.IGNORE_CASE))
    private val SENTENCE_END = Regex("(?<=[.!?]\\u2026)\\s+")

    private val NAMED = mapOf(
        "amp" to "&", "lt" to "<", "gt" to ">", "quot" to "\"", "apos" to "'", "nbsp" to " ",
        "hellip" to "…", "ndash" to "–", "mdash" to "—", "lsquo" to "‘", "rsquo" to "’",
        "ldquo" to "“", "rdquo" to "”", "laquo" to "«", "raquo" to "»", "bull" to "•",
        "middot" to "·", "copy" to "©", "reg" to "®", "trade" to "™", "euro" to "€",
        "pound" to "£", "deg" to "°", "ordm" to "º", "ordf" to "ª",
        "aacute" to "á", "agrave" to "à", "acirc" to "â", "atilde" to "ã", "auml" to "ä",
        "eacute" to "é", "egrave" to "è", "ecirc" to "ê", "euml" to "ë", "iacute" to "í",
        "icirc" to "î", "iuml" to "ï", "oacute" to "ó", "ocirc" to "ô", "otilde" to "õ",
        "ouml" to "ö", "uacute" to "ú", "ucirc" to "û", "uuml" to "ü", "ccedil" to "ç",
        "ntilde" to "ñ", "szlig" to "ß",
        "Aacute" to "Á", "Agrave" to "À", "Acirc" to "Â", "Atilde" to "Ã",
        "Eacute" to "É", "Ecirc" to "Ê", "Iacute" to "Í", "Oacute" to "Ó", "Ocirc" to "Ô",
        "Otilde" to "Õ", "Uacute" to "Ú", "Ccedil" to "Ç", "Ntilde" to "Ñ",
    )

    /** HTML to plain text: block tags separate words, inline tags join them. */
    fun text(html: String): String {
        var result = html
        for ((pattern, replacement) in PATTERNS) {
            result = pattern.replace(result, replacement)
        }
        return WS.replace(decode(result), " ").trim()
    }

    /** Plain-text excerpt, at most [limit] characters, cut at a sentence or word end. */
    fun excerpt(html: String, limit: Int = Story.MAX_EXCERPT): String =
        shorten(text(html.take(20_000)), limit)

    /// Ends at a sentence, or at least at a word; never adds an ellipsis.
    fun shorten(text: String, limit: Int): String {
        if (text.length <= limit) return text
        val head = text.take(limit)
        val stop = head.indexOfLast { ".!?…".contains(it) }
        if (stop > limit / 3) return head.take(stop + 1)
        val space = head.lastIndexOf(' ')
        return if (space >= 0) head.take(space) else head
    }

    /** First https <img> of the content, entities decoded, or "". */
    fun firstImage(html: String): String {
        val match = IMG.find(html) ?: return ""
        return Addresses.image(decode(match.groupValues[1]))
    }

    /** Decodes numeric entities (including emoji above U+FFFF) and the named ones. */
    fun decode(text: String): String {
        if (!text.contains('&')) return text
        val sb = StringBuilder(text.length)
        var i = 0
        while (i < text.length) {
            val c = text[i]
            if (c != '&') {
                sb.append(c)
                i++
                continue
            }
            val end = text.indexOf(';', i + 1).let { if (it > i && it <= i + 12) it else -1 }
            val name = if (end > 0) text.substring(i + 1, end) else null
            val replacement = name?.let { entity(it) }
            if (replacement != null) {
                sb.append(replacement)
                i = end + 1
            } else {
                sb.append('&')
                i++
            }
        }
        return sb.toString()
    }

    private fun entity(name: String): String? {
        if (name.startsWith("#")) {
            val digits = name.substring(1)
            val code = if (digits.lowercase().startsWith("x")) {
                digits.substring(1).toIntOrNull(16)
            } else {
                digits.toIntOrNull()
            } ?: return null
            if (code !in 1..0x10FFFF) return null
            return String(Character.toChars(code))
        }
        return NAMED[name]
    }

    /** Splits into sentences, merged while they fit in [maxChunk] characters. */
    fun sentences(text: String, maxChunk: Int): List<String> {
        val result = ArrayList<String>()
        for (sentence in SENTENCE_END.split(text)) {
            val s = sentence.trim()
            if (s.isEmpty()) continue
            val last = result.lastOrNull()
            if (last != null && last.length + s.length + 1 <= maxChunk) {
                result[result.size - 1] = last + " " + s
            } else {
                result.add(s)
            }
        }
        return result
    }
}
