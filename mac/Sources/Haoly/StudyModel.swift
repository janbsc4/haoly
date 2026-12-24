import Foundation
import HaolyCore
import Observation

/// What a window shows.
enum Screen: Hashable {
    case study(StudyView)
    case packs
    case listen
    case chat

    static let all: [Screen] = StudyView.allCases.map(Screen.study) + [.packs, .listen, .chat]

    /// Its name in the saved state of a window.
    var id: String {
        switch self {
        case .study(let view): view.rawValue
        case .packs: "packs"
        case .listen: "listen"
        case .chat: "chat"
        }
    }

    init?(id: String) {
        guard let screen = Self.all.first(where: { $0.id == id }) else { return nil }
        self = screen
    }
}

/// One window: the screen it shows, its study session and its search. Every window
/// has its own; the learner is the same in all of them.
@Observable
final class StudyModel {
    let learner: Learner
    /// Takes back the last answers of this window.
    @ObservationIgnored let undoManager = UndoManager()
    @ObservationIgnored private var counting: Task<Void, Never>?

    private(set) var session: StudySession
    /// Counts the cards shown, so the card view can tell a new card from a changed one.
    private(set) var presentation = 0
    /// How many cards each view offers under the current filter.
    private(set) var counts: [StudyView: Int] = [:]

    private(set) var screen: Screen
    /// What the window showed before the last change of screen.
    @ObservationIgnored private var previous: (screen: Screen, session: StudySession)?
    /// The pack whose opening sheet is showing.
    var packToOpen: Pack?
    private(set) var filter = CardFilter()
    /// The cards that pass `filter`, or nil when it is empty.
    @ObservationIgnored private var matching: Set<String>?

    /// Without a screen it comes back to the last study view, unless that has nothing to show.
    init(learner: Learner, screen: Screen? = nil) {
        self.learner = learner
        let view: StudyView = if case .study(let view)? = screen {
            view
        } else if learner.state.count(learner.units, view: learner.lastView, matching: nil) > 0 {
            learner.lastView
        } else {
            .study
        }
        self.screen = screen ?? .study(view)
        session = StudySession(
            view: view, units: learner.units, state: learner.state, now: Learner.now, random: Self.random
        )
        undoManager.levelsOfUndo = 50
        updateCounts()
        learner.follow(self)
    }

    // The learner's, which most of a window reads.
    var library: Library { learner.library }
    var state: LearnerState { learner.state }
    var locale: AppLocale { learner.locale }
    var strings: Strings { learner.strings }
    var isMuted: Bool { learner.isMuted }

    // MARK: Moving around

    func show(_ screen: Screen) {
        guard screen != self.screen else { return }
        previous = (self.screen, session)
        self.screen = screen
        // Coming back from another screen continues the session where it was.
        guard case .study(let view) = screen, view != session.view else { return }
        learner.lastView = view
        startSession(view)
    }

    /// Goes back to where the window was before the last `show`, session included.
    func showPrevious() {
        guard let previous else { return }
        self.previous = nil
        screen = previous.screen
        guard previous.session.view != session.view else { return }
        learner.lastView = previous.session.view
        session = previous.session
        presentation += 1
    }

    func apply(_ filter: CardFilter) {
        guard filter != self.filter else { return }
        self.filter = filter
        matching = learner.matches(filter)
        updateCounts()
        startSession(session.view)
    }

    /// Finds a card that Léi used, in the view that has it.
    func review(_ card: Card) {
        let isLearning = learner.units.contains {
            $0.card.id == card.id && state.progress[$0.key]?.status == .learning
        }
        show(.study(isLearning ? .study : .mastered))
        apply(CardFilter(query: card.word.hanzi.text))
    }

    // MARK: The current card

    var content: CardContent? { content(of: session, presentation: presentation) }

    /// The card that follows this one, unless the answer changes the queue.
    var upcomingContent: CardContent? {
        content(of: session.afterCurrentCard(state), presentation: presentation + 1)
    }

    private func content(of session: StudySession, presentation: Int) -> CardContent? {
        guard let unit = session.current, let pack = library.packs.first(where: { $0.id == unit.card.packId }) else {
            return nil
        }
        return CardContent(
            presentation: presentation, unit: unit, packTitle: pack.title[locale], isReview: session.isReview,
            locale: locale, strings: strings, showsPromptPinyin: learner.showsPromptPinyin, isMuted: isMuted
        )
    }

    /// The card's Chinese, unless saying it would give the answer away.
    var chineseOnShow: String? {
        guard let unit = session.current, session.isRevealed || unit.direction == .hanziToMeaning else { return nil }
        let chinese = unit.card.word.hanzi.text
        return chinese.isEmpty ? nil : chinese
    }

    var isFavorite: Bool { session.current.map { state.isFavorite($0.card) } ?? false }

    // MARK: Studying

    func reveal() {
        guard !session.isRevealed, let unit = session.current else { return }
        session.reveal()
        if unit.card.kind != .concept { speakCurrentCard() }
    }

    func choose(_ choice: StudySession.Choice) {
        guard session.isRevealed, choice != .missed || session.offersMissed else { return }
        answer(title(of: choice)) { session.choose(choice, state: &$0, now: Learner.now) }
    }

    /// Whether the current card can be dropped on a view in the sidebar.
    func canMoveCard(to view: StudyView) -> Bool { session.canMoveCard(to: view, state) }

    func moveCard(to view: StudyView) {
        guard canMoveCard(to: view) else { return }
        if view == .favorites { return toggleFavorite() }
        answer(title(of: .secondary)) { session.moveCard(state: &$0, now: Learner.now) }
    }

    private func answer(_ name: String, _ change: (inout LearnerState) -> Void) {
        guard let unit = session.current else { return }
        let before = Moment(session: session, answer: state.savedAnswer(unit.key))
        learner.change(change)
        presentation += 1
        registerUndo(name, before)
    }

    func skip() {
        guard session.offersSkip, session.current != nil else { return }
        let before = Moment(session: session)
        session.skip(state)
        presentation += 1
        registerUndo(strings.skip, before)
    }

    /// What the button for an answer says on the current card.
    func title(of choice: StudySession.Choice) -> String {
        let titles = strings.decisions
        return switch choice {
        case .missed: titles.missed
        case .secondary: session.isMastered(in: state) ? titles.moveToStudy : titles.moveToMastered
        case .primary:
            switch session.primary {
            case .recalled: titles.recalled
            case .stillKnown: titles.stillKnown
            case .continue: titles.continue
            }
        }
    }

    func restartSession() { startSession(session.view) }

    private func startSession(_ view: StudyView) {
        session = StudySession(
            view: view, units: learner.units, state: state, matching: matching, now: Learner.now, random: Self.random
        )
        presentation += 1
        undoManager.removeAllActions(withTarget: self)
    }

    func speakCurrentCard() {
        if let card = session.current?.card { learner.speak(card.word.hanzi.text) }
    }

    func toggleFavorite() {
        guard let card = session.current?.card else { return }
        let before = Moment(session: session, favorite: card)
        let name = isFavorite ? strings.favoriteRemove : strings.favoriteAdd
        learner.change { $0.toggleFavorite(card, now: Learner.now) }
        if session.leaveCardOutsideView(state) { presentation += 1 }
        registerUndo(name, before)
    }

    // MARK: Undo

    /// The session before an action, with what the action changed in the learner's state.
    private struct Moment: Sendable {
        let session: StudySession
        var answer: LearnerState.SavedAnswer?
        var favorite: Card?
    }

    private func registerUndo(_ name: String, _ before: Moment) {
        undoManager.registerUndo(withTarget: self) { model in
            MainActor.assumeIsolated { model.goBack(to: before, name) }
        }
        undoManager.setActionName(name)
    }

    /// Registers where it came from in turn, which makes a redo of an undo.
    private func goBack(to moment: Moment, _ name: String) {
        let now = Moment(
            session: session, answer: moment.answer.map { state.savedAnswer($0.unitKey) }, favorite: moment.favorite
        )
        session = moment.session
        if let answer = moment.answer { learner.change { $0.restore(answer) } }
        if let card = moment.favorite { learner.change { $0.toggleFavorite(card, now: Learner.now) } }
        presentation += 1
        registerUndo(name, now)
    }

    // MARK: Packs

    var suggestedPack: Pack? { state.suggestedPack(library.packs, units: learner.units) }

    // MARK: Changes from elsewhere

    /// Follows a change made here, in another window or on another device, without
    /// interrupting the session.
    func learnerChanged(opened: Set<String>, startedOver: Bool) {
        if startedOver {
            updateCounts()
            return restartSession()
        }
        updateCountsSoon()
        if session.queue.isEmpty {
            if state.count(learner.units, view: session.view, matching: matching) > 0 { restartSession() }
        } else if !opened.isEmpty, session.view == .study {
            let wasCompleted = session.current == nil
            session.add(learner.units.filter {
                opened.contains($0.card.packId) && state.progress[$0.key]?.status != .known
                    && matching?.contains($0.card.id) ?? true
            }, random: Self.random)
            // An earlier session would not have the new cards.
            undoManager.removeAllActions(withTarget: self)
            if wasCompleted { presentation += 1 }
        }
    }

    func languageChanged() {
        matching = learner.matches(filter)
        updateCounts()
    }

    /// Counting takes longer than showing the next card, so the card goes first.
    private func updateCountsSoon() {
        guard counting == nil else { return }
        counting = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(150))
            self?.counting = nil
            self?.updateCounts()
        }
    }

    private func updateCounts() {
        for view in StudyView.allCases {
            let count = state.count(learner.units, view: view, matching: matching)
            if counts[view] != count { counts[view] = count }
        }
    }

    nonisolated private static func random() -> Double { .random(in: 0..<1) }
}
