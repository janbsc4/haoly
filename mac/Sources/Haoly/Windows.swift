import AppKit
import HaolyCore
import Observation
import SwiftUI

/// The open main windows, and what they share: the menu bar, the conversation with
/// Léi and the sign-in sheet.
final class Windows: NSObject, NSWindowRestoration {
    enum RestorableState {
        static let screen = "screen"
        static let hidesSidebar = "hidesSidebar"
    }

    private static let identifier = NSUserInterfaceItemIdentifier("main")

    /// Whether windows come back as they were. Not while measuring or taking pictures.
    let remembers: Bool
    private(set) lazy var chat = makeChat()
    private let learner: Learner
    private let account: AccountModel
    private let makeChat: () -> ChatModel
    private var controllers: [MainWindowController] = []
    private var shownLocale: AppLocale?
    private var signInSheet: NSWindow?

    init(learner: Learner, account: AccountModel, remembers: Bool, chat: @escaping () -> ChatModel) {
        self.learner = learner
        self.account = account
        self.remembers = remembers
        makeChat = chat
        super.init()
        render()
    }

    var isEmpty: Bool { controllers.isEmpty }

    /// The main window the learner used last.
    var front: MainWindowController? {
        // A window that was just closed can still be among the ordered ones.
        for window in NSApp.orderedWindows {
            if let controller = controllers.first(where: { $0.window === window }) { return controller }
        }
        return controllers.last
    }

    /// Without a screen the window opens on the last study view.
    @discardableResult
    func open(
        _ screen: Screen? = nil, from source: NSWindow? = nil, asTab: Bool = false, showsSidebar: Bool = true
    ) -> MainWindowController {
        // One without a sidebar would pass that on to the next window that opens by itself.
        let isRemembered = remembers && showsSidebar && controllers.isEmpty
        let controller = MainWindowController(
            model: StudyModel(learner: learner, screen: screen), account: account, windows: self,
            showsSidebar: showsSidebar, frameName: isRemembered ? "main" : nil
        )
        controllers.append(controller)
        guard let window = controller.window else { return controller }
        window.identifier = Self.identifier
        window.isRestorable = remembers
        window.restorationClass = Self.self
        if let source {
            if asTab {
                source.addTabbedWindow(window, ordered: .above)
            } else {
                // Down and to the right of the window it came from.
                _ = window.cascadeTopLeft(from: source.cascadeTopLeft(from: .zero))
            }
        }
        controller.showWindow(nil)
        return controller
    }

    func closed(_ controller: MainWindowController) { controllers.removeAll { $0 === controller } }

    /// Shows a screen in the front window, or in a new one when there is none.
    func show(_ screen: Screen) {
        guard let front else {
            open(screen)
            return
        }
        front.model.show(screen)
        front.window?.makeKeyAndOrderFront(nil)
    }

    /// macOS brings back the windows that were open, if the learner's settings ask for it.
    static func restoreWindow(
        withIdentifier identifier: NSUserInterfaceItemIdentifier, state: NSCoder,
        completionHandler: @escaping (NSWindow?, (any Error)?) -> Void
    ) {
        guard identifier == Self.identifier, let windows = (NSApp.delegate as? AppDelegate)?.windows, windows.remembers else {
            return completionHandler(nil, nil)
        }
        let screen = state.decodeObject(of: NSString.self, forKey: RestorableState.screen).flatMap { Screen(id: $0 as String) }
        let hidesSidebar = state.decodeBool(forKey: RestorableState.hidesSidebar)
        completionHandler(windows.open(screen, showsSidebar: !hidesSidebar).window, nil)
    }

    // MARK: What the windows share

    private func render() {
        withObservationTracking {
            showMenuBar()
            showSignIn()
        } onChange: { [weak self] in
            Task { @MainActor [weak self] in self?.render() }
        }
    }

    private func showMenuBar() {
        guard shownLocale != learner.locale else { return }
        shownLocale = learner.locale
        MainMenu.show(learner.strings, locale: learner.locale)
        (NSApp.delegate as? AppDelegate)?.titlePanels()
    }

    private func showSignIn() {
        guard account.isSigningIn != (signInSheet != nil) else { return }
        if let sheet = signInSheet {
            signInSheet = nil
            sheet.sheetParent?.endSheet(sheet)
        } else {
            let sheet = NSWindow(contentViewController: NSHostingController(rootView: SignInView(study: learner, model: account)))
            signInSheet = sheet
            let window = (front ?? open()).window
            window?.makeKeyAndOrderFront(nil)
            window?.beginSheet(sheet)
        }
    }
}
