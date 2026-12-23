import Foundation

/// 1–4 are the four tones; the neutral tone is written without a mark.
public enum Tone: Int, CaseIterable, Decodable, Sendable {
    case first = 1, second, third, fourth, neutral
}

public struct Syllable: Decodable, Sendable {
    /// Letters without the tone mark, such as "lü" or "hao".
    public let base: String
    public let tone: Tone
    /// The tone as said aloud: nǐ hǎo is said ní hǎo.
    public let spoken: Tone
    let startsWord: Bool

    /// The syllable with a tone mark: on a or e, on the o of ou, otherwise on the last vowel.
    public func written(_ tone: Tone) -> String {
        let marks: [Tone: String] = [.first: "\u{304}", .second: "\u{301}", .third: "\u{30C}", .fourth: "\u{300}"]
        guard let mark = marks[tone],
              let vowel = base.firstIndex(where: { "ae".contains($0) })
                ?? base.range(of: "ou")?.lowerBound
                ?? base.lastIndex(where: { "iouü".contains($0) }) else { return base }
        var result = base
        result.insert(contentsOf: mark, at: base.index(after: vowel))
        return result.precomposedStringWithCanonicalMapping
    }
}

extension [Syllable] {
    /// The syllables as pinyin with the given tones.
    public func written(_ tones: [Tone]) -> String {
        zip(self, tones).map { ($0.startsWord ? " " : "") + $0.written($1) }.joined()
    }

    public var writtenAsSpoken: String { written(map(\.spoken)) }
}

/// Hear a word, then name its tones, pick its pinyin, or pick its meaning.
public enum DrillKind: String, CaseIterable, Decodable, Sendable {
    case tones, pinyin, meaning
}

public struct ListeningItem: Sendable {
    public let card: Card
    /// What the voice reads: the first form when a card lists alternatives.
    public let hanzi: String
    public let pinyin: String
    /// One per character, or nil when the pinyin does not line up with them.
    let syllables: [Syllable]?
}

public struct DrillRound: Sendable {
    public enum Question: Sendable {
        case tones([Syllable])
        case choice(options: [String], answer: Int)
    }

    public let item: ListeningItem
    public let question: Question
}

/// Builds listening sessions as `src/lib/listening.ts` does, from cards it has
/// already split into syllables.
public struct DrillMaker: Sendable {
    private static let rounds = 10
    /// Longer phrases turn tone drills into a memory test.
    private static let maxToneSyllables = 4
    private static let choices = 4

    private let items: [ListeningItem]

    private struct Entry: Decodable {
        let id, hanzi, pinyin: String
        let syllables: [Syllable]?
    }

    public init(contentsOf url: URL, cards: [Card]) throws {
        let cardById = Dictionary(uniqueKeysWithValues: cards.map { ($0.id, $0) })
        items = try JSONDecoder().decode([Entry].self, from: Data(contentsOf: url)).compactMap { entry in
            cardById[entry.id].map {
                ListeningItem(card: $0, hanzi: entry.hanzi, pinyin: entry.pinyin, syllables: entry.syllables)
            }
        }
    }

    /// Cards already met in Study fill the session first; unseen ones from Open Packs make up the rest.
    public func drill(
        _ kind: DrillKind, openPackIds: Set<String>, seenCardIds: Set<String>, locale: AppLocale,
        random: StudyRules.Random
    ) -> [DrillRound] {
        let open = items.filter { openPackIds.contains($0.card.packId) }
        let eligible = open.filter { Self.suits(kind, $0) }
        let seen = StudyRules.shuffle(eligible.filter { seenCardIds.contains($0.card.id) }, random: random)
        let unseen = StudyRules.shuffle(eligible.filter { !seenCardIds.contains($0.card.id) }, random: random)
        let chosen = StudyRules.shuffle(Array((seen + unseen).prefix(Self.rounds)), random: random)
        // A small first pack may not hold four distinct meanings; borrow from the rest.
        let meanings = Set(open.map { Self.comparable($0.card.meaning[locale].text) })
        let candidates = meanings.count >= Self.choices ? open : items

        return chosen.map { item in
            guard kind != .meaning, let syllables = item.syllables else {
                let options = Self.meaningOptions(item, candidates: candidates, locale: locale, random: random)
                return Self.round(item, options, correct: item.card.meaning[locale].text)
            }
            if kind == .tones { return DrillRound(item: item, question: .tones(syllables)) }
            let options = Self.pinyinOptions(syllables, random: random)
            return Self.round(item, options, correct: syllables.written(syllables.map(\.tone)))
        }
    }

    private static func round(_ item: ListeningItem, _ options: [String], correct: String) -> DrillRound {
        DrillRound(item: item, question: .choice(options: options, answer: options.firstIndex(of: correct) ?? 0))
    }

    /// Tone and pinyin rounds skip words that start on a neutral tone: said alone,
    /// speech synthesis gives them an arbitrary full tone.
    private static func suits(_ kind: DrillKind, _ item: ListeningItem) -> Bool {
        guard kind != .meaning else { return true }
        guard let syllables = item.syllables, let first = syllables.first else { return false }
        return syllables.count <= maxToneSyllables && first.tone != .neutral
    }

    /// Wrong options change one tone, so only the ear can tell them apart. No form
    /// the learner might hear aloud is offered as wrong.
    private static func pinyinOptions(_ syllables: [Syllable], random: StudyRules.Random) -> [String] {
        let written = syllables.map(\.tone)
        var heard: [[Tone]] = [[]]
        for syllable in syllables {
            let tones = syllable.tone == syllable.spoken ? [syllable.tone] : [syllable.tone, syllable.spoken]
            heard = heard.flatMap { form in tones.map { form + [$0] } }
        }
        var taken = Set(heard.map(syllables.written))
        var variants: [String] = []
        for (index, syllable) in syllables.enumerated() {
            // A word never starts on a neutral tone, and a lone syllable has none.
            let canBeNeutral = index > 0 && !syllable.startsWord
            for tone in Tone.allCases where tone != syllable.tone && (tone != .neutral || canBeNeutral) {
                var tones = written
                tones[index] = tone
                let variant = syllables.written(tones)
                if taken.insert(variant).inserted { variants.append(variant) }
            }
        }
        let wrong = StudyRules.shuffle(variants, random: random).prefix(choices - 1)
        return StudyRules.shuffle([syllables.written(written)] + wrong, random: random)
    }

    /// Wrong meanings come from cards of the same kind when possible, never from
    /// one that sounds the same: by ear, its meaning is right too.
    private static func meaningOptions(
        _ item: ListeningItem, candidates: [ListeningItem], locale: AppLocale, random: StudyRules.Random
    ) -> [String] {
        let correct = item.card.meaning[locale].text
        let sound = sound(item)
        var used: Set = [comparable(correct)]
        var wrong: [String] = []
        let sameKindFirst = StudyRules.shuffle(candidates.filter { $0.card.kind == item.card.kind }, random: random)
            + StudyRules.shuffle(candidates.filter { $0.card.kind != item.card.kind }, random: random)
        for other in sameKindFirst where wrong.count < choices - 1 {
            let text = other.card.meaning[locale].text
            let meaning = comparable(text)
            guard other.hanzi != item.hanzi, self.sound(other) != sound, !meaning.isEmpty,
                  used.insert(meaning).inserted else { continue }
            wrong.append(text)
        }
        return StudyRules.shuffle([correct] + wrong, random: random)
    }

    private static func comparable(_ meaning: String) -> String {
        meaning.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    /// Letters with their tone marks: 他, 她 and 它 all sound like "tā".
    private static func sound(_ item: ListeningItem) -> String {
        item.pinyin.lowercased().filter(\.isLetter)
    }
}

/// One run through a drill. Keeps its score only while it lasts (ADR 0005).
public struct DrillSession: Sendable {
    public let kind: DrillKind
    public let rounds: [DrillRound]
    public private(set) var index = 0
    /// Tones picked so far for the current round.
    public private(set) var picks: [Tone] = []
    /// Option picked in the current round.
    public private(set) var choice: Int?
    /// Whether each answered round was right.
    public private(set) var results: [Bool] = []

    public init(kind: DrillKind, rounds: [DrillRound]) {
        self.kind = kind
        self.rounds = rounds
    }

    public var current: DrillRound? { index < rounds.count ? rounds[index] : nil }
    public var isAnswered: Bool { results.count > index }
    public var wasRight: Bool { isAnswered && results[index] }
    public var isLast: Bool { index + 1 == rounds.count }
    public var missed: [ListeningItem] { zip(rounds, results).filter { !$1 }.map(\.0.item) }

    /// Which picks are right, as written or as said aloud.
    public func toneResults(_ syllables: [Syllable]) -> [Bool] {
        zip(syllables, picks).map { $1 == $0.tone || $1 == $0.spoken }
    }

    public mutating func pick(_ tone: Tone) {
        guard case .tones(let syllables)? = current?.question, !isAnswered else { return }
        picks.append(tone)
        if picks.count == syllables.count { results.append(toneResults(syllables).allSatisfy(\.self)) }
    }

    public mutating func undoPick() {
        if !isAnswered { _ = picks.popLast() }
    }

    public mutating func choose(_ option: Int) {
        guard case .choice(let options, let answer)? = current?.question, !isAnswered, options.indices.contains(option)
        else { return }
        choice = option
        results.append(option == answer)
    }

    public mutating func next() {
        guard isAnswered else { return }
        index += 1
        picks = []
        choice = nil
    }
}
