import Foundation

/// Lines up a pinyin sentence with the Chinese it reads. The cards come with their
/// readings; this is for what Léi writes. A port of `src/lib/pinyinRuby.ts`.
public struct PinyinReadings: Sendable {
    private struct Syllable {
        var text: String
        /// Such as nǎr, written over two characters: 哪儿.
        var isErhua: Bool
    }

    private static let longestSyllable = 6
    private let syllables: Set<String>

    public init(syllables: [String]) { self.syllables = Set(syllables) }

    public func text(_ hanzi: String, _ pinyin: String) -> ChineseText {
        ChineseText(hanzi: StyledText(hanzi), pinyin: StyledText(pinyin), readings: readings(hanzi, pinyin))
    }

    /// One lowercase reading per Han character, or nil when they do not match one to one.
    func readings(_ chinese: String, _ pinyin: String) -> [String]? {
        let characters = chinese.matches(of: /\p{Script=Han}/).map(\.output)
        // Names and other words that are not pinyin stand in both.
        let latinWords = Set(chinese.matches(of: /\p{Script=Latin}+/).map(\.output))
        let words = pinyin.matches(of: /[\p{L}\p{M}]+/).map(\.output).filter { !latinWords.contains($0) }
        var remaining = words.flatMap { split($0) ?? [] }[...]

        var readings: [String] = []
        while readings.count < characters.count {
            guard var syllable = remaining.popFirst() else { return nil }
            let next = readings.count + 1
            if syllable.isErhua, next < characters.count, characters[next] == "儿" {
                let r = String(syllable.text.removeLast())
                readings += [syllable.text, r]
            } else {
                readings.append(syllable.text)
            }
        }
        return remaining.isEmpty ? readings : nil
    }

    /// The fewest syllables that spell the word. Pinyin needs an apostrophe before a
    /// syllable in a, o or e, so without one it can only start the word: xian, never xi'an.
    private func split(_ word: Substring) -> [Syllable]? {
        let letters = Array(word.lowercased())
        let plain = letters.map(Self.toneless)
        var best: [[Syllable]?] = [[]]
        for end in 1...letters.count {
            var shortest: [Syllable]?
            for start in max(0, end - Self.longestSyllable - 1)..<end {
                guard let before = best[start], start == 0 || !"aoe".contains(plain[start]) else { continue }
                var candidate = String(plain[start..<end])
                let isErhua = end == letters.count && candidate.count > 2 && candidate.hasSuffix("r")
                    && !syllables.contains(candidate)
                if isErhua { candidate.removeLast() }
                guard syllables.contains(candidate), before.count + 1 < shortest?.count ?? .max else { continue }
                shortest = before + [Syllable(text: String(letters[start..<end]), isErhua: isErhua)]
            }
            best.append(shortest)
        }
        return best[letters.count]
    }

    private static func toneless(_ letter: Character) -> Character {
        let tones: Set<Unicode.Scalar> = ["\u{300}", "\u{301}", "\u{304}", "\u{30C}"]
        let scalars = String(letter).decomposedStringWithCanonicalMapping.unicodeScalars.filter { !tones.contains($0) }
        return String(String.UnicodeScalarView(scalars)).precomposedStringWithCanonicalMapping.first ?? letter
    }
}
