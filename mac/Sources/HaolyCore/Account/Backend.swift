import Foundation

#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Where the app's servers are. None of it is secret: the website carries the same values.
public struct Backend: Decodable, Sendable {
    public let apiKey: String
    public let projectId: String
    /// Léi's address, or nil when this build has none.
    public let chatURL: URL?
    public let remindersURL: URL?
    /// The OAuth client for signing in with Google, or nil until one exists.
    public let googleClientId: String?
    /// The Firebase emulators' addresses, in tests.
    let authURL: URL?
    let firestoreURL: URL?

    init(
        apiKey: String, projectId: String, chatURL: URL? = nil, remindersURL: URL? = nil,
        googleClientId: String? = nil, authURL: URL? = nil, firestoreURL: URL? = nil
    ) {
        self.apiKey = apiKey
        self.projectId = projectId
        self.chatURL = chatURL
        self.remindersURL = remindersURL
        self.googleClientId = googleClientId
        self.authURL = authURL
        self.firestoreURL = firestoreURL
    }

    func auth(_ path: String) -> URL {
        let host = authURL?.appending(path: "identitytoolkit.googleapis.com") ?? URL(string: "https://identitytoolkit.googleapis.com")!
        return host.appending(path: "v1/\(path)").appending(queryItems: [URLQueryItem(name: "key", value: apiKey)])
    }

    var token: URL {
        let host = authURL?.appending(path: "securetoken.googleapis.com") ?? URL(string: "https://securetoken.googleapis.com")!
        return host.appending(path: "v1/token").appending(queryItems: [URLQueryItem(name: "key", value: apiKey)])
    }

    var firestore: URL {
        (firestoreURL ?? URL(string: "https://firestore.googleapis.com")!)
            .appending(path: "v1/projects/\(projectId)/databases/(default)/documents")
    }
}

/// One answer from a server.
public struct Answer: Sendable {
    public let status: Int
    public let body: Data
    public var isSuccess: Bool { (200..<300).contains(status) }

    public init(status: Int, body: Data) {
        self.status = status
        self.body = body
    }
}

/// Sends requests. A value, so that tests can answer in the server's place.
public struct Transport: Sendable {
    public let send: @Sendable (URLRequest) async throws -> Answer

    public init(send: @escaping @Sendable (URLRequest) async throws -> Answer) {
        self.send = send
    }

    /// Keeps nothing on disk: neither answers nor cookies.
    public static let live = Transport { request in
        let (data, response) = try await session.data(for: request)
        return Answer(status: (response as? HTTPURLResponse)?.statusCode ?? 0, body: data)
    }

    private static let session = URLSession(configuration: .ephemeral)
}

extension URLRequest {
    static func json(_ url: URL, token: String? = nil, body: some Encodable) throws -> URLRequest {
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        request.httpBody = try JSONEncoder().encode(body)
        return request
    }

    static func plain(_ url: URL, method: String = "GET", token: String) -> URLRequest {
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        return request
    }
}
