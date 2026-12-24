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
        card.chineseOnShow = { model.chineseOnShow }
        card.makeDrag = { DraggedCard(model) }
        card.swipeTitle = { direction in
            switch direction {
            case .right: model.title(of: .primary)
            case .left: model.session.offersMissed ? model.title(of: .missed) : nil
            }
        }
        card.onSwipe = { direction in
            guard model.session.isRevealed else { return model.reveal() }
            model.choose(direction == .right ? .primary : .missed)
        }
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

    /// The whole screen takes swipes, so that nobody has to aim at the card.
    override func scrollWheel(with event: NSEvent) {
        if card.isHidden || !card.follow(event) { super.scrollWheel(with: event) }
    }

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
        decisions.show(session, strings: content.strings)
        card.update(content, isRevealed: session.isRevealed)
    }

    private func showSessionEnd() {
        guard sessionEnd == nil else { return }
        let view = hosting(SessionEndView(model: model))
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
        let around = warningHeight + SessionHeaderView.height + 14 + 14 + DecisionBarView.height + 12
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

/// The answer buttons, and below them the optional move to another view. Every set of
/// buttons exists from the start and they take turns.
private final class DecisionBarView: NSView {
    private enum Step: CaseIterable { case question, questionWithoutSkip, rating, review, keeping }

    static let buttonHeight: CGFloat = 46
    static let height = buttonHeight + 8 + MoveButton.height

    private let model: StudyModel
    private let rows: [Step: [PillButton]]
    private let move: MoveButton
    private var shown: Step?

    init(model: StudyModel) {
        self.model = model
        rows = [
            .question: [
                PillButton(key: "3") { model.skip() },
                PillButton(isMain: true) { model.reveal() },
            ],
            .questionWithoutSkip: [
                PillButton(isMain: true) { model.reveal() },
            ],
            .rating: [
                PillButton(key: "1") { model.choose(.missed) },
                PillButton(isMain: true) { model.choose(.primary) },
            ],
            // Whether a mastered card still is: here moving it to Study is one of the answers.
            .review: [
                PillButton(key: "2") { model.choose(.secondary) },
                PillButton(isMain: true) { model.choose(.primary) },
            ],
            .keeping: [
                PillButton(isMain: true) { model.choose(.primary) },
            ],
        ]
        move = MoveButton(key: "2") { model.choose(.secondary) }
        super.init(frame: .zero)
        subviews = rows.values.flatMap(\.self) + [move]
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not used from a nib") }

    override var isFlipped: Bool { true }

    func show(_ session: StudySession, strings: Strings) {
        let step: Step = switch (session.isRevealed, session.offersMissed) {
        case (false, _): session.offersSkip ? .question : .questionWithoutSkip
        case (true, true): .rating
        case (true, false): session.isReview ? .review : .keeping
        }
        let titles = switch step {
        case .question: [strings.skip, strings.reveal]
        case .questionWithoutSkip: [strings.reveal]
        case .rating: [model.title(of: .missed), model.title(of: .primary)]
        case .review: [model.title(of: .secondary), model.title(of: .primary)]
        case .keeping: [model.title(of: .primary)]
        }
        for (button, title) in zip(rows[step] ?? [], titles) { button.setTitle(title, spaceKey: strings.spaceKey) }
        let offersMove = step == .rating || step == .keeping
        if offersMove, move.show(model.title(of: .secondary), to: session.isMastered(in: model.state) ? .study : .mastered) {
            needsLayout = true
        }
        if move.isHidden == offersMove { move.isHidden = !offersMove }

        guard shown != step else { return }
        shown = step
        for (candidate, buttons) in rows {
            for button in buttons { button.isHidden = candidate != step }
        }
    }

    override func layout() {
        super.layout()
        let gap: CGFloat = 12
        for buttons in rows.values {
            let width = (bounds.width - gap * CGFloat(buttons.count - 1)) / CGFloat(buttons.count)
            for (index, button) in buttons.enumerated() {
                button.frame = NSRect(x: CGFloat(index) * (width + gap), y: 0, width: width, height: Self.buttonHeight)
            }
        }
        let width = move.fittingWidth
        move.frame = NSRect(
            x: ((bounds.width - width) / 2).rounded(), y: bounds.height - MoveButton.height,
            width: width, height: MoveButton.height
        )
    }
}

/// The web app's pill button, with the key that presses it.
private final class PillButton: NSButton {
    private let isMain: Bool
    /// Nil for the space bar, whose name depends on the language.
    private let key: String?
    private let perform: () -> Void

    init(isMain: Bool = false, key: String? = nil, perform: @escaping () -> Void) {
        self.isMain = isMain
        self.key = key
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
        layer?.cornerRadius = DecisionBarView.buttonHeight / 2
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not used from a nib") }

    func setTitle(_ title: String, spaceKey: String) {
        guard accessibilityLabel() != title else { return }
        let color = isMain ? Theme.surface : Theme.primary
        let text = NSMutableAttributedString(string: title, attributes: [
            .font: NSFont.systemFont(ofSize: 14, weight: .semibold), .foregroundColor: color,
        ])
        text.append(NSAttributedString(string: "  \(key ?? spaceKey)", attributes: [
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

/// Moves the card to Mastered or back to Study. Quieter than the answers, because nobody
/// has to choose it to go on.
private final class MoveButton: NSButton {
    static let height: CGFloat = 26

    private let key: String
    private let perform: () -> Void

    init(key: String, perform: @escaping () -> Void) {
        self.key = key
        self.perform = perform
        super.init(frame: .zero)
        isBordered = false
        setButtonType(.momentaryChange)
        // The card keeps the keyboard, so Space always answers it.
        refusesFirstResponder = true
        target = self
        action = #selector(press)
        imagePosition = .imageLeading
        imageHugsTitle = true
        symbolConfiguration = .init(pointSize: 12, weight: .medium)
        contentTintColor = Theme.muted
        wantsLayer = true
        layer?.cornerRadius = Self.height / 2
        addTrackingArea(NSTrackingArea(
            rect: .zero, options: [.mouseEnteredAndExited, .activeInActiveApp, .inVisibleRect], owner: self
        ))
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not used from a nib") }

    var fittingWidth: CGFloat { intrinsicContentSize.width.rounded(.up) + 28 }

    /// Returns whether it changed, and its width with it.
    func show(_ title: String, to view: StudyView) -> Bool {
        guard accessibilityLabel() != title else { return false }
        // The symbol that the view has in the sidebar.
        image = NSImage(systemSymbolName: Screen.study(view).symbol, accessibilityDescription: nil)
        let text = NSMutableAttributedString(string: " \(title)", attributes: [
            .font: NSFont.systemFont(ofSize: 13, weight: .medium), .foregroundColor: Theme.muted,
        ])
        text.append(NSAttributedString(string: "  \(key)", attributes: [
            .font: NSFont.systemFont(ofSize: 11), .foregroundColor: Theme.muted.withAlphaComponent(0.75),
        ]))
        attributedTitle = text
        setAccessibilityLabel(title)
        return true
    }

    override var isHighlighted: Bool {
        didSet { alphaValue = isHighlighted ? 0.7 : 1 }
    }

    override func viewDidHide() {
        super.viewDidHide()
        layer?.backgroundColor = nil
    }

    override func mouseEntered(with event: NSEvent) { layer?.backgroundColor = Theme.surfaceWarm.cgColor }
    override func mouseExited(with event: NSEvent) { layer?.backgroundColor = nil }

    @objc private func press() { perform() }
}
