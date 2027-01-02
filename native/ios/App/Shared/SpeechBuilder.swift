import Foundation
import NaturalLanguage

/// Turns snapshot stories into something to listen to when the reader itself is not open.
enum SpeechBuilder {
    static let maxChunk = 280

    static func items(_ stories: [Story]) -> [SpeechItem] {
        stories.prefix(Snapshot.maxEssentials).map(item)
    }

    static func item(_ story: Story) -> SpeechItem {
        var chunks = [SpeechItem.Chunk(text: story.title, block: 0)]
        var block = 0
        if !story.source.isEmpty {
            block += 1
            chunks.append(.init(text: story.source, block: block))
        }
        // The excerpt of many feeds starts with the title again.
        var excerpt = story.excerpt
        if excerpt.lowercased().hasPrefix(story.title.lowercased()) {
            excerpt = String(excerpt.dropFirst(story.title.count).drop { " .:-–—|\n".contains($0) })
        }
        if !excerpt.isEmpty {
            block += 1
            chunks += sentences(excerpt).map { .init(text: $0, block: block) }
        }
        return SpeechItem(
            entryId: story.id, title: story.title, source: story.source, image: story.image,
            lang: language(story.title + ". " + story.excerpt), chunks: chunks)
    }

    /// The story with its language: what the reader queues does not say it, and the voice follows it.
    /// Unsure, it stays empty and the phone's own language is used.
    static func spoken(_ item: SpeechItem) -> SpeechItem {
        guard item.lang.isEmpty else { return item }
        var known = item
        known.lang = language(item.chunks.prefix(12).map(\.text).joined(separator: " "))
        return known
    }

    static func sentences(_ text: String) -> [String] {
        let tokenizer = NLTokenizer(unit: .sentence)
        tokenizer.string = text
        var result: [String] = []
        for range in tokenizer.tokens(for: text.startIndex..<text.endIndex) {
            let sentence = text[range].trimmingCharacters(in: .whitespacesAndNewlines)
            if let last = result.last, last.count + sentence.count + 1 <= maxChunk {
                result[result.count - 1] = last + " " + sentence
            } else if !sentence.isEmpty {
                result.append(sentence)
            }
        }
        return result
    }

    static func language(_ text: String) -> String {
        let recognizer = NLLanguageRecognizer()
        recognizer.processString(String(text.prefix(1000)))
        guard let best = recognizer.languageHypotheses(withMaximum: 1).first, best.value > 0.5 else { return "" }
        return best.key.rawValue
    }
}
