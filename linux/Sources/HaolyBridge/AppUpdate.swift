import Foundation
import HaolyCore

#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Downloads the version that the website offers, when it is newer. `app/updater.cpp` checks it and
/// puts it in place (ADR 0011).
nonisolated struct AppUpdate: Sendable {
    /// `src/pages/linux-app/version.json.ts`.
    struct Offer: Codable {
        let version: String
        let url: URL
    }

    struct Download: Encodable, Equatable {
        let version, file, signature: String
    }

    static let feed = URL(string: "https://haoly.app/linux-app/version.json")!
    /// The size of what each request asks for, so that little is lost when the app is closed.
    static let step = 4 << 20

    var transport = Transport.live

    /// Nil when there is nothing newer than `own`, or only the version that was `refused`.
    @concurrent func download(newerThan own: String, refused: String?, to folder: URL) async throws -> Download? {
        let offer = try JSONDecoder().decode(Offer.self, from: await whole(Self.feed))
        guard Self.isVersion(offer.version), Self.isNewer(offer.version, than: own), offer.version != refused else { return nil }
        // First, because without it the rest is of no use.
        let signature = String(decoding: try await whole(offer.url.appendingPathExtension("sig")), as: UTF8.self)

        let name = ".Haoly-\(offer.version).AppImage.part"
        for old in try FileManager.default.contentsOfDirectory(atPath: folder.path)
        where old.hasPrefix(".Haoly-") && old.hasSuffix(".AppImage.part") && old != name {
            try? FileManager.default.removeItem(at: folder.appending(path: old))
        }
        let file = folder.appending(path: name)
        try await fetch(offer.url, into: file)
        return Download(version: offer.version, file: file.path, signature: signature)
    }

    /// Goes on from what an earlier launch left there.
    private func fetch(_ url: URL, into file: URL) async throws {
        if !FileManager.default.fileExists(atPath: file.path) {
            try Data().write(to: file)
        }
        let handle = try FileHandle(forWritingTo: file)
        defer { try? handle.close() }
        var size = try handle.seekToEnd()
        while true {
            var request = URLRequest(url: url)
            request.setValue("bytes=\(size)-\(size + UInt64(Self.step) - 1)", forHTTPHeaderField: "Range")
            let answer = try await transport.send(request)
            // The server's word for having nothing after that.
            if answer.status == 416, size > 0 { break }
            guard answer.status == 206, !answer.body.isEmpty else { throw URLError(.badServerResponse) }
            try handle.write(contentsOf: answer.body)
            size += UInt64(answer.body.count)
        }
        // It is about to replace a file that works, which a power cut must not leave empty.
        try handle.synchronize()
    }

    private func whole(_ url: URL) async throws -> Data {
        let answer = try await transport.send(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData))
        guard answer.isSuccess else { throw URLError(.badServerResponse) }
        return answer.body
    }

    /// The version becomes part of a file's name.
    private static func isVersion(_ text: String) -> Bool {
        text.wholeMatch(of: /[0-9]+(\.[0-9]+)*/) != nil
    }

    static func isNewer(_ version: String, than own: String) -> Bool {
        own.compare(version, options: .numeric) == .orderedAscending
    }
}
