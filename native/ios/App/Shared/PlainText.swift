import Foundation

/// Feed HTML as plain text and its first image, without a web view.
enum PlainText {
    static func excerpt(_ html: String, limit: Int = 600) -> String {
        // A long article repeats the work for nothing: the start is enough for an excerpt.
        shorten(text(String(html.prefix(20_000))), limit: limit)
    }

    static func text(_ html: String) -> String {
        var result = html
        for (pattern, replacement) in patterns {
            result = result.replacingOccurrences(
                of: pattern, with: replacement, options: [.regularExpression, .caseInsensitive])
        }
        return decode(result)
            .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Ends at a sentence, or at least at a word; never adds an ellipsis.
    static func shorten(_ text: String, limit: Int) -> String {
        guard text.count > limit else { return text }
        let head = String(text.prefix(limit))
        if let stop = head.lastIndex(where: { ".!?…".contains($0) }),
           head.distance(from: head.startIndex, to: stop) > limit / 3 {
            return String(head[...stop])
        }
        guard let space = head.lastIndex(of: " ") else { return head }
        return String(head[..<space])
    }

    static func firstImage(_ html: String) -> String {
        guard let regex = try? Regex(#"<img[^>]+?src\s*=\s*["'](https:[^"']+)["']"#).ignoresCase(),
              let match = html.firstMatch(of: regex), let range = match.output[1].range else { return "" }
        return SafeAddress.image(decode(String(html[range])))
    }

    static func decode(_ text: String) -> String {
        guard text.contains("&") else { return text }
        var result = ""
        var rest = Substring(text)
        while let start = rest.firstIndex(of: "&") {
            result += rest[..<start]
            rest = rest[start...]
            guard let end = rest.prefix(12).firstIndex(of: ";"),
                  let character = entity(rest[rest.index(after: start)..<end]) else {
                result += "&"
                rest = rest.dropFirst()
                continue
            }
            result += character
            rest = rest[rest.index(after: end)...]
        }
        return result + rest
    }

    private static func entity(_ name: Substring) -> String? {
        if name.hasPrefix("#") {
            let digits = name.dropFirst()
            let code = digits.lowercased().hasPrefix("x")
                ? UInt32(digits.dropFirst(), radix: 16) : UInt32(digits)
            return code.flatMap(Unicode.Scalar.init).map { String(Character($0)) }
        }
        return named[String(name)]
    }

    private static let patterns = [
        (#"<!--[\s\S]*?-->"#, " "),
        (#"<(script|style|figcaption|svg|iframe)\b[\s\S]*?</\1\s*>"#, " "),
        (#"</?(p|div|br|li|ul|ol|h[1-6]|tr|td|blockquote|figure|section|article)\b[^>]*>"#, " "),
        (#"<[^>]*>"#, ""),
        (#"<[^>]*$"#, ""),
    ]

    private static let named: [String: String] = [
        "amp": "&", "lt": "<", "gt": ">", "quot": "\"", "apos": "'", "nbsp": " ", "hellip": "…",
        "ndash": "–", "mdash": "—", "lsquo": "‘", "rsquo": "’", "ldquo": "“", "rdquo": "”",
        "laquo": "«", "raquo": "»", "bull": "•", "middot": "·", "copy": "©", "reg": "®",
        "trade": "™", "euro": "€", "pound": "£", "deg": "°", "ordm": "º", "ordf": "ª",
        "aacute": "á", "agrave": "à", "acirc": "â", "atilde": "ã", "auml": "ä", "eacute": "é",
        "egrave": "è", "ecirc": "ê", "euml": "ë", "iacute": "í", "icirc": "î", "iuml": "ï",
        "oacute": "ó", "ocirc": "ô", "otilde": "õ", "ouml": "ö", "uacute": "ú", "ucirc": "û",
        "uuml": "ü", "ccedil": "ç", "ntilde": "ñ", "Aacute": "Á", "Agrave": "À", "Acirc": "Â",
        "Atilde": "Ã", "Eacute": "É", "Ecirc": "Ê", "Iacute": "Í", "Oacute": "Ó", "Ocirc": "Ô",
        "Otilde": "Õ", "Uacute": "Ú", "Ccedil": "Ç", "Ntilde": "Ñ", "szlig": "ß",
    ]
}
