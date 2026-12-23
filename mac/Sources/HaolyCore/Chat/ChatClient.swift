import Foundation

#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

public enum ChatFailure: Equatable, Sendable {
    case guestExhausted, emailUnverified, quota, timeout, offline, signedOut, unavailable
}

public struct ChatError: Error, Equatable {
    public let failure: ChatFailure
    /// How many messages the learner has left, when the server said so.
    public let remaining: Int?
}

public struct ChatResponse: Decodable, Sendable {
    public let reply: ChatReply
    public let remaining: Int
}

/// Sends the learner's messages to Léi's server.
public struct ChatClient: Sendable {
    /// Guests get three messages; the server counts them by this device's random id.
    public static let guestLimit = 3

    public enum Learner: Sendable {
        case guest(UUID)
        case account(AccountClient)
    }

    private let url: URL
    private let transport: Transport

    public init(url: URL, transport: Transport = .live) {
        self.url = url
        self.transport = transport
    }

    public func send(_ request: ChatRequest, as learner: Learner) async throws(ChatError) -> ChatResponse {
        do {
            return try await post(request, as: learner)
        } catch let error where error.failure == .emailUnverified {
            // They may have verified it since the token was issued, and the server reads the token.
            guard case .account(let client) = learner, let account = try? await client.account(),
                  account.isEmailVerified, (try? await client.idToken(refresh: true)) != nil else { throw error }
            return try await post(request, as: learner)
        }
    }

    private func post(_ body: ChatRequest, as learner: Learner) async throws(ChatError) -> ChatResponse {
        let answer: Answer
        do {
            var request = switch learner {
            case .guest: try URLRequest.json(url, body: body)
            case .account(let client): try await URLRequest.json(url, token: client.idToken(), body: body)
            }
            if case .guest(let id) = learner {
                request.setValue(id.uuidString.lowercased(), forHTTPHeaderField: "X-Lei-Guest-Id")
            }
            // The server gives up a little sooner.
            request.timeoutInterval = 70
            answer = try await transport.send(request)
        } catch {
            let failure: ChatFailure = switch error {
            case AccountError.signedOut: .signedOut
            case let error as URLError where error.code == .timedOut: .timeout
            default: .offline
            }
            throw ChatError(failure: failure, remaining: nil)
        }
        if answer.isSuccess, let response = try? JSONDecoder().decode(ChatResponse.self, from: answer.body) { return response }
        throw Self.error(answer)
    }

    private static func error(_ answer: Answer) -> ChatError {
        struct Body: Decodable {
            struct Details: Decodable { let code: String }
            let error: Details?
            let remaining: Int?
        }
        let body = try? JSONDecoder().decode(Body.self, from: answer.body)
        let failure: ChatFailure = switch (answer.status, body?.error?.code) {
        case (401, _): .signedOut
        case (403, "email-unverified"): .emailUnverified
        case (429, "guest-exhausted"): .guestExhausted
        case (429, _): .quota
        case (504, _): .timeout
        default: .unavailable
        }
        return ChatError(failure: failure, remaining: failure == .guestExhausted ? 0 : body?.remaining)
    }
}
