import HaolyCore
import SwiftUI

/// Every pack as an envelope: the ones still sealed first, then the open ones.
struct PacksView: View {
    @Bindable var model: StudyModel

    var body: some View {
        let strings = model.strings.packs
        let open = Set(model.state.openPackIds)
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                Text(strings.intro).foregroundStyle(Color.muted)
                section(strings.unopened, model.library.packs.filter { !open.contains($0.id) }, isOpen: false)
                section(strings.opened, model.library.packs.filter { open.contains($0.id) }, isOpen: true)
            }
            .padding(32)
            .frame(maxWidth: 980, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .sheet(item: $model.packToOpen) { OpenPackView(model: model, pack: $0) }
    }

    @ViewBuilder private func section(_ title: String, _ packs: [Pack], isOpen: Bool) -> some View {
        if !packs.isEmpty {
            VStack(alignment: .leading, spacing: 16) {
                Text(title).font(.title2.weight(.semibold))
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 20, alignment: .top)], spacing: 28) {
                    ForEach(packs) { pack in
                        if isOpen {
                            PackTile(pack: pack, locale: model.locale, isOpen: true)
                                .accessibilityElement(children: .combine)
                        } else {
                            Button { model.packToOpen = pack } label: {
                                PackTile(pack: pack, locale: model.locale, isOpen: false)
                            }
                            .buttonStyle(.plain)
                            .onDrag { pack.dragged } preview: { PackEnvelope(pack: pack, width: 80) }
                        }
                    }
                }
            }
        }
    }
}

private struct PackTile: View {
    let pack: Pack
    let locale: AppLocale
    let isOpen: Bool

    var body: some View {
        VStack(spacing: 10) {
            PackEnvelope(pack: pack, width: 116, isOpen: isOpen)
            VStack(spacing: 3) {
                Text(pack.title[locale]).font(.headline)
                Text(pack.size[locale]).font(.caption).foregroundStyle(Color.muted)
            }
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity)
        .contentShape(.rect)
        .help(pack.description[locale])
    }
}

/// Asks before opening a pack, then shows the envelope open.
struct OpenPackView: View {
    let model: StudyModel
    let pack: Pack

    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ViewState private var isOpen = false
    @ViewState private var isDone = false

    var body: some View {
        let locale = model.locale
        VStack(spacing: 18) {
            PackEnvelope(pack: pack, width: 150, isOpen: isOpen)
                .padding(.vertical, 10)
            Text(isDone ? pack.openedNotice[locale] : pack.confirmTitle[locale]).font(.title2.weight(.semibold))
            Text(isDone ? pack.description[locale] : pack.confirmBody[locale])
                .foregroundStyle(Color.muted)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 12) {
                Button(isDone ? locale.text("Cerrar", "Close") : model.strings.cancel, role: .cancel) { dismiss() }
                    .keyboardShortcut(.cancelAction)
                Button(isDone ? model.strings.goToStudy : pack.confirmOpen[locale]) {
                    if isDone { goToStudy() } else { open() }
                }
                .buttonStyle(.borderedProminent)
                .keyboardShortcut(.defaultAction)
            }
            .controlSize(.large)
            .disabled(isOpen && !isDone)
        }
        .multilineTextAlignment(.center)
        .padding(32)
        .frame(width: 420)
        .foregroundStyle(Color.ink)
        .tint(.raspberry)
        .background(Color.paper)
    }

    private func open() {
        isOpen = true
        Task {
            if !reduceMotion { try? await Task.sleep(for: .seconds(PackEnvelope.openingDuration)) }
            model.learner.study.open(pack)
            isDone = true
        }
    }

    private func goToStudy() {
        dismiss()
        model.show(.study(.study))
    }
}
