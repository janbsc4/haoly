import CryptoKit
import Foundation
import HaolyCore

/// Where this run reads its cards, copy and pictures from.
nonisolated enum Content {
    private static let store = ContentStore(
        bundled: Bundle.main.resourceURL ?? Bundle.main.bundleURL,
        updates: URL.applicationSupportDirectory.appending(path: "Haoly/Content"),
        sha256: { SHA256.hash(data: $0).map { String(format: "%02x", $0) }.joined() }
    )
    /// Fixed at launch, so that the library never mixes two versions.
    static let directory = store.newest

    /// Cards and copy. The launch starts reading them on another thread, while macOS sets the app up.
    static let library = load("library.json", Library.init(contentsOf:))

    /// Reads a file that every version has.
    static func load<Value>(_ name: String, _ read: (URL) throws -> Value) -> Value {
        do {
            return try read(directory.appending(path: name))
        } catch {
            fatalError("\(name) could not be read. Build the app with mac/build.sh. \(error)")
        }
    }

    /// Fetches newer content for the next launch. A failure only means trying again another day.
    static func update() async {
        _ = try? await store.update(from: directory)
    }

    /// The servers this build talks to, or nil when it was built without them.
    static let backend: Backend? = {
        guard let url = Bundle.main.url(forResource: "backend", withExtension: "json"), let data = try? Data(contentsOf: url)
        else { return nil }
        return try? JSONDecoder().decode(Backend?.self, from: data)
    }()
}
