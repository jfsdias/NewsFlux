import AppIntents

/// The phone's own model writes it, so it also works from Shortcuts and Siri without the reader.
struct SummarizeStoryIntent: AppIntent {
    static let title: LocalizedStringResource = "Summarize story"
    static let description = IntentDescription(
        "Writes a short summary of one story with Apple Intelligence, on this iPhone. It may contain errors.")
    static var parameterSummary: some ParameterSummary { Summary("Summarize \(\.$story)") }

    @Parameter(title: "Story") var story: StoryEntity

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let style: SummaryStyle = SharedStore.shared.read(.summary) ?? SummaryStyle()
        let (text, full) = await body()
        guard !text.isEmpty else { throw IntentProblem.nothingToRead }
        let summary = try await Summarizer.summarize(
            title: story.title, text: text, language: style.language, length: style.length,
            focus: style.focus ?? [], whole: false)
        return .result(value: summary, dialog: full ? "\(summary)" : "From the excerpt only: \(summary)")
    }

    private func body() async -> (text: String, full: Bool) {
        if let reading = Reading.now, reading.id == story.id, !reading.text.isEmpty { return (reading.text, true) }
        if let session = SessionVault.load(),
           let text = try? await MinifluxClient(session: session).text(of: story.id, timeout: 8), !text.isEmpty {
            return (text, true)
        }
        return (story.excerpt, false)
    }
}
