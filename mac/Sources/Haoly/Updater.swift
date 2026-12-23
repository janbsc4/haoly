import Foundation
import Sparkle

/// Installs new versions when the app quits. Sparkle only accepts those signed with the
/// key whose public half is in Info.plist, whoever hosts them.
final class Updater {
    /// Only builds from the release workflow carry the key.
    static let isAvailable = Bundle.main.object(forInfoDictionaryKey: "SUPublicEDKey") != nil

    private lazy var controller = SPUStandardUpdaterController(
        startingUpdater: false, updaterDelegate: nil, userDriverDelegate: nil
    )
    private var isStarted = false

    func start() {
        guard Self.isAvailable, !isStarted else { return }
        isStarted = true
        controller.startUpdater()
    }

    func check() {
        start()
        controller.checkForUpdates(nil)
    }
}
