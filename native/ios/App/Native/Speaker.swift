import AVFoundation
import MediaPlayer
import UIKit

/// Reads stories aloud, also with the screen locked, with the system's player controls.
@MainActor
final class Speaker: NSObject {
    static let shared = Speaker()

    enum Status: String { case idle, playing, paused }

    struct State {
        var status: Status
        var entryId: Int?
        var title: String
        var itemIndex, itemCount, chunk, block, blockCount: Int
        var rate: Double

        var data: [String: Any] {
            [
                "status": status.rawValue, "entryId": entryId ?? NSNull(), "title": title,
                "itemIndex": itemIndex, "itemCount": itemCount, "chunk": chunk, "block": block,
                "blockCount": blockCount, "rate": rate,
            ]
        }
    }

    var onChange: ((State) -> Void)?

    private var synthesizer = AVSpeechSynthesizer()
    private var queue = SpeechQueue(items: [])
    private var status = Status.idle
    private var rate = 1.0
    private var current: AVSpeechUtterance?
    private var resumeAfterInterruption = false
    private var artwork: (address: String, image: MPMediaItemArtwork)?
    private var artworkTask: Task<Void, Never>?
    private var controlsReady = false
    private var voices: [String: AVSpeechSynthesisVoice] = [:]
    /// Changes with every start, pause and stop, so that an audio session that opens late plays nothing.
    private var turn = 0
    private var opening = false
    /// Names the queue. Another number when it is replaced, stopped or fails; the end of the last story keeps
    /// it: a story of the same tap that is ready only after it goes on from there.
    private(set) var run = 1
    /// When the voice began the current sentences: a story added meanwhile must not set the progress back.
    private var spokenSince = Date()

    /// Opening the audio session and the list of voices can take seconds: never on the main queue.
    private static let audio = DispatchQueue(label: "newsflux.audio", qos: .userInitiated)

    private override init() {
        super.init()
        prepareSynthesizer()
        let center = NotificationCenter.default
        center.addObserver(
            self, selector: #selector(interrupted), name: AVAudioSession.interruptionNotification, object: nil)
        center.addObserver(
            self, selector: #selector(routeChanged), name: AVAudioSession.routeChangeNotification, object: nil)
        center.addObserver(
            self, selector: #selector(servicesReset), name: AVAudioSession.mediaServicesWereResetNotification,
            object: nil)
    }

    var state: State {
        let item = status == .idle ? nil : queue.item
        return State(
            status: status, entryId: item?.entryId, title: item?.title ?? "",
            itemIndex: item == nil ? 0 : queue.index, itemCount: item == nil ? 0 : queue.items.count,
            chunk: item == nil ? 0 : queue.chunk, block: item == nil ? 0 : queue.block,
            blockCount: item?.blockCount ?? 0, rate: rate)
    }

    @discardableResult
    func start(_ items: [SpeechItem], itemIndex: Int = 0, chunk: Int = 0, rate: Double? = nil) async -> Bool {
        let next = SpeechQueue(items: items.map(SpeechBuilder.spoken), index: itemIndex, chunk: chunk)
        guard next.item != nil else { return false }
        run += 1
        if let rate { self.rate = Self.clamp(rate) }
        halt()
        queue = next
        return await play()
    }

    /// Puts stories at the end of the queue without touching the one being read; idle, the first
    /// one starts reading. With `of`, only if the queue is still that one. Returns how many were appended.
    func add(_ items: [SpeechItem], of: Int? = nil) async -> Int {
        guard of == nil || of == run else { return 0 }
        let added = queue.append(items.map(SpeechBuilder.spoken))
        if status == .idle {
            guard added > 0 else { return 0 }
            return await play() ? added : 0
        }
        if added > 0 {
            // A story in another language must not be read with the default voice: load the
            // voices of the languages that are missing, off the main queue as open does.
            let missing = Set(queue.items.map(\.lang)).subtracting(voices.keys)
            voices.merge(await Self.loadVoices(missing)) { _, new in new }
            publish()
        }
        return added
    }

    /// Takes one story out of the queue; the one being read gives way to the next, and with none after it the player stops.
    @discardableResult
    func remove(entryId: Int) -> Bool {
        guard status != .idle else { return false }
        let wasCurrent = queue.item?.entryId == entryId
        let wasLast = queue.index == queue.items.count - 1
        guard queue.remove(entryId: entryId) else { return false }
        if (wasCurrent && wasLast) || queue.item == nil {
            finish()
        } else if wasCurrent {
            moved()
        } else {
            publish()
        }
        return true
    }

    /// The queue as the reader's sheet shows it: {entryId, title, source} in reading order.
    func queueData() -> [[String: Any]] {
        queue.items.map { ["entryId": $0.entryId, "title": $0.title, "source": $0.source] }
    }

    private func play() async -> Bool {
        status = .playing
        opening = true
        turn += 1
        let mine = turn
        publish()
        let opened = await Self.open(Set(queue.items.map(\.lang)))
        guard mine == turn else { return true }
        opening = false
        guard let opened else {
            finish()
            return false
        }
        // Merged: the voice of a story added while the session opened may be here already.
        voices.merge(opened.voices) { _, new in new }
        prepareControls()
        speak()
        return true
    }

    func pause() {
        // Paused by hand, or without headphones any more: the end of a call does not start it again.
        resumeAfterInterruption = false
        guard status == .playing else { return }
        status = .paused
        interruptOpening()
        halt()
        publish()
    }

    /// Goes on from the start of the sentence being read, which is easier to follow.
    func resume() {
        guard status == .paused else { return }
        Task { if !(await play()) { run += 1 } }
    }

    func stop() {
        run += 1
        guard status != .idle else { return }
        halt()
        finish()
    }

    func skip(blocks: Int = 0, items: Int = 0) {
        guard status != .idle else { return }
        if items != 0 { queue.skip(items: items) } else { queue.skip(blocks: blocks) }
        moved()
    }

    func setRate(_ value: Double) {
        rate = Self.clamp(value)
        guard status != .idle else { return }
        moved()
    }

    // MARK: Speaking

    private func moved() {
        halt()
        if status == .playing, !opening { speak() } else { publish() }
    }

    private func interruptOpening() {
        turn += 1
        opening = false
    }

    private func halt() {
        // Forget the utterance first: the end the synthesizer reports for it must not move the queue.
        current = nil
        synthesizer.stopSpeaking(at: .immediate)
    }

    private func speak() {
        guard let text = queue.text else {
            finish()
            return
        }
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = voices[queue.item?.lang ?? ""]
        utterance.rate = Self.engineRate(rate)
        utterance.postUtteranceDelay = queue.endsBlock ? 0.35 : 0.05
        current = utterance
        spokenSince = Date()
        synthesizer.speak(utterance)
        publish()
    }

    private func ended(_ utterance: AVSpeechUtterance) {
        guard utterance === current, status == .playing else { return }
        current = nil
        if queue.advance() { speak() } else { finish() }
    }

    private func finish() {
        status = .idle
        interruptOpening()
        queue = SpeechQueue(items: [])
        artworkTask?.cancel()
        artwork = nil
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        MPNowPlayingInfoCenter.default().playbackState = .stopped
        Self.audio.async {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
        onChange?(state)
    }

    private struct Opened: @unchecked Sendable { var voices: [String: AVSpeechSynthesisVoice] }

    /// The best installed voice for each language, off the main queue as `open` does.
    private nonisolated static func loadVoices(_ languages: Set<String>) async -> [String: AVSpeechSynthesisVoice] {
        guard !languages.isEmpty else { return [:] }
        return await withCheckedContinuation { done in
            audio.async {
                let pairs = languages.compactMap { language in Voices.best(for: language).map { (language, $0) } }
                done.resume(returning: Dictionary(pairs) { first, _ in first })
            }
        }
    }

    private nonisolated static func open(_ languages: Set<String>) async -> Opened? {
        await withCheckedContinuation { done in
            audio.async {
                let session = AVAudioSession.sharedInstance()
                do {
                    try session.setCategory(.playback, mode: .spokenAudio, policy: .longFormAudio)
                    try session.setActive(true)
                } catch {
                    return done.resume(returning: nil)
                }
                let pairs = languages.compactMap { language in Voices.best(for: language).map { (language, $0) } }
                done.resume(returning: Opened(voices: Dictionary(pairs) { first, _ in first }))
            }
        }
    }

    static func clamp(_ rate: Double) -> Double { rate.isFinite ? min(2, max(0.5, rate)) : 1 }

    /// The engine's scale is not linear: twice the normal speed is far below its maximum.
    static func engineRate(_ rate: Double) -> Float {
        let normal = AVSpeechUtteranceDefaultSpeechRate
        return rate <= 1 ? normal * Float(0.4 + 0.6 * rate) : normal + Float(rate - 1) * 0.13
    }

    // MARK: System player

    private func publish() {
        onChange?(state)
        guard let item = queue.item, status != .idle else { return }
        let heard = current == nil ? 0 : min(Date().timeIntervalSince(spokenSince), queue.chunkSeconds(rate: rate))
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: item.title,
            MPMediaItemPropertyArtist: item.source,
            MPMediaItemPropertyAlbumTitle: "NewsFlux",
            MPMediaItemPropertyPlaybackDuration: queue.seconds(rate: rate),
            MPNowPlayingInfoPropertyElapsedPlaybackTime: queue.elapsed(rate: rate) + heard,
            MPNowPlayingInfoPropertyPlaybackRate: status == .playing ? 1.0 : 0.0,
            MPNowPlayingInfoPropertyDefaultPlaybackRate: 1.0,
            MPNowPlayingInfoPropertyPlaybackQueueIndex: queue.index,
            MPNowPlayingInfoPropertyPlaybackQueueCount: queue.items.count,
            MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.audio.rawValue,
        ]
        if let artwork, artwork.address == item.image { info[MPMediaItemPropertyArtwork] = artwork.image }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
        MPNowPlayingInfoCenter.default().playbackState = status == .playing ? .playing : .paused
        let commands = MPRemoteCommandCenter.shared()
        commands.nextTrackCommand.isEnabled = queue.index + 1 < queue.items.count
        commands.previousTrackCommand.isEnabled = true
        loadArtwork(item.image)
    }

    private func loadArtwork(_ address: String) {
        guard artwork?.address != address else { return }
        artworkTask?.cancel()
        artwork = nil
        guard !address.isEmpty else { return }
        artworkTask = Task { [weak self] in
            guard let image = await Pictures.load(address, side: 600), !Task.isCancelled else { return }
            let art = Self.artwork(image)
            guard let self, self.queue.item?.image == address, self.status != .idle else { return }
            self.artwork = (address, art)
            MPNowPlayingInfoCenter.default().nowPlayingInfo?[MPMediaItemPropertyArtwork] = art
        }
    }

    /// The system asks for the picture on its own queue, so the closure must not belong to the main actor.
    private nonisolated static func artwork(_ image: UIImage) -> MPMediaItemArtwork {
        MPMediaItemArtwork(boundsSize: image.size) { @Sendable _ in image }
    }

    private func prepareControls() {
        guard !controlsReady else { return }
        controlsReady = true
        let commands = MPRemoteCommandCenter.shared()
        on(commands.playCommand) { $0.resume() }
        on(commands.pauseCommand) { $0.pause() }
        on(commands.togglePlayPauseCommand) { $0.status == .playing ? $0.pause() : $0.resume() }
        on(commands.stopCommand) { $0.stop() }
        on(commands.nextTrackCommand) { $0.skip(items: 1) }
        on(commands.previousTrackCommand) { speaker in
            // As in music players: first back to the start of the story, then to the one before.
            speaker.queue.chunk > 1 ? speaker.restartStory() : speaker.skip(items: -1)
        }
        commands.changePlaybackPositionCommand.isEnabled = false
    }

    private func restartStory() {
        queue.chunk = 0
        moved()
    }

    private func on(_ command: MPRemoteCommand, _ action: @escaping @MainActor (Speaker) -> Void) {
        command.isEnabled = true
        command.addTarget { _ in
            Task { @MainActor in action(Speaker.shared) }
            return .success
        }
    }

    // MARK: Calls, headphones and other apps

    @objc private nonisolated func interrupted(_ note: Notification) {
        let kind = (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt)
            .flatMap(AVAudioSession.InterruptionType.init)
        let options = AVAudioSession.InterruptionOptions(
            rawValue: note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0)
        Task { @MainActor in
            if kind == .began {
                let playing = status == .playing
                pause()
                resumeAfterInterruption = playing
            } else if kind == .ended {
                if resumeAfterInterruption, options.contains(.shouldResume) { resume() }
                resumeAfterInterruption = false
            }
        }
    }

    @objc private nonisolated func routeChanged(_ note: Notification) {
        let reason = (note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt)
            .flatMap(AVAudioSession.RouteChangeReason.init)
        guard reason == .oldDeviceUnavailable else { return }
        Task { @MainActor in pause() }
    }

    @objc private nonisolated func servicesReset(_ note: Notification) {
        Task { @MainActor in
            pause()
            // The system's audio service started again: the old voice never answers any more.
            synthesizer = AVSpeechSynthesizer()
            prepareSynthesizer()
        }
    }

    private func prepareSynthesizer() {
        synthesizer.delegate = self
        synthesizer.usesApplicationAudioSession = true
    }
}

extension Speaker: AVSpeechSynthesizerDelegate {
    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        nonisolated(unsafe) let done = utterance
        Task { @MainActor in ended(done) }
    }
}

enum Voices {
    /// The best installed voice for a language, keeping the person's own choice between equals.
    static func best(for language: String) -> AVSpeechSynthesisVoice? {
        let wanted = language.isEmpty ? Locale.preferredLanguages.first ?? "en-US" : language
        let base = AVSpeechSynthesisVoice(language: regional(wanted)) ?? AVSpeechSynthesisVoice(language: wanted)
        guard let base else { return nil }
        let better = AVSpeechSynthesisVoice.speechVoices().filter {
            $0.language == base.language && $0.quality.rawValue > base.quality.rawValue
                && !$0.voiceTraits.contains(.isNoveltyVoice) && !$0.voiceTraits.contains(.isPersonalVoice)
        }
        return better.max { $0.quality.rawValue < $1.quality.rawValue } ?? base
    }

    /// "pt" alone gives the region the person uses, or the most spoken one.
    static func regional(_ language: String) -> String {
        guard !language.contains("-") else { return language }
        let code = Locale(identifier: language).language.languageCode?.identifier ?? language
        if let mine = Locale.preferredLanguages.first(where: { $0.hasPrefix(code + "-") }) { return mine }
        return ["pt": "pt-BR", "en": "en-US", "es": "es-MX", "fr": "fr-FR", "de": "de-DE", "it": "it-IT"][code] ?? code
    }
}
