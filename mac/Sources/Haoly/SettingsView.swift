import HaolyCore
import SwiftUI

struct SettingsView: View {
    @Bindable var model: Learner
    let account: AccountModel
    @ViewState private var reminders = Reminders()
    @ViewState private var voices: [SpeechEngine.Voice] = []
    @ViewState private var isResetting = false
    @ViewState private var resetProblem: String?

    var body: some View {
        let strings = model.strings
        Form {
            Section { progress }
            if account.isAvailable { AccountSettings(study: model, model: account) }
            Section {
                Picker(strings.language, selection: $model.locale) {
                    Text("Español").tag(AppLocale.es)
                    Text("English").tag(AppLocale.en)
                }
                Toggle(strings.promptPinyin, isOn: $model.showsPromptPinyin)
            }
            Section(strings.voice.title) {
                Toggle(strings.voice.mute, isOn: $model.isMuted)
                Picker(strings.voice.label, selection: $model.voiceId) {
                    Text(strings.voice.systemDefault).tag(String?.none)
                    ForEach(voices) { Text($0.name).tag(Optional($0.id)) }
                }
                LabeledContent {
                    // The row of the system voice. The list of downloads has no address of its own.
                    systemSettingsLink("com.apple.Accessibility-Settings.extension?AX_SPOKEN_VOICE")
                } label: {
                    Text(model.locale.text(
                        "Las voces mejoradas y prémium suenan más naturales. Descárgalas en Accesibilidad → Lectura y voz, con el botón de información junto a la voz del sistema, y elige chino.",
                        "Enhanced and premium voices sound more natural. Download them in Accessibility → Read & Speak, with the info button next to the system voice, then choose Chinese."
                    ))
                    .font(.callout)
                    .foregroundStyle(.secondary)
                }
            }
            reminderSettings(strings.reminders)
            Section {
                Button(strings.reset.button + "…", role: .destructive) { isResetting = true }
                if let resetProblem { Text(resetProblem).foregroundStyle(Color.wrong) }
            }
        }
        .formStyle(.grouped)
        .scrollContentBackground(.hidden)
        .background(Color.paper)
        .tint(.raspberry)
        .frame(width: 520)
        .fixedSize(horizontal: false, vertical: true)
        .task { voices = await model.voices() }
        .confirmationDialog(strings.reset.button, isPresented: $isResetting) {
            Button(strings.reset.confirm, role: .destructive) { reset() }
            Button(strings.cancel, role: .cancel) {}
        } message: {
            Text(account.account == nil ? strings.reset.guestDescription : strings.reset.accountDescription)
        }
    }

    /// Where the learner sees how far they have come.
    private var progress: some View {
        let copy = model.strings.stats
        let totals = model.state.totals
        return LabeledContent {
            Button(model.locale.text("Ver…", "Show…")) {
                NSApp.sendAction(#selector(AppDelegate.showStats), to: nil, from: nil)
            }
        } label: {
            HStack(spacing: 14) {
                PackEnvelope(pack: model.library.packs[0], width: 30, isOpen: true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(copy.title).fontWeight(.semibold)
                    Text(
                        totals.mastered > 0 ? copy.know(totals.mastered)
                            : totals.learning > 0 ? copy.learning(totals.learning) : copy.emptyTitle
                    )
                    .foregroundStyle(.secondary)
                }
            }
            .padding(.vertical, 4)
        }
    }

    private func systemSettingsLink(_ page: String) -> some View {
        Link(
            model.locale.text("Abrir Ajustes", "Open Settings"),
            destination: URL(string: "x-apple.systempreferences:\(page)")!
        )
        .foregroundStyle(Color.raspberry)
    }

    private func reset() {
        resetProblem = nil
        Task {
            do {
                try await account.startOver()
            } catch {
                resetProblem = model.strings.account.resetFailed
            }
        }
    }

    @ViewBuilder private func reminderSettings(_ copy: Strings.Reminders) -> some View {
        Section {
            Picker(copy.title, selection: Binding(
                get: { reminders.frequency },
                set: { frequency in Task { await reminders.set(frequency, hour: reminders.hour, copy: copy) } }
            )) {
                Text(copy.off).tag(Reminders.Frequency?.none)
                Text(copy.daily).tag(Optional(Reminders.Frequency.daily))
                Text(copy.weekly).tag(Optional(Reminders.Frequency.weekly))
            }
            if let frequency = reminders.frequency {
                Picker(copy.time, selection: Binding(
                    get: { reminders.hour },
                    set: { hour in Task { await reminders.set(frequency, hour: hour, copy: copy) } }
                )) {
                    ForEach(0..<24, id: \.self) { Text(String(format: "%02d:00", $0)) }
                }
            }
            if reminders.isDenied {
                LabeledContent(model.locale.text(
                    "macOS no deja que Haoly envíe notificaciones. Permítelas y vuelve a intentarlo.",
                    "macOS doesn't let Haoly send notifications. Allow them, then try again."
                )) {
                    systemSettingsLink("com.apple.Notifications-Settings.extension")
                }
            }
        }
    }
}
