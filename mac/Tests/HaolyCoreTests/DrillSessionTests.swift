import Testing

@testable import HaolyCore

@Suite struct DrillSessionTests {
    private func session(_ kind: DrillKind) throws -> DrillSession {
        let rounds = try loadDrills(loadLibrary()).drill(
            kind, openPackIds: ["CP002"], seenCardIds: [], locale: .en, random: { 0.3 }
        )
        return DrillSession(kind: kind, rounds: rounds)
    }

    @Test func tonesCountAsWrittenOrAsSaidAloud() throws {
        for tones in [\Syllable.tone, \.spoken] {
            var session = try session(.tones)
            while case .tones(let syllables)? = session.current?.question {
                for syllable in syllables { session.pick(syllable[keyPath: tones]) }
                #expect(session.wasRight)
                session.next()
            }
            #expect(session.index == 10 && session.missed.isEmpty)
        }
    }

    @Test func aRoundIsAnsweredOnce() throws {
        var session = try session(.meaning)
        guard case .choice(let options, let answer)? = session.current?.question else {
            Issue.record("A meaning round has no options")
            return
        }
        session.next()
        #expect(session.index == 0)
        session.choose((answer + 1) % options.count)
        session.choose(answer)
        #expect(session.results == [false])
        session.next()
        #expect(session.index == 1 && session.choice == nil && session.missed.count == 1)
    }

    @Test func aPickedToneCanBeTakenBack() throws {
        var session = try session(.tones)
        session.undoPick()
        while case .tones(let syllables)? = session.current?.question, syllables.count == 1 {
            session.pick(.first)
            session.next()
        }
        session.pick(.first)
        session.undoPick()
        #expect(session.picks.isEmpty && !session.isAnswered)
    }
}
