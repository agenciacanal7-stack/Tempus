import { useEffect, useState } from 'react';
import type { Grupo } from './navegacao';

export type Idioma = 'pt' | 'en' | 'es';

export const IDIOMAS: { id: Idioma; nome: string }[] = [
  { id: 'pt', nome: 'Português' },
  { id: 'en', nome: 'English' },
  { id: 'es', nome: 'Español' },
];

const CHAVE = 'tempus.idioma';

export function lerIdioma(): Idioma {
  try {
    const v = localStorage.getItem(CHAVE);
    if (v === 'pt' || v === 'en' || v === 'es') return v;
  } catch { /* ignora */ }
  return 'pt';
}

export function salvarIdioma(id: Idioma) {
  localStorage.setItem(CHAVE, id);
  document.documentElement.lang = id === 'pt' ? 'pt-BR' : id;
  window.dispatchEvent(new Event('tempus-idioma'));
}

export function useIdioma(): [Idioma, (id: Idioma) => void] {
  const [idioma, setIdioma] = useState<Idioma>(lerIdioma);
  useEffect(() => {
    document.documentElement.lang = idioma === 'pt' ? 'pt-BR' : idioma;
    const on = () => setIdioma(lerIdioma());
    window.addEventListener('tempus-idioma', on);
    return () => window.removeEventListener('tempus-idioma', on);
  }, [idioma]);
  return [idioma, salvarIdioma];
}

const TELAS_I18N: Record<Idioma, Record<string, [string, string]>> = {
  pt: {
    agora: ['Agora', 'Só a próxima coisa'],
    hoje: ['Hoje', 'O plano do dia e os horários'],
    agenda: ['Agenda', 'Os próximos dias'],
    tarefas: ['Tarefas', 'Listas, anotações e guardadas'],
    ia: ['Assistente', 'A IA planeja, destrava e conversa'],
    visoes: ['Visões', 'Ilhas, matriz, raio-x e metas'],
    gaveta: ['Minha Gaveta', 'Filmes, livros, lugares e ideias'],
    cuidados: ['Cuidados', 'Água e remédios'],
    habitos: ['Hábitos', 'Sequências que perdoam'],
    rotinas: ['Rotinas', 'Manhã, saída de casa, viagem e cartas'],
    foco: ['Foco', 'Pomodoro e hiperfoco'],
    sonhos: ['Mural de sonhos', 'Sonhos, mapas e o seu coach'],
    arcade: ['Arcade', 'XP, níveis, missões e loja'],
    ajustes: ['Ajustes', 'Aparência, leitura, avisos e conexões'],
  },
  en: {
    agora: ['Now', 'Just the next thing'],
    hoje: ['Today', 'Daily plan and schedule'],
    agenda: ['Schedule', 'Upcoming days'],
    tarefas: ['Tasks', 'Lists, notes and saved items'],
    ia: ['Assistant', 'AI plans, unblocks and chats'],
    visoes: ['Views', 'Islands, matrix, x-ray and goals'],
    gaveta: ['My Drawer', 'Movies, books, places and ideas'],
    cuidados: ['Self-care', 'Water and medication'],
    habitos: ['Habits', 'Forgiving streaks'],
    rotinas: ['Routines', 'Morning, leaving home, trips and letters'],
    foco: ['Focus', 'Pomodoro and hyperfocus'],
    sonhos: ['Dream Board', 'Dreams, roadmaps and your coach'],
    arcade: ['Arcade', 'XP, levels, quests and shop'],
    ajustes: ['Settings', 'Look, reading, alerts and connections'],
  },
  es: {
    agora: ['Ahora', 'Solo lo siguiente'],
    hoje: ['Hoy', 'El plan del día y horarios'],
    agenda: ['Agenda', 'Los próximos días'],
    tarefas: ['Tareas', 'Listas, notas y guardadas'],
    ia: ['Asistente', 'La IA planifica, destraba y conversa'],
    visoes: ['Vistas', 'Islas, matriz, rayos X y metas'],
    gaveta: ['Mi Cajón', 'Películas, libros, lugares e ideas'],
    cuidados: ['Cuidados', 'Agua y medicinas'],
    habitos: ['Hábitos', 'Rachas que perdonan'],
    rotinas: ['Rutinas', 'Mañana, salir de casa, viajes y cartas'],
    foco: ['Enfoque', 'Pomodoro e hiperenfoque'],
    sonhos: ['Mural de sueños', 'Sueños, mapas y tu coach'],
    arcade: ['Arcade', 'XP, niveles, misiones y tienda'],
    ajustes: ['Ajustes', 'Apariencia, lectura, avisos y conexiones'],
  },
};

const GRUPOS_I18N: Record<Idioma, Record<Grupo, string>> = {
  pt: { dia: 'Meu dia', organizar: 'Organizar', cuidar: 'Cuidar de mim', conquistas: 'Conquistas', ajustes: 'Ajustes' },
  en: { dia: 'My day', organizar: 'Organize', cuidar: 'Self-care', conquistas: 'Achievements', ajustes: 'Settings' },
  es: { dia: 'Mi día', organizar: 'Organizar', cuidar: 'Cuidarme', conquistas: 'Logros', ajustes: 'Ajustes' },
};

export const nomeTela = (id: string, idioma: Idioma, fallback: string) => TELAS_I18N[idioma]?.[id]?.[0] || fallback;
export const descTela = (id: string, idioma: Idioma, fallback: string) => TELAS_I18N[idioma]?.[id]?.[1] || fallback;
export const nomeGrupo = (g: Grupo, idioma: Idioma, fallback: string) => GRUPOS_I18N[idioma]?.[g] || fallback;

export const TX = {
  pt: {
    buscar: 'Buscar',
    maisTelas: 'Mais telas',
    ajustes: 'Ajustes',
    nivel: 'Nível',
    mais: 'Mais',
    anotar: 'Anotar',
    tudoDoDito: 'Tudo do Dito',
    agora: 'Agora',
    fazerCheckin: 'Fazer check-in',
    feito: 'Feito',
    continuarDepois: 'Continuar depois',
    agoraNao: 'Agora não',
    comecarFoco: 'Começar foco',
    estenderTempo: 'Estender o tempo',
    telaCheia: 'Tela cheia',
    precisoAjuda: 'Preciso de ajuda',
    proximaAgenda: 'Próxima agenda',
    antecipar: 'Antecipar',
    nadaPendente: 'Nada pendente agora.',
    nadaPendenteSub: 'Respira. Se lembrar de algo, toque em + Anotar.',
    agua: 'Água',
    metaBatida: 'Meta batida hoje!',
    desfazer: 'Desfazer',
    idiomaTitulo: 'Idioma do aplicativo',
    idiomaDesc: 'Escolha o idioma da interface do Dito.',
    carregandoTela: 'Carregando tela…',
    sloganPalavras: ['Pensou.', 'Falou.', 'Feito.'] as [string, string, string],
    introFrase: 'Dito e feito.',
    pular: 'Pular',
  },
  en: {
    buscar: 'Search',
    maisTelas: 'More screens',
    ajustes: 'Settings',
    nivel: 'Level',
    mais: 'More',
    anotar: 'Quick note',
    tudoDoDito: 'Everything in Dito',
    agora: 'Now',
    fazerCheckin: 'Daily check-in',
    feito: 'Done',
    continuarDepois: 'Continue later',
    agoraNao: 'Not now',
    comecarFoco: 'Start focus',
    estenderTempo: 'Extend time',
    telaCheia: 'Full screen',
    precisoAjuda: 'I need help',
    proximaAgenda: 'Up next',
    antecipar: 'Bring forward',
    nadaPendente: 'Nothing pending right now.',
    nadaPendenteSub: 'Breathe. If something comes up, tap + Quick note.',
    agua: 'Water',
    metaBatida: 'Daily goal reached!',
    desfazer: 'Undo',
    idiomaTitulo: 'App language',
    idiomaDesc: 'Choose the language for Dito.',
    carregandoTela: 'Loading screen…',
    sloganPalavras: ['Thought.', 'Said.', 'Done.'] as [string, string, string],
    introFrase: 'Said and done.',
    pular: 'Skip',
  },
  es: {
    buscar: 'Buscar',
    maisTelas: 'Más pantallas',
    ajustes: 'Ajustes',
    nivel: 'Nivel',
    mais: 'Más',
    anotar: 'Anotar',
    tudoDoDito: 'Todo en Dito',
    agora: 'Ahora',
    fazerCheckin: 'Hacer check-in',
    feito: 'Hecho',
    continuarDepois: 'Seguir después',
    agoraNao: 'Ahora no',
    comecarFoco: 'Empezar enfoque',
    estenderTempo: 'Extender tiempo',
    telaCheia: 'Pantalla completa',
    precisoAjuda: 'Necesito ayuda',
    proximaAgenda: 'Próxima agenda',
    antecipar: 'Adelantar',
    nadaPendente: 'Nada pendiente ahora.',
    nadaPendenteSub: 'Respira. Si recuerdas algo, toca + Anotar.',
    agua: 'Agua',
    metaBatida: '¡Meta de hoy cumplida!',
    desfazer: 'Deshacer',
    idiomaTitulo: 'Idioma de la aplicación',
    idiomaDesc: 'Elige el idioma de la interfaz de Dito.',
    carregandoTela: 'Cargando pantalla…',
    sloganPalavras: ['Pensó.', 'Dijo.', 'Hecho.'] as [string, string, string],
    introFrase: 'Dicho y hecho.',
    pular: 'Saltar',
  },
} as const;

export function useTx() {
  const [idioma, mudarIdioma] = useIdioma();
  return { idioma, mudarIdioma, tx: TX[idioma] };
}
