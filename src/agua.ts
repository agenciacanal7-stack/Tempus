// Copos e garrafas: o tamanho escolhido vira a unidade de registro e de aviso.
export const RECIPIENTES = [
  { ml: 250, nome: 'Copo', icone: '🥛' },
  { ml: 500, nome: 'Garrafa 500 ml', icone: '🧴' },
  { ml: 1000, nome: 'Garrafa 1 L', icone: '🍶' },
  { ml: 1500, nome: 'Garrafa 1,5 L', icone: '🍶' },
  { ml: 2000, nome: 'Garrafa 2 L', icone: '🫙' },
  { ml: 3000, nome: 'Galão 3 L', icone: '🫙' },
];
export const recipiente = (ml: number) => RECIPIENTES.find((r) => r.ml === ml) || { ml, nome: `${ml} ml`, icone: '🥛' };
export const litros = (ml: number) => `${(ml / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} L`;
export const ehGarrafa = (ml: number) => ml >= 500;

// Quanto já deveria ter bebido até agora (8h às 22h, ritmo constante).
export function ritmoAgua(meta: number, bebido: number, agora = new Date()) {
  const min = agora.getHours() * 60 + agora.getMinutes();
  const esperado = Math.round(meta * Math.min(1, Math.max(0, (min - 8 * 60) / (14 * 60))));
  const atras = Math.max(0, esperado - bebido);
  return { esperado, atras, noRitmo: atras <= 100 };
}

// Porções para registrar: copo inteiro/meio, ou partes da garrafa.
export function porcoes(ml: number) {
  if (!ehGarrafa(ml)) return [{ ml, nome: `+ 1 copo (${ml} ml)` }, { ml: Math.round(ml / 2), nome: '+ meio copo' }];
  return [
    { ml: Math.round(ml / 4), nome: `+ ¼ da garrafa (${Math.round(ml / 4)} ml)` },
    { ml: Math.round(ml / 2), nome: `+ ½ garrafa (${Math.round(ml / 2)} ml)` },
    { ml, nome: `+ garrafa inteira (${litros(ml)})` },
  ];
}
