import WidgetKit
import SwiftUI
import ActivityKit

// Contagem regressiva grande na tela bloqueada e na Dynamic Island.
// O relógio corre sozinho (Text com timerInterval), sem o app precisar estar aberto.
// Tarefa 1.6.4 (M3): por padrão exibe apenas resumo genérico; quando o usuário autoriza
// título completo por conta, ainda aplica `.privacySensitive()` para respeitar a privacidade
// da tela bloqueada configurada no iOS.
@main
struct ContagemWidgets: WidgetBundle {
    var body: some Widget { ContagemAoVivoWidget() }
}

private let verde = Color(red: 0.36, green: 0.55, blue: 0.45)

private func textoSeguroLiveActivity(_ attr: ContagemAtributos) -> String {
    if attr.modoPrivado {
        return attr.taskId == "foco" ? "Foco em andamento" : "Contagem em andamento"
    }
    let limpo = attr.titulo.trimmingCharacters(in: .whitespacesAndNewlines)
    return limpo.isEmpty ? "Contagem em andamento" : limpo
}

struct ContagemAoVivoWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: ContagemAtributos.self) { ctx in
            TelaBloqueada(ctx: ctx)
                .activityBackgroundTint(Color.black.opacity(0.55))
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { ctx in
            let faixa = ctx.attributes.inicio...max(ctx.state.fim, ctx.attributes.inicio.addingTimeInterval(1))
            let rotulo = textoSeguroLiveActivity(ctx.attributes)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Label("Contagem", systemImage: "timer").font(.caption).foregroundStyle(.secondary)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text(ctx.attributes.hora).font(.caption).foregroundStyle(.secondary)
                }
                DynamicIslandExpandedRegion(.center) {
                    Text(timerInterval: faixa, countsDown: true)
                        .font(.system(size: 40, weight: .bold, design: .rounded)).monospacedDigit()
                        .multilineTextAlignment(.center)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    if ctx.attributes.modoPrivado {
                        Text(rotulo).font(.headline).lineLimit(1)
                    } else {
                        Text(rotulo).font(.headline).lineLimit(1).privacySensitive()
                    }
                }
            } compactLeading: {
                Image(systemName: "timer").foregroundStyle(verde)
            } compactTrailing: {
                Text(timerInterval: faixa, countsDown: true).monospacedDigit().frame(maxWidth: 64)
            } minimal: {
                Image(systemName: "timer").foregroundStyle(verde)
            }
        }
    }
}

struct TelaBloqueada: View {
    let ctx: ActivityViewContext<ContagemAtributos>
    var body: some View {
        let fim = ctx.state.fim
        let inicio = ctx.attributes.inicio
        let rotulo = textoSeguroLiveActivity(ctx.attributes)
        // Antes do início o relógio fica parado no tempo escolhido; a partir dele, corre sozinho.
        let faixa = inicio...max(fim, inicio.addingTimeInterval(1))
        let hm = DateFormatter()
        let _ = hm.dateFormat = "HH:mm"
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Image(systemName: "timer")
                if ctx.attributes.modoPrivado {
                    Text(rotulo).lineLimit(1)
                } else {
                    Text(rotulo).lineLimit(1).privacySensitive()
                }
                Spacer()
                Text(ctx.attributes.hora).foregroundStyle(.white.opacity(0.75))
            }
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(.white)
            Text(timerInterval: faixa, countsDown: true)
                .font(.system(size: 56, weight: .bold, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(.white)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            ProgressView(timerInterval: faixa, countsDown: true) { EmptyView() } currentValueLabel: { EmptyView() }
                .tint(verde)
            Text("Conta a partir das \(hm.string(from: inicio)) · não se atrase")
                .font(.caption)
                .foregroundStyle(.white.opacity(0.75))
        }
        .padding(16)
    }
}
