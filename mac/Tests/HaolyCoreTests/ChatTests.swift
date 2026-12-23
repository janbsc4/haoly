import Foundation
import Testing

@testable import HaolyCore

#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

private struct WebChat: Decodable {
    struct Case: Decodable {
        let session: ChatSession
        let message: String
        let responses: [ChatResponse]
    }
    let chat: Case
}

/// A stand-in for the server that notes what it was sent.
private final class FakeServer: @unchecked Sendable {
    private(set) var requests: [URLRequest] = []
    var answers: [Answer]

    init(_ answers: (Int, String)...) { self.answers = answers.map { Answer(status: $0, body: Data($1.utf8)) } }

    var transport: Transport {
        Transport { [self] request in
            requests.append(request)
            return answers.removeFirst()
        }
    }
}

struct ChatTests {
    private let url = URL(string: "https://lei.example/conversation")!

    /// The web app's example, with the request it sends as sorted JSON.
    private func webChat() throws -> (WebChat.Case, request: String) {
        let data = try Data(contentsOf: generated.appending(path: "study-rules.json"))
        let object = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        let chat = object?["chat"] as? [String: Any]
        return (try JSONDecoder().decode(WebChat.self, from: data).chat, try sortedJSON(#require(chat?["request"])))
    }

    private func sortedJSON(_ object: Any) throws -> String {
        String(decoding: try JSONSerialization.data(withJSONObject: object, options: .sortedKeys), as: UTF8.self)
    }

    private func request(_ message: String = "你好") throws -> ChatRequest {
        try ChatSession().request(message, locale: .en, state: LearnerState(firstPackId: "CP001"), cards: loadLibrary().cards)
    }

    @Test func itSendsWhatTheWebAppSends() throws {
        let (chat, expected) = try webChat()
        let library = try loadLibrary()
        var state = LearnerState(firstPackId: "CP001")
        state.record(try #require(StudyRules.createStudyUnits(library.cards).first), status: .learning, outcome: .recalled, now: 1)
        let request = chat.session.request(chat.message, locale: .en, state: state, cards: library.cards)
        #expect(try sortedJSON(JSONSerialization.jsonObject(with: JSONEncoder().encode(request))) == expected)
    }

    @Test func itReadsBothKindsOfReplyAndKeepsThem() throws {
        let (chat, _) = try webChat()
        #expect(chat.responses[0].reply.line?.naturalness?.level == .mostlyNatural)
        #expect(chat.responses[1].reply == .explanation("It asks for your name."))
        let saved = try JSONDecoder().decode(ChatSession.self, from: JSONEncoder().encode(chat.session))
        #expect(saved == chat.session)
        #expect(saved.practicedCardIds == ["FC001"])
    }

    @Test func guestsAreCountedByDeviceAndToldWhenTheyRunOut() async throws {
        let server = FakeServer((429, #"{"error":{"code":"guest-exhausted"}}"#))
        let id = UUID()
        await #expect(throws: ChatError(failure: .guestExhausted, remaining: 0)) {
            try await ChatClient(url: url, transport: server.transport).send(request(), as: .guest(id))
        }
        #expect(server.requests[0].value(forHTTPHeaderField: "X-Lei-Guest-Id") == id.uuidString.lowercased())
        #expect(server.requests[0].value(forHTTPHeaderField: "Authorization") == nil)
    }

    @Test func verifyingTheEmailMeanwhileIsNoticed() async throws {
        final class Secret: SecretStore, @unchecked Sendable {
            func read() -> String? { "refresh" }
            func write(_ secret: String?) {}
        }
        let token = #"{"id_token":"t","refresh_token":"refresh","expires_in":"3600"}"#
        let firebase = FakeServer((200, token), (200, #"{"users":[{"localId":"u","emailVerified":true}]}"#), (200, token))
        let account = AccountClient(
            backend: Backend(apiKey: "k", projectId: "p"), transport: firebase.transport, secrets: Secret()
        )
        let reply = #"{"model":"m","reply":{"kind":"explanation","explanation":"Hi"},"targetCardIds":[],"remaining":4}"#
        let server = FakeServer((403, #"{"error":{"code":"email-unverified"}}"#), (200, reply))
        let response = try await ChatClient(url: url, transport: server.transport).send(request(), as: .account(account))
        #expect(response.remaining == 4)
        #expect(server.requests.count == 2 && firebase.answers.isEmpty)
    }

    @Test(arguments: [
        (401, "unauthenticated", ChatFailure.signedOut), (429, "resource-exhausted", .quota),
        (504, "deadline-exceeded", .timeout), (503, "unavailable", .unavailable), (200, "not a reply", .unavailable),
    ]) func otherFailuresAreNamed(status: Int, code: String, failure: ChatFailure) async throws {
        let server = FakeServer((status, #"{"error":{"code":"\#(code)"},"remaining":2}"#))
        await #expect(throws: ChatError(failure: failure, remaining: 2)) {
            try await ChatClient(url: url, transport: server.transport).send(request(), as: .guest(UUID()))
        }
    }
}
