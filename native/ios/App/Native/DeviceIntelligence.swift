import FoundationModels
import NaturalLanguage
import SwiftUI
import Translation

enum DeviceError: Error { case unavailable, blocked, cancelled, sameLanguage, unsupportedLanguage }

/// Summaries by the phone's own language model. The text never leaves the phone.
enum Summarizer {
    static let maxText = 24_000

    private static var model: SystemLanguageModel {
        SystemLanguageModel(guardrails: .permissiveContentTransformations)
    }

    static var reason: String {
        switch SystemLanguageModel.default.availability {
        case .available: ""
        case .unavailable(.deviceNotEligible): "This phone does not support Apple Intelligence."
        case .unavailable(.appleIntelligenceNotEnabled): "Turn on Apple Intelligence in Settings."
        case .unavailable(.modelNotReady): "Apple Intelligence is still getting ready on this phone."
        case .unavailable: "Apple Intelligence is not available now."
        }
    }

    static func summarize(title: String, text: String, language: String) async throws -> String {
        let locale = Locale(identifier: language.isEmpty ? "en-US" : language)
        guard SystemLanguageModel.default.isAvailable, model.supportsLocale(locale) else { throw DeviceError.unavailable }
        let name = Locale(identifier: "en-US").localizedString(forIdentifier: locale.identifier) ?? "English"
        var body = String(text.prefix(maxText))
        do {
            // Room for the instructions and the answer; about three characters per token.
            let part = max(3_000, (model.contextSize - 1_200) * 3 / 2)
            if body.count > part {
                var notes: [String] = []
                for piece in pieces(body, size: part) {
                    try Task.checkCancellation()
                    notes.append(try await answer(
                        "You condense part of a news article. Keep only facts that are in the text. Write in \(name).",
                        "Condense this part in at most 90 words:\n\n\(piece)"))
                }
                body = String(notes.joined(separator: "\n").prefix(part))
            }
            let raw = try await answer(
                """
                You summarize news articles. Use only facts that are in the article. Write in \(name). \
                Answer with exactly 3 short sentences, one per line, without bullets, numbers or titles.
                """,
                "Title: \(title)\n\nArticle:\n\(body)")
            let lines = bullets(raw)
            guard !lines.isEmpty else { throw DeviceError.blocked }
            return lines.joined(separator: "\n")
        } catch is CancellationError {
            throw DeviceError.cancelled
        } catch let error as LanguageModelSession.GenerationError {
            switch error {
            case .guardrailViolation, .refusal: throw DeviceError.blocked
            default: throw DeviceError.unavailable
            }
        } catch let error as DeviceError {
            throw error
        } catch {
            if #available(iOS 27.0, *), let error = error as? LanguageModelError {
                switch error {
                case .guardrailViolation, .refusal: throw DeviceError.blocked
                default: break
                }
            }
            throw DeviceError.unavailable
        }
    }

    private static func answer(_ instructions: String, _ prompt: String) async throws -> String {
        let session = LanguageModelSession(model: model, instructions: instructions)
        return try await session.respond(to: prompt, options: GenerationOptions(temperature: 0.2)).content
    }

    static func bullets(_ text: String) -> [String] {
        text.split(whereSeparator: \.isNewline)
            .map { $0.replacing(/^\s*(?:[-*•–]|\d+[.)])\s*/, with: "").trimmingCharacters(in: .whitespaces) }
            .map { $0.replacingOccurrences(of: "**", with: "") }
            .filter { !$0.isEmpty }
            .prefix(3).map { $0 }
    }

    static func pieces(_ text: String, size: Int) -> [String] {
        var result: [String] = []
        var rest = Substring(text)
        while rest.count > size {
            let head = rest.prefix(size)
            let cut = head.lastIndex(of: "\n") ?? head.lastIndex(of: " ") ?? head.endIndex
            let end = cut > rest.startIndex ? cut : head.endIndex
            result.append(String(rest[..<end]))
            rest = rest[end...].drop { $0.isWhitespace }
        }
        if !rest.isEmpty { result.append(String(rest)) }
        return result
    }
}

/// Translation by the system. Its session belongs to a view, so an empty one stays behind the reader;
/// it also shows the system's question when a language must be downloaded.
@MainActor
final class Translator: ObservableObject {
    static let shared = Translator()

    @Published fileprivate var configuration: TranslationSession.Configuration?
    private var texts: [String] = []
    private var waiting: CheckedContinuation<[String], Error>?

    static var isSupported: Bool {
        #if targetEnvironment(simulator)
        false
        #else
        true
        #endif
    }

    func translate(_ texts: [String], source: String, target: String) async throws -> (texts: [String], source: String) {
        guard Self.isSupported else { throw DeviceError.unavailable }
        let from = source.isEmpty ? SpeechBuilder.language(texts.joined(separator: " ")) : source
        guard !from.isEmpty else { throw DeviceError.unsupportedLanguage }
        let pair = (Locale.Language(identifier: from), Locale.Language(identifier: target))
        if pair.0.languageCode == pair.1.languageCode, source.isEmpty { throw DeviceError.sameLanguage }
        guard await LanguageAvailability().status(from: pair.0, to: pair.1) != .unsupported else {
            throw DeviceError.unsupportedLanguage
        }
        // The newest request wins; the reader shows one article at a time.
        finish(.failure(DeviceError.cancelled))
        let result = try await withCheckedThrowingContinuation { continuation in
            waiting = continuation
            self.texts = texts
            if configuration?.source == pair.0, configuration?.target == pair.1 {
                configuration?.invalidate()
            } else {
                configuration = .init(source: pair.0, target: pair.1)
            }
        }
        return (result, from)
    }

    fileprivate func run(_ session: TranslationSession) async {
        let mine = texts
        guard waiting != nil else { return }
        do {
            let requests = mine.enumerated().map {
                TranslationSession.Request(sourceText: $1, clientIdentifier: String($0))
            }
            var result = mine
            for answer in try await session.translations(from: requests) {
                if let index = answer.clientIdentifier.flatMap(Int.init), result.indices.contains(index) {
                    result[index] = answer.targetText
                }
            }
            guard mine == texts else { return }
            finish(.success(result))
        } catch is CancellationError {
            finish(.failure(DeviceError.cancelled))
        } catch {
            finish(.failure(DeviceError.unavailable))
        }
    }

    private func finish(_ result: Result<[String], Error>) {
        waiting?.resume(with: result)
        waiting = nil
    }
}

struct TranslationHost: View {
    @ObservedObject var translator: Translator

    var body: some View {
        Color.clear
            .translationTask(translator.configuration) { session in await translator.run(session) }
            .accessibilityHidden(true)
    }
}
