import HaolyCore
import SwiftUI

struct HelpView: View {
    let model: Learner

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
                VStack(alignment: .leading, spacing: 4) {
                    Text(model.locale.text("En el trackpad", "On the trackpad")).font(.headline)
                    Text(model.locale.text(
                        "Desliza dos dedos hacia un lado para ver la respuesta. Después, hacia la derecha si la sabías o hacia la izquierda si no. ⌘Z deshace la última respuesta.",
                        "Swipe sideways with two fingers to see the answer. Then swipe right if you got it, or left if you missed it. ⌘Z takes back the last answer."
                    ))
                }
                VStack(alignment: .leading, spacing: 4) {
                    Text(model.locale.text("Con el ratón", "With the mouse")).font(.headline)
                    Text(model.locale.text(
                        "Arrastra una tarjeta a Estudiar, Dominadas o Favoritas en la barra lateral para moverla ahí, o a Léi para preguntar por ella. También puedes arrastrar un sobre cerrado a Estudiar, y el chino de una tarjeta a otra app.",
                        "Drag a card to Study, Mastered or Favorites in the sidebar to move it there, or to Léi to ask about it. You can also drag a sealed envelope to Study, and a card’s Chinese to another app."
                    ))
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
        .frame(minWidth: 420, minHeight: 360)
    }
}
