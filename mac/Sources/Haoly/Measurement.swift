import AppKit
import HaolyCore

/// Times the app on the Mac it runs on, then writes a JSON report and quits:
///
///     open -n mac/build/Haoly.app --args -measure /tmp/haoly.json -muted YES
///
/// Nothing is saved to the learner's progress while measuring.
final class Measurement {
    private struct Report: Encodable {
        var launchToFirstCardMs = 0.0
        var revealMainThreadMs: [String: Double] = [:]
        var nextCardMainThreadMs: [String: Double] = [:]
        /// Laying out and drawing one face of the next card, while the learner reads this one.
        var prepareFaceMainThreadMs: [String: Double] = [:]
        var displayHz = 0.0
        var framesDuringFlips = 0
        var lateFramesDuringFlips = 0
        var memoryMB = 0.0
        var idleCPUPercent = 0.0
        var cardsThatDoNotFit: [String] = []
        var macOS = ProcessInfo.processInfo.operatingSystemVersionString
    }

    private static let flips = 40

    /// The window to measure, once it is open.
    var model: StudyModel?
    private let library: Library
    private let file: URL
    private var report = Report()
    private var observer: CFRunLoopObserver?
    private var onCommit: (() -> Void)?
    private var frames: [(at: CFTimeInterval, interval: CFTimeInterval)] = []

    init(library: Library, report: URL) {
        self.library = library
        file = report
    }

    func start() {
        // Core Animation commits at order 2,000,000 before the run loop sleeps, so
        // this runs once that turn's changes are on their way to the screen.
        let observer = CFRunLoopObserverCreateWithHandler(
            nil, CFRunLoopActivity.beforeWaiting.rawValue, true, 2_000_001
        ) { [weak self] _, _ in
            MainActor.assumeIsolated { self?.committed() }
        }
        self.observer = observer
        CFRunLoopAddObserver(CFRunLoopGetMain(), observer, .commonModes)
        onCommit = { [weak self] in self?.checkFirstCard() }
    }

    private func committed() {
        onCommit?()
    }

    private func checkFirstCard() {
        guard let model, let card = Self.cardView(), card.window?.isVisible == true, card.visibleFace.content != nil else { return }
        onCommit = nil
        report.launchToFirstCardMs = Self.millisecondsSinceProcessStart()
        Task { await run(card, model) }
    }

    private func run(_ card: StudyCardView, _ model: StudyModel) async {
        card.alwaysFlips = true
        try? await Task.sleep(for: .seconds(1))
        let link = card.displayLink(target: self, selector: #selector(frame))
        link.add(to: .main, forMode: .common)

        var reveals: [Double] = []
        var answers: [Double] = []
        var flips: [ClosedRange<CFTimeInterval>] = []
        for _ in 0..<Self.flips {
            let start = CACurrentMediaTime()
            reveals.append(await timeToCommit { model.reveal() })
            try? await Task.sleep(for: .milliseconds(420))
            flips.append(start...(start + 0.36))
            answers.append(await timeToCommit { model.choose(.primary) })
            try? await Task.sleep(for: .milliseconds(250))
        }
        link.invalidate()

        let during = zip(frames, frames.dropFirst()).filter { pair in flips.contains { $0.contains(pair.1.at) } }
        report.framesDuringFlips = during.count
        report.lateFramesDuringFlips = during.count { $1.at - $0.at > 1.5 * $1.interval }
        report.displayHz = (frames.last.map { 1 / $0.interval } ?? 0).rounded()
        report.revealMainThreadMs = Self.summary(reveals)
        report.nextCardMainThreadMs = Self.summary(answers)
        report.prepareFaceMainThreadMs = Self.summary(await preparations(card, model.locale))
        report.memoryMB = Self.memoryFootprintMB()

        let before = Self.processorSeconds()
        try? await Task.sleep(for: .seconds(5))
        report.idleCPUPercent = (Self.processorSeconds() - before) / 5 * 100

        report.cardsThatDoNotFit = cardsThatDoNotFit(card)
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        do {
            try encoder.encode(report).write(to: file)
        } catch {
            fatalError("Could not write \(file.path): \(error)")
        }
        NSApp.terminate(nil)
    }

    @objc private func frame(_ link: CADisplayLink) {
        frames.append((link.timestamp, link.targetTimestamp - link.timestamp))
    }

    /// Main-thread time from an action until its result is handed to the screen.
    private func timeToCommit(_ action: () -> Void) async -> Double {
        let start = CACurrentMediaTime()
        action()
        await withCheckedContinuation { continuation in
            onCommit = { [weak self] in
                self?.onCommit = nil
                continuation.resume()
            }
        }
        return (CACurrentMediaTime() - start) * 1000
    }

    private func preparations(_ card: StudyCardView, _ locale: AppLocale) async -> [Double] {
        var times: [Double] = []
        for face in offscreenFaces(in: card) {
            for unit in StudyRules.createStudyUnits(library.cards).prefix(Self.flips) {
                times.append(await timeToCommit {
                    face.show(content(unit, locale: locale), in: card.bounds)
                })
                try? await Task.sleep(for: .milliseconds(50))
            }
            face.removeFromSuperview()
        }
        return times
    }

    /// A front and a back that nobody sees, drawn like those of the next card.
    private func offscreenFaces(in card: StudyCardView) -> [CardFaceView] {
        [CardFaceView.Side.front, .back].map { side in
            let face = CardFaceView(side: side, onSpeak: #selector(NSView.layout), target: card)
            face.alphaValue = 0
            card.addSubview(face)
            return face
        }
    }

    private func content(_ unit: StudyUnit, locale: AppLocale) -> CardContent {
        CardContent(
            presentation: -1, unit: unit, packTitle: "", isReview: false, locale: locale,
            strings: library.strings[locale], showsPromptPinyin: true, isMuted: false
        )
    }

    /// Lays out every card in both languages at the smallest window size.
    private func cardsThatDoNotFit(_ card: StudyCardView) -> [String] {
        guard let window = card.window else { return ["no window"] }
        // The sidebar gives way when the window is this narrow.
        (window.contentViewController as? NSSplitViewController)?.splitViewItems.first?.isCollapsed = true
        window.setContentSize(HaolyApp.minimumSize)
        window.layoutIfNeeded()
        let size = card.bounds.size
        let faces = offscreenFaces(in: card)
        return AppLocale.allCases.flatMap { locale in
            StudyRules.createStudyUnits(library.cards).flatMap { unit -> [String] in
                faces.filter { !$0.fits(content(unit, locale: locale), in: size) }
                    .map { "\(unit.key) \(locale.rawValue) \($0.side)" }
            }
        }
    }

    // MARK: System figures

    private static func cardView() -> StudyCardView? {
        func find(in view: NSView) -> StudyCardView? {
            view as? StudyCardView ?? view.subviews.lazy.compactMap(find).first
        }
        return NSApp.windows.lazy.compactMap(\.contentView).compactMap(find).first
    }

    private static func summary(_ values: [Double]) -> [String: Double] {
        let sorted = values.sorted()
        guard let worst = sorted.last else { return [:] }
        return ["median": sorted[sorted.count / 2], "p95": sorted[sorted.count * 95 / 100], "worst": worst]
    }

    private static func millisecondsSinceProcessStart() -> Double {
        var info = kinfo_proc()
        var size = MemoryLayout<kinfo_proc>.stride
        var name = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
        guard sysctl(&name, UInt32(name.count), &info, &size, nil, 0) == 0 else { return -1 }
        let start = info.kp_proc.p_un.__p_starttime
        return (Date.now.timeIntervalSince1970 - Double(start.tv_sec) - Double(start.tv_usec) / 1e6) * 1000
    }

    private static func memoryFootprintMB() -> Double {
        var info = task_vm_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
        let result = withUnsafeMutablePointer(to: &info) { pointer in
            pointer.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
            }
        }
        return result == KERN_SUCCESS ? Double(info.phys_footprint) / 1_048_576 : -1
    }

    private static func processorSeconds() -> Double {
        var usage = rusage()
        getrusage(RUSAGE_SELF, &usage)
        let seconds = { (time: timeval) in Double(time.tv_sec) + Double(time.tv_usec) / 1e6 }
        return seconds(usage.ru_utime) + seconds(usage.ru_stime)
    }
}
