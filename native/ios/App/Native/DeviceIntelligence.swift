import FoundationModels
import NaturalLanguage
import SwiftUI
import Translation

enum DeviceError: String, Error, CustomLocalizedStringResourceConvertible {
    case unavailable = "UNAVAILABLE"
    case blocked = "BLOCKED"
    case busy = "BUSY"
    case limit = "LIMIT"
    case language = "LANGUAGE"
    case background = "BACKGROUND"
    case cancelled = "CANCELLED"
    case sameLanguage = "SAME_LANGUAGE"
    case unsupportedLanguage = "UNSUPPORTED_LANGUAGE"

    var localizedStringResource: LocalizedStringResource {
        switch self {
        case .blocked: "Apple Intelligence did not write about this story."
        case .busy, .limit, .background: "Apple Intelligence is busy now. Try again in a moment."
        case .language, .unsupportedLanguage, .sameLanguage: "Apple Intelligence does not write in this language."
        case .unavailable, .cancelled: "Apple Intelligence is not available now."
        }
    }
}

/// Summaries by the phone's own language model. The text never leaves the phone.
enum Summarizer {
    static let name = "Apple Intelligence"

    // A summary changes the reader's own text; the default guardrails refuse ordinary hard news.
    private static let model = SystemLanguageModel(guardrails: .permissiveContentTransformations)

    /// Why it cannot write now, as in docs/native-bridge.md; "" when it can.
    static var reason: String {
        switch model.availability {
        case .available: ""
        case .unavailable(.deviceNotEligible): "UNSUPPORTED_DEVICE"
        case .unavailable(.appleIntelligenceNotEnabled): "TURNED_OFF"
        case .unavailable(.modelNotReady): "PREPARING"
        case .unavailable: "UNAVAILABLE"
        }
    }

    /// With `whole` false, only as much of the text as one answer can read: Shortcuts wait seconds, not a minute.
    static func summarize(
        title: String, text: String, language: String, length: SummaryLength, focus: [SummaryFocus],
        whole: Bool = true,
        progress: (@Sendable (String) -> Void)? = nil
    ) async throws -> String {
        guard model.isAvailable else { throw DeviceError.unavailable }
        let locale = SummaryText.locale(language.isEmpty ? SpeechBuilder.language(text) : language)
        guard model.supportsLocale(locale) else { throw DeviceError.language }
        let instructions = SummaryText.instructions(locale)
        do {
            var body = String(text.prefix(SummaryText.maxText))
            let size = await room(for: body, answer: length.tokens)
            if body.count > size, whole {
                var notes: [String] = []
                for piece in SummaryText.pieces(body, size: size) {
                    notes.append(try await answer(instructions, SummaryText.condense(piece), tokens: 250))
                }
                body = notes.joined(separator: "\n")
            }
            body = PlainText.shorten(body, limit: size)
            let written = SummaryText.tidy(try await answer(
                instructions, SummaryText.prompt(title: title, text: body, length: length, focus: focus),
                tokens: length.tokens, progress: progress))
            guard !written.isEmpty else { throw DeviceError.blocked }
            return written
        } catch { throw await problem(error) }
    }

    /// How many characters of this text fit in one session, with the instructions and the answer.
    private static func room(for text: String, answer: Int) async -> Int {
        let tokens = max(1_000, model.contextSize - answer - 450)
        var perToken = 2.5
        if #available(iOS 26.4, *), !text.isEmpty, let count = try? await model.tokenCount(for: text), count > 0 {
            perToken = Double(text.count) / Double(count)
        }
        return Int(Double(tokens) * perToken * 0.9)
    }

    private static func answer(
        _ instructions: String, _ prompt: String, tokens: Int, progress: (@Sendable (String) -> Void)? = nil
    ) async throws -> String {
        do {
            return try await write(instructions, prompt, tokens, progress)
        } catch {
            guard await problem(error) == .busy else { throw error }
            try await Task.sleep(for: .seconds(2))
            return try await write(instructions, prompt, tokens, progress)
        }
    }

    private static func write(
        _ instructions: String, _ prompt: String, _ tokens: Int, _ progress: (@Sendable (String) -> Void)?
    ) async throws -> String {
        let session = LanguageModelSession(model: model, instructions: instructions)
        let options = GenerationOptions(temperature: 0.2, maximumResponseTokens: tokens)
        var text = ""
        var told = ContinuousClock.now
        for try await part in session.streamResponse(to: prompt, options: options) {
            try Task.checkCancellation()
            text = part.content
            guard let progress, ContinuousClock.now - told > .milliseconds(100) else { continue }
            told = .now
            progress(SummaryText.tidy(text))
        }
        try Task.checkCancellation()
        return text
    }

    private static func problem(_ error: any Error) async -> DeviceError {
        if let error = error as? DeviceError { return error }
        if error is CancellationError { return .cancelled }
        if #available(iOS 27.0, *), let error = error as? LanguageModelError {
            switch error {
            case .guardrailViolation, .refusal: return .blocked
            case .rateLimited: return await limited()
            case .timeout: return .busy
            case .unsupportedLanguageOrLocale: return .language
            default: return .unavailable
            }
        }
        if let error = error as? LanguageModelSession.GenerationError {
            switch error {
            case .guardrailViolation, .refusal: return .blocked
            case .rateLimited: return await limited()
            case .concurrentRequests: return .busy
            case .unsupportedLanguageOrLocale: return .language
            default: return .unavailable
            }
        }
        return .unavailable
    }

    @MainActor
    private static func limited() -> DeviceError {
        UIApplication.shared.applicationState == .active ? .limit : .background
    }
}

/// Translation by the system. Its session belongs to a view, so an empty one stays behind the reader;
/// it also shows the system's question when a language must be downloaded.
@MainActor
final class Translator: ObservableObject {
    static let shared = Translator()

    @Published fileprivate var configuration: TranslationSession.Configuration?
    private var texts: [String] = []
    /// Which request is waiting: a session that ends late must not answer for the one after it.
    private var turn = 0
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
        finish(.failure(DeviceError.cancelled), of: turn)
        let result = try await withCheckedThrowingContinuation { continuation in
            waiting = continuation
            turn += 1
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
        guard waiting != nil, !Task.isCancelled else { return }
        let (mine, asked) = (turn, texts)
        do {
            let requests = asked.enumerated().map {
                TranslationSession.Request(sourceText: $1, clientIdentifier: String($0))
            }
            var result = asked
            for answer in try await session.translations(from: requests) {
                if let index = answer.clientIdentifier.flatMap(Int.init), result.indices.contains(index) {
                    result[index] = answer.targetText
                }
            }
            finish(.success(result), of: mine)
        } catch is CancellationError {
            finish(.failure(DeviceError.cancelled), of: mine)
        } catch {
            finish(.failure(DeviceError.unavailable), of: mine)
        }
    }

    private func finish(_ result: Result<[String], Error>, of request: Int) {
        guard request == turn else { return }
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
