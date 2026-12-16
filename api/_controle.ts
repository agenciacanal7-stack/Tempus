// Controle de limites diários de IA/voz e pausa de emergência pelo painel /admin.
import type { SupabaseClient, User } from '@supabase/supabase-js';

export const DONO_EMAIL = 'agenciacanal7@gmail.com';
export const DONO_ID = '3bbf9411-45dc-47b2-af2a-185206033a52';

const TZ = 'America/Sao_Paulo';
export const diaHoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export function ehDono(u: User) {
  return u.id === DONO_ID || (u.email || '').toLowerCase() === DONO_EMAIL;
}

export function chavesGemini(): string[] {
  const nomes = [
    'GEMINI_API_KEY',
    'GEMINI_API_KEY_2',
    'GEMINI_API_KEY_3',
    'GEMINI_API_KEY_4',
    'GEMINI_API_KEY_5',
    'GEMINI_API_KEY_6',
    'GEMINI_API_KEY_7',
    'GEMINI_API_KEY_8',
    'GEMINI_API_KEY_9',
    'GEMINI_API_KEY_10',
  ];
  return nomes.map((n) => (process.env[n] || '').trim()).filter(Boolean);
}

export async function verificarUsoIA(
  db: SupabaseClient,
  user: User,
  tipo: 'voz' | 'ia' | 'ditado'
): Promise<{ permitido: boolean; erro?: string }> {
  const dia = diaHoje();
  const dono = ehDono(user);

  // Para o dono, não bloqueia a resposta da IA esperando consultas de limites.
  if (dono) {
    return { permitido: true };
  }

  const [{ data: cfg }, { data: conv }, { data: uso }] = await Promise.all([
    db.from('admin_config').select('*').eq('id', 1).maybeSingle(),
    db.from('convites').select('status, flags, plano, limite_voz_dia, limite_ia_dia').eq('email', (user.email || '').toLowerCase()).maybeSingle(),
    db.from('uso_diario').select('aberturas, minutos_uso, voz_usos, ia_usos, telas').eq('user_id', user.id).eq('dia', dia).maybeSingle(),
  ]);

  if (cfg?.ia_pausada) {
    return { permitido: false, erro: 'A IA está pausada temporariamente pelo administrador.' };
  }
  if (conv?.status === 'bloqueado' || conv?.flags?.sem_ia) {
    return { permitido: false, erro: 'O uso da IA está pausado para a sua conta no momento.' };
  }
  if (tipo === 'voz' && conv?.flags?.voz === false) {
    return { permitido: false, erro: 'A voz da IA não está liberada para a sua conta.' };
  }
  if (tipo === 'ia' && conv?.flags?.ia === false) {
    return { permitido: false, erro: 'O assistente de IA não está liberado para a sua conta.' };
  }
  if (tipo === 'ditado' && conv?.flags?.ditado === false) {
    return { permitido: false, erro: 'O ditado inteligente não está liberado para a sua conta.' };
  }
  const limiteVoz = typeof conv?.limite_voz_dia === 'number'
    ? conv.limite_voz_dia
    : typeof cfg?.limite_voz_dia === 'number'
      ? cfg.limite_voz_dia
      : 5;
  const limiteIA = typeof conv?.limite_ia_dia === 'number'
    ? conv.limite_ia_dia
    : typeof cfg?.limite_ia_dia === 'number'
      ? cfg.limite_ia_dia
      : 40;

  if (tipo === 'voz' && (uso?.voz_usos || 0) >= limiteVoz) {
    return {
      permitido: false,
      erro: `Você atingiu o limite de ${limiteVoz} áudios de voz por hoje. Amanhã libera de novo!`,
    };
  }
  if ((tipo === 'ia' || tipo === 'ditado') && (uso?.ia_usos || 0) >= limiteIA) {
    return {
      permitido: false,
      erro: `Você atingiu o limite diário de ${limiteIA} pedidos de IA por hoje. Amanhã libera de novo!`,
    };
  }

  await db.from('uso_diario').upsert({
    user_id: user.id,
    dia,
    aberturas: uso?.aberturas || 0,
    minutos_uso: uso?.minutos_uso || 0,
    voz_usos: (uso?.voz_usos || 0) + (tipo === 'voz' ? 1 : 0),
    ia_usos: (uso?.ia_usos || 0) + (tipo === 'ia' || tipo === 'ditado' ? 1 : 0),
    telas: uso?.telas || {},
    updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id,dia' });

  return { permitido: true };
}
