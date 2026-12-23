import Foundation
import Testing

@testable import HaolyCore

struct ContentStoreTests {
    private let own = generated.appending(path: "Resources")
    private let updates = FileManager.default.temporaryDirectory.appending(path: "content-\(UUID().uuidString)")

    /// A website that publishes the app's own content, changed a little.
    private func store(
        version: String = "next", committedAt: Int = .max, change: @escaping @Sendable (inout [String: String]) -> Void = { _ in }
    ) throws -> ContentStore {
        var files: [String: String] = [:]
        for name in ["library.json", "search.json", "listening.json"] {
            files[name] = try String(contentsOf: own.appending(path: name), encoding: .utf8)
        }
        files["Pictures/FC001.svg"] = "<svg/>"
        change(&files)
        let content = try JSONEncoder().encode(files)
        let published = try JSONEncoder().encode(ContentStore.Version(committedAt: committedAt, sha256: version))
        let transport = Transport { request in
            Answer(status: 200, body: request.url?.lastPathComponent == "version.json" ? published : content)
        }
        return ContentStore(bundled: own, updates: updates, transport: transport, sha256: { _ in "next" })
    }

    @Test func newerContentIsUsedFromTheNextLaunch() async throws {
        let store = try store()
        #expect(store.newest == own)
        #expect(try await store.update(from: own))
        #expect(store.newest.lastPathComponent == "next")
        #expect(try String(contentsOf: store.newest.appending(path: "Pictures/FC001.svg"), encoding: .utf8) == "<svg/>")
        #expect(try await !store.update(from: store.newest))
    }

    @Test func contentThatCannotReplaceTheOldIsLeftAlone() async throws {
        #expect(try await !store(committedAt: 1).update(from: own))
        #expect(try await !store(version: "another deploy").update(from: own))
        #expect(try await !store { $0["library.json"] = "{}" }.update(from: own))
        #expect(try await !store { $0["../outside"] = "" }.update(from: own))
        #expect(try store().newest == own)
    }
}
