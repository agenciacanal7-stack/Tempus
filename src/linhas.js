// Quebra a fala corrida (o reconhecimento do navegador não pontua) em linhas curtas,
// para dar para acompanhar o ditado enquanto grava.
const CORTES = /\s+(?=(?:e também|também|e depois|depois disso|depois|outra coisa|além disso|e aí|aí|então|preciso|eu preciso|tenho que|eu tenho que|quero|eu quero|não posso esquecer|lembrar de|amanhã|hoje|na segunda|na terça|na quarta|na quinta|na sexta|no sábado|no domingo|semana que vem|todo dia|todos os dias)\b)/i;
export function quebrarLinhas(texto, max = 14) {
    const out = [];
    for (const bruto of texto.split(/\n+/)) {
        const pedacos = bruto.trim().split(CORTES).map((p) => p.trim()).filter(Boolean);
        // pedaços muito curtos ("e também", "eu") vão para o começo do próximo
        const juntos = [];
        let resto = '';
        for (const p of pedacos) {
            const atual = resto ? `${resto} ${p}` : p;
            if (atual.split(/\s+/).length < 4) {
                resto = atual;
                continue;
            }
            juntos.push(atual);
            resto = '';
        }
        if (resto) {
            if (juntos.length)
                juntos[juntos.length - 1] += ` ${resto}`;
            else
                juntos.push(resto);
        }
        // linhas ainda longas demais quebram a cada `max` palavras
        for (const j of juntos) {
            const w = j.split(/\s+/);
            for (let i = 0; i < w.length; i += max)
                out.push(w.slice(i, i + max).join(' '));
        }
    }
    return out.map((l) => l.charAt(0).toUpperCase() + l.slice(1));
}
