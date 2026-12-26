import HaolyCore
import SwiftUI

/// The account's part of the Settings window.
struct AccountSettings: View {
    private enum Dialog { case password, delete }

    let study: Learner
    let model: AccountModel

    @ViewState private var dialog: Dialog?
    @ViewState private var notice: String?
    @ViewState private var isLosingAnswers = false

    private var copy: AccountStrings { study.strings.account }

    var body: some View {
        Section(copy.settings.title) {
            if let account = model.account {
                details(account)
            } else {
                LabeledContent(copy.body) {
                    Button(copy.signInButton) { model.isSigningIn = true }
                }
            }
        }
    }

    @ViewBuilder private func details(_ account: Account) -> some View {
        LabeledContent(account.email) {
            if model.mustSignInAgain {
                Button(copy.signIn.modes.signIn.submit) { model.isSigningIn = true }
            } else if let status = model.engine?.status {
                Text(copy.sync[status])
                if status == .failed || status == .offline { Button(copy.sync.retry) { model.syncNow() } }
            }
        }
        if !account.isEmailVerified {
            LabeledContent(copy.settings.unverified) {
                Button(copy.verification.resend) { run(copy.verification.sent) { try await model.sendVerification() } }
            }
        }
        LabeledContent(account.hasPassword ? copy.settings.password.heading : copy.settings.addPassword.body) {
            Button((account.hasPassword ? copy.settings.password.submit : copy.settings.addPassword.submit) + "…") {
                dialog = .password
            }
        }
        if account.hasGoogle {
            Text(copy.settings.google.connected)
        } else if model.googleClientId != nil {
            LabeledContent(copy.settings.google.body) {
                Button(copy.settings.google.connect) {
                    run(nil) { if try await model.connectGoogle() { notice = copy.settings.google.done } }
                }
            }
        }
        if let notice { Text(notice).foregroundStyle(.secondary) }
        LabeledContent {
            Button(copy.settings.delete.button, role: .destructive) { dialog = .delete }
            Button(copy.signOut) { signOut() }
        } label: {
            Link(copy.settings.privacy, destination: URL(string: "https://haoly.app/\(study.locale.rawValue)/privacy/")!)
        }
        .sheet(isPresented: Binding(get: { dialog != nil }, set: { if !$0 { dialog = nil } })) {
            if dialog == .password {
                PasswordView(copy: copy, model: model, notice: $notice)
            } else {
                DeleteAccountView(copy: copy, model: model)
            }
        }
        .confirmationDialog(
            study.locale.text("Hay respuestas sin sincronizar", "Some answers haven't synced"),
            isPresented: $isLosingAnswers
        ) {
            Button(copy.signOut, role: .destructive) { Task { _ = await model.signOut(discarding: true) } }
            Button(study.strings.cancel, role: .cancel) {}
        } message: {
            Text(study.locale.text(
                "No hemos podido guardarlas en tu cuenta. Si cierras sesión ahora, se perderán.",
                "We couldn't save them to your account. If you sign out now, they will be lost."
            ))
        }
    }

    private func signOut() {
        Task { isLosingAnswers = await !model.signOut() }
    }

    private func run(_ done: String?, _ work: @escaping () async throws -> Void) {
        notice = nil
        Task {
            do {
                try await work()
                if let done { notice = done }
            } catch {
                notice = copy.message(error)
            }
        }
    }
}

/// Changes the password, or adds one to an account that signs in with Google.
private struct PasswordView: View {
    let copy: AccountStrings
    let model: AccountModel
    @Binding var notice: String?

    @Environment(\.dismiss) private var dismiss
    @ViewState private var current = ""
    @ViewState private var new = ""
    @ViewState private var problem: String?
    @ViewState private var isWorking = false

    var body: some View {
        let changes = model.account?.hasPassword == true
        let words = copy.settings
        VStack(alignment: .leading, spacing: 14) {
            Text(changes ? words.password.heading : words.addPassword.heading).font(.title3.weight(.semibold))
            if changes { SecureField(words.password.current, text: $current).textContentType(.password) }
            SecureField(words.password.next, text: $new).textContentType(.newPassword)
            Text(problem ?? copy.signIn.passwordHint).foregroundStyle(problem == nil ? Color.muted : .wrong)
            HStack {
                Spacer()
                Button(words.reauth.cancel, role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction)
                Button(changes ? words.password.submit : words.addPassword.submit) { save(changes) }
                    .buttonStyle(.borderedProminent)
                    .keyboardShortcut(.defaultAction)
                    .disabled(isWorking || new.isEmpty || (changes && current.isEmpty))
            }
        }
        .textFieldStyle(.roundedBorder)
        .controlSize(.large)
        .padding(24)
        .frame(width: 380)
        .tint(.raspberry)
        .background(Color.paper)
    }

    private func save(_ changes: Bool) {
        isWorking = true
        Task {
            do {
                if changes {
                    try await model.changePassword(current: current, new: new)
                } else {
                    try await model.addPassword(new)
                }
                notice = changes ? copy.settings.password.done : copy.settings.addPassword.done
                dismiss()
            } catch {
                problem = copy.message(error)
            }
            isWorking = false
        }
    }
}

/// Says what goes, asks who it is if signing in was a while ago, then deletes everything.
private struct DeleteAccountView: View {
    let copy: AccountStrings
    let model: AccountModel

    @Environment(\.dismiss) private var dismiss
    @ViewState private var password = ""
    @ViewState private var mustConfirm = false
    @ViewState private var problem: String?
    @ViewState private var isWorking = false

    var body: some View {
        let words = copy.settings.delete
        let reauth = copy.settings.reauth
        let hasPassword = model.account?.hasPassword == true
        VStack(alignment: .leading, spacing: 14) {
            Text(mustConfirm ? reauth.title : words.confirmTitle).font(.title3.weight(.semibold))
            Text(mustConfirm ? (hasPassword ? reauth.passwordBody : reauth.googleBody) : words.confirmBody)
                .fixedSize(horizontal: false, vertical: true)
            if mustConfirm, hasPassword {
                SecureField(reauth.password, text: $password).textContentType(.password).textFieldStyle(.roundedBorder)
            }
            if let problem { Text(problem).foregroundStyle(Color.wrong).fixedSize(horizontal: false, vertical: true) }
            HStack {
                Spacer()
                Button(words.keep, role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction)
                Button(isWorking ? words.working : words.confirm, role: .destructive) { delete(hasPassword) }
                    .disabled(isWorking || (mustConfirm && hasPassword && password.isEmpty))
            }
        }
        .controlSize(.large)
        .padding(24)
        .frame(width: 420)
        .background(Color.paper)
        .interactiveDismissDisabled(isWorking)
    }

    private func delete(_ hasPassword: Bool) {
        isWorking = true
        problem = nil
        Task {
            do {
                var isConfirmed = true
                if mustConfirm { isConfirmed = try await model.confirmIdentity(password: hasPassword ? password : nil) }
                if isConfirmed {
                    try await model.deleteAccount()
                    dismiss()
                }
            } catch AccountError.needsRecentSignIn {
                mustConfirm = true
            } catch AccountError.deletionIncomplete {
                problem = copy.settings.delete.incomplete
            } catch AccountError.wrongCredentials {
                problem = copy.message(AccountError.wrongCredentials)
            } catch {
                problem = copy.settings.delete.failed
            }
            isWorking = false
        }
    }
}
