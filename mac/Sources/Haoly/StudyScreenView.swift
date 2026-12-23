import AppKit
import HaolyCore
import SwiftUI

/// Everything below the toolbar: progress, the card and the answer buttons.
/// Its views stay for the whole session and only change what differs.
final class StudyScreenView: NSView {
    let card = StudyCardView(frame: .zero)
    private let model: StudyModel
    private let warning = NSTextField(wrappingLabelWithString: "")
    private let header = SessionHeaderView(frame: .zero)
    private let decisions: DecisionBarView
    /// Seen once per session, so it is built only when needed.
    private var sessionEnd: NSView?

    init(model: StudyModel) {
        self.model = model
        decisions = DecisionBarView(model: model)
        super.init(frame: .zero)
        wantsLayer = true
        warning.textColor = Theme.cinnabarDark
        warning.isHidden = true
        subviews = [warning, header, card, decisions]

        card.onSpeak = { model.speakCurrentCard() }
        card.onKey = { key in
            switch key {
            case .space: model.session.isRevealed ? model.choose(.primary) : model.reveal()
            case .one: model.choose(.missed)
            case .two: model.choose(.secondary)
            case .three: model.skip()
            }
        }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not used from a nib") }

    override var isFlipped: Bool { true }

    func show(_ content: CardContent?, session: StudySession, savingFailed: Bool) {
        if savingFailed == warning.isHidden {
            warning.isHidden = !savingFailed
            needsLayout = true
        }
        if savingFailed { warning.stringValue = model.strings.storageWarning }
        for view in [header, card, decisions] where view.isHidden != (content == nil) {
            view.isHidden = content == nil
        }

        guard let content else { return showSessionEnd() }
        sessionEnd?.removeFromSuperview()
        sessionEnd = nil
        header.show(content, session: session)
        decisions.show(!session.isRevealed ? .question : content.isReview ? .review : .answer, strings: content.strings)
        card.update(content, isRevealed: session.isRevealed)
    }

    private func showSessionEnd() {
        guard sessionEnd == nil else { return }
        let view = NSHostingView(rootView: SessionEnd(model: model))
        view.frame = bounds
        view.autoresizingMask = [.width, .height]
        addSubview(view)
        sessionEnd = view
    }

    // MARK: Layout

    override func layout() {
        super.layout()
        let width = min(720, bounds.width - 56)
        let x = ((bounds.width - width) / 2).rounded()
        let warningHeight = warning.isHidden
            ? 0 : (warning.cell?.cellSize(forBounds: NSRect(x: 0, y: 0, width: width, height: 200)).height ?? 0) + 12
        let around = warningHeight + SessionHeaderView.height + 14 + 14 + DecisionBarView.height + 24
        let cardHeight = min(680, bounds.height - around)

        var y = ((bounds.height - around - cardHeight) / 2).rounded()
        func place(_ view: NSView, height: CGFloat, spacing: CGFloat) {
            view.frame = NSRect(x: x, y: y, width: width, height: height)
            y += height + spacing
        }
        place(warning, height: warningHeight, spacing: 0)
        place(header, height: SessionHeaderView.height, spacing: 14)
        place(card, height: cardHeight, spacing: 14)
        place(decisions, height: DecisionBarView.height, spacing: 0)
    }
}

/// "Card 3 of 51", what is asked, and how far the session is.
private final class SessionHeaderView: NSView {
    static let height: CGFloat = 27

    private let progress = NSTextField(labelWithString: "")
    private let direction = NSTextField(labelWithString: "")
    private let track = NSView()
    private let bar = NSView()
    private var share: CGFloat = 0

    override init(frame: NSRect) {
        super.init(frame: frame)
        for (field, alignment) in [(progress, NSTextAlignment.left), (direction, .right)] {
            field.font = .monospacedDigitSystemFont(ofSize: 12, weight: .regular)
            field.textColor = Theme.muted
            field.alignment = alignment
        }
        for (view, color) in [(track, Theme.border), (bar, Theme.ink)] {
            view.wantsLayer = true
            view.layer?.backgroundColor = color.cgColor
            view.layer?.cornerRadius = 1.5
        }
        subviews = [progress, direction, track, bar]
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not used from a nib") }

    override var isFlipped: Bool { true }

    func show(_ content: CardContent, session: StudySession) {
        set(progress, content.strings.progress(index: session.index + 1, total: session.queue.count))
        let asked = switch content.unit.direction {
        case .hanziToMeaning: content.strings.toMeaning
        case .meaningToHanzi: content.strings.toHanzi
        case .concept: content.strings.concept
        }
        set(direction, asked)
        let share = CGFloat(session.index + 1) / CGFloat(session.queue.count)
        guard share != self.share else { return }
        self.share = share
        needsLayout = true
    }

    private func set(_ field: NSTextField, _ text: String) {
        if field.stringValue != text { field.stringValue = text }
    }

    override func layout() {
        super.layout()
        let half = bounds.width / 2
        progress.frame = NSRect(x: 0, y: 0, width: half, height: 16)
        direction.frame = NSRect(x: half, y: 0, width: half, height: 16)
        track.frame = NSRect(x: 0, y: 24, width: bounds.width, height: 3)
        bar.frame = NSRect(x: 0, y: 24, width: max(3, bounds.width * share), height: 3)
    }
}

/// The answer buttons. All three sets exist from the start and take turns.
private final class DecisionBarView: NSView {
    enum Step: CaseIterable { case question, answer, review }

    static let height: CGFloat = 46

    private let rows: [Step: [PillButton]]
    private var shown: (step: Step, language: String)?

    init(model: StudyModel) {
        rows = [
            .question: [
                PillButton { model.skip() },
                PillButton(isMain: true) { model.reveal() },
            ],
            .answer: [
                PillButton { model.choose(.missed) },
                PillButton(isMain: true) { model.choose(.primary) },
                PillButton { model.choose(.secondary) },
            ],
            .review: [
                PillButton(isMain: true) { model.choose(.primary) },
                PillButton { model.choose(.secondary) },
            ],
        ]
        super.init(frame: .zero)
        subviews = rows.values.flatMap(\.self)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not used from a nib") }

    func show(_ step: Step, strings: Strings) {
        if shown?.language != strings.language {
            let titles: [Step: [(String, String)]] = [
                .question: [(strings.skip, "3"), (strings.reveal, strings.spaceKey)],
                .answer: [
                    (strings.missed, "1"), (strings.recalled, strings.spaceKey), (strings.moveToMastered, "2"),
                ],
                .review: [(strings.stillKnown, strings.spaceKey), (strings.moveToStudy, "2")],
            ]
            for (step, buttons) in rows {
                for (button, (title, key)) in zip(buttons, titles[step] ?? []) { button.setTitle(title, key: key) }
            }
        }
        if shown?.step != step {
            for (candidate, buttons) in rows {
                for button in buttons { button.isHidden = candidate != step }
            }
        }
        shown = (step, strings.language)
    }

    override func layout() {
        super.layout()
        let gap: CGFloat = 12
        for buttons in rows.values {
            let width = (bounds.width - gap * CGFloat(buttons.count - 1)) / CGFloat(buttons.count)
            for (index, button) in buttons.enumerated() {
                button.frame = NSRect(x: CGFloat(index) * (width + gap), y: 0, width: width, height: bounds.height)
            }
        }
    }
}

/// The web app's pill button, with the key that presses it.
private final class PillButton: NSButton {
    private let isMain: Bool
    private let perform: () -> Void

    init(isMain: Bool = false, perform: @escaping () -> Void) {
        self.isMain = isMain
        self.perform = perform
        super.init(frame: .zero)
        isBordered = false
        setButtonType(.momentaryChange)
        // The card keeps the keyboard, so Space always answers it.
        refusesFirstResponder = true
        target = self
        action = #selector(press)
        wantsLayer = true
        layer?.backgroundColor = (isMain ? Theme.primary : Theme.surface).cgColor
        layer?.borderColor = Theme.primary.cgColor
        layer?.borderWidth = 1
        layer?.cornerRadius = DecisionBarView.height / 2
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not used from a nib") }

    func setTitle(_ title: String, key: String) {
        let color = isMain ? Theme.surface : Theme.primary
        let text = NSMutableAttributedString(string: title, attributes: [
            .font: NSFont.systemFont(ofSize: 14, weight: .semibold), .foregroundColor: color,
        ])
        text.append(NSAttributedString(string: "  \(key)", attributes: [
            .font: NSFont.systemFont(ofSize: 11), .foregroundColor: color.withAlphaComponent(0.75),
        ]))
        attributedTitle = text
        setAccessibilityLabel(title)
    }

    override var isHighlighted: Bool {
        didSet { alphaValue = isHighlighted ? 0.7 : 1 }
    }

    @objc private func press() { perform() }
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
        .foregroundStyle(Color(nsColor: Theme.ink))
        .tint(Color(nsColor: Theme.primary))
    }
}
