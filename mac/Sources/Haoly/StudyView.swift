import HaolyCore
import SwiftUI

struct StudyView: View {
    @Bindable var model: StudyModel

    private var strings: Strings { model.strings }

    var body: some View {
        VStack(spacing: 0) {
            if model.savingFailed {
                Label(strings.storageWarning, systemImage: "exclamationmark.triangle").padding(.bottom, 12)
            }
            if let content = model.content {
                SessionHeader(content: content, session: model.session)
                StudyCard(model: model, content: content, isRevealed: model.session.isRevealed)
                    .frame(maxWidth: 720, maxHeight: 680)
                    .padding(.vertical, 14)
                DecisionBar(model: model, isRevealed: model.session.isRevealed, isReview: content.isReview)
            } else {
                SessionEnd(model: model)
            }
        }
        .padding(.horizontal, 28)
        .padding(.bottom, 24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(nsColor: Theme.paper))
        .foregroundStyle(Color(nsColor: Theme.ink))
        .tint(Color(nsColor: Theme.primary))
        .toolbar { toolbar }
        .toolbarBackgroundVisibility(.hidden, for: .windowToolbar)
        .confirmationDialog(
            model.packToOpen?.confirmTitle[model.locale] ?? "",
            isPresented: Binding(get: { model.packToOpen != nil }, set: { if !$0 { model.packToOpen = nil } }),
            presenting: model.packToOpen
        ) { pack in
            Button(pack.confirmOpen[model.locale]) { model.open(pack) }
            Button(strings.cancel, role: .cancel) {}
        } message: { pack in
            Text(pack.confirmBody[model.locale])
        }
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItem { PackMenu(model: model) }
        ToolbarItemGroup {
            let label = model.isMuted ? strings.unmute : strings.mute
            Button(label, systemImage: model.isMuted ? "speaker.slash" : "speaker.wave.2") { model.isMuted.toggle() }
                .help(label)
            if let card = model.session.current?.card {
                let isFavorite = model.state.isFavorite(card)
                let label = isFavorite ? strings.favoriteRemove : strings.favoriteAdd
                Button(label, systemImage: isFavorite ? "star.fill" : "star") { model.toggleFavorite() }
                    .help(label)
            }
        }
    }
}

private struct PackMenu: View {
    let model: StudyModel

    var body: some View {
        let open = Set(model.state.openPackIds)
        Menu(model.strings.packs, systemImage: "rectangle.stack") {
            Section(model.strings.unopenedPacks) {
                ForEach(model.library.packs.filter { !open.contains($0.id) }) { pack in
                    Button("\(pack.title[model.locale]) (\(pack.unitCount))") { model.packToOpen = pack }
                }
            }
            Section(model.strings.openedPacks) {
                ForEach(model.library.packs.filter { open.contains($0.id) }) { pack in
                    Text(pack.title[model.locale])
                }
            }
        }
        .help(model.strings.packs)
    }
}

private struct SessionHeader: View {
    let content: CardContent
    let session: StudySession

    var body: some View {
        VStack(spacing: 8) {
            HStack {
                Text(content.strings.progress(index: session.index + 1, total: session.queue.count)).monospacedDigit()
                Spacer()
                Text(direction)
            }
            .font(.callout)
            .foregroundStyle(Color(nsColor: Theme.muted))
            Capsule()
                .fill(Color(nsColor: Theme.border))
                .overlay {
                    Capsule()
                        .fill(Color(nsColor: Theme.ink))
                        .scaleEffect(x: Double(session.index + 1) / Double(session.queue.count), anchor: .leading)
                }
                .clipShape(.capsule)
                .frame(height: 3)
                .accessibilityHidden(true)
        }
        .frame(maxWidth: 720)
    }

    private var direction: String {
        switch content.unit.direction {
        case .hanziToMeaning: content.strings.toMeaning
        case .meaningToHanzi: content.strings.toHanzi
        case .concept: content.strings.concept
        }
    }
}

/// Hosts the AppKit card.
private struct StudyCard: NSViewRepresentable {
    let model: StudyModel
    let content: CardContent
    let isRevealed: Bool

    func makeNSView(context: Context) -> StudyCardView {
        let view = StudyCardView(frame: .zero)
        view.onSpeak = { [model] in model.speakCurrentCard() }
        view.onKey = { [model] key in
            switch key {
            case .space: model.session.isRevealed ? model.choose(.primary) : model.reveal()
            case .one: model.choose(.missed)
            case .two: model.choose(.secondary)
            case .three: model.skip()
            }
        }
        return view
    }

    func updateNSView(_ view: StudyCardView, context: Context) {
        view.update(content, isRevealed: isRevealed)
    }
}

private struct DecisionBar: View {
    let model: StudyModel
    let isRevealed: Bool
    let isReview: Bool

    var body: some View {
        let strings = model.strings
        HStack(spacing: 12) {
            if !isRevealed {
                DecisionButton(title: strings.skip, key: "3") { model.skip() }
                DecisionButton(title: strings.reveal, key: strings.spaceKey, isMain: true) { model.reveal() }
            } else if isReview {
                DecisionButton(title: strings.stillKnown, key: strings.spaceKey, isMain: true) { model.choose(.primary) }
                DecisionButton(title: strings.moveToStudy, key: "2") { model.choose(.secondary) }
            } else {
                DecisionButton(title: strings.missed, key: "1") { model.choose(.missed) }
                DecisionButton(title: strings.recalled, key: strings.spaceKey, isMain: true) { model.choose(.primary) }
                DecisionButton(title: strings.moveToMastered, key: "2") { model.choose(.secondary) }
            }
        }
        .frame(maxWidth: 720)
    }
}

private struct DecisionButton: View {
    let title: String
    let key: String
    var isMain = false
    let action: () -> Void

    var body: some View {
        let label = HStack(spacing: 8) {
            Text(title).fontWeight(.semibold)
            Text(key).font(.caption).opacity(0.7)
        }
        .frame(maxWidth: .infinity)
        .frame(height: 30)

        Group {
            if isMain {
                Button(action: action) { label }.buttonStyle(.glassProminent)
            } else {
                Button(action: action) { label }.buttonStyle(.glass)
            }
        }
        .controlSize(.large)
        .buttonBorderShape(.capsule)
        .accessibilityLabel(title)
    }
}

private struct SessionEnd: View {
    let model: StudyModel

    var body: some View {
        let strings = model.strings
        let tally = model.session.tally
        VStack(spacing: 14) {
            if model.session.queue.isEmpty {
                Text(strings.emptyTitle).font(.title2.weight(.semibold))
                Text(strings.emptyBody).foregroundStyle(Color(nsColor: Theme.muted))
            } else {
                Text(strings.summaryEyebrow).foregroundStyle(Color(nsColor: Theme.muted))
                Text(strings.summaryTitle).font(.largeTitle.weight(.semibold))
                VStack(alignment: .leading, spacing: 6) {
                    Text(strings.summaryPrimary(tally.primary))
                    Text(strings.summarySecondary(tally.secondary))
                    if tally.reviewed > 0 { Text(strings.summaryReviewed(tally.reviewed)) }
                    if tally.skipped > 0 { Text(strings.summarySkipped(tally.skipped)) }
                }
                Button(strings.summaryRestart) { model.startSession() }
                    .buttonStyle(.glassProminent)
                    .controlSize(.extraLarge)
                    .keyboardShortcut(.defaultAction)
            }
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}
