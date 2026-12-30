import HaolyCore

// What the interface shows, as it travels to it.

struct StateShown: Encodable {
    struct Session: Encodable {
        let view: String
        /// A new number means a new card, even when the same unit comes back later.
        let presentation: Int
        let index, total: Int
        /// The card on screen, or nil after the last one.
        let card, direction: String?
        let isRevealed, isReview, isFavorite, isMastered: Bool
        let offersMissed, offersSkip: Bool
        /// Whether the main answer now moves the card to Mastered by itself.
        let isAboutToMaster: Bool
        /// Which of the words for the main answer fits this card.
        let primary: String
        let kept, moved, skipped, reviewed: Int
    }

    struct Account: Encodable {
        let isAvailable: Bool
        let googleClientId: String?
        let email: String?
        let isVerified, hasPassword, hasGoogle, mustSignInAgain, hasGuestStudy: Bool
        let sync: String?
    }

    let content: String
    let session: Session
    let counts: [String: Int]
    let query: String
    let topic, kind: String?
    let openPacks: [String]
    let suggestedPack: String?
    let mastered, learning: Int
    let canUndo, canRedo, savingFailed: Bool
    let account: Account

    init(_ bridge: Bridge) {
        let (learner, account) = (bridge.learner, bridge.account)
        let (state, model, current) = (learner.state, bridge.session, bridge.session.session)
        content = bridge.contentPath
        session = Session(
            view: current.view.rawValue, presentation: model.presentation, index: current.index,
            total: current.queue.count, card: current.current?.card.id, direction: current.current?.direction.rawValue,
            isRevealed: current.isRevealed, isReview: current.isReview,
            isFavorite: current.current.map { state.isFavorite($0.card) } ?? false,
            isMastered: current.isMastered(in: state), offersMissed: current.offersMissed,
            offersSkip: current.offersSkip, isAboutToMaster: model.isAboutToMaster,
            primary: "\(current.primary)",
            kept: current.tally.primary, moved: current.tally.secondary, skipped: current.tally.skipped,
            reviewed: current.tally.reviewed
        )
        counts = Dictionary(uniqueKeysWithValues: StudyView.allCases.map { ($0.rawValue, model.count($0)) })
        (query, topic, kind) = (model.filter.query, model.filter.topic, model.filter.kind?.rawValue)
        openPacks = state.openPackIds
        suggestedPack = state.suggestedPack(learner.library.packs, units: learner.units)?.id
        (mastered, learning) = (state.totals.mastered, state.totals.learning)
        (canUndo, canRedo, savingFailed) = (bridge.history.canUndo, bridge.history.canRedo, learner.savingFailed)
        self.account = Account(
            isAvailable: account.isAvailable, googleClientId: account.googleClientId, email: account.account?.email,
            isVerified: account.account?.isEmailVerified ?? false, hasPassword: account.account?.hasPassword ?? false,
            hasGoogle: account.account?.hasGoogle ?? false, mustSignInAgain: account.mustSignInAgain,
            hasGuestStudy: account.hasGuestStudy,
            sync: account.engine.map { $0.status == .failed ? "error" : "\($0.status)" }
        )
    }
}

struct DrillShown: Encodable {
    struct Syllable: Encodable {
        /// Without a tone until the learner picks one.
        let text: String
        let isPicked: Bool
        /// Nil until the round is answered.
        var isRight: Bool?
        let correct: String
    }

    let kind: String
    let index, total, score: Int
    let isAnswered, wasRight, isLast: Bool
    var card, hanzi, pinyin: String?
    var syllables: [Syllable]?
    /// The word as said aloud, when that differs from how it is written.
    var spoken: String?
    var options: [String]?
    var answer, choice: Int?
    /// The cards of the rounds that went wrong, with what the voice read.
    let missed: [[String]]

    init(_ session: DrillSession, _ locale: AppLocale) {
        kind = session.kind.rawValue
        (index, total) = (session.index, session.rounds.count)
        score = session.results.count { $0 }
        (isAnswered, wasRight, isLast) = (session.isAnswered, session.wasRight, session.isLast)
        missed = session.missed.map { [$0.hanzi, $0.pinyin, $0.card.meaning[locale].text] }
        guard let round = session.current else { return }
        (card, hanzi, pinyin) = (round.item.card.id, round.item.hanzi, round.item.pinyin)
        switch round.question {
        case .tones(let all):
            let results = session.isAnswered ? session.toneResults(all) : []
            syllables = all.enumerated().map { index, syllable in
                let pick = index < session.picks.count ? session.picks[index] : nil
                return Syllable(
                    text: pick.map(syllable.written) ?? syllable.base, isPicked: pick != nil,
                    isRight: results.isEmpty ? nil : results[index], correct: syllable.written(syllable.tone)
                )
            }
            if all.contains(where: { $0.tone != $0.spoken }) { spoken = all.writtenAsSpoken }
        case .choice(let all, let right): (options, answer, choice) = (all, right, session.choice)
        }
    }
}

struct StatsShown: Encodable {
    struct Point: Encodable { let day: String; let mastered, learning: Int }
    struct Week: Encodable { let end: String; let answered: Int; let remembered: Int? }
    struct Pack: Encodable { let id: String; let mastered, total: Int }

    let range: String
    let mastered, learning, gained: Int
    let estimatedBefore: String?
    let curve: [Point]
    let weeks: [Week]
    let packs: [Pack]
    let curveTicks, answeredTicks: [Int]

    /// Without a range it takes the shortest one that reaches back to the first cards.
    init(_ learner: LearnerModel, _ range: Range?) {
        let (state, now) = (learner.state, LearnerModel.now)
        let days = range?.days ?? state.firstStatsRange(now: now)
        let stats = state.stats(days, now: now)
        self.range = Range(days).rawValue
        (mastered, learning, gained) = (state.totals.mastered, state.totals.learning, stats.gained)
        estimatedBefore = stats.estimatedBefore
        curve = stats.curve.map { Point(day: $0.day, mastered: $0.mastered, learning: $0.learning) }
        weeks = stats.weeks.map { Week(end: $0.end, answered: $0.answered, remembered: $0.remembered) }
        packs = state.packStats(learner.units, packs: learner.library.packs)
            .map { Pack(id: $0.packId, mastered: $0.mastered, total: $0.total) }
        curveTicks = Stats.axisTicks(stats.curve.map { $0.mastered + $0.learning }.max() ?? 0)
        answeredTicks = Stats.axisTicks(stats.weeks.map(\.answered).max() ?? 0)
    }

    /// Named by their place in `strings.stats.ranges`.
    enum Range: String, CaseIterable {
        case fourWeeks = "0", threeMonths = "1", sixMonths = "2"

        init(_ range: Stats.Range) { self = Self.allCases[Stats.Range.allCases.firstIndex(of: range)!] }
        var days: Stats.Range { Stats.Range.allCases[Self.allCases.firstIndex(of: self)!] }
    }
}

struct ChatShown: Encodable {
    struct Turn: Encodable {
        /// Nil when the learner only asked to start.
        var user: String?
        var explanation: String?
        var line: ChatReply.Line?
        /// One reading per character of `line`, or nil when the two do not line up.
        var readings: [String]?
        var level: String?
        /// Why the learner's sentence sounds as natural as it does.
        var assessment: String?
    }

    /// A new one means another learner or language.
    let conversation: String
    let isAvailable, isGuest, isBusy, isOutOfMessages: Bool
    let topic: String
    let topics: [String]
    let turns: [Turn]
    let pending, failure: String?
    let needsVerification, needsSignIn: Bool
    let remaining: Int?
    let practiced: [String]

    init(_ chat: ChatModel, _ learner: LearnerModel) {
        let copy = learner.strings.chat
        conversation = chat.conversation
        (isAvailable, isGuest, isBusy) = (chat.isAvailable, chat.isGuest, chat.isBusy)
        (isOutOfMessages, remaining) = (chat.isOutOfMessages, chat.remaining)
        (topic, topics) = (chat.topic, chat.topics.map(\.id))
        turns = chat.session.turns.map { turn in
            var shown = Turn(user: chat.isShown(turn) ? turn.user : nil)
            switch turn.reply {
            case .explanation(let text): shown.explanation = text
            case .conversation(let line):
                shown.line = line
                shown.readings = chat.pinyin.text(line.chinese, line.pinyin).readings
                shown.level = line.naturalness?.level.rawValue
                shown.assessment = line.naturalness.map(copy.explanation)
            }
            return shown
        }
        (pending, failure) = (chat.pending, chat.failure.map(copy.message))
        needsVerification = chat.failure == .emailUnverified
        needsSignIn = chat.failure == .signedOut || chat.isOutOfMessages
        practiced = chat.practicedCards.map(\.id)
    }
}
