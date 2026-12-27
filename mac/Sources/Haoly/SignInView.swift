import HaolyCore
import SwiftUI

/// Signing in, creating an account and resetting a password, in one sheet.
struct SignInView: View {
    private enum Mode { case signIn, create, reset, created }

    let study: Learner
    let model: AccountModel

    @ViewState private var mode = Mode.signIn
    @ViewState private var chosen = AccountModel.GuestStudy.join
    @ViewState private var email = ""
    @ViewState private var password = ""
    @ViewState private var problem: String?
    @ViewState private var resetWasSent = false
    @ViewState private var isWorking = false

    private var copy: AccountStrings { study.strings.account }
    /// A new account has nothing that could be kept instead.
    private var guest: AccountModel.GuestStudy { mode == .signIn ? chosen : .join }

    var body: some View {
        VStack(spacing: 18) {
            if mode == .created {
                created
            } else {
                form
            }
        }
        .multilineTextAlignment(.center)
        .padding(32)
        .frame(width: 400)
        .foregroundStyle(Color.ink)
        .tint(.raspberry)
        .background(Color.paper)
        .onAppear { email = model.account?.email ?? "" }
    }

    // MARK: The form

    @ViewBuilder private var form: some View {
        VStack(spacing: 6) {
            Text(mode == .reset ? copy.signIn.modes.reset.title : copy.title).font(.title2.weight(.semibold))
            Text(mode == .reset ? copy.signIn.resetIntro : copy.body)
                .foregroundStyle(Color.muted)
                .fixedSize(horizontal: false, vertical: true)
        }
        // Someone who only has to sign in again keeps everything.
        if model.account == nil, mode != .reset { guestStudy }
        if model.googleClientId != nil, mode != .reset {
            Button {
                run { if try await model.signInWithGoogle(guest: guest) { model.isSigningIn = false } }
            } label: {
                Text(copy.signIn.googleReady).frame(maxWidth: .infinity)
            }
            .controlSize(.extraLarge)
            Text(copy.signIn.or).font(.callout).foregroundStyle(Color.muted)
        }

        VStack(alignment: .leading, spacing: 10) {
            TextField(copy.signIn.email, text: $email).textContentType(.username)
            if mode != .reset {
                SecureField(mode == .create ? copy.signIn.newPassword : copy.signIn.password, text: $password)
                    .textContentType(mode == .create ? .newPassword : .password)
            }
            if mode == .create { Text(copy.signIn.passwordHint).font(.callout).foregroundStyle(Color.muted) }
        }
        .multilineTextAlignment(.leading)
        .textFieldStyle(.roundedBorder)
        .controlSize(.large)
        .onSubmit(submit)

        if let problem {
            Text(problem).foregroundStyle(Color.wrong).fixedSize(horizontal: false, vertical: true)
        } else if resetWasSent {
            Text(copy.signIn.resetSent).fixedSize(horizontal: false, vertical: true)
        }

        let words = switch mode {
        case .create: copy.signIn.modes.create
        case .reset: copy.signIn.modes.reset
        case .signIn, .created: copy.signIn.modes.signIn
        }
        Button(action: submit) {
            Text(isWorking ? words.pending : words.submit).frame(maxWidth: .infinity)
        }
        .buttonStyle(.borderedProminent)
        .controlSize(.extraLarge)
        .keyboardShortcut(.defaultAction)
        .disabled(isWorking || email.isEmpty || (mode != .reset && password.isEmpty))

        if mode == .create {
            let link = "[\(copy.signIn.privacy.link)](https://haoly.app/\(study.locale.rawValue)/privacy/)"
            Text(.init(copy.signIn.privacy.before + link + copy.signIn.privacy.after))
                .font(.callout)
                .foregroundStyle(Color.muted)
        }

        VStack(spacing: 8) {
            switch mode {
            case .signIn:
                Button(copy.signIn.createAccount) { change(to: .create) }
                Button(copy.signIn.forgotPassword) { change(to: .reset) }
            case .create: Button(copy.signIn.haveAccount) { change(to: .signIn) }
            case .reset: Button(copy.signIn.backToSignIn) { change(to: .signIn) }
            case .created: EmptyView()
            }
            Button(copy.signIn.notNow, role: .cancel) { model.isSigningIn = false }
                .keyboardShortcut(.cancelAction)
        }
        .buttonStyle(TextButtonStyle())
    }

    /// What happens to what was studied on this Mac, before anyone signs in.
    @ViewBuilder private var guestStudy: some View {
        let words = copy.signIn.guest
        if model.hasGuestStudy {
            VStack(alignment: .leading, spacing: 10) {
                Text(words.joins)
                if mode == .signIn {
                    Text(words.question).fontWeight(.semibold)
                    Picker(words.question, selection: $chosen) {
                        Text(words.join).tag(AccountModel.GuestStudy.join)
                        Text(words.discard).tag(AccountModel.GuestStudy.discard)
                    }
                    .pickerStyle(.radioGroup)
                    .labelsHidden()
                    .disabled(isWorking)
                    Text(chosen == .join ? words.joinDetail : words.discardDetail)
                        .font(.callout)
                        .foregroundStyle(Color.muted)
                }
            }
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
        } else if mode == .signIn {
            Text(words.nothingHere).fixedSize(horizontal: false, vertical: true)
        }
    }

    private func change(to mode: Mode) {
        self.mode = mode
        problem = nil
        resetWasSent = false
        password = ""
    }

    private func submit() {
        let address = email.trimmingCharacters(in: .whitespaces)
        guard !address.isEmpty, mode == .reset || !password.isEmpty else { return }
        run {
            switch mode {
            case .signIn:
                try await model.signIn(email: address, password: password, guest: guest)
                model.isSigningIn = false
            case .create:
                try await model.createAccount(email: address, password: password)
                mode = .created
            case .reset:
                try await model.sendPasswordReset(email: address)
                resetWasSent = true
            case .created: break
            }
        }
    }

    private func run(_ work: @escaping () async throws -> Void) {
        guard !isWorking else { return }
        isWorking = true
        problem = nil
        Task {
            do { try await work() } catch { problem = copy.message(error) }
            isWorking = false
        }
    }

    // MARK: Done

    @ViewBuilder private var created: some View {
        let words = copy.signIn.created
        Image(systemName: "checkmark.circle.fill").font(.system(size: 44)).foregroundStyle(Color.right)
        Text(words.title).font(.title2.weight(.semibold))
        Text(words.body)
        Text(words.verifyBody.replacing("{email}", with: model.account?.email ?? email)).foregroundStyle(Color.muted)
        Button { model.isSigningIn = false } label: { Text(words.done).frame(maxWidth: .infinity) }
            .buttonStyle(.borderedProminent)
            .controlSize(.extraLarge)
            .keyboardShortcut(.defaultAction)
    }
}
