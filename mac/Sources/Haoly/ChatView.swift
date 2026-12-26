import HaolyCore
import SwiftUI

/// Talking with Léi, using the words the learner studies.
struct ChatView: View {
    @Bindable var model: ChatModel
    /// The window it is in.
    let study: StudyModel
    let account: AccountModel
    @AppStorage("chatAutoplay") private var autoplays = false
    @FocusState private var isWriting: Bool
    @ViewState private var isClearing = false
    @ViewState private var note: String?

    private var learner: Learner { study.learner }
    private var copy: ChatStrings { learner.strings.chat }

    var body: some View {
        VStack(spacing: 0) {
            if model.isAvailable {
                header
                transcript
                if model.showsComposer { composer }
            } else {
                Text(copy.unavailable).font(.title3).frame(maxWidth: 420, maxHeight: .infinity)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .onAppear { isWriting = true }
    }

    /// The reply still arrives, and is read aloud, after the learner has left this screen.
    private func send(_ message: @escaping () async -> ChatModel.Outcome) {
        Task { [learner] in
            guard case .answered(let reply) = await message(), let line = reply.line,
                  UserDefaults.standard.bool(forKey: "chatAutoplay") else { return }
            learner.speak(line.chinese)
        }
    }

    // MARK: Header

    private var header: some View {
        HStack(spacing: 12) {
            Avatar(size: 34)
            VStack(alignment: .leading, spacing: 1) {
                Text(copy.title).font(.headline)
                Text(copy.subtitle).font(.callout).foregroundStyle(Color.muted)
            }
            Spacer()
            if let remaining = model.remaining {
                Text("\(remaining) \(model.isGuest ? copy.guestRemaining : copy.remaining)")
                    .font(.callout)
                    .foregroundStyle(Color.muted)
            }
            Menu {
                Toggle(copy.autoplay, isOn: $autoplays)
                let practiced = model.practicedCards
                if !practiced.isEmpty {
                    Menu(copy.recap) {
                        ForEach(practiced) { card in
                            Button("\(card.word.hanzi.text)  \(card.word.pinyin.text)") { study.review(card) }
                        }
                    }
                }
                Link(copy.keyboardHelp.title, destination: Self.keyboardGuide)
                if !model.session.turns.isEmpty {
                    Divider()
                    Button(copy.newChat + "…") { isClearing = true }.disabled(model.isBusy)
                }
            } label: {
                Image(systemName: "ellipsis.circle").font(.title3)
            }
            .menuStyle(.borderlessButton)
            .menuIndicator(.hidden)
            .fixedSize()
        }
        .padding(.horizontal, 28)
        .padding(.vertical, 12)
        .confirmationDialog(
            learner.locale.text("¿Borrar esta conversación?", "Delete this conversation?"), isPresented: $isClearing
        ) {
            Button(copy.clear, role: .destructive) { model.startOver() }
            Button(copy.cancel, role: .cancel) {}
        }
    }

    private static let keyboardGuide = URL(
        string: "https://support.apple.com/guide/chinese-input-method/set-up-the-input-source-cim6023ab944/mac"
    )!

    // MARK: Conversation

    private var transcript: some View {
        ScrollView {
            LazyVStack(spacing: 20) {
                if model.session.turns.isEmpty { welcome }
                ForEach(Array(model.session.turns.enumerated()), id: \.offset) { _, turn in
                    TurnView(turn: turn, showsUser: model.isShown(turn), model: model, learner: learner, copy: copy)
                }
                if let pending = model.pending { UserBubble(text: pending) }
                if model.isBusy {
                    HStack(spacing: 12) {
                        Avatar(size: 30)
                        ProgressView().controlSize(.small)
                        Text(copy.thinking).foregroundStyle(Color.muted)
                        Spacer()
                    }
                }
                if let failure = model.failure { problem(failure) }
                if model.isOutOfMessages {
                    message(model.failure == .guestExhausted ? nil : copy.guestExhausted) {
                        Button(copy.signIn) { account.isSigningIn = true }.buttonStyle(.borderedProminent)
                    }
                }
            }
            .frame(maxWidth: 640)
            .padding(.horizontal, 28)
            .padding(.vertical, 20)
            .frame(maxWidth: .infinity)
        }
        // A new message scrolls into view, and opening the screen shows the latest one.
        .defaultScrollAnchor(model.session.turns.isEmpty ? .top : .bottom)
    }

    private var welcome: some View {
        VStack(spacing: 14) {
            Text(copy.welcome).font(.largeTitle.weight(.semibold))
            Text(copy.intro).foregroundStyle(Color.muted)
            Picker(copy.topic, selection: $model.topic) {
                Text(copy.anyTopic).tag("")
                ForEach(model.topics) { Text($0.label).tag($0.id) }
            }
            .fixedSize()
            Button { send(model.start) } label: { Text(copy.start).frame(minWidth: 200) }
                .buttonStyle(.borderedProminent)
                .controlSize(.extraLarge)
                .disabled(model.isBusy || model.isOutOfMessages)
            VStack(spacing: 8) {
                if model.isGuest { Text(copy.guestIntro) }
                if learner.state.progress.isEmpty { Text(copy.emptyProgress) }
                Text(learner.locale.text(
                    "Tus mensajes y el material de aprendizaje seleccionado se envían a nuestro proveedor de IA. El historial se guarda en este Mac. La IA puede equivocarse; el chat no cambia el progreso de tus tarjetas.",
                    "Your messages and selected learning material are sent to our AI provider. History stays on this Mac. AI corrections can be wrong; chat does not change your card progress."
                ))
            }
            .font(.callout)
            .foregroundStyle(Color.muted)
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: 440)
        .padding(.vertical, 48)
    }

    @ViewBuilder private func problem(_ failure: ChatFailure) -> some View {
        message(copy.message(failure)) {
            switch failure {
            case .emailUnverified:
                Button(copy.resendVerification) {
                    Task {
                        do {
                            try await account.sendVerification()
                            note = copy.verificationSent
                        } catch {
                            note = copy.verificationFailed
                        }
                    }
                }
                if let note { Text(note) }
            case .signedOut:
                Button(copy.signIn) { account.isSigningIn = true }
            default: EmptyView()
            }
        }
    }

    private func message(_ text: String?, @ViewBuilder actions: () -> some View) -> some View {
        VStack(spacing: 10) {
            if let text { Text(text).fixedSize(horizontal: false, vertical: true) }
            actions()
        }
        .multilineTextAlignment(.center)
        .padding(16)
        .frame(maxWidth: .infinity)
        .background(Color.surfaceWarm, in: .rect(cornerRadius: 16))
    }

    // MARK: Writing

    private var composer: some View {
        HStack(alignment: .bottom, spacing: 10) {
            // Return sends. While an input method composes Chinese, it confirms the characters instead.
            TextField(copy.placeholder, text: $model.draft, axis: .vertical)
                .textFieldStyle(.plain)
                .font(.title3)
                .lineLimit(1...5)
                .focused($isWriting)
                .onSubmit {
                    send(model.sendDraft)
                    isWriting = true
                }
                .accessibilityLabel(copy.input)
                .padding(.vertical, 5)
            Button { send(model.sendDraft) } label: {
                Image(systemName: "arrow.up")
                    .font(.headline)
                    .foregroundStyle(Color.surface)
                    .frame(width: 32, height: 32)
                    .background(Color.raspberry, in: .circle)
            }
            .buttonStyle(.plain)
            .disabled(model.isBusy || model.draft.isEmpty)
            .accessibilityLabel(copy.send)
        }
        .padding(.leading, 16)
        .padding([.trailing, .vertical], 6)
        .background(Color.surface, in: .rect(cornerRadius: 22))
        .overlay { RoundedRectangle(cornerRadius: 22).stroke(Color.hairline) }
        .disabled(model.isOutOfMessages)
        .frame(maxWidth: 640)
        .padding(.horizontal, 28)
        .padding(.vertical, 16)
    }
}

private struct Avatar: View {
    let size: CGFloat

    var body: some View {
        Text("雷")
            .font(Font(Theme.hanziFont(size * 0.55)))
            .foregroundStyle(Color.surface)
            .frame(width: size, height: size)
            .background(Color.raspberry, in: .circle)
            .accessibilityHidden(true)
    }
}

private struct UserBubble: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.title3)
            .textSelection(.enabled)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(Color(nsColor: Theme.primarySoft), in: .rect(cornerRadius: 18))
            .frame(maxWidth: .infinity, alignment: .trailing)
            .padding(.leading, 80)
    }
}

/// What the learner wrote, how natural it was, and what Léi answered.
private struct TurnView: View {
    private enum Aid { case meaning, hint }

    let turn: ChatSession.Turn
    let showsUser: Bool
    let model: ChatModel
    let learner: Learner
    let copy: ChatStrings

    @ViewState private var showsPinyin = false
    @ViewState private var showsAssessment = false
    @ViewState private var aid: Aid?

    var body: some View {
        VStack(spacing: 14) {
            if showsUser {
                VStack(alignment: .trailing, spacing: 6) {
                    UserBubble(text: turn.user)
                    if let naturalness = turn.reply.line?.naturalness { assessment(naturalness) }
                }
            }
            HStack(alignment: .top, spacing: 12) {
                Avatar(size: 30)
                VStack(alignment: .leading, spacing: 12) {
                    switch turn.reply {
                    case .conversation(let line): reply(line)
                    case .explanation(let text): Text(text).font(.title3).textSelection(.enabled)
                    }
                }
                .padding(16)
                .background(Color.surface, in: .rect(cornerRadius: 18))
                .overlay { RoundedRectangle(cornerRadius: 18).stroke(Color.hairline) }
                Spacer(minLength: 40)
            }
        }
    }

    @ViewBuilder private func reply(_ line: ChatReply.Line) -> some View {
        ChineseLine(text: model.pinyin.text(line.chinese, line.pinyin), showsPinyin: showsPinyin)
            .draggable(line.chinese)
            .contextMenu {
                Button(copy.listen) { learner.speak(line.chinese) }.disabled(learner.isMuted)
                Button(learner.locale.text("Copiar", "Copy")) {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(line.chinese, forType: .string)
                }
            }
        if !line.feedback.isEmpty, line.naturalness == nil {
            VStack(alignment: .leading, spacing: 2) {
                Text(copy.correction).font(.headline)
                Text(line.feedback)
            }
        }
        HStack(spacing: 8) {
            Button { learner.speak(line.chinese) } label: { Image(systemName: "speaker.wave.2.fill") }
                .disabled(learner.isMuted)
                .help(learner.isMuted ? copy.speechMuted : copy.listen)
                .accessibilityLabel(copy.listen)
            Button("Pinyin") { showsPinyin.toggle() }.help(showsPinyin ? copy.hidePinyin : copy.showPinyin)
            Button(copy.meaning) { aid = aid == .meaning ? nil : .meaning }
            Button(copy.hintShort) { aid = aid == .hint ? nil : .hint }.help(copy.hint)
        }
        .buttonStyle(ChipStyle())
        if let aid {
            Text(aid == .meaning ? line.meaning : line.hint).foregroundStyle(Color.muted).textSelection(.enabled)
        }
    }

    @ViewBuilder private func assessment(_ naturalness: ChatReply.Naturalness) -> some View {
        Button { showsAssessment.toggle() } label: {
            HStack(spacing: 6) {
                Image(systemName: naturalness.level == .natural ? "checkmark.circle.fill" : "circle.lefthalf.filled")
                Text(copy.label(naturalness.level))
                Image(systemName: "chevron.down").rotationEffect(.degrees(showsAssessment ? 180 : 0)).font(.caption)
            }
            .foregroundStyle(naturalness.level == .needsWork ? Color.wrong : .right)
        }
        .buttonStyle(.plain)
        if showsAssessment {
            VStack(alignment: .leading, spacing: 8) {
                Text(copy.explanation(naturalness))
                if !naturalness.betterChinese.isEmpty {
                    Text(copy.betterSentence).font(.headline)
                    Text(naturalness.betterChinese).font(Font(Theme.hanziFont(20)))
                }
            }
            .textSelection(.enabled)
            .padding(14)
            .background(Color.surfaceWarm, in: .rect(cornerRadius: 14))
            .padding(.leading, 80)
        }
    }
}

/// The card's Chinese with pinyin above, or below when the two do not line up.
private struct ChineseLine: View {
    let text: ChineseText
    let showsPinyin: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Hanzi(text: text, showsPinyin: showsPinyin).id(showsPinyin)
            if showsPinyin, text.readings == nil {
                Text(text.pinyin.text).foregroundStyle(Color(nsColor: Theme.cinnabarDark))
            }
        }
    }

    private struct Hanzi: NSViewRepresentable {
        let text: ChineseText
        let showsPinyin: Bool

        func makeNSView(context: Context) -> HanziView {
            HanziView(text, size: 26, showsPinyin: showsPinyin, centered: false)
        }

        func updateNSView(_ view: HanziView, context: Context) {}

        func sizeThatFits(_ proposal: ProposedViewSize, nsView: HanziView, context: Context) -> CGSize? {
            nsView.size(fitting: proposal.width ?? .greatestFiniteMagnitude)
        }
    }
}

private struct ChipStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.callout)
            .foregroundStyle(isEnabled ? Color.raspberry : .muted)
            .padding(.horizontal, 12)
            .frame(height: 28)
            .background(configuration.isPressed ? Color.surfaceWarm : .paper, in: .capsule)
            .contentShape(.capsule)
    }
}
