import AVFoundation

/// Reads Chinese aloud with the best Mandarin voice installed. All of it runs on
/// its own queue: listing voices and starting one can take long enough to drop frames.
nonisolated final class SpeechEngine: @unchecked Sendable {
    // Only touched on `queue`.
    nonisolated(unsafe) private lazy var synthesizer = AVSpeechSynthesizer()
    nonisolated(unsafe) private lazy var voice = Self.bestVoice()
    private let queue = DispatchQueue(label: "app.haoly.mac.speech", qos: .userInitiated)

    /// Loads the voice before the first card needs it.
    func prepare() {
        queue.async { [self] in
            _ = voice
            _ = synthesizer
        }
    }

    func speak(_ text: String) {
        queue.async { [self] in
            synthesizer.stopSpeaking(at: .immediate)
            let utterance = AVSpeechUtterance(string: text)
            utterance.voice = voice
            synthesizer.speak(utterance)
        }
    }

    func stop() {
        queue.async { [self] in _ = synthesizer.stopSpeaking(at: .immediate) }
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
