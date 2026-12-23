import CryptoKit
import Foundation
import HaolyCore

/// Keeps the sign-in in a file that only this Mac can read: the key to it never leaves
/// the Secure Enclave.
///
/// The Keychain would ask the learner for permission after every update, because it knows
/// an app without a developer certificate only by the exact build that saved the secret.
nonisolated struct SealedSecret: SecretStore {
    private struct Sealed: Codable {
        /// Means something only to the Secure Enclave that made it.
        let key: Data
        let sender: Data
        let secret: Data
    }

    private enum Failure: Error { case noSecureEnclave }

    let file: URL

    func read() -> String? {
        guard let data = try? Data(contentsOf: file), let sealed = try? JSONDecoder().decode(Sealed.self, from: data),
              let key = try? SecureEnclave.P256.KeyAgreement.PrivateKey(dataRepresentation: sealed.key),
              let sender = try? P256.KeyAgreement.PublicKey(rawRepresentation: sealed.sender),
              let shared = try? key.sharedSecretFromKeyAgreement(with: sender),
              let box = try? AES.GCM.SealedBox(combined: sealed.secret),
              let secret = try? AES.GCM.open(box, using: Self.symmetricKey(shared)) else { return nil }
        return String(decoding: secret, as: UTF8.self)
    }

    func write(_ secret: String?) throws {
        guard let secret else {
            try? FileManager.default.removeItem(at: file)
            return
        }
        guard SecureEnclave.isAvailable else { throw Failure.noSecureEnclave }
        let key = try SecureEnclave.P256.KeyAgreement.PrivateKey()
        let sender = P256.KeyAgreement.PrivateKey()
        let shared = try sender.sharedSecretFromKeyAgreement(with: key.publicKey)
        guard let box = try AES.GCM.seal(Data(secret.utf8), using: Self.symmetricKey(shared)).combined else { return }
        let sealed = Sealed(key: key.dataRepresentation, sender: sender.publicKey.rawRepresentation, secret: box)
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(sealed).write(to: file, options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
    }

    private static func symmetricKey(_ shared: SharedSecret) -> SymmetricKey {
        shared.hkdfDerivedSymmetricKey(
            using: SHA256.self, salt: Data(), sharedInfo: Data("app.haoly.mac sign-in".utf8), outputByteCount: 32
        )
    }
}
