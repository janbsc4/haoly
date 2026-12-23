import HaolyCore
import SwiftUI

struct HelpView: View {
    let model: StudyModel

    var body: some View {
        let help = model.strings.help
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                ForEach(help.steps, id: \.title) { step in
                    VStack(alignment: .leading, spacing: 4) {
                        Text(step.title).font(.headline)
                        Text(step.body)
                    }
                }
                Divider()
                Text(help.flow)
                Text(help.account)
            }
            .textSelection(.enabled)
            .padding(28)
        }
        .foregroundStyle(Color.ink)
        .background(Color.paper)
        .frame(minWidth: 420, idealWidth: 520, minHeight: 360, idealHeight: 620)
    }
}
