import Foundation

public enum AppLocale: String, CaseIterable, Codable, Sendable {
    case es, en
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

public enum CardKind: String, Decodable, Sendable {
    case word = "palabra"
    case phrase = "frase"
    case concept = "concepto"
}

public struct Card: Decodable, Sendable, Identifiable {
    public let id: String
    public let kind: CardKind
    public let packId: String
    public let word: ChineseText
    public let meaning: Localized<StyledText>
    public let explanation: Localized<StyledText>
    public let example: ChineseText
    public let exampleMeaning: Localized<StyledText>
}

public struct Pack: Decodable, Sendable, Identifiable {
    public let id: String
    public let title: Localized<String>
    public let unitCount: Int
    public let confirmTitle: Localized<String>
    public let confirmBody: Localized<String>
    public let confirmOpen: Localized<String>
}

public struct PluralLabel: Decodable, Sendable {
    let one: String
    let other: String

    public func callAsFunction(_ count: Int) -> String {
        "\(count) \(count == 1 ? one : other)"
    }
}

/// Interface copy, exported from the web app's `messages.ts`.
public struct Strings: Decodable, Sendable {
    public let language, study: String
    public let toMeaning, toHanzi, concept: String
    let progressTemplate: String
    public let promptEyebrow, reviewEyebrow, answerTitle, pinyin, explanation, example: String
    public let speak, favoriteAdd, favoriteRemove: String
    public let reveal, spaceKey, skip: String
    public let missed, recalled, stillKnown, moveToStudy, moveToMastered: String
    public let mute, unmute, promptPinyin: String
    public let packs, unopenedPacks, openedPacks, cancel: String
    public let emptyTitle, emptyBody, storageWarning: String
    public let summaryEyebrow, summaryTitle, summaryRestart: String
    public let summaryPrimary, summarySecondary, summarySkipped, summaryReviewed: PluralLabel

    public func progress(index: Int, total: Int) -> String {
        progressTemplate
            .replacing("{index}", with: String(index))
            .replacing("{total}", with: String(total))
    }
}

/// Everything the app ships with, written by `scripts/build_mac_data.mjs`.
public struct Library: Decodable, Sendable {
    public let packs: [Pack]
    public let cards: [Card]
    public let strings: Localized<Strings>

    public init(contentsOf url: URL) throws {
        self = try JSONDecoder().decode(Library.self, from: Data(contentsOf: url, options: .mappedIfSafe))
    }
}
