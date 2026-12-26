import Foundation

public enum AppLocale: String, CaseIterable, Codable, Sendable {
    case es, en

    /// Copy that the web app does not have.
    public func text(_ es: String, _ en: String) -> String { self == .es ? es : en }
}

public struct Localized<Value: Decodable & Sendable>: Decodable, Sendable {
    public let es: Value
    public let en: Value

    public subscript(locale: AppLocale) -> Value {
        locale == .es ? es : en
    }
}

/// Text with the ranges the interface shows as proper names.
public struct StyledText: Decodable, Sendable {
    public let text: String
    /// `[location, length]` pairs in UTF-16 units.
    let names: [[Int]]?

    init(_ text: String) {
        self.text = text
        names = nil
    }

    public var nameRanges: [NSRange] {
        (names ?? []).map { NSRange(location: $0[0], length: $0[1]) }
    }
}

public struct ChineseText: Decodable, Sendable {
    public let hanzi: StyledText
    public let pinyin: StyledText
    /// One pinyin reading per Han character, or nil when the two do not line up.
    public let readings: [String]?
}

public enum CardKind: String, CaseIterable, Decodable, Sendable {
    case word = "palabra"
    case phrase = "frase"
    case concept = "concepto"
}

/// A class, so that queues of cards copy references instead of whole cards.
public final class Card: Decodable, Sendable, Identifiable {
    public let id: String
    public let kind: CardKind
    public let topic: String
    public let packId: String
    /// Whether the app ships `Pictures/<id>.svg`.
    public let hasPicture: Bool
    public let word: ChineseText
    public let meaning: Localized<StyledText>
    public let explanation: Localized<StyledText>
    public let example: ChineseText
    public let exampleMeaning: Localized<StyledText>

    /// Whether the answer should show an example. That of many phrases is the phrase again.
    /// A concept's is the only Chinese on its card.
    public var hasExample: Bool {
        let letters = { (text: ChineseText) in text.hanzi.text.filter { $0.isLetter || $0.isNumber } }
        let example = letters(example)
        return !example.isEmpty && (kind == .concept || example != letters(word))
    }
}

public struct Pack: Decodable, Sendable, Identifiable {
    public let id: String
    public let title: Localized<String>
    public let description: Localized<String>
    /// The Hanzi on the seal.
    public let mark: String
    public let colors: Colors
    /// "24 cards"
    public let size: Localized<String>
    public let openedNotice: Localized<String>
    public let confirmTitle: Localized<String>
    public let confirmBody: Localized<String>
    public let confirmOpen: Localized<String>

    /// Hex colors of the envelope, such as `#df4526`.
    public struct Colors: Decodable, Sendable {
        public let body, flap, deep, light, seal, mark: String
    }
}

/// A label that follows its number, except where it holds `{count}` itself.
public struct PluralLabel: Decodable, Sendable {
    let one: String
    let other: String

    public func callAsFunction(_ count: Int) -> String {
        let label = count == 1 ? one : other
        return label.contains("{count}") ? label.replacing("{count}", with: String(count)) : "\(count) \(label)"
    }
}

/// Copy that differs between Study, Mastered and Favorites.
public struct ByView<Value: Decodable & Sendable>: Decodable, Sendable {
    let study, mastered, favorites: Value

    public subscript(view: StudyView) -> Value {
        switch view {
        case .study: study
        case .mastered: mastered
        case .favorites: favorites
        }
    }
}

/// Interface copy, exported from the web app's `messages.ts`.
public struct Strings: Decodable, Sendable {
    public let language, goToStudy: String
    public let views, viewDescriptions: ByView<String>
    public let toMeaning, toHanzi, concept: String
    let progressTemplate: String
    public let promptEyebrow, reviewEyebrow, answerTitle, pinyin, explanation, example: String
    public let speak, favoriteAdd, favoriteRemove: String
    public let reveal, spaceKey, skip: String
    public let promptPinyin, storageWarning, cancel: String
    public let decisions: Decisions
    public let voice: Voice
    public let search: Search
    public let filters: Filters
    public let packs: Packs
    public let empty: Empty
    public let summary: Summary
    public let reset: Reset
    public let listening: Listening
    public let stats: Stats
    public let account: AccountStrings
    public let chat: ChatStrings
    public let reminders: Reminders
    public let help: Help

    public struct Reminders: Decodable, Sendable {
        public let title, off, daily, weekly, time, messageTitle, messageBody: String
    }

    public struct Decisions: Decodable, Sendable {
        public let missed, recalled, `continue`, stillKnown, moveToStudy, moveToMastered: String
    }

    public struct Voice: Decodable, Sendable {
        public let title, label, systemDefault, mute, unmute, empty: String
    }

    public struct Search: Decodable, Sendable {
        public let trigger, placeholder: String
    }

    public struct Filters: Decodable, Sendable {
        public struct Topic: Decodable, Sendable, Identifiable {
            public let id, label: String
        }

        public let title, topic, allTopics, kind, allKinds, clear: String
        public let topics: [Topic]
        let kinds: [String: String]

        public func label(_ kind: CardKind) -> String { kinds[kind.rawValue] ?? kind.rawValue }
    }

    public struct Packs: Decodable, Sendable {
        public let button, title, intro, unopened, opened: String
    }

    public struct Empty: Decodable, Sendable {
        public struct Message: Decodable, Sendable {
            public let title: String
            public let body: String?
        }

        public let filtered, viewMastered: String
        let study, mastered, favorites: Message

        public subscript(view: StudyView) -> Message {
            switch view {
            case .study: study
            case .mastered: mastered
            case .favorites: favorites
            }
        }
    }

    public struct Summary: Decodable, Sendable {
        public let eyebrow, suggestion: String
        public let titles, restarts: ByView<String>
        public let keptInStudy, movedToMastered, skipped, reviewed: PluralLabel
        public let stayedMastered, movedToStudy, practiced, remaining: PluralLabel
    }

    public struct Reset: Decodable, Sendable {
        public let button, guestDescription, accountDescription, confirm, done: String
    }

    public struct Listening: Decodable, Sendable {
        let kinds, prompts: [String: String]
        let progressTemplate, sandhiTemplate, summaryTitleTemplate: String
        let toneNames: [String]
        public let title, description, play, slow, neutralShort, undo, correct, wrong, next, finish: String
        public let summaryEyebrow, summaryPerfect, summaryReview, again: String
        public let muted, unmute, noVoice, voiceSettings, empty: String

        public func name(_ kind: DrillKind) -> String { kinds[kind.rawValue] ?? kind.rawValue }
        public func prompt(_ kind: DrillKind) -> String { prompts[kind.rawValue] ?? kind.rawValue }
        public func name(_ tone: Tone) -> String { toneNames[tone.rawValue - 1] }
        public func progress(index: Int, total: Int) -> String { fill(progressTemplate, index, total) }
        public func summaryTitle(correct: Int, total: Int) -> String { fill(summaryTitleTemplate, correct, total) }
        public func sandhi(_ spoken: String) -> String { sandhiTemplate.replacing("{spoken}", with: spoken) }
    }

    public struct Stats: Decodable, Sendable {
        public let title, rangeAria: String
        let ranges: [String]
        public let know, learning: PluralLabel
        /// Follow `know`, as in "You know 9 cards, 4 more than 3 months ago". The first of each pair is highlighted.
        public let gainedAll: String
        public let gained, gainedAbout: PluralLabel
        let gainedAllRestTemplate, gainedRestTemplate, gainedInRangeTemplate: String
        public let mastered, stillLearning, curveAria: String
        let estimatedTemplate: String
        public let answeredTitle, answeredEmpty, thisWeek: String
        public let answered: PluralLabel
        let weekToTemplate, rememberedUpTemplate, rememberedTemplate: String
        public let rememberedTitle, rememberedEmpty: String
        public let packsTitle: String
        public let packsFinished, packsStarted: PluralLabel
        let packAllTemplate, packSomeTemplate: String
        public let emptyTitle, emptyBody: String

        public func name(_ range: HaolyCore.Stats.Range) -> String {
            ranges[HaolyCore.Stats.Range.allCases.firstIndex(of: range)!]
        }
        public func gainedAllRest(_ range: HaolyCore.Stats.Range) -> String { fill(gainedAllRestTemplate, range) }
        public func gainedRest(_ range: HaolyCore.Stats.Range) -> String { fill(gainedRestTemplate, range) }
        public func gainedInRange(_ range: HaolyCore.Stats.Range) -> String { fill(gainedInRangeTemplate, range) }
        public func estimated(before day: String) -> String { estimatedTemplate.replacing("{day}", with: day) }
        public func week(to day: String) -> String { weekToTemplate.replacing("{day}", with: day) }
        public func remembered(_ share: Int) -> String { rememberedTemplate.replacing("{share}", with: String(share)) }
        public func rememberedUp(from: Int, to: Int) -> String {
            rememberedUpTemplate.replacing("{from}", with: String(from)).replacing("{to}", with: String(to))
        }
        public func progress(_ pack: PackStats) -> String {
            (pack.isFinished ? packAllTemplate : packSomeTemplate)
                .replacing("{mastered}", with: String(pack.mastered)).replacing("{total}", with: String(pack.total))
        }

        private func fill(_ template: String, _ range: HaolyCore.Stats.Range) -> String {
            template.replacing("{range}", with: name(range))
        }
    }

    public struct Help: Decodable, Sendable {
        public struct Step: Decodable, Sendable {
            public let title, body: String
        }

        public let trigger, title, flow, account: String
        public let steps: [Step]
    }

    public func progress(index: Int, total: Int) -> String { fill(progressTemplate, index, total) }
}

private func fill(_ template: String, _ index: Int, _ total: Int) -> String {
    template.replacing("{index}", with: String(index)).replacing("{total}", with: String(total))
}

/// Everything the app ships with, written by `scripts/build_mac_data.mjs`.
public struct Library: Decodable, Sendable {
    public let packs: [Pack]
    public let cards: [Card]
    public let strings: Localized<Strings>
    let pinyinSyllables: [String]

    public init(contentsOf url: URL) throws {
        self = try JSONDecoder().decode(Library.self, from: Data(contentsOf: url, options: .mappedIfSafe))
    }

    public var pinyinReadings: PinyinReadings { PinyinReadings(syllables: pinyinSyllables) }
}
