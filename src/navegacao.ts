import { useEffect, useState } from 'react';

// Todas as telas do Tempus, por assunto. Cada assunto tem cor e ícone fixos.
export type Grupo = 'dia' | 'organizar' | 'cuidar' | 'conquistas' | 'ajustes';
export const GRUPO_INFO: Record<Grupo, { nome: string; cor: string; icone: string }> = {
  dia: { nome: 'Meu dia', cor: '#6E8FB0', icone: '☀️' },
  organizar: { nome: 'Organizar', cor: '#5E8C73', icone: '🗂️' },
  cuidar: { nome: 'Cuidar de mim', cor: '#8C7AA8', icone: '🌿' },
  conquistas: { nome: 'Conquistas', cor: '#C99A3A', icone: '🏆' },
  ajustes: { nome: 'Ajustes', cor: '#8A93A6', icone: '⚙️' },
};
export type Tela = { id: string; name: string; desc: string; grupo: Grupo; frase: string; simples: boolean };
export const TELAS: Tela[] = [
  { id: 'agora', name: 'Agora', desc: 'Só a próxima coisa', grupo: 'dia', frase: 'Uma coisa de cada vez.', simples: true },
  { id: 'hoje', name: 'Hoje', desc: 'O plano do dia e os horários', grupo: 'dia', frase: 'O que vem agora, a lista do dia e a agenda.', simples: true },
  { id: 'agenda', name: 'Agenda', desc: 'Os próximos dias', grupo: 'dia', frase: 'Os próximos dias. Arraste uma tarefa para mudar o dia.', simples: true },
  { id: 'tarefas', name: 'Tarefas', desc: 'Listas, anotações e guardadas', grupo: 'organizar', frase: 'Tudo o que você anotou, organizado em listas.', simples: true },
  { id: 'ia', name: 'Assistente', desc: 'A IA planeja, destrava e conversa', grupo: 'organizar', frase: 'A IA olha seu dia e sugere. Você sempre decide.', simples: true },
  { id: 'visoes', name: 'Visões', desc: 'Ilhas, matriz, raio-x e metas', grupo: 'organizar', frase: 'Suas tarefas vistas de outro ângulo.', simples: false },
  { id: 'gaveta', name: 'Minha Gaveta', desc: 'Filmes, livros, lugares e ideias', grupo: 'organizar', frase: 'Coisas boas para curtir quando der. Sem prazo, sem cobrança.', simples: false },
  { id: 'cuidados', name: 'Cuidados', desc: 'Água e remédios', grupo: 'cuidar', frase: 'Cuidar de você também é tarefa.', simples: true },
  { id: 'habitos', name: 'Hábitos', desc: 'Sequências que perdoam', grupo: 'cuidar', frase: 'Pequenas coisas que se repetem. A sequência não quebra na folga.', simples: false },
  { id: 'rotinas', name: 'Rotinas', desc: 'Manhã, saída de casa, viagem e cartas', grupo: 'cuidar', frase: 'Listas que se repetem, viagens e cartas para o futuro.', simples: false },
  { id: 'foco', name: 'Foco', desc: 'Pomodoro e hiperfoco', grupo: 'cuidar', frase: 'Um tempo só para uma coisa, com pausas boas.', simples: true },
  { id: 'sonhos', name: 'Mural de sonhos', desc: 'Sonhos, mapas e o seu coach', grupo: 'conquistas', frase: 'Sonhe grande. O coach ajuda a transformar sonho em passo.', simples: false },
  { id: 'arcade', name: 'Arcade', desc: 'XP, níveis, missões e loja', grupo: 'conquistas', frase: 'Cada passo vale ponto. Voltar também conta.', simples: false },
  { id: 'ajustes', name: 'Ajustes', desc: 'Aparência, leitura, avisos e conexões', grupo: 'ajustes', frase: 'Deixe o Tempus do seu jeito.', simples: true },
];
export const tela = (id: string) => TELAS.find((t) => t.id === id);

export type Nav = { modo: 'simples' | 'completo'; favoritos: string[] };
const PADRAO: Nav = { modo: 'simples', favoritos: ['agora', 'hoje', 'tarefas', 'ia'] };
export function lerNav(): Nav { try { return { ...PADRAO, ...JSON.parse(localStorage.getItem('tempus.nav') || '{}') }; } catch { return PADRAO; } }
export function useNav() {
  const [n, setN] = useState<Nav>(lerNav);
  useEffect(() => { const on = () => setN(lerNav()); window.addEventListener('tempus-nav', on); return () => window.removeEventListener('tempus-nav', on); }, []);
  const mudar = (p: Partial<Nav>) => { localStorage.setItem('tempus.nav', JSON.stringify({ ...lerNav(), ...p })); window.dispatchEvent(new Event('tempus-nav')); };
  const alternarFavorito = (id: string) => {
    const f = lerNav().favoritos;
    if (f.includes(id)) { if (f.length > 1) mudar({ favoritos: f.filter((x) => x !== id) }); return true; }
    mudar({ favoritos: [...f, id] });
    return true;
  };
  // Todas as telas que não estão no menu principal ficam em "Mais telas" (nada some).
  const outras = TELAS.filter((t) => !n.favoritos.includes(t.id) && t.id !== 'ajustes');
  return { nav: n, mudar, alternarFavorito, outras };
}
