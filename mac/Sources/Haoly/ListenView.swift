import HaolyCore
import SwiftUI

/// The Listen drills: hear a word, then say which tones, pinyin or meaning it had.
struct ListenView: View {
    @ViewState private var model: ListenModel
    @ViewState private var hasVoice = true
    @FocusState private var hasKeyboard: Bool

    init(app: StudyModel) {
        _model = State(initialValue: ListenModel(app: app))
    }

    private var copy: Strings.Listening { model.app.strings.listening }

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                Picker("", selection: Binding(get: { model.session.kind }, set: { model.start($0) })) {
                    ForEach(DrillKind.allCases, id: \.self) { Text(copy.name($0)) }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .fixedSize()
                // Narrow enough to break into two even lines.
                Text(copy.description).font(.callout).foregroundStyle(Color.muted).frame(maxWidth: 400)
                if !hasVoice { Text(copy.noVoice).font(.callout) }

                if model.app.isMuted {
                    message(copy.muted, button: copy.unmute) {
                        model.app.learner.isMuted = false
                        model.play()
                    }
                } else if model.session.rounds.isEmpty {
                    message(copy.empty, button: model.app.strings.packs.button) { model.app.show(.packs) }
                } else if let round = model.session.current {
                    question(round)
                } else {
                    DrillSummary(model: model, copy: copy)
                }
            }
            .multilineTextAlignment(.center)
            .frame(maxWidth: 620)
            .padding(.horizontal, 32)
            .padding(.vertical, 24)
            .frame(maxWidth: .infinity)
        }
        .focusable()
        .focusEffectDisabled()
        .focused($hasKeyboard)
        .onKeyPress(phases: .down, action: press)
        .task {
            hasKeyboard = true
            hasVoice = await !model.app.learner.voices().isEmpty
        }
        // A new language needs new options.
        .onChange(of: model.app.locale) { model.start(model.session.kind) }
        .onDisappear { model.stop() }
    }

    private func press(_ press: KeyPress) -> KeyPress.Result {
        guard press.modifiers.isDisjoint(with: [.command, .option, .control]), !model.app.isMuted else { return .ignored }
        switch press.key {
        case .space, .return:
            if model.session.current == nil {
                model.start(model.session.kind)
            } else if model.session.isAnswered {
                model.next()
            } else {
                model.play()
            }
        case .delete:
            model.undoPick()
        default:
            guard let number = Int(press.characters), !model.session.isAnswered else { return .ignored }
            if model.session.kind == .tones {
                guard let tone = number == 0 ? .neutral : Tone(rawValue: number) else { return .ignored }
                model.pick(tone)
            } else {
                model.choose(number - 1)
            }
        }
        return .handled
    }

    @ViewBuilder private func question(_ round: DrillRound) -> some View {
        let session = model.session
        VStack(spacing: 6) {
            HStack {
                Text(copy.progress(index: session.index + 1, total: session.rounds.count))
                Spacer()
                Text(copy.name(session.kind))
            }
            .font(.system(size: 12).monospacedDigit())
            .foregroundStyle(Color.muted)
            ProgressView(value: Double(session.index + 1), total: Double(session.rounds.count)).tint(.ink)
        }

        VStack(spacing: 22) {
            Text(copy.prompt(session.kind)).font(.title3.weight(.semibold))
            VStack(spacing: 10) {
                Button { model.play() } label: {
                    Image(systemName: "speaker.wave.2.fill")
                        .font(.system(size: 26))
                        .foregroundStyle(Color.surface)
                        .frame(width: 76, height: 76)
                        .background(Color.raspberry, in: .circle)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(copy.play)
                Button(copy.slow) { model.play(slowly: true) }.buttonStyle(TextButtonStyle())
            }
            switch round.question {
            case .tones(let syllables): ToneQuestion(model: model, syllables: syllables, copy: copy)
            case .choice(let options, let answer): ChoiceQuestion(model: model, options: options, answer: answer)
            }
            if session.isAnswered { answer(round) }
        }
        .padding(28)
        .frame(maxWidth: .infinity)
        .background(Color.surface, in: .rect(cornerRadius: 22))
        .overlay { RoundedRectangle(cornerRadius: 22).stroke(Color.hairline) }

        // Keeps its place, so that answering does not move the card.
        HStack {
            Text(session.wasRight ? copy.correct : copy.wrong)
                .font(.title3.weight(.semibold))
                .foregroundStyle(session.wasRight ? Color.right : Color.wrong)
            Spacer()
            Button { model.next() } label: {
                Text(session.isLast ? copy.finish : copy.next).frame(minWidth: 120)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.extraLarge)
        }
        .opacity(session.isAnswered ? 1 : 0)
        .disabled(!session.isAnswered)
        .accessibilityHidden(!session.isAnswered)
    }

    @ViewBuilder private func answer(_ round: DrillRound) -> some View {
        VStack(spacing: 4) {
            Text(round.item.hanzi).font(Font(Theme.hanziFont(40)))
            Text(round.item.pinyin).font(.title3).foregroundStyle(Color(nsColor: Theme.cinnabarDark))
            Text(round.item.card.meaning[model.app.locale].text).font(.title3.weight(.semibold))
            if case .tones(let syllables) = round.question, syllables.contains(where: { $0.tone != $0.spoken }) {
                Text(copy.sandhi(syllables.writtenAsSpoken)).font(.callout).foregroundStyle(Color.muted).padding(.top, 6)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(18)
        .background(Color.surfaceWarm, in: .rect(cornerRadius: 16))
    }

    private func message(_ text: String, button: String, action: @escaping () -> Void) -> some View {
        VStack(spacing: 16) {
            Text(text).font(.title3)
            Button(button, action: action).buttonStyle(.borderedProminent).controlSize(.extraLarge)
        }
        .padding(.top, 60)
    }
}

extension Color {
    static let right = Color(nsColor: Theme.jade)
    static let wrong = Color(nsColor: Theme.cinnabarDark)
}

private struct ToneQuestion: View {
    let model: ListenModel
    let syllables: [Syllable]
    let copy: Strings.Listening

    var body: some View {
        let session = model.session
        let results = session.isAnswered ? session.toneResults(syllables) : []
        HStack(spacing: 12) {
            ForEach(syllables.indices, id: \.self) { index in
                let pick = session.picks.indices.contains(index) ? session.picks[index] : nil
                let isRight = results.isEmpty ? nil : results[index]
                VStack(spacing: 2) {
                    Text(pick.map(syllables[index].written) ?? syllables[index].base)
                        .font(.title2.weight(.medium))
                        .foregroundStyle(pick == nil ? Color.muted : isRight.map { $0 ? .right : .wrong } ?? .ink)
                    if isRight == false {
                        Text(syllables[index].written(syllables[index].tone)).font(.callout).foregroundStyle(Color.right)
                    }
                }
                .frame(minWidth: 76, minHeight: 58)
                .overlay(alignment: .bottom) {
                    Capsule()
                        .fill(index == session.picks.count && !session.isAnswered ? Color.raspberry : .hairline)
                        .frame(height: 3)
                }
                .accessibilityElement(children: .combine)
                .accessibilityValue(pick.map(copy.name) ?? "")
            }
        }
        HStack(spacing: 10) {
            ForEach(Tone.allCases, id: \.self) { tone in
                Button { model.pick(tone) } label: {
                    VStack(spacing: 4) {
                        ToneContour(tone: tone)
                            .stroke(Color.raspberry, style: StrokeStyle(lineWidth: 2.4, lineCap: .round, lineJoin: .round))
                            .frame(width: 24, height: 24)
                        Text(tone == .neutral ? copy.neutralShort : "\(tone.rawValue)").font(.caption)
                    }
                    .frame(width: 66, height: 60)
                }
                .buttonStyle(TileStyle())
                .accessibilityLabel(copy.name(tone))
            }
        }
        // Beside the tones, which stay in the middle.
        .overlay(alignment: .trailing) {
            Button { model.undoPick() } label: { Image(systemName: "delete.left").frame(width: 48, height: 60) }
                .buttonStyle(TileStyle())
                .accessibilityLabel(copy.undo)
                .opacity(session.picks.isEmpty || session.isAnswered ? 0 : 1)
                .disabled(session.picks.isEmpty)
                .offset(x: 58)
        }
        .disabled(session.isAnswered)
    }
}

private struct ChoiceQuestion: View {
    let model: ListenModel
    let options: [String]
    let answer: Int

    var body: some View {
        let session = model.session
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible())], spacing: 12) {
            ForEach(options.indices, id: \.self) { index in
                Button { model.choose(index) } label: {
                    HStack {
                        Text(options[index]).font(.title3).fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: 8)
                        Text("\(index + 1)").font(.caption).foregroundStyle(Color.muted)
                    }
                    .multilineTextAlignment(.leading)
                    .padding(.horizontal, 16)
                    .frame(maxWidth: .infinity, minHeight: 56)
                }
                .buttonStyle(TileStyle(outline: outline(index, session)))
            }
        }
        .disabled(session.isAnswered)
    }

    private func outline(_ index: Int, _ session: DrillSession) -> Color? {
        guard session.isAnswered else { return nil }
        return index == answer ? .right : index == session.choice ? .wrong : nil
    }
}

/// A flat tile. Cheaper than the system's glass buttons, which redraw what is behind them.
private struct TileStyle: ButtonStyle {
    var outline: Color?

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .contentShape(.rect(cornerRadius: 14))
            .background(configuration.isPressed ? Color.surfaceWarm : .paper, in: .rect(cornerRadius: 14))
            .overlay {
                RoundedRectangle(cornerRadius: 14).stroke(outline ?? .hairline, lineWidth: outline == nil ? 1 : 2)
            }
    }
}

/// Pitch contours on a five-level staff, drawn in the web app's 24 by 24 box.
private struct ToneContour: Shape {
    let tone: Tone

    nonisolated func path(in rect: CGRect) -> Path {
        let points: [(CGFloat, CGFloat)] = switch tone {
        case .first: [(3, 5), (21, 5)]
        case .second: [(3, 13), (21, 5)]
        case .third: [(3, 9), (10, 17), (21, 6)]
        case .fourth: [(3, 4), (21, 20)]
        case .neutral: [(12, 13), (12.1, 13)]
        }
        var path = Path()
        path.addLines(points.map { CGPoint(x: $0 * rect.width / 24, y: $1 * rect.height / 24) })
        return path
    }
}

private struct DrillSummary: View {
    let model: ListenModel
    let copy: Strings.Listening

    var body: some View {
        let session = model.session
        VStack(spacing: 16) {
            Text(copy.summaryEyebrow).foregroundStyle(Color.muted)
            Text(copy.summaryTitle(correct: session.results.count(where: \.self), total: session.rounds.count))
                .font(.largeTitle.weight(.semibold))
            if session.missed.isEmpty {
                Text(copy.summaryPerfect)
            } else {
                Text(copy.summaryReview).font(.headline)
                VStack(spacing: 0) {
                    ForEach(session.missed, id: \.card.id) { item in
                        HStack(spacing: 14) {
                            Button { model.app.learner.speak(item.hanzi) } label: { Image(systemName: "speaker.wave.2.fill") }
                                .buttonStyle(.borderless)
                                .accessibilityLabel("\(copy.play): \(item.hanzi)")
                            Text(item.hanzi).font(Font(Theme.hanziFont(22))).textSelection(.enabled)
                            Text(item.pinyin).foregroundStyle(Color(nsColor: Theme.cinnabarDark))
                            Spacer()
                            Text(item.card.meaning[model.app.locale].text).multilineTextAlignment(.trailing)
                        }
                        .padding(.vertical, 10)
                        Divider()
                    }
                }
            }
            Button(copy.again) { model.start(session.kind) }
                .buttonStyle(.borderedProminent)
                .controlSize(.extraLarge)
        }
        .padding(.top, 20)
    }
}
