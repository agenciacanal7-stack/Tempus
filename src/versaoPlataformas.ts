import {
  VERSAO_MINIMA_DESKTOP_OPCAO_C,
  VERSAO_MINIMA_IOS_OPCAO_C,
} from './recuperacaoSegura';

export type PlataformaCompatInfo = {
  id: 'web' | 'macos' | 'ios' | 'banco';
  nome: string;
  versaoReferencia: string;
  versaoMinimaCompativel: string;
  status: 'pronto' | 'transicao';
  resumo: string;
};

export const VERSAO_WEB_REFERENCIA = '1.0.0';
export const VERSAO_BANCO_REFERENCIA = '002–029';

export const MATRIZ_VERSOES_PLATAFORMAS: PlataformaCompatInfo[] = [
  {
    id: 'web',
    nome: 'Web / PWA',
    versaoReferencia: `v${VERSAO_WEB_REFERENCIA}`,
    versaoMinimaCompativel: `v${VERSAO_WEB_REFERENCIA}`,
    status: 'pronto',
    resumo: 'Bundle otimizado, lazy-load efetivo, Service Worker e guia Web preservados.',
  },
  {
    id: 'macos',
    nome: 'Desktop (macOS)',
    versaoReferencia: `v${VERSAO_MINIMA_DESKTOP_OPCAO_C}`,
    versaoMinimaCompativel: `v${VERSAO_MINIMA_DESKTOP_OPCAO_C}`,
    status: 'pronto',
    resumo: 'Shell Tauri/Rust compilado, Keychain nativo (Opção C) e cargo-audit limpo.',
  },
  {
    id: 'ios',
    nome: 'Mobile (iOS)',
    versaoReferencia: `v${VERSAO_MINIMA_IOS_OPCAO_C}`,
    versaoMinimaCompativel: `v${VERSAO_MINIMA_IOS_OPCAO_C}`,
    status: 'transicao',
    resumo: 'Validação nativa pendente de Xcode completo; legado 1.0.x em transição segura.',
  },
  {
    id: 'banco',
    nome: 'Banco & RLS',
    versaoReferencia: `Migrations ${VERSAO_BANCO_REFERENCIA}`,
    versaoMinimaCompativel: '029_privacidade_lgpd',
    status: 'pronto',
    resumo: 'PostgreSQL 17, RLS 100%, MFA AAL2, auditoria imutável e privacidade LGPD.',
  },
];

export type ResumoVersoesConvites = {
  total: number;
  atualizadas: number;
  legadas: number;
  semVersao: number;
};

function compararSemverSimples(a: string, b: string): number | null {
  const pa = a.replace(/^v/i, '').trim().split('.').map((x) => Number(x));
  const pb = b.replace(/^v/i, '').trim().split('.').map((x) => Number(x));
  if (pa.length < 2 || pb.length < 2 || pa.some(Number.isNaN) || pb.some(Number.isNaN)) return null;
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function resumirCompatibilidadeVersoes(
  convites: Array<{ plataforma?: string | null; versao_app?: string | null }>,
): ResumoVersoesConvites {
  let atualizadas = 0;
  let legadas = 0;
  let semVersao = 0;

  for (const c of convites) {
    const v = (c.versao_app || '').trim();
    if (!v) {
      semVersao += 1;
      continue;
    }
    if (v.toLowerCase() === 'web') {
      atualizadas += 1;
      continue;
    }
    const plat = (c.plataforma || '').toLowerCase();
    const min = plat === 'mac' || plat === 'macos'
      ? VERSAO_MINIMA_DESKTOP_OPCAO_C
      : plat === 'iphone' || plat === 'ios'
        ? VERSAO_MINIMA_IOS_OPCAO_C
        : VERSAO_WEB_REFERENCIA;
    const cmp = compararSemverSimples(v, min);
    if (cmp === null) {
      semVersao += 1;
    } else if (cmp >= 0) {
      atualizadas += 1;
    } else {
      legadas += 1;
    }
  }

  return {
    total: convites.length,
    atualizadas,
    legadas,
    semVersao,
  };
}
