import Foundation
#if canImport(ActivityKit)
import ActivityKit

// Dados da contagem regressiva ao vivo (tela bloqueada e Dynamic Island).
// Usado pelo app (que inicia) e pela extensão do widget (que desenha).
// Tarefa 1.6.4 (M3): quando `modoPrivado == true` (padrão), nenhum título privado
// é gravado nestes atributos — apenas um resumo genérico seguro.
@available(iOS 16.1, *)
public struct ContagemAtributos: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        public var fim: Date
        public init(fim: Date) { self.fim = fim }
    }
    public var titulo: String
    public var hora: String
    public var inicio: Date
    public var taskId: String
    public var modoPrivado: Bool
    public init(titulo: String, hora: String, inicio: Date, taskId: String, modoPrivado: Bool = true) {
        self.titulo = titulo
        self.hora = hora
        self.inicio = inicio
        self.taskId = taskId
        self.modoPrivado = modoPrivado
    }
}
#endif
