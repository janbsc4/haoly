import HaolyCore
import Observation
import UserNotifications

/// A reminder to study, daily or weekly. macOS itself shows it, so it needs neither
/// the server nor the app to be open.
@Observable
final class Reminders {
    enum Frequency: String, CaseIterable { case daily, weekly }

    private static let id = "study"

    private(set) var frequency = UserDefaults.standard.string(forKey: "reminders").flatMap(Frequency.init)
    private(set) var hour = UserDefaults.standard.object(forKey: "reminderHour") as? Int ?? 19
    /// The learner does not allow notifications from Haoly in System Settings.
    private(set) var isDenied = false

    /// The weekly one comes on the weekday it was chosen.
    func set(_ frequency: Frequency?, hour: Int, copy: Strings.Reminders) async {
        let center = UNUserNotificationCenter.current()
        self.hour = hour
        UserDefaults.standard.set(hour, forKey: "reminderHour")
        guard let frequency else {
            center.removePendingNotificationRequests(withIdentifiers: [Self.id])
            return remember(nil)
        }
        isDenied = await (try? center.requestAuthorization(options: [.alert, .sound])) != true
        guard !isDenied else { return remember(nil) }

        let content = UNMutableNotificationContent()
        content.title = copy.messageTitle
        content.body = copy.messageBody
        content.sound = .default
        var time = DateComponents(hour: hour)
        if frequency == .weekly { time.weekday = Calendar.current.component(.weekday, from: .now) }
        let trigger = UNCalendarNotificationTrigger(dateMatching: time, repeats: true)
        do {
            try await center.add(UNNotificationRequest(identifier: Self.id, content: content, trigger: trigger))
            remember(frequency)
        } catch {
            isDenied = true
            remember(nil)
        }
    }

    private func remember(_ frequency: Frequency?) {
        self.frequency = frequency
        UserDefaults.standard.set(frequency?.rawValue, forKey: "reminders")
    }
}
