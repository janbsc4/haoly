import Foundation

/// What the learner narrows the cards to.
public struct CardFilter: Equatable, Sendable {
    public var query = ""
    public var topic: String?
    public var kind: CardKind?

    public init(query: String = "", topic: String? = nil, kind: CardKind? = nil) {
        self.query = query
        self.topic = topic
        self.kind = kind
    }

    public var isActive: Bool { topic != nil || kind != nil || !CardSearch.normalize(query).isEmpty }
}

/// Finds cards by any of their text, ignoring accents, tones and capitals.
/// `scripts/build_mac_data.mjs` has already normalized the cards' side.
public struct CardSearch: Sendable {
    private let cards: [Card]
    private let texts: Localized<[Data]>

    public init(contentsOf url: URL, cards: [Card]) throws {
        self.cards = cards
        let texts = try JSONDecoder().decode(Localized<[String]>.self, from: Data(contentsOf: url))
        self.texts = Localized(es: texts.es.map { Data($0.utf8) }, en: texts.en.map { Data($0.utf8) })
    }

    /// The same steps as `normalizeSearch` in `src/lib/study.ts`.
    static func normalize(_ query: String) -> String {
        let decomposed = query.decomposedStringWithCanonicalMapping.unicodeScalars
        let plain = String(String.UnicodeScalarView(decomposed.filter { !(0x300...0x36F).contains($0.value) }))
        return plain.lowercased().trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// The ids of the matching cards, or nil when nothing is filtered.
    public func matches(_ filter: CardFilter, locale: AppLocale) -> Set<String>? {
        guard filter.isActive else { return nil }
        // Bytes, because comparing whole characters is many times slower.
        let query = Data(Self.normalize(filter.query).utf8)
        return Set(zip(cards, texts[locale]).lazy.filter { card, text in
            (filter.topic == nil || card.topic == filter.topic)
                && (filter.kind == nil || card.kind == filter.kind)
                && (query.isEmpty || text.range(of: query) != nil)
        }.map(\.0.id))
    }
}
