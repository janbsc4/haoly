import HaolyCore

/// What can be taken back and done again. On the Mac the system keeps this. A class, because
/// going back can clear it on the way.
final class UndoHistory {
    private static let levels = 50
    private var done: [SessionModel.Moment] = []
    private var undone: [SessionModel.Moment] = []

    var canUndo: Bool { !done.isEmpty }
    var canRedo: Bool { !undone.isEmpty }

    /// `moment` is from before an action, or nil when it did nothing.
    func add(_ moment: SessionModel.Moment?) {
        guard let moment else { return }
        done = (done + [moment]).suffix(Self.levels)
        undone = []
    }

    func clear() {
        done = []
        undone = []
    }

    func undo(in session: SessionModel) {
        if let moment = done.popLast() { undone.append(session.goBack(to: moment)) }
    }

    func redo(in session: SessionModel) {
        if let moment = undone.popLast() { done.append(session.goBack(to: moment)) }
    }
}
