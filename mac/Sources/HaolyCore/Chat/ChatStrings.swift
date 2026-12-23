/// The web app's words for talking with Léi.
public struct ChatStrings: Decodable, Sendable {
    public struct KeyboardHelp: Decodable, Sendable { public let title, intro, mac, official: String }

    public let welcome, title, subtitle, intro, topic, anyTopic, start, signIn: String
    public let guestIntro, guestRemaining, guestExhausted, unavailable, privacyTitle: String
    public let input, placeholder, send, thinking, checkingNaturalness: String
    public let showPinyin, hidePinyin, listen, autoplay, speechMuted, meaning, hint, hintShort, correction: String
    let naturalnessLevels, naturalnessFallback: [String: String]
    public let betterSentence, newChat, clear, cancel, recap, recapNote, emptyProgress, remaining: String
    public let emailUnverified, resendVerification, verificationSent, verificationFailed, startMessage: String
    public let keyboardHelp: KeyboardHelp
    let error, timeout, quota, offline, auth: String

    public func label(_ level: ChatReply.Naturalness.Level) -> String { naturalnessLevels[level.rawValue] ?? "" }

    /// Léi's explanation, or a general one when it came in Chinese by mistake.
    public func explanation(_ naturalness: ChatReply.Naturalness) -> String {
        let text = naturalness.explanation
        let latinWords = text.matches(of: /\p{Script=Latin}+/)
        let latin = latinWords.reduce(0) { $0 + $1.output.count }
        let hanzi = text.matches(of: /\p{Script=Han}/).count
        guard hanzi > 0, latinWords.count < 2 || hanzi > latin else { return text }
        return naturalnessFallback[naturalness.level.rawValue] ?? text
    }

    public func message(_ failure: ChatFailure) -> String {
        switch failure {
        case .guestExhausted: guestExhausted
        case .emailUnverified: emailUnverified
        case .quota: quota
        case .timeout: timeout
        case .offline: offline
        case .signedOut: auth
        case .unavailable: error
        }
    }
}
