import HaolyCore
import SwiftUI

/// What takes the card's place when there is none: a finished session, or an empty view.
struct SessionEndView: View {
    @Bindable var model: StudyModel

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                if model.session.queue.isEmpty {
                    empty
                } else {
                    summary
                }
            }
            .multilineTextAlignment(.center)
            .frame(maxWidth: 520)
            .padding(40)
            .frame(maxWidth: .infinity)
        }
        .defaultScrollAnchor(.center)
        .buttonStyle(.bordered)
        .controlSize(.extraLarge)
        .sheet(item: $model.packToOpen) { OpenPackView(model: model, pack: $0) }
    }

    private var strings: Strings { model.strings }
    private var view: StudyView { model.session.view }

    @ViewBuilder private var summary: some View {
        Text(strings.summary.eyebrow).foregroundStyle(Color.muted)
        Text(strings.summary.titles[view]).font(.largeTitle.weight(.semibold))
        VStack(alignment: .leading, spacing: 6) {
            ForEach(results, id: \.self) { Text($0) }
        }
        let remaining = model.counts[.study] ?? 0
        if view == .study, remaining > 0 {
            Text(strings.summary.remaining(remaining) + ".").foregroundStyle(Color.muted)
        }
        if view == .study, let pack = model.suggestedPack { suggestion(pack) }
        HStack(spacing: 12) {
            if view != .study || remaining > 0 {
                mainButton(strings.summary.restarts[view]) { model.restartSession() }
            }
            if view == .study {
                Button(strings.empty.viewMastered) { model.show(.study(.mastered)) }
            } else {
                Button(strings.goToStudy) { model.show(.study(.study)) }
            }
        }
        .padding(.top, 8)
    }

    private var results: [String] {
        let tally = model.session.tally
        let labels = strings.summary
        switch view {
        case .study:
            var lines = [labels.keptInStudy(tally.primary), labels.movedToMastered(tally.secondary)]
            if tally.reviewed > 0 { lines.append(labels.reviewed(tally.reviewed)) }
            if tally.skipped > 0 { lines.append(labels.skipped(tally.skipped)) }
            return lines
        case .mastered:
            return [labels.stayedMastered(tally.primary), labels.movedToStudy(tally.secondary)]
        case .favorites:
            return [labels.practiced(tally.primary + tally.secondary)]
        }
    }

    private func suggestion(_ pack: Pack) -> some View {
        HStack(spacing: 20) {
            PackEnvelope(pack: pack, width: 96)
            VStack(alignment: .leading, spacing: 6) {
                Text(strings.summary.suggestion).font(.caption).foregroundStyle(Color.muted)
                Text(pack.title[model.locale]).font(.title3.weight(.semibold))
                Text(pack.description[model.locale]).foregroundStyle(Color.muted)
                Button(pack.confirmOpen[model.locale]) { model.packToOpen = pack }.controlSize(.large)
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(20)
        .background(Color.surface, in: .rect(cornerRadius: 20))
        .padding(.top, 8)
    }

    @ViewBuilder private var empty: some View {
        if model.filter.isActive {
            Text(strings.empty.filtered).font(.title2.weight(.semibold))
            mainButton(strings.filters.clear) { model.apply(CardFilter()) }
        } else {
            let message = strings.empty[view]
            Text(message.title).font(.title2.weight(.semibold))
            if let body = message.body { Text(body).foregroundStyle(Color.muted) }
            HStack(spacing: 12) {
                if view == .study {
                    mainButton(strings.packs.button) { model.show(.packs) }
                    Button(strings.empty.viewMastered) { model.show(.study(.mastered)) }
                } else {
                    mainButton(strings.goToStudy) { model.show(.study(.study)) }
                }
            }
        }
    }

    private func mainButton(_ title: String, action: @escaping () -> Void) -> some View {
        Button(title, action: action).buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction)
    }
}
