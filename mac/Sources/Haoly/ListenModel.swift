import Foundation
import HaolyCore
import Observation

/// A listening drill in progress. Lives only while its screen is open.
@Observable
final class ListenModel {
    let app: StudyModel
    private(set) var session: DrillSession
    @ObservationIgnored private let drills: DrillMaker
    @ObservationIgnored private var playing = 0

    init(app: StudyModel) {
        self.app = app
        let drills = Content.load("listening.json") { try DrillMaker(contentsOf: $0, cards: app.library.cards) }
        self.drills = drills
        session = Self.newSession(.tones, app, drills)
        play()
    }

    func start(_ kind: DrillKind) {
        session = Self.newSession(kind, app, drills)
        play()
    }

    func play(slowly: Bool = false) {
        if let item = session.current?.item { playing = app.learner.speak(item.hanzi, slowly: slowly) }
    }

    func stop() { app.learner.stopSpeaking(playing) }

    func pick(_ tone: Tone) { answer { $0.pick(tone) } }
    func choose(_ option: Int) { answer { $0.choose(option) } }
    func undoPick() { session.undoPick() }

    func next() {
        guard session.isAnswered else { return }
        session.next()
        play()
    }

    /// After a miss the word plays again, so the learner hears it knowing the answer.
    private func answer(_ change: (inout DrillSession) -> Void) {
        let wasAnswered = session.isAnswered
        change(&session)
        if !wasAnswered, session.isAnswered, !session.wasRight { play() }
    }

    private static func newSession(_ kind: DrillKind, _ app: StudyModel, _ drills: DrillMaker) -> DrillSession {
        DrillSession(kind: kind, rounds: drills.drill(
            kind, openPackIds: Set(app.state.openPackIds), seenCardIds: Set(app.state.progress.values.map(\.cardId)),
            locale: app.locale, random: { .random(in: 0..<1) }
        ))
    }
}
