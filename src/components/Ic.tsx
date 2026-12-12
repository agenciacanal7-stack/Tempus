import type { ReactNode } from 'react';

// Ícones de traço fino no lugar dos emojis pesados. Cada um tem a cor do seu assunto.
// Uso: <Ic e="💧" /> ou comIcone('💧 Água'). Emoji sem desenho aparece como emoji mesmo.
const AZUL = '#4A90C2', AZUL2 = '#5E7FB0', VERDE = '#4F8A68', ROXO = '#8C7AA8', OURO = '#C99A3A', SOL = '#D9962B', CORAL = '#C8664C', ROSA = '#C26A8A', CINZA = '#7D8699', MADEIRA = '#9A7B5C', FOGO = '#DE7432';
const sunrise = 'M3 19h18M7 19a5 5 0 0 1 10 0M12 4v6M9 7l3-3 3 3M4.5 13.5l1.5 1M19.5 13.5l-1.5 1';
const nota = 'M6 3h9l4 4v14H6zM9 11h7M9 15h7M9 7h3';
const relogio = 'M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9v4l2.5 2M10 2h4';
const busca = 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L20 20';
const estrela = 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z';
const musica = 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z';
const carta = 'M3 6h18v12H3zM3 7l9 6 9-6';
const coracao = 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z';
const sacola = 'M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2';
const folha = 'M5 20c0-9 6-15 15-16-1 10-7 16-15 16zM5 20l7-7';
const brilho = 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 3v4M17 5h4';
const MAPA: Record<string, [string, string]> = {
  '💧': ['M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z', AZUL],
  '💊': ['M10.5 3.5a5 5 0 0 1 7 7l-7 7a5 5 0 0 1-7-7zM7 10l7 7', ROSA],
  '🌙': ['M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z', ROXO],
  '✨': [brilho, OURO], '✦': [brilho, OURO],
  '📅': ['M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', AZUL2], '🗓️': ['M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', AZUL2],
  '🗝️': ['M8 15a4 4 0 1 1 3.4-6.1H21M18 9v3M15 9v2', OURO],
  '🏆': ['M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3', OURO],
  '🌱': ['M12 21v-9M12 12c0-4-3-6-7-6 0 4 3 6 7 6zM12 12c0-3 2-5 6-5 0 3-2 5-6 5z', VERDE],
  '☀️': ['M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5', SOL],
  '🚀': ['M14 4c3 0 6 3 6 6l-7 7-6-6zM9 15l-4 4M7 13l-3 1M11 17l-1 3M15.5 8.5h.01', CORAL],
  '🔊': ['M4 9h4l5-4v14l-5-4H4zM17 9a4 4 0 0 1 0 6M19.5 6.5a8 8 0 0 1 0 11', VERDE],
  '🎁': ['M4 10h16v10H4zM3 7h18v3H3zM12 7v13M12 7c-2-4-6-3-5 0M12 7c2-4 6-3 5 0', CORAL],
  '🌧️': ['M7 15a4 4 0 1 1 1-7.9A5 5 0 0 1 18 9a3 3 0 0 1 0 6zM8 18l-1 2M12 18l-1 2M16 18l-1 2', AZUL2],
  '🪜': ['M7 3v18M17 3v18M7 7h10M7 12h10M7 17h10', MADEIRA],
  '🚪': ['M6 21V4h10v17M3 21h18M13 12h.01', MADEIRA],
  '🗂️': ['M3 7h6l2 2h10v10H3z', CINZA],
  '🔎': [busca, AZUL2], '🔍': [busca, AZUL2], '🕵️': [busca, AZUL2],
  '📝': [nota, ROXO], '🗒️': [nota, ROXO],
  '🎯': ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 11.5v1', CORAL],
  '🎉': ['M4 20l4-11 7 7zM14 4l1 2M19 9l2-1M17 5l2-2M12 9c1-2 3-3 5-2', SOL],
  '🎂': ['M4 12h16v8H4zM4 15c2 1.5 4 1.5 6 0s4-1.5 6 0 4 1.5 4 0M8 12V9M12 12V9M16 12V9M8 6v.01M12 6v.01M16 6v.01', CORAL],
  '🌊': ['M3 12c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 17c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 7c2-2 4-2 6 0s4 2 6 0 4-2 6 0', AZUL],
  '⏳': ['M6 3h12M6 21h12M7 3c0 6 10 6 10 9s-10 3-10 9M17 3c0 6-10 6-10 9s10 3 10 9', MADEIRA],
  '⏱️': [relogio, VERDE], '⏰': [relogio, VERDE], '🕒': [relogio, VERDE], '🕰️': [relogio, VERDE],
  '🙅': ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM6 6l12 12', CINZA],
  '🔥': ['M12 21c-4 0-7-3-7-7 0-4 4-6 4-10 3 2 4 4 4 6 1-1 2-2 2-4 2 2 4 5 4 8 0 4-3 7-7 7z', FOGO],
  '🔒': ['M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4', CINZA],
  '🔓': ['M6 11h12v10H6zM8 11V7a4 4 0 0 1 7.5-2', VERDE],
  '🔁': ['M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4', VERDE],
  '📷': ['M4 8h4l2-3h4l2 3h4v12H4zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z', AZUL2],
  '📍': ['M12 21s7-6 7-12a7 7 0 0 0-14 0c0 6 7 12 7 12zM12 7a2 2 0 1 0 0 4 2 2 0 0 0 0-4z', CORAL],
  '💬': ['M4 5h16v11H9l-5 4z', AZUL2],
  '💡': ['M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z', SOL],
  '🎲': ['M4 4h16v16H4zM8.5 8.5h.01M15.5 15.5h.01M12 12h.01M15.5 8.5h.01M8.5 15.5h.01', ROXO],
  '🌿': [folha, VERDE], '🍃': [folha, VERDE], '🧘': [folha, VERDE],
  '🌅': [sunrise, SOL], '🌄': [sunrise, SOL],
  '⭐': [estrela, SOL], '🌠': [estrela, SOL],
  '🫶': [coracao, ROSA],
  '🪙': ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM14.5 9h-3.5a1.5 1.5 0 0 0 0 3h2a1.5 1.5 0 0 1 0 3H9.5M12 7v2M12 15v2', OURO],
  '🧭': ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15 9l-2 5-4 1 2-5z', AZUL2],
  '🗑️': ['M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', CINZA],
  '📬': [carta, ROSA], '💌': [carta, ROSA],
  '📚': ['M5 4h4v16H5zM10 4h4v16h-4zM15 5l3.5-1 3 15-3.5 1z', ROXO],
  '💪': ['M13 3L5 14h6l-1 7 8-11h-6z', FOGO],
  '👉': ['M5 12h14M13 6l6 6-6 6', VERDE],
  '🏃': ['M14 6a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM9 21l3-6 3 2v4M6 12l3-3 4 1 2 3h3', VERDE],
  '🎵': [musica, ROXO], '📼': [musica, ROXO], '🎶': [musica, ROXO],
  '🎬': ['M4 5h16v14H4zM4 9h16M8 5l2 4M13 5l2 4', CORAL],
  '🎙️': ['M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4', VERDE],
  '✏️': ['M4 20l4-1 11-11-3-3L5 16z', CINZA],
  '✈️': ['M3 13l18-8-6 16-3-7z', AZUL2],
  '⚙️': ['M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2', CINZA],
  '🧳': ['M4 8h16v12H4zM9 8V5h6v3M9 12v4M15 12v4', MADEIRA],
  '🛍️': [sacola, CORAL], '🛒': [sacola, CORAL],
  '📊': ['M4 20V10M10 20V4M16 20v-7M3 20h18', AZUL2],
  '📎': ['M20 11l-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7', CINZA],
  '🗺️': ['M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14', VERDE],
  '🖼️': ['M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01', AZUL2],
  '🧩': ['M10 4h4v3a2 2 0 1 0 4 0V4h2v6h-3a2 2 0 1 0 0 4h3v6h-6v-3a2 2 0 1 0-4 0v3H4v-6h3a2 2 0 1 0 0-4H4V4z', ROXO],
  '🧰': ['M3 9h18v11H3zM8 9V5h8v4M3 14h18', MADEIRA],
  '🩻': ['M4 4h16v16H4zM12 7v10M8 9h8M8 12h8M8 15h8', AZUL2],
  '🔭': ['M3 14l12-6 2 4-12 6zM14 13l3 8M10 15l-2 6M17 7l3-1.5 1 2L18 9', AZUL2],
  '🗃️': ['M4 5h16v5H4zM4 10h16v9H4zM10 14h4', CINZA],
  '🪺': ['M4 13h16a8 6 0 0 1-16 0zM9 10a1.5 2 0 1 0 0 .01M12 9a1.5 2 0 1 0 0 .01M15 10a1.5 2 0 1 0 0 .01', MADEIRA],
  '🌤️': ['M9 7a4 4 0 1 0 0 8M9 2v2M3 9h2M4.5 4.5l1.4 1.4M10 17a4 4 0 1 1 1-7.9A5 5 0 0 1 20 11a3 3 0 0 1 0 6z', SOL],
  '😴': ['M4 12h6l-6 8h6M14 4h6l-6 8h6', ROXO],
  '🍽️': ['M7 3v8a2 2 0 0 0 4 0V3M9 11v10M17 3c-2 0-3 3-3 6s1 4 3 4v8', CORAL],
  '🥗': ['M3 11h18a9 9 0 0 1-18 0zM9 11c0-3 2-5 5-5M14 11c0-2 1.5-4 4-4', VERDE],
  '🆘': ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v6M12 16.5v.01', CORAL],
  '🧾': ['M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', CINZA],
  '🧺': ['M3 10h18l-2 10H5zM7 10l4-6M17 10l-4-6M9 14v3M15 14v3', MADEIRA],
  '🫧': ['M8 14a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM16 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM17 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4z', AZUL],
  '🥛': ['M7 3h10l-1.5 18h-7zM7.5 9h9', AZUL],
  '🧴': ['M9 3h6v3H9zM8 6h8l1 3v12H7V9z', AZUL],
  '🍶': ['M10 3h4v4l3 3v11H7V10l3-3z', AZUL],
  '🫙': ['M8 3h8v3H8zM6 6h12v15H6zM6 11h12', AZUL],
  '📥': ['M4 13l2-8h12l2 8v6H4zM4 13h5l1 2h4l1-2h5', CINZA],
  '✳️': ['M12 4v16M4 12h16M6.5 6.5l11 11M17.5 6.5l-11 11', VERDE],
  '🔹': ['M12 4l7 8-7 8-7-8z', AZUL2],
  '⚖️': ['M12 4v16M8 20h8M5 8h14M5 8l-2.5 6a3 3 0 0 0 5 0zM19 8l-2.5 6a3 3 0 0 0 5 0z', AZUL2],
  '📸': ['M4 8h4l2-3h4l2 3h4v12H4zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z', AZUL2],
  '🌥️': ['M7 18a4 4 0 1 1 1-7.9A5 5 0 0 1 18 12a3 3 0 0 1 0 6z', CINZA],
  '💼': ['M4 8h16v11H4zM9 8V5h6v3M4 13h16', MADEIRA],
  '🏠': ['M4 11l8-7 8 7v9H4zM10 20v-5h4v5', CORAL],
  '❤️‍🩹': [coracao, ROSA],
  '💰': ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM14.5 9h-3.5a1.5 1.5 0 0 0 0 3h2a1.5 1.5 0 0 1 0 3H9.5M12 7v2M12 15v2', OURO],
  '🎓': ['M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5M22 9v6', ROXO],
  '🧠': ['M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a2 2 0 0 0-3-1zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1', ROSA],
  '🛠️': ['M14 6a4 4 0 0 0 5 5l-9 9-3-3 9-9a4 4 0 0 1-2-2z', CINZA],
  '👨‍👩‍👧': ['M8 7a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM16 7a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM4 21v-6a4 4 0 0 1 8 0M12 21v-6a4 4 0 0 1 8 0', CORAL],
  '🙂': ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.5 14a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01', SOL],
  '⏭️': ['M5 6l7 6-7 6zM12 6l7 6-7 6zM20 5v14', AZUL2],
  '⏸️': ['M8 5v14M16 5v14', CINZA],
  '⚡': ['M13 3L5 14h6l-1 7 8-11h-6z', SOL],
  '🏝️': ['M3 20c3-2 6-2 9 0s6 2 9 0M12 19V9M12 9c-2-3-6-3-8-1M12 9c2-3 6-3 8-1M12 9c-3 0-5 2-5 5M12 9c3 0 5 2 5 5', VERDE],
  '🔋': ['M3 8h16v8H3zM21 11v2M6 11v2M9 11v2M12 11v2', VERDE],
  '🪫': ['M3 8h16v8H3zM21 11v2M6 11v2', CORAL],
  '✂️': ['M6 7a2.5 2.5 0 1 0 0 .01M6 17a2.5 2.5 0 1 0 0 .01M8 8l12 9M8 16l12-9', CINZA],
  '🏁': ['M5 21V4M5 4h13l-2 4 2 4H5', CORAL],
  '🏡': ['M4 11l8-7 8 7v9H4zM10 20v-5h4v5', VERDE],
  '🐦': ['M4 15c4 0 6-3 7-7a4 4 0 0 1 8 0l2 1-2 1c0 6-5 9-11 9zM15 7h.01', AZUL2],
  '🔔': ['M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0', SOL],
  '☕': ['M4 9h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 11h2a2 2 0 0 1 0 4h-2M8 3c0 2 2 2 2 4M12 3c0 2 2 2 2 4', MADEIRA],
  '🟤': ['M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', MADEIRA],
  '🔇': ['M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6', CINZA],
  '🔈': ['M4 9h4l5-4v14l-5-4H4zM17 10a3 3 0 0 1 0 4', CINZA],
  '😌': ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 10q1.5 1.5 3 0M13 10q1.5 1.5 3 0M9 15q3 2 6 0', VERDE],
  '😐': ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9 10h.01M15 10h.01M9 15h6', CINZA],
  '😮‍💨': ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.5 10h2M13.5 10h2M11 15a1 1 0 1 0 2 0 1 1 0 0 0-2 0M17 15h4M18 17h3', ROXO],
  '📖': ['M3 5c3-1 6-1 9 1 3-2 6-2 9-1v14c-3-1-6-1-9 1-3-2-6-2-9-1zM12 6v14', ROXO],
  '✍️': ['M4 20l4-1 11-11-3-3L5 16zM14 6l3 3', CINZA],
  '🎸': ['M14 10l6-6M18 2l4 4M9 11a4 4 0 0 0-5 5 4 4 0 0 0 4 4 4 4 0 0 0 5-5l1-1-4-4zM8 15h.01', CORAL],
  '✅': ['M4 12l5 5L20 6', VERDE],
  '🐢': ['M4 15c0-4 4-7 8-7s8 3 8 7zM4 15l-1 3M20 15l1 3M8 15v3M16 15v3M20 12l2-1', VERDE],
  // Reações: desenhos próprios do Tempus
  '🙏': ['M11.3 20.5H8l-3.2-3.2 2.6-2.8V9.6c0-2.7 1.8-5.6 3.9-6.3zM12.7 20.5H16l3.2-3.2-2.6-2.8V9.6c0-2.7-1.8-5.6-3.9-6.3zM4 6.5l1.6 1.2M20 6.5l-1.6 1.2M12 .9v1', OURO],
  '❤️': [coracao + 'M9 9.5a2 2 0 0 1 2-1.5', '#D2557A'],
  '😢': ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.5 9.5l2 .8M15.5 9.5l-2 .8M9 16.5q3-2 6 0M16.5 12.5s-1.3 1.6-1.3 2.4a1.3 1.3 0 0 0 2.6 0c0-.8-1.3-2.4-1.3-2.4z', AZUL],
  '🤩': ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.5 7.5l.7 1.4 1.5.2-1.1 1 .3 1.5-1.4-.7-1.4.7.3-1.5-1.1-1 1.5-.2zM15.5 7.5l.7 1.4 1.5.2-1.1 1 .3 1.5-1.4-.7-1.4.7.3-1.5-1.1-1 1.5-.2zM8 14.5h8a4 4 0 0 1-8 0z', '#E0892B'],
  '📋': ['M8 4h8v3H8zM6 5H5v16h14V5h-1M8 11h8M8 15h6', AZUL2],
  '📆': ['M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M10 13l2-1v6', AZUL2],
  '🔄': ['M4 12a8 8 0 0 1 14-5.3M20 4v4h-4M20 12a8 8 0 0 1-14 5.3M4 20v-4h4', VERDE],
  '📜': ['M7 4h11a2 2 0 0 1 0 4h-2v10a2 2 0 0 1-2 2H6a2 2 0 0 1 0-4h2V6a2 2 0 0 0-1-2zM11 9h3M11 12h3', MADEIRA],
  '👇': ['M12 4v14M6 12l6 6 6-6', CINZA],
  '🔀': ['M4 7h4l8 10h4M4 17h4l2-2.5M14 9.5L16 7h4M18 5l2 2-2 2M18 15l2 2-2 2', CINZA],
  '⏮': ['M6 5v14M19 5L9 12l10 7z', CINZA],
  '👣': ['M7 4c1.7 0 2.5 2 2.5 4.5S8.7 13 7.5 13 5 11.5 5 9 5.3 4 7 4zM5.5 15.5h4l-.5 3a1.8 1.8 0 0 1-3.5 0zM17 7c1.7 0 2 3.5 1.8 5.5S17.7 16 16.5 16 14 14.5 14 12 15.3 7 17 7zM14.5 18.5h4l-.5 2a1.8 1.8 0 0 1-3.5 0z', MADEIRA],
  '🌳': ['M12 21v-6M12 15a6 6 0 1 0-5.5-8.5A4 4 0 0 0 7 15z M12 15h5a4 4 0 0 0 0-8', VERDE],
};

export const corDe = (e: string) => (MAPA[e] || MAPA[e + '️'] || MAPA[e.replace('️', '')])?.[1] || 'currentColor';
export const temIcone = (e: string) => !!MAPA[e] || !!MAPA[e + '️'] || !!MAPA[e.replace('️', '')];
const achar = (e: string) => MAPA[e] || MAPA[e + '️'] || MAPA[e.replace('️', '')];

export function Ic({ e, cor, size }: { e: string; cor?: string; size?: number | string }) {
  const m = achar(e);
  if (!m) return <span className="ic ic-emoji" aria-hidden="true">{e}</span>;
  return (
    <svg className="ic" style={{ color: cor || m[1], width: size, height: size }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={m[0]} />
    </svg>
  );
}

// "💧 Água" → ícone + "Água". Troca cada emoji conhecido no texto; o resto fica igual.
const EMOJI_RE = /(\p{Extended_Pictographic}(?:\uFE0F)?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F)?)*|✦)/gu;
export function comIcone(texto: string): ReactNode {
  if (!texto) return texto;
  const partes = texto.split(EMOJI_RE);
  if (partes.length === 1) return texto;
  return <>{partes.map((p, i) => (i % 2 === 1 && temIcone(p) ? <Ic key={i} e={p} /> : p || null))}</>;
}
