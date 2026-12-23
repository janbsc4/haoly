import AVFoundation

/// Reads Chinese aloud with the chosen voice, or the best Mandarin one installed.
/// All of it runs on its own queue: listing voices and starting one can take long
/// enough to drop frames.
nonisolated final class SpeechEngine: @unchecked Sendable {
    struct Voice: Identifiable, Hashable, Sendable {
        let id: String
        let name: String
    }

    // Only touched on `queue`.
    // Not `lazy`, which Swift 6 rejects in a nonisolated class.
    private var createdSynthesizer: AVSpeechSynthesizer?
    private var synthesizer: AVSpeechSynthesizer {
        if let createdSynthesizer { return createdSynthesizer }
        let synthesizer = AVSpeechSynthesizer()
        createdSynthesizer = synthesizer
        return synthesizer
    }
    nonisolated(unsafe) private var voice: AVSpeechSynthesisVoice?
    private let queue = DispatchQueue(label: "app.haoly.mac.speech", qos: .userInitiated)

    /// Loads the voice before the first card needs it.
    func prepare(_ voiceId: String?) {
        use(voiceId)
        queue.async { [self] in _ = synthesizer }
    }

    /// Nil, or a voice that is no longer installed, uses the best one.
    func use(_ voiceId: String?) {
        queue.async { [self] in
            voice = voiceId.flatMap(AVSpeechSynthesisVoice.init(identifier:)) ?? Self.bestVoice()
        }
    }

    func speak(_ text: String, slowly: Bool = false) {
        queue.async { [self] in
            synthesizer.stopSpeaking(at: .immediate)
            let utterance = AVSpeechUtterance(string: text)
            utterance.voice = voice
            if slowly { utterance.rate *= 0.6 }
            synthesizer.speak(utterance)
        }
    }

    func stop() {
        queue.async { [self] in _ = synthesizer.stopSpeaking(at: .immediate) }
    }

    /// The Chinese voices installed, best first. macOS names a better version of a
    /// voice itself, as in "Tingting (Enhanced)".
    func voices() async -> [Voice] {
        await withCheckedContinuation { continuation in
            queue.async {
                let chinese = AVSpeechSynthesisVoice.speechVoices().filter { $0.language.hasPrefix("zh") }
                let sorted = chinese.sorted { ($0.quality.rawValue, $1.name) > ($1.quality.rawValue, $0.name) }
                continuation.resume(returning: sorted.map { Voice(id: $0.identifier, name: "\($0.name) · \($0.language)") })
            }
        }
    }

    /// Premium, then enhanced; between equals, the voice macOS itself would pick.
    private static func bestVoice() -> AVSpeechSynthesisVoice? {
        let standard = AVSpeechSynthesisVoice(language: "zh-CN")
        let best = AVSpeechSynthesisVoice.speechVoices()
            .filter { $0.language == "zh-CN" }
            .max { $0.quality.rawValue < $1.quality.rawValue }
        guard let best, best.quality.rawValue > (standard?.quality.rawValue ?? 0) else { return standard }
        return best
    }
}
