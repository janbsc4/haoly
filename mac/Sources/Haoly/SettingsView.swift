import HaolyCore
import SwiftUI

struct SettingsView: View {
    @Bindable var model: StudyModel
    @ViewState private var voices: [SpeechEngine.Voice] = []
    @ViewState private var isResetting = false

    var body: some View {
        let strings = model.strings
        Form {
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
                Text(model.locale.text(
                    "Las voces mejoradas y prémium suenan más naturales. Descárgalas en Ajustes del Sistema → Accesibilidad → Lectura y voz, con el botón de información junto a la voz del sistema.",
                    "Enhanced and premium voices sound more natural. Download them in System Settings → Accessibility → Read & Speak, with the info button next to the system voice."
                ))
                .font(.callout)
                .foregroundStyle(.secondary)
            }
            Section {
                Button(strings.reset.button + "…", role: .destructive) { isResetting = true }
            }
        }
        .formStyle(.grouped)
        .frame(width: 460)
        .fixedSize(horizontal: false, vertical: true)
        .task { voices = await model.voices() }
        .confirmationDialog(strings.reset.button, isPresented: $isResetting) {
            Button(strings.reset.confirm, role: .destructive) { model.resetStudy() }
            Button(strings.cancel, role: .cancel) {}
        } message: {
            Text(strings.reset.guestDescription)
        }
    }
}
