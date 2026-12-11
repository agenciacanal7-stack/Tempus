// Cada lista tem seu clima: uma cor suave e um ícone. Nomes conhecidos ganham ícone próprio.
const ICONES: [RegExp, string][] = [
  [/trabalho|carisma|cliente|reuni|empresa|ag[eê]ncia/i, '💼'],
  [/casa|lar|limpe/i, '🏠'],
  [/sa[uú]de|m[eé]dic|rem[eé]dio|cuidado/i, '🌿'],
  [/academia|treino|gin[aá]s/i, '🏃'],
  [/estud|curso|faculdade|ler|livro/i, '📚'],
  [/compra|mercado/i, '🛒'],
  [/financ|conta|banco|pagar|dinheiro/i, '💰'],
  [/fam[ií]lia|filh|m[aã]e|pai/i, '👨‍👩‍👧'],
  [/ideia|projeto|criativ/i, '💡'],
  [/viagem|viajar/i, '🧳'],
  [/pessoal|eu\b/i, '🙂'],
];
const CORES = ['#6F8F7A', '#6E8FB0', '#B08A5C', '#8C7AA8', '#B07A6E', '#5E9A9A', '#9A8F5E'];

export function listaVisual(nome?: string | null): { icone: string; cor: string } {
  const n = (nome || 'Geral').trim();
  if (n === 'Geral' || n === 'Todas') return { icone: n === 'Todas' ? '✳️' : '📥', cor: 'var(--muted)' };
  const icone = ICONES.find(([r]) => r.test(n))?.[1] || '🔹';
  let h = 0;
  for (const c of n.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return { icone, cor: CORES[h % CORES.length] };
}
