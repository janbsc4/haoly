import Foundation

@testable import HaolyCore

#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Firebase as an app sees it: every address signs in with any password, "alice@…" as alice,
/// and nobody has studied anything yet.
actor FakeFirebase {
    static let backend = Backend(apiKey: "key", projectId: "project", googleClientId: "client.apps")

    /// Whether it answers for study data. Signing in works either way.
    private(set) var hasStudyData = true
    /// The bodies of everything sent to an address, by the end of its path.
    private(set) var received: [String: [String]] = [:]

    func setStudyData(_ isThere: Bool) { hasStudyData = isThere }

    nonisolated var transport: Transport { Transport { try await self.answer($0) } }

    private func answer(_ request: URLRequest) throws -> Answer {
        let action = request.url!.path.split(whereSeparator: { "/:".contains($0) }).last.map(String.init) ?? ""
        let body = request.httpBody.map { String(decoding: $0, as: UTF8.self) } ?? ""
        received[action, default: []].append(body)
        switch action {
        case "signInWithPassword", "signUp", "signInWithIdp":
            // Google's proof is the name itself here.
            let person = body.firstMatch(of: /"email":"(\w+)@/)?.output.1 ?? body.firstMatch(of: /id_token=(\w+)/)!.output.1
            return success(#"{"idToken":"\#(person)","refreshToken":"\#(person)","expiresIn":"3600"}"#)
        case "lookup":
            let person = body.firstMatch(of: /"idToken":"(\w+)"/)!.output.1
            return success(#"{"users":[{"localId":"\#(person)","email":"\#(person)@example.com","emailVerified":true}]}"#)
        case "token" where request.url!.host() == "oauth2.googleapis.com": return success(#"{"id_token":"alice"}"#)
        case "sendOobCode": return success("{}")
        default:
            guard hasStudyData else { throw URLError(.notConnectedToInternet) }
            return switch action {
            case "cardPacks": Answer(status: 404, body: Data())
            case "runQuery": success("[{}]")
            default: success("{}")
            }
        }
    }

    private func success(_ body: String) -> Answer { Answer(status: 200, body: Data(body.utf8)) }
}

final class MemorySecret: SecretStore, @unchecked Sendable {
    private var secret: String?
    func read() -> String? { secret }
    func write(_ secret: String?) { self.secret = secret }
}
