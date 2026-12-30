import Foundation
import HaolyCore
import Observation

/// What a window shows.
enum Screen: Hashable {
    case study(StudyView)
    case packs
    case listen
    case chat
    case stats

    static let all: [Screen] = StudyView.allCases.map(Screen.study) + [.packs, .listen, .chat, .stats]

    /// Its name in the saved state of a window.
    var id: String {
        switch self {
        case .study(let view): view.rawValue
        case .packs: "packs"
        case .listen: "listen"
        case .chat: "chat"
        case .stats: "stats"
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
final class StudyModel: LearnerFollower {
    let learner: Learner
    @ObservationIgnored private let studying: SessionModel
    /// Takes back the last answers of this window.
    @ObservationIgnored let undoManager = UndoManager()
    /// Called when the next answer moves the card to Mastered by itself, while it is still on screen.
    @ObservationIgnored var onMastery: (() -> Void)?
    @ObservationIgnored private var counting: Task<Void, Never>?

    /// How many cards each view offers under the current filter.
    private(set) var counts: [StudyView: Int] = [:]

    private(set) var screen: Screen
    /// What the window showed before the last change of screen.
    @ObservationIgnored private var previous: (screen: Screen, session: StudySession)?
    /// The pack whose opening sheet is showing.
    var packToOpen: Pack?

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
        studying = SessionModel(learner: learner.study, view: view)
        undoManager.levelsOfUndo = 50
        updateCounts()
        // The session follows the learner first, so it is up to date by the time this window hears.
        learner.study.follow(self)
        studying.onForgetUndo = { [weak self] in
            if let self { undoManager.removeAllActions(withTarget: self) }
        }
    }

    var session: StudySession { studying.session }
    /// Counts the cards shown, so the card view can tell a new card from a changed one.
    var presentation: Int { studying.presentation }
    var filter: CardFilter { studying.filter }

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
        studying.show(view)
    }

    /// Goes back to where the window was before the last `show`, session included.
    func showPrevious() {
        guard let previous else { return }
        self.previous = nil
        screen = previous.screen
        guard previous.session.view != session.view else { return }
        learner.lastView = previous.session.view
        studying.resume(previous.session)
    }

    func apply(_ filter: CardFilter) {
        studying.apply(filter)
        updateCounts()
    }

    /// Finds a card that Léi used, in the view that has it.
    func review(_ card: Card) {
        show(.study(studying.viewToReview(card)))
        apply(CardFilter(query: card.word.hanzi.text))
    }

    // MARK: The current card

    var content: CardContent? { content(of: session, presentation: presentation) }

    /// The card that follows this one, unless the answer changes the queue.
    var upcomingContent: CardContent? {
        content(of: session.afterCurrentCard(state), presentation: presentation + 1)
    }

    private func content(of session: StudySession, presentation: Int) -> CardContent? {
        guard let unit = session.current else { return nil }
        return CardContent(
            presentation: presentation, unit: unit, isReview: session.isReview, locale: locale, strings: strings,
            showsPromptPinyin: learner.showsPromptPinyin, isMuted: isMuted
        )
    }

    /// The card's number and its pack.
    var cardReference: String? {
        guard let card = session.current?.card, let pack = library.packs.first(where: { $0.id == card.packId })
        else { return nil }
        return "\(card.id) · \(pack.title[locale])"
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
        studying.reveal()
        if unit.card.kind != .concept { speakCurrentCard() }
    }

    func choose(_ choice: StudySession.Choice) {
        let name = choice == .secondary ? moveTitle : title(of: choice)
        if choice == .primary, studying.isAboutToMaster { onMastery?() }
        registerUndo(name, studying.choose(choice))
    }

    func offers(_ choice: StudySession.Choice) -> Bool { studying.offers(choice) }

    /// Whether the current card can be dropped on a view in the sidebar.
    func canMoveCard(to view: StudyView) -> Bool { session.canMoveCard(to: view, state) }

    func moveCard(to view: StudyView) {
        guard canMoveCard(to: view) else { return }
        if view == .favorites { return toggleFavorite() }
        let name = moveTitle
        registerUndo(name, studying.moveCard())
    }

    /// What moving the current card between Study and Mastered is called once it is done.
    private var moveTitle: String {
        session.isMastered(in: state) ? strings.decisions.moveToStudy : strings.decisions.moveToMastered
    }

    func skip() { registerUndo(strings.skip, studying.skip()) }

    /// What the button or menu item for an answer says on the current card.
    func title(of choice: StudySession.Choice) -> String {
        let titles = strings.decisions
        return switch choice {
        case .missed: titles.missed
        case .secondary: session.isMastered(in: state) ? titles.moveToStudy : titles.alreadyKnown
        case .primary:
            switch session.primary {
            case .recalled: titles.recalled
            case .stillKnown: titles.stillKnown
            case .continue: titles.continue
            }
        }
    }

    func restartSession() { studying.restart() }

    func speakCurrentCard() {
        if let card = session.current?.card { learner.speak(card.word.hanzi.text) }
    }

    func toggleFavorite() {
        let name = isFavorite ? strings.favoriteRemove : strings.favoriteAdd
        registerUndo(name, studying.toggleFavorite())
    }

    // MARK: Undo

    /// `before` is nil when there was nothing to do. Going back registers where it came
    /// from in turn, which makes a redo of an undo.
    private func registerUndo(_ name: String, _ before: SessionModel.Moment?) {
        guard let before else { return }
        undoManager.registerUndo(withTarget: self) { model in
            MainActor.assumeIsolated { model.registerUndo(name, model.studying.goBack(to: before)) }
        }
        undoManager.setActionName(name)
    }

    // MARK: Packs

    var suggestedPack: Pack? { state.suggestedPack(library.packs, units: learner.units) }

    // MARK: Changes from elsewhere

    func learnerChanged(opened: Set<String>, startedOver: Bool) {
        if startedOver { updateCounts() } else { updateCountsSoon() }
    }

    func languageChanged() { updateCounts() }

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
            let count = studying.count(view)
            if counts[view] != count { counts[view] = count }
        }
    }
}
