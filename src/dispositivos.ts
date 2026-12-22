// Identificação local anônima do aparelho (sem tokens, sem IP) para listar e desconectar sessões.
const CHAVE_DEVICE_ID = 'tempus.device_id';

function gerarIdAparelho(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `dev_${crypto.randomUUID().replace(/-/g, '')}`;
    }
  } catch { /* fallback abaixo */ }
  return `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`;
}

export function obterDeviceIdLocal(): string {
  try {
    const atual = localStorage.getItem(CHAVE_DEVICE_ID) || '';
    const limpo = atual.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
    if (limpo.length >= 8) return limpo;
    const novo = gerarIdAparelho();
    localStorage.setItem(CHAVE_DEVICE_ID, novo);
    return novo;
  } catch {
    return gerarIdAparelho();
  }
}

export function renovarDeviceIdLocal(): string {
  const novo = gerarIdAparelho();
  try {
    localStorage.setItem(CHAVE_DEVICE_ID, novo);
  } catch { /* ignora */ }
  return novo;
}

export type DispositivoConectado = {
  id: string;
  device_id: string;
  aparelho: string;
  descricao: string;
  versao_app: string;
  cidade: string;
  estado: string;
  pais: string;
  ultimo_acesso: string | null;
  atual: boolean;
};

export function formatarLocalizacao(d: { cidade?: string; estado?: string; pais?: string }): string {
  const partes = [d.cidade, d.estado].map((s) => (s || '').trim()).filter(Boolean);
  const base = partes.join(', ');
  const pais = (d.pais || '').trim().toUpperCase();
  if (base && pais) return `${base} · ${pais}`;
  if (base) return base;
  if (pais) return pais;
  return 'Localização indisponível';
}

export function formatarTempoRelativo(iso: string | null): string {
  if (!iso) return 'Agora';
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 60_000) return 'Ativo agora';
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `Há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `Há ${h} h`;
  const d = Math.floor(h / 24);
  return `Há ${d} ${d === 1 ? 'dia' : 'dias'}`;
}

export async function listarDispositivosConectados(accessToken: string): Promise<{
  ok: boolean;
  dispositivos: DispositivoConectado[];
  migracaoPendente?: boolean;
  erro?: string;
}> {
  try {
    const r = await fetch('/api/acesso', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        'X-Dito-Device-Id': obterDeviceIdLocal(),
      },
      body: JSON.stringify({ acao: 'listar_dispositivos' }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, dispositivos: [], erro: String(j?.erro || 'Erro ao carregar aparelhos.') };
    return {
      ok: true,
      dispositivos: Array.isArray(j?.dispositivos) ? (j.dispositivos as DispositivoConectado[]) : [],
      migracaoPendente: Boolean(j?.migracaoPendente),
    };
  } catch {
    return { ok: false, dispositivos: [], erro: 'Sem conexão para consultar os aparelhos.' };
  }
}

export async function desconectarDispositivoRemoto(
  accessToken: string,
  alvo: { id?: string; device_id?: string },
): Promise<{ ok: boolean; erro?: string }> {
  try {
    const r = await fetch('/api/acesso', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        'X-Dito-Device-Id': obterDeviceIdLocal(),
      },
      body: JSON.stringify({ acao: 'desconectar_dispositivo', ...alvo }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, erro: String(j?.erro || 'Não foi possível desconectar este aparelho.') };
    return { ok: true };
  } catch {
    return { ok: false, erro: 'Sem conexão para desconectar o aparelho.' };
  }
}
