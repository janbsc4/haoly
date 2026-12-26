import HaolyCore
import SwiftUI

/// The learner's progress in graphs, like `Stats.tsx`.
struct StatsView: View {
    let model: Learner
    let goToStudy: () -> Void

    /// Until the learner picks one: an account's days can arrive after the window opens.
    @ViewState private var picked: Stats.Range?
    @ViewState private var now = LearnerModel.now

    var body: some View {
        let totals = model.state.totals
        ScrollView {
            if totals.mastered + totals.learning == 0 {
                empty
            } else {
                board(totals)
            }
        }
        .font(.system(size: 14))
        .foregroundStyle(Color.ink)
        .tint(.raspberry)
        .background(Color.paper)
        .frame(minWidth: 680, minHeight: 420)
        // The window can stay around for days.
        .onReceive(NotificationCenter.default.publisher(for: NSWindow.didBecomeKeyNotification)) { _ in now = LearnerModel.now }
    }

    private func board(_ totals: StudyDays.Totals) -> some View {
        let copy = model.strings.stats
        let range = picked ?? model.state.firstStatsRange(now: now)
        let stats = model.state.stats(range, now: now)
        let names = ChartNames(copy: copy, locale: model.locale)
        return VStack(alignment: .leading, spacing: 20) {
            Picker(copy.rangeAria, selection: Binding(get: { range }, set: { picked = $0 })) {
                ForEach(Stats.Range.allCases, id: \.self) { Text(copy.name($0)).tag($0) }
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .controlSize(.large)
            .fixedSize()

            Panel {
                VStack(alignment: .leading, spacing: 8) {
                    headline(copy, totals, stats, range)
                        .font(.system(size: 28, weight: .bold))
                        .tracking(-0.8)
                        .fixedSize(horizontal: false, vertical: true)
                    HStack(spacing: 18) {
                        key(copy.mastered, .raspberry)
                        key(copy.stillLearning, .blush)
                    }
                }
                CurveChart(curve: stats.curve, names: names)
                if let day = stats.estimatedBefore {
                    Text(copy.estimated(before: names.day(day)))
                        .font(.system(size: 13))
                        .foregroundStyle(Color.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            HStack(alignment: .top, spacing: 20) {
                AnsweredPanel(weeks: stats.weeks, names: names)
                RememberedPanel(weeks: stats.weeks, names: names, range: range)
            }
            .fixedSize(horizontal: false, vertical: true)
            packs(copy)
        }
        .padding(EdgeInsets(top: 6, leading: 32, bottom: 32, trailing: 32))
        .frame(maxWidth: 1040)
        .frame(maxWidth: .infinity)
    }

    private func headline(
        _ copy: Strings.Stats, _ totals: StudyDays.Totals, _ stats: Stats, _ range: Stats.Range
    ) -> Text {
        guard totals.mastered > 0 else { return Text(copy.learning(totals.learning)) }
        let know = copy.know(totals.mastered)
        let (all, isEstimated) = (stats.gained == totals.mastered, stats.estimatedBefore != nil)
        // An estimate puts cards later than they were mastered, so it cannot tell that all of them are new.
        guard stats.gained > 0, !(all && isEstimated) else { return Text(know) }
        let more = all ? copy.gainedAll : isEstimated ? copy.gainedAbout(stats.gained) : copy.gained(stats.gained)
        let rest = all ? copy.gainedAllRest(range) : copy.gainedRest(range)
        return Text("\(know), \(Text(more).foregroundStyle(Color.raspberry)) \(rest)")
    }

    private func key(_ name: String, _ color: Color) -> some View {
        HStack(spacing: 7) {
            RoundedRectangle(cornerRadius: 3).fill(color).frame(width: 12, height: 12)
            Text(name)
        }
    }

    private func packs(_ copy: Strings.Stats) -> some View {
        let rows = model.state.packStats(model.units, packs: model.library.packs)
        let finished = rows.count(where: \.isFinished)
        let summary = [
            finished > 0 ? copy.packsFinished(finished) : nil,
            rows.count > finished ? copy.packsStarted(rows.count - finished) : nil,
        ].compactMap { $0 }.joined(separator: ", ")
        let columns = [GridItem(.flexible(), spacing: 32), GridItem(.flexible())]
        return Panel {
            PanelTitle(title: copy.packsTitle, detail: Text(summary + "."))
            LazyVGrid(columns: columns, spacing: 14) {
                ForEach(rows) { row in
                    if let pack = model.library.packs.first(where: { $0.id == row.packId }) {
                        PackRow(pack: pack, row: row, progress: copy.progress(row), locale: model.locale)
                    }
                }
            }
        }
    }

    private var empty: some View {
        let copy = model.strings.stats
        return VStack(spacing: 12) {
            Text("好")
                .font(.custom("PingFangSC-Semibold", fixedSize: 34))
                .foregroundStyle(Color(css: "#7d0c3a"))
                .frame(width: 64, height: 64)
                .background(Color(css: "#ffd23f"), in: .circle)
                .accessibilityHidden(true)
            Text(copy.emptyTitle).font(.title2.weight(.bold))
            Text(copy.emptyBody).foregroundStyle(Color.muted)
            Button(model.strings.goToStudy, action: goToStudy)
                .buttonStyle(.borderedProminent)
                .controlSize(.extraLarge)
                .padding(.top, 8)
        }
        .multilineTextAlignment(.center)
        .padding(56)
        .frame(maxWidth: .infinity)
    }
}

extension Color {
    /// Cards still being learned, beside raspberry for the mastered ones.
    fileprivate static let blush = Color(css: "#f08bb0")
}

private struct Panel<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 14) { content }
            .padding(EdgeInsets(top: 24, leading: 28, bottom: 24, trailing: 28))
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .background(Color.surface, in: .rect(cornerRadius: 24))
            .overlay { RoundedRectangle(cornerRadius: 24).strokeBorder(Color.hairline) }
    }
}

private struct PanelTitle: View {
    let title: String
    let detail: Text

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.system(size: 18, weight: .bold)).accessibilityAddTraits(.isHeader)
            detail.foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct PackRow: View {
    let pack: Pack
    let row: PackStats
    let progress: String
    let locale: AppLocale

    var body: some View {
        HStack(spacing: 12) {
            Text(pack.mark)
                .font(.custom("PingFangSC-Semibold", fixedSize: 18))
                // White would be hard to read on the gold packs.
                .foregroundStyle(Theme.color(pack.colors.body).isLight ? Color.ink : .white)
                .frame(width: 34, height: 34)
                .background(Color(css: pack.colors.body), in: .circle)
                .accessibilityHidden(true)
            VStack(spacing: 6) {
                HStack(spacing: 4) {
                    Text(pack.title[locale]).fontWeight(.semibold).lineLimit(1)
                    Spacer(minLength: 8)
                    if row.isFinished {
                        Image(systemName: "checkmark.circle").foregroundStyle(Color.raspberry).accessibilityHidden(true)
                    }
                    Text(progress).monospacedDigit().foregroundStyle(Color.muted)
                }
                GeometryReader { space in
                    Capsule().fill(Color.surfaceWarm)
                    Capsule().fill(Color.raspberry)
                        .frame(width: space.size.width * CGFloat(row.mastered) / CGFloat(row.total))
                }
                .frame(height: 8)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

extension NSColor {
    fileprivate var isLight: Bool { 0.299 * redComponent + 0.587 * greenComponent + 0.114 * blueComponent > 0.6 }
}

// MARK: - Charts

/// What the charts call their days and weeks.
private struct ChartNames {
    let copy: Strings.Stats
    private let style: Date.FormatStyle

    init(copy: Strings.Stats, locale: AppLocale) {
        self.copy = copy
        style = Date.FormatStyle(
            locale: Locale(identifier: locale == .es ? "es_ES" : "en_GB"), calendar: Calendar(identifier: .gregorian),
            timeZone: .gmt
        )
    }

    func day(_ day: String) -> String { StudyDays.date(day).formatted(style.day().month(.abbreviated)) }
    func month(_ day: String) -> String { StudyDays.date(day).formatted(style.month(.abbreviated)) }

    func week(_ index: Int, of weeks: [Stats.Week]) -> String {
        index == weeks.count - 1 ? copy.thisWeek : copy.week(to: day(weeks[index].end))
    }
}

/// Draws with the size it gets, and knows which item the pointer is over.
private struct Chart<Item: View>: View {
    let height: CGFloat
    let count: Int
    @Binding var pointed: Int?
    /// The item at a horizontal position, which may be out of range.
    let index: (_ x: CGFloat, _ width: CGFloat) -> CGFloat
    let draw: (GraphicsContext, CGSize) -> Void
    /// What VoiceOver reads for each item, since it cannot follow a drawing.
    @ViewBuilder let item: (Int) -> Item

    var body: some View {
        GeometryReader { space in
            Canvas { context, size in draw(context, size) }
                .onContinuousHover { phase in
                    switch phase {
                    case .active(let point):
                        pointed = min(max(Int(index(point.x, space.size.width)), 0), count - 1)
                    case .ended:
                        pointed = nil
                    }
                }
                .accessibilityChildren { ForEach(0..<count, id: \.self) { item($0) } }
        }
        .frame(height: height)
    }
}

extension GraphicsContext {
    fileprivate func label(_ text: String, at point: CGPoint, anchor: UnitPoint) {
        draw(Text(text).font(.system(size: 13)).foregroundStyle(Color.muted), at: point, anchor: anchor)
    }

    fileprivate func value(_ text: String, at point: CGPoint, anchor: UnitPoint) {
        draw(Text(text).font(.system(size: 16, weight: .bold)).foregroundStyle(Color.ink), at: point, anchor: anchor)
    }

    fileprivate func gridLine(from left: CGFloat, to right: CGFloat, y: CGFloat, _ color: Color = .hairline) {
        stroke(Path { $0.addLines([CGPoint(x: left, y: y), CGPoint(x: right, y: y)]) }, with: .color(color))
    }

    fileprivate func dot(_ center: CGPoint, radius: CGFloat, _ color: Color) {
        let circle = Path(ellipseIn: CGRect(x: center.x - radius, y: center.y - radius, width: 2 * radius, height: 2 * radius))
        fill(circle, with: .color(color))
        stroke(circle, with: .color(.surface), lineWidth: 2)
    }
}

/// Mastered cards with those still being learned on top.
private struct CurveChart: View {
    let curve: [Stats.Point]
    let names: ChartNames
    @ViewState private var pointed: Int?

    private static let height: CGFloat = 300

    /// Where things go in a chart this wide.
    private struct Layout {
        let count: Int
        let ticks: [Int]
        let left: CGFloat = 36, top: CGFloat = 14, bottom = CurveChart.height - 28
        let right: CGFloat

        init(_ curve: [Stats.Point], width: CGFloat) {
            count = curve.count
            ticks = Stats.axisTicks(curve.map { $0.mastered + $0.learning }.max() ?? 0)
            right = width - 44
        }

        func x(_ index: Int) -> CGFloat { left + CGFloat(index) / CGFloat(count - 1) * (right - left) }
        func y(_ value: Double) -> CGFloat { bottom - CGFloat(value) / CGFloat(ticks[ticks.count - 1]) * (bottom - top) }
        func y(_ value: Int) -> CGFloat { y(Double(value)) }
    }

    var body: some View {
        Chart(
            height: Self.height, count: curve.count, pointed: $pointed,
            index: { x, width in
                let layout = Layout(curve, width: width)
                return ((x - layout.left) / (layout.right - layout.left) * CGFloat(curve.count - 1)).rounded()
            },
            draw: draw
        ) { index in
            let point = curve[index]
            Text("\(names.day(point.day)): \(point.mastered) \(names.copy.mastered), \(point.learning) \(names.copy.stillLearning)")
        }
        .accessibilityLabel(names.copy.curveAria)
        .overlay {
            GeometryReader { space in
                if let point = pointed.flatMap({ curve.indices.contains($0) ? $0 : nil }) {
                    tip(curve[point], at: point, Layout(curve, width: space.size.width), width: space.size.width)
                }
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
    }

    private func tip(_ point: Stats.Point, at index: Int, _ layout: Layout, width: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text("\(Text(String(point.mastered)).font(.system(size: 15, weight: .bold))) \(names.copy.mastered)")
            Text("\(Text(String(point.learning)).font(.system(size: 15, weight: .bold))) \(names.copy.stillLearning)")
            Text(names.day(point.day))
        }
        .font(.system(size: 13))
        .foregroundStyle(Color.surface)
        .fixedSize()
        .padding(EdgeInsets(top: 8, leading: 12, bottom: 8, trailing: 12))
        .background(Color.ink, in: .rect(cornerRadius: 12))
        .position(
            x: min(max(layout.x(index), 80), width - 80),
            y: max(layout.y(point.mastered + point.learning) - 48, 34)
        )
    }

    private func draw(_ context: GraphicsContext, _ size: CGSize) {
        let layout = Layout(curve, width: size.width)
        for tick in layout.ticks {
            context.gridLine(from: layout.left, to: layout.right, y: layout.y(tick))
            context.label(String(tick), at: CGPoint(x: layout.left - 8, y: layout.y(tick)), anchor: .trailing)
        }
        for (index, text) in dateLabels {
            context.label(
                text, at: CGPoint(x: layout.x(index), y: size.height - 10), anchor: index == 0 ? .leading : .center
            )
        }

        let mastered = curve.enumerated().map { CGPoint(x: layout.x($0), y: layout.y($1.mastered)) }
        let both = curve.enumerated().map { CGPoint(x: layout.x($0), y: layout.y($1.mastered + $1.learning)) }
        let base = [CGPoint(x: layout.right, y: layout.bottom), CGPoint(x: layout.left, y: layout.bottom)]
        context.fill(Path { $0.addLines(mastered + base) }, with: .color(.raspberry))
        context.fill(Path { $0.addLines(both + mastered.reversed()) }, with: .color(.blush))
        context.stroke(Path { $0.addLines(mastered) }, with: .color(.surface), lineWidth: 2)

        // Each number sits beside the middle of its band, but never on top of the other.
        let last = curve[curve.count - 1]
        let masteredY = min(layout.y(Double(last.mastered) / 2), layout.bottom - 6)
        let learningY = min(layout.y(Double(last.mastered) + Double(last.learning) / 2), masteredY - 20)
        for (value, y) in [(last.mastered, masteredY), (last.learning, learningY)] where value > 0 {
            context.value(String(value), at: CGPoint(x: layout.right + 8, y: y), anchor: .leading)
        }

        if let pointed, curve.indices.contains(pointed) {
            let x = layout.x(pointed)
            context.stroke(
                Path { $0.addLines([CGPoint(x: x, y: layout.top), CGPoint(x: x, y: layout.bottom)]) }, with: .color(.ink)
            )
            context.dot(both[pointed], radius: 5, .blush)
            context.dot(mastered[pointed], radius: 5, .raspberry)
        }
    }

    /// Months along a long curve, days along a short one.
    private var dateLabels: [(Int, String)] {
        if curve.count == Stats.Range.fourWeeks.rawValue + 1 {
            return stride(from: 0, to: curve.count, by: 7).map { ($0, names.day(curve[$0].day)) }
        }
        return curve.indices.dropFirst()
            .filter { curve[$0].day.prefix(7) != curve[$0 - 1].day.prefix(7) }
            .map { ($0, names.month(curve[$0].day)) }
    }
}

private let weeklyHeight: CGFloat = 180
private let weeklyBottom = weeklyHeight - 24

extension GraphicsContext {
    fileprivate func weekAxis(_ weeks: [Stats.Week], from left: CGFloat, to right: CGFloat, _ names: ChartNames) {
        label(names.day(weeks[0].end), at: CGPoint(x: left, y: weeklyHeight - 8), anchor: .leading)
        label(names.copy.thisWeek, at: CGPoint(x: right, y: weeklyHeight - 8), anchor: .trailing)
    }
}

private struct AnsweredPanel: View {
    let weeks: [Stats.Week]
    let names: ChartNames
    @ViewState private var pointed: Int?

    private var highest: Int { weeks.map(\.answered).max() ?? 0 }

    var body: some View {
        let copy = names.copy
        Panel {
            if highest == 0 {
                PanelTitle(title: copy.answeredTitle, detail: Text(copy.answeredEmpty))
            } else {
                let shown = min(pointed ?? weeks.count - 1, weeks.count - 1)
                let count = Text(copy.answered(weeks[shown].answered)).fontWeight(.semibold).foregroundStyle(Color.ink)
                PanelTitle(title: copy.answeredTitle, detail: Text("\(count) \(names.week(shown, of: weeks))."))
                Chart(
                    height: weeklyHeight, count: weeks.count, pointed: $pointed,
                    index: { x, width in (x / width * CGFloat(weeks.count)).rounded(.down) },
                    draw: draw
                ) { index in
                    Text("\(names.week(index, of: weeks)): \(copy.answered(weeks[index].answered))")
                }
            }
        }
    }

    private func draw(_ context: GraphicsContext, _ size: CGSize) {
        let slot = size.width / CGFloat(weeks.count)
        let bar = min(24, slot * 0.66)
        let radius = min(4, bar / 2)
        for (index, week) in weeks.enumerated() where week.answered > 0 {
            let height = max(CGFloat(week.answered) / CGFloat(highest) * (weeklyBottom - 8), radius)
            let rect = CGRect(x: CGFloat(index) * slot + (slot - bar) / 2, y: weeklyBottom - height, width: bar, height: height)
            let shape = UnevenRoundedRectangle(topLeadingRadius: radius, topTrailingRadius: radius)
            let isDimmed = pointed != nil && pointed != index
            context.fill(shape.path(in: rect), with: .color(.raspberry.opacity(isDimmed ? 0.4 : 1)))
        }
        context.gridLine(from: 0, to: size.width, y: weeklyBottom, Color(css: "#cdaeba"))
        context.weekAxis(weeks, from: 0, to: size.width, names)
    }
}

private struct RememberedPanel: View {
    let weeks: [Stats.Week]
    let names: ChartNames
    let range: Stats.Range
    @ViewState private var pointed: Int?

    private typealias Known = (index: Int, share: Int)

    /// Weeks without enough answers leave no mark; the line goes from one known week to the next.
    private var known: [Known] { weeks.enumerated().compactMap { index, week in week.remembered.map { (index, $0) } } }

    private static let left: CGFloat = 36
    private func right(_ width: CGFloat) -> CGFloat { width - 24 }

    var body: some View {
        let copy = names.copy
        let weeksKnown = known
        Panel {
            if let first = weeksKnown.first, let last = weeksKnown.last {
                let shown = nearest(weeksKnown) ?? last
                PanelTitle(title: copy.rememberedTitle, detail: detail(first, last, shown))
                Chart(
                    height: weeklyHeight, count: weeks.count, pointed: $pointed,
                    index: { x, width in
                        ((x - Self.left) / (right(width) - Self.left) * CGFloat(weeks.count - 1)).rounded()
                    },
                    draw: { context, size in draw(context, size, weeksKnown, shown) }
                ) { index in
                    if let share = weeks[index].remembered {
                        Text("\(names.week(index, of: weeks)): \(copy.remembered(share))")
                    }
                }
            } else {
                PanelTitle(title: copy.rememberedTitle, detail: Text(copy.rememberedEmpty))
            }
        }
    }

    private func nearest(_ known: [Known]) -> Known? {
        pointed.flatMap { pointed in known.min { abs($0.index - pointed) < abs($1.index - pointed) } }
    }

    private func detail(_ first: Known, _ last: Known, _ shown: Known) -> Text {
        if pointed == nil, last.share > first.share {
            return Text("\(names.copy.rememberedUp(from: first.share, to: last.share)) \(names.copy.gainedInRange(range)).")
        }
        let share = Text(names.copy.remembered(shown.share)).fontWeight(.semibold).foregroundStyle(Color.ink)
        return Text("\(share) \(names.week(shown.index, of: weeks)).")
    }

    private func draw(_ context: GraphicsContext, _ size: CGSize, _ known: [Known], _ shown: Known) {
        let (left, right, top) = (Self.left, right(size.width), CGFloat(26))
        let lowest = known.contains { $0.share < 50 } ? 0 : 50
        let y = { (share: Int) in weeklyBottom - CGFloat(share - lowest) / CGFloat(100 - lowest) * (weeklyBottom - top) }
        let point = { (week: Known) in
            CGPoint(x: left + CGFloat(week.index) / CGFloat(weeks.count - 1) * (right - left), y: y(week.share))
        }
        for share in [lowest, (lowest + 100) / 2, 100] {
            context.gridLine(from: left, to: right, y: y(share))
            context.label(String(share), at: CGPoint(x: left - 8, y: y(share)), anchor: .trailing)
        }
        context.stroke(
            Path { $0.addLines(known.map(point)) }, with: .color(.raspberry),
            style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round)
        )
        let center = point(shown)
        context.dot(center, radius: 6, .raspberry)
        context.value(names.copy.remembered(shown.share), at: CGPoint(x: center.x, y: center.y - 18), anchor: .center)
        context.weekAxis(weeks, from: left, to: right, names)
    }
}
