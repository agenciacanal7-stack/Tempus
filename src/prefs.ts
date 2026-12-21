import { useTempus } from './store';
import { lerItemConta } from './storageConta';

// Preferências guardadas em settings.prefs (jsonb): notificações e água.
export type NotifPrefs = {
  tarefa_antes: boolean; antecedencia: number; tarefa_agora: boolean;
  remedio: boolean; remedio_lembrete: boolean; remedio_intervalo: number; comida: boolean; agua: boolean;
  timer: boolean; hiperfoco: boolean; bom_dia: boolean; bom_dia_hora: string;
  fim_do_dia: boolean; fim_do_dia_hora: string; prazo_amanha: boolean; semana: boolean;
  silencio: boolean; silencio_de: string; silencio_ate: string; ansiedade: boolean; coach: boolean;
  som: string; fixa: boolean; pular: boolean;
  badge_icone?: 'nao' | 'atividades' | 'notificacoes';
  live_activity_titulo?: boolean;
};
export type AguaPrefs = { peso: number; treino: boolean; calor: boolean };
export type PerfilPrefs = { nomeCompleto: string; nascimento: string; whatsapp?: string; profissao?: string };
export type PrivacidadePrefs = {
  memoria_ia: boolean;
  personalizacao_ia: boolean;
  diagnostico_anonimo: boolean;
};
export type Prefs = { notif: NotifPrefs; agua: AguaPrefs; perfil: PerfilPrefs; privacidade: PrivacidadePrefs };

export const NOTIF_PADRAO: NotifPrefs = {
  tarefa_antes: true, antecedencia: 10, tarefa_agora: true,
  remedio: true, remedio_lembrete: true, remedio_intervalo: 5, comida: true, agua: true,
  timer: true, hiperfoco: true, bom_dia: false, bom_dia_hora: '08:00',
  fim_do_dia: false, fim_do_dia_hora: '21:00', prazo_amanha: false, semana: false,
  silencio: false, silencio_de: '22:00', silencio_ate: '08:00', ansiedade: true, coach: true,
  som: 'dito-01', fixa: true, pular: true,
  badge_icone: 'atividades',
  live_activity_titulo: false,
};
export const AGUA_PADRAO: AguaPrefs = { peso: 0, treino: false, calor: false };
export const PERFIL_PADRAO: PerfilPrefs = { nomeCompleto: '', nascimento: '', whatsapp: '', profissao: '' };
export const PRIVACIDADE_PADRAO: PrivacidadePrefs = {
  memoria_ia: true,
  personalizacao_ia: true,
  diagnostico_anonimo: true,
};

export function lerPrefs(p: unknown): Prefs {
  const x = (p && typeof p === 'object' ? p : {}) as Partial<Prefs>;
  return {
    notif: { ...NOTIF_PADRAO, ...(x.notif || {}) },
    agua: { ...AGUA_PADRAO, ...(x.agua || {}) },
    perfil: { ...PERFIL_PADRAO, ...(x.perfil || {}) },
    privacidade: { ...PRIVACIDADE_PADRAO, ...(x.privacidade || {}) },
  };
}

export function usePrefs() {
  const { settings, saveSettings } = useTempus();
  const prefs = lerPrefs(settings.prefs);
  const salvarNotif = (patch: Partial<NotifPrefs>) => saveSettings({ prefs: { ...prefs, notif: { ...prefs.notif, ...patch } } });
  const salvarAgua = (patch: Partial<AguaPrefs>) => saveSettings({ prefs: { ...prefs, agua: { ...prefs.agua, ...patch } } });
  const salvarPerfil = (patch: Partial<PerfilPrefs>) => saveSettings({ prefs: { ...prefs, perfil: { ...prefs.perfil, ...patch } } });
  const salvarPrivacidade = (patch: Partial<PrivacidadePrefs>) => saveSettings({ prefs: { ...prefs, privacidade: { ...prefs.privacidade, ...patch } } });
  return { prefs, salvarNotif, salvarAgua, salvarPerfil, salvarPrivacidade };
}

// Para quem não tem o contexto (ex.: notify): lê do cache local isolado por conta.
export function prefsLocais(): Prefs {
  try { return lerPrefs(JSON.parse(lerItemConta('tempus.settings') || '{}').prefs); } catch { return lerPrefs({}); }
}

// Meta de água calculada: 35 ml por kg, +500 ml em dia de treino, +500 ml em dia quente.
export function metaSugerida(a: AguaPrefs) {
  if (!a.peso) return 0;
  return Math.round((a.peso * 35 + (a.treino ? 500 : 0) + (a.calor ? 500 : 0)) / 250) * 250;
}
