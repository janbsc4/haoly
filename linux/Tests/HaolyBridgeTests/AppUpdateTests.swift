import Foundation
import Testing

#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

@testable import HaolyBridge
@testable import HaolyCore

struct AppUpdateTests {
    private let folder = FileManager.default.temporaryDirectory.appending(path: "haoly-\(UUID().uuidString)")
    private static let app = Data((0..<(AppUpdate.step * 2 + 5)).map { UInt8(truncatingIfNeeded: $0 / 7) })

    init() throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    }

    /// Offers a version as haoly.app and GitHub do, and loses the connection after so many requests for the app.
    private func update(to version: String, isSigned: Bool = true, requests: Int = .max) -> AppUpdate {
        let count = Counter()
        return AppUpdate(transport: Transport { request in
            let url = request.url!
            if url == AppUpdate.feed {
                let offer = AppUpdate.Offer(version: version, url: URL(string: "https://example.com/Haoly.AppImage")!)
                return Answer(status: 200, body: try JSONEncoder().encode(offer))
            }
            if url.pathExtension == "sig" { return Answer(status: isSigned ? 200 : 404, body: Data("c2ln".utf8)) }
            guard await count.next() <= requests else { throw URLError(.networkConnectionLost) }
            let range = request.value(forHTTPHeaderField: "Range")!.dropFirst("bytes=".count).split(separator: "-").map { Int($0)! }
            guard range[0] < Self.app.count else { return Answer(status: 416, body: Data()) }
            return Answer(status: 206, body: Self.app[range[0]...min(range[1], Self.app.count - 1)])
        })
    }

    private actor Counter {
        var count = 0
        func next() -> Int { count += 1; return count }
    }

    private var files: [String] { get throws { try FileManager.default.contentsOfDirectory(atPath: folder.path) } }

    @Test func onlyAHigherVersionIsNewer() {
        #expect(AppUpdate.isNewer("0.1.10", than: "0.1.9") && AppUpdate.isNewer("0.2", than: "0.1.9"))
        #expect(AppUpdate.isNewer("1.0", than: "0.9.9") && AppUpdate.isNewer("0.1.1", than: "0.1"))
        #expect(!AppUpdate.isNewer("0.1.3", than: "0.1.3") && !AppUpdate.isNewer("0.1.9", than: "0.1.10"))
    }

    @Test func aNewerVersionIsDownloadedWithItsSignature() async throws {
        let download = try #require(try await update(to: "0.2").download(newerThan: "0.1.3", refused: nil, to: folder))
        #expect(download.version == "0.2" && download.signature == "c2ln")
        #expect(try Data(contentsOf: URL(filePath: download.file)) == Self.app)
    }

    @Test(arguments: ["0.1.3", "0.1.2", "0.3", "../0.4"])
    func anythingElseIsLeftAlone(version: String) async throws {
        #expect(try await update(to: version).download(newerThan: "0.1.3", refused: "0.3", to: folder) == nil)
        #expect(try files.isEmpty)
    }

    @Test func aDownloadGoesOnWhereItWasCut() async throws {
        try Data("old".utf8).write(to: folder.appending(path: ".Haoly-0.1.9.AppImage.part"))
        await #expect(throws: URLError.self) {
            try await update(to: "0.2", requests: 1).download(newerThan: "0.1.3", refused: nil, to: folder)
        }
        #expect(try files == [".Haoly-0.2.AppImage.part"])
        // Two more parts, and the answer that nothing is left.
        let download = try await update(to: "0.2", requests: 3).download(newerThan: "0.1.3", refused: nil, to: folder)
        #expect(try Data(contentsOf: URL(filePath: #require(download).file)) == Self.app)
    }

    @Test func nothingIsDownloadedWithoutASignature() async throws {
        await #expect(throws: URLError.self) {
            try await update(to: "0.2", isSigned: false).download(newerThan: "0.1.3", refused: nil, to: folder)
        }
        #expect(try files.isEmpty)
    }
}
