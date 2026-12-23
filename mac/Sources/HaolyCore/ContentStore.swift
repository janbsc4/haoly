import Foundation

#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The cards, copy and pictures the app shows: those it came with, or newer ones from
/// the website. New cards then do not need a new version of the app.
public struct ContentStore: Sendable {
    struct Version: Codable, Equatable {
        let committedAt: Int
        let sha256: String
    }

    private static let site = URL(string: "https://haoly.app/mac-app/")!

    private let bundled: URL
    private let updates: URL
    private let transport: Transport
    private let sha256: @Sendable (Data) -> String

    public init(
        bundled: URL, updates: URL, transport: Transport = .live, sha256: @escaping @Sendable (Data) -> String
    ) {
        self.bundled = bundled
        self.updates = updates
        self.transport = transport
        self.sha256 = sha256
    }

    /// The folder to read from until the app quits. Never fails: the app's own content is always there.
    public var newest: URL {
        let own = Self.version(bundled)
        let folders = (try? FileManager.default.contentsOfDirectory(at: updates, includingPropertiesForKeys: nil)) ?? []
        let newer = folders.compactMap { folder in Self.version(folder).map { (folder, $0) } }
            .filter { $1.committedAt > own?.committedAt ?? 0 }
        return newer.max { $0.1.committedAt < $1.1.committedAt }?.0 ?? bundled
    }

    /// Downloads newer content than what `current` holds, for the next launch. Content
    /// this version of the app cannot read, or with fewer cards, is left alone.
    @discardableResult
    public func update(from current: URL) async throws -> Bool {
        guard let published = try? JSONDecoder().decode(Version.self, from: await download("version.json")),
              let own = Self.version(current), published.sha256 != own.sha256, published.committedAt > own.committedAt
        else { return false }
        let content = try await download("content.json")
        // For a few minutes after a deploy, the two files can be from different versions.
        guard sha256(content) == published.sha256 else { return false }

        let files = FileManager.default
        let unfinished = updates.appending(path: ".unfinished-\(UUID().uuidString)")
        defer { try? files.removeItem(at: unfinished) }
        for (path, text) in try JSONDecoder().decode([String: String].self, from: content) {
            guard !path.split(separator: "/").contains(".."), !path.hasPrefix("/") else { return false }
            let file = unfinished.appending(path: path)
            try files.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data(text.utf8).write(to: file)
        }
        guard Self.isUsable(unfinished, insteadOf: current) else { return false }
        try JSONEncoder().encode(published).write(to: unfinished.appending(path: "version.json"))

        let folder = updates.appending(path: published.sha256)
        try? files.removeItem(at: folder)
        try files.moveItem(at: unfinished, to: folder)
        // The one in use stays until the next update.
        for old in (try? files.contentsOfDirectory(at: updates, includingPropertiesForKeys: nil)) ?? []
        where ![folder.lastPathComponent, current.lastPathComponent, unfinished.lastPathComponent].contains(old.lastPathComponent) {
            try? files.removeItem(at: old)
        }
        return true
    }

    private func download(_ name: String) async throws -> Data {
        // GitHub Pages lets caches keep files for ten minutes.
        var request = URLRequest(url: Self.site.appending(path: name))
        request.cachePolicy = .reloadIgnoringLocalCacheData
        let answer = try await transport.send(request)
        guard answer.isSuccess else { throw URLError(.badServerResponse) }
        return answer.body
    }

    private static func version(_ folder: URL) -> Version? {
        try? JSONDecoder().decode(Version.self, from: Data(contentsOf: folder.appending(path: "version.json")))
    }

    private static func isUsable(_ folder: URL, insteadOf current: URL) -> Bool {
        guard let library = try? Library(contentsOf: folder.appending(path: "library.json")),
              let old = try? Library(contentsOf: current.appending(path: "library.json")),
              (try? CardSearch(contentsOf: folder.appending(path: "search.json"), cards: library.cards)) != nil,
              (try? DrillMaker(contentsOf: folder.appending(path: "listening.json"), cards: library.cards)) != nil
        else { return false }
        // Saved progress refers to cards and packs by their IDs.
        return Set(library.cards.map(\.id)).isSuperset(of: old.cards.map(\.id))
            && Set(library.packs.map(\.id)).isSuperset(of: old.packs.map(\.id))
    }
}
