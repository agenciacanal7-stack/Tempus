const P: Record<string, string> = {
  agora: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  hoje: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4 12H2M22 12h-2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5',
  tarefas: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2',
  agenda: 'M6 5h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3zM3 10h18M8 3v4M16 3v4',
  foco: 'M12 5a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 9v4l2 2M10 2h4',
  arcade: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3',
  ajustes: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19 12l2-1-1-3-2 .3-1.5-1.5.3-2-3-1-1 2h-2l-1-2-3 1 .3 2L5.7 7.3 3.7 7l-1 3 2 1v2l-2 1 1 3 2-.3 1.5 1.5-.3 2 3 1 1-2h2l1 2 3-1-.3-2 1.5-1.5 2 .3 1-3-2-1z',
  plus: 'M12 5v14M5 12h14',
  cuidados: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  ia: 'M12 3l1.8 4.6L18.5 9.5l-4.7 1.9L12 16l-1.8-4.6L5.5 9.5l4.7-1.9zM19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z',
  mais: 'M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z',
  habitos: 'M5 12l4 4 10-10M4 20h16',
  rotinas: 'M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4',
  visoes: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  gaveta: 'M4 5h16v5H4zM4 10h16v9H4zM10 14h4',
  sonhos: 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z',
  busca: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  estrela: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  logo: 'M12 3a9 9 0 1 1-7.8 13.5M8.5 9h7M12 9v7.5',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
};

// Estilo dos ícones escolhido em Ajustes: arredondado (padrão), traço fino ou preenchido.
export type EstiloIcone = 'arredondado' | 'fino' | 'preenchido' | 'duotom' | 'emoji';
export const ESTILOS_ICONE: [EstiloIcone, string][] = [['arredondado', 'Arredondados'], ['fino', 'Traço fino'], ['preenchido', 'Preenchidos'], ['duotom', 'Duas cores'], ['emoji', 'Emoji']];
const EMOJI: Record<string, string> = { agora: '🎯', hoje: '☀️', agenda: '📅', tarefas: '✅', ia: '✨', visoes: '🔭', gaveta: '🗃️', sonhos: '🌠', cuidados: '💗', habitos: '🌱', rotinas: '🔁', foco: '⏱️', arcade: '🏆', ajustes: '⚙️', mais: '🧩', plus: '➕', busca: '🔎', mic: '🎙️', estrela: '⭐', clock: '🕒', trash: '🗑️', logo: '⏳' };
export const estiloIcone = (): EstiloIcone => (localStorage.getItem('tempus.icones') as EstiloIcone) || 'arredondado';

export function Icon({ name, size = 20, color = 'currentColor', width = 2 }: { name: string; size?: number; color?: string; width?: number }) {
  const e = estiloIcone();
  if (e === 'emoji' && EMOJI[name] && name !== 'logo') return <span aria-hidden="true" style={{ fontSize: size * 0.9, lineHeight: 1, width: size, display: 'inline-flex', justifyContent: 'center' }}>{EMOJI[name]}</span>;
  if (e === 'duotom') return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="var(--accent)" fillOpacity={0.3} stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[name]} /></svg>
  );
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={e === 'preenchido' ? color : 'none'} fillOpacity={e === 'preenchido' ? 0.22 : undefined} stroke={color} strokeWidth={e === 'fino' ? Math.max(1.1, width * 0.6) : width} strokeLinecap={e === 'fino' ? 'butt' : 'round'} strokeLinejoin="round" aria-hidden="true">
      <path d={P[name]} />
    </svg>
  );
}

export const Icone = ({ nome, ...r }: { nome: string; size?: number; color?: string; width?: number }) => <Icon name={nome} {...r} />;
