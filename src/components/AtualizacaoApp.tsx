// Sistema unificado de atualizações do Dito (Mac, iPhone e Web):
// - Aviso flutuante quando sai pacote nativo novo (Mac .dmg/updater ou iPhone .ipa).
// - Cartão "Atualizações do aplicativo" em Ajustes com botão "Buscar atualizações" e instalação em 1 toque.
import { useEffect, useState } from 'react';
import {
  isDesktop,
  lerInfoAtualizacao,
  checarAtualizacao,
  instalarAtualizacao,
  ouvirDesktop,
  type InfoAtualizacao,
} from '../desktop';
import {
  isIOSApp,
  versaoIOS,
  checarAtualizacaoIOS,
  instalarPeloAltStore,
  abrirUrlExternaIOS,
  type InfoAtualizacaoIOS,
} from '../ios';
import { Ic } from './Ic';
import { toast } from './Toast';

type ProgressoModal = {
  versao: string;
  pct: number | null;
  etapa: 'baixando' | 'instalando' | 'pronto_dmg';
};

type ListenerMac = (i: InfoAtualizacao | null) => void;
type ListenerIOS = (i: InfoAtualizacaoIOS | null) => void;
type ListenerModal = (m: ProgressoModal | null) => void;

let estadoMac: InfoAtualizacao | null = null;
let estadoIOS: InfoAtualizacaoIOS | null = null;
let estadoModal: ProgressoModal | null = null;
const ouvintesMac = new Set<ListenerMac>();
const ouvintesIOS = new Set<ListenerIOS>();
const ouvintesModal = new Set<ListenerModal>();

function publicarMac(i: InfoAtualizacao | null) {
  estadoMac = i;
  ouvintesMac.forEach((fn) => fn(i));
}

function publicarIOS(i: InfoAtualizacaoIOS | null) {
  estadoIOS = i;
  ouvintesIOS.forEach((fn) => fn(i));
}

function publicarModal(m: ProgressoModal | null) {
  estadoModal = m;
  ouvintesModal.forEach((fn) => fn(m));
}

async function iniciarAtualizacaoMac(mac: InfoAtualizacao, setPctLocal: (p: number | null) => void) {
  const versao = mac.nova || '';
  if (mac.dmgUrl) {
    publicarModal({ versao, pct: 0, etapa: 'baixando' });
    try {
      const resp = await fetch(mac.dmgUrl);
      if (!resp.ok || !resp.body) throw new Error('fallback');
      const total = Number(resp.headers.get('content-length') || 0);
      const reader = resp.body.getReader();
      const chunks: Uint8Array[] = [];
      let baixado = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          baixado += value.byteLength;
          if (total > 0) {
            const p = Math.min(100, Math.round((baixado * 100) / total));
            setPctLocal(p);
            publicarModal({ versao, pct: p, etapa: 'baixando' });
          } else {
            publicarModal({ versao, pct: null, etapa: 'baixando' });
          }
        }
      }
      const blob = new Blob(chunks as BlobPart[], { type: 'application/x-apple-diskimage' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Dito_${versao}_universal.dmg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setPctLocal(100);
      publicarModal({ versao, pct: 100, etapa: 'pronto_dmg' });
    } catch {
      window.open(mac.dmgUrl, '_blank');
      publicarModal({ versao, pct: 100, etapa: 'pronto_dmg' });
    }
    return;
  }

  publicarModal({ versao, pct: 0, etapa: 'baixando' });
  try {
    await instalarAtualizacao();
  } catch (e) {
    publicarModal(null);
    setPctLocal(null);
    toast(`Não foi possível atualizar agora: ${String(e)}`);
  }
}

function usarEstadoAtualizacao() {
  const desk = isDesktop();
  const ios = isIOSApp();
  const [mac, setMac] = useState<InfoAtualizacao | null>(estadoMac);
  const [iphone, setIphone] = useState<InfoAtualizacaoIOS | null>(estadoIOS);
  const [modal, setModal] = useState<ProgressoModal | null>(estadoModal);
  const [pct, setPct] = useState<number | null>(null);

  useEffect(() => {
    const fnModal: ListenerModal = (m) => setModal(m);
    ouvintesModal.add(fnModal);
    if (desk) {
      const fn: ListenerMac = (i) => setMac(i);
      ouvintesMac.add(fn);
      if (!estadoMac) lerInfoAtualizacao().then((i) => i && publicarMac(i));
      const offA = ouvirDesktop<InfoAtualizacao>('atualizacao', (i) => {
        publicarMac(i);
        if (!i.instalando) {
          setPct(null);
          if (estadoModal?.etapa !== 'pronto_dmg') publicarModal(null);
        }
      });
      const offB = ouvirDesktop<number>('atualizacao-progresso', (p) => {
        setPct(p);
        if (estadoModal) {
          publicarModal({
            versao: estadoModal.versao,
            pct: p,
            etapa: p >= 100 ? 'instalando' : 'baixando',
          });
        }
      });
      return () => { ouvintesModal.delete(fnModal); ouvintesMac.delete(fn); offA(); offB(); };
    }
    if (ios) {
      const fn: ListenerIOS = (i) => setIphone(i);
      ouvintesIOS.add(fn);
      if (!estadoIOS) {
        versaoIOS().then((atual) => {
          if (!estadoIOS && atual) publicarIOS({ atual, nova: null, url: null });
        });
      }
      return () => { ouvintesModal.delete(fnModal); ouvintesIOS.delete(fn); };
    }
    return () => { ouvintesModal.delete(fnModal); };
  }, [desk, ios]);

  return { desk, ios, mac, iphone, pct, setPct, modal };
}

// Aviso flutuante global (fica montado em App.tsx) + vigia automático no iPhone.
export function AtualizacaoApp() {
  const { desk, ios, mac, iphone, pct, setPct, modal } = usarEstadoAtualizacao();
  const [fechado, setFechado] = useState('');

  useEffect(() => {
    if (desk) {
      const t = setTimeout(() => { checarAtualizacao().then((i) => i && publicarMac(i)); }, 4000);
      return () => clearTimeout(t);
    }
    if (ios) {
      const verificar = () => {
        checarAtualizacaoIOS(true).then((i) => i && publicarIOS(i)).catch(() => {});
      };
      const t = setTimeout(verificar, 12000);
      const id = setInterval(verificar, 3 * 60 * 60 * 1000);
      return () => { clearTimeout(t); clearInterval(id); };
    }
  }, [desk, ios]);

  const modalProgresso = modal ? (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Atualizando o Dito">
      <div className="modal atualizacao-modal">
        <div className="row" style={{ gap: 10 }}>
          <Ic e="🚀" size={24} />
          <div className="col" style={{ gap: 2 }}>
            <h2 className="h2" style={{ margin: 0 }}>
              {modal.etapa === 'pronto_dmg'
                ? 'Instalador baixado'
                : modal.etapa === 'instalando'
                  ? 'Instalando o Dito'
                  : 'Baixando atualização'}
            </h2>
            {modal.versao && <span className="small muted">Versão {modal.versao} para Mac</span>}
          </div>
        </div>

        <div className="atualizacao-barra-wrap">
          <div className="atualizacao-barra" role="progressbar" aria-valuenow={modal.pct ?? 0} aria-valuemin={0} aria-valuemax={100}>
            <i className={modal.pct === null ? 'indet' : ''} style={{ width: `${modal.pct ?? 35}%` }} />
          </div>
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
            <strong className="atualizacao-pct">{modal.pct !== null ? `${modal.pct}%` : 'Baixando…'}</strong>
            <span className="small muted">
              {modal.etapa === 'pronto_dmg'
                ? 'Download concluído'
                : modal.etapa === 'instalando'
                  ? 'Iniciando instalação e reiniciando…'
                  : modal.pct !== null
                    ? `Faltam ${Math.max(0, 100 - modal.pct)}% para começar a instalação`
                    : 'Preparando arquivos…'}
            </span>
          </div>
        </div>

        {modal.etapa === 'pronto_dmg' && (
          <div className="col" style={{ gap: 10 }}>
            <div className="small muted" style={{ lineHeight: 1.5 }}>
              1. Abra o arquivo <b>Dito_{modal.versao}_universal.dmg</b> que acabou de baixar.<br />
              2. Arraste o ícone do <b>Dito</b> para <b>Aplicativos</b> e substitua.
            </div>
            <button type="button" className="btn primary" style={{ alignSelf: 'flex-end' }} onClick={() => publicarModal(null)}>
              Entendi
            </button>
          </div>
        )}
      </div>
    </div>
  ) : null;

  if (desk && mac?.nova && fechado !== mac.nova) {
    const ocupado = !!modal || mac.instalando;
    const titulo = !ocupado
      ? 'Atualização disponível'
      : pct === null
        ? 'Baixando atualização'
        : pct >= 100
          ? 'Instalando e reiniciando'
          : `Baixando atualização (${pct}%)`;
    return (
      <>
        <div className="atualizacao-flutuante">
          <button
            type="button"
            className="atualizacao-botao"
            disabled={ocupado}
            onClick={() => iniciarAtualizacaoMac(mac, setPct)}
          >
            <span className="atualizacao-ponto" aria-hidden />
            <span>
              <strong>{titulo}</strong>
              {!ocupado && <span className="atualizacao-sub">Versão {mac.nova} pronta · clique para instalar</span>}
            </span>
          </button>
          {!ocupado && (
            <button
              type="button"
              className="atualizacao-fechar"
              aria-label="Esconder aviso por agora"
              onClick={() => setFechado(mac.nova || '')}
            >
              ✕
            </button>
          )}
        </div>
        {modalProgresso}
      </>
    );
  }

  if (ios && iphone?.nova && iphone.url && fechado !== iphone.nova) {
    return (
      <div className="atualizacao-flutuante">
        <button
          type="button"
          className="atualizacao-botao"
          onClick={async () => {
            const modo = await instalarPeloAltStore(iphone.url!);
            toast(modo === 'altstore' ? 'Abrindo o AltStore para instalar a atualização.' : 'Abrindo o download da nova versão.');
          }}
        >
          <span className="atualizacao-ponto" aria-hidden />
          <span>
            <strong>Atualização disponível</strong>
            <span className="atualizacao-sub">Versão {iphone.nova} pronta · toque para atualizar</span>
          </span>
        </button>
        <button
          type="button"
          className="atualizacao-fechar"
          aria-label="Esconder aviso por agora"
          onClick={() => setFechado(iphone.nova || '')}
        >
          ✕
        </button>
      </div>
    );
  }

  return modalProgresso;
}

// Cartão fixo dentro de Ajustes para procurar e instalar atualizações a qualquer momento.
export function PainelAtualizacaoApp() {
  const { desk, ios, mac, iphone, pct, setPct, modal } = usarEstadoAtualizacao();
  const [buscando, setBuscando] = useState(false);

  const buscar = async () => {
    setBuscando(true);
    try {
      if (desk) {
        const res = await checarAtualizacao();
        if (res) publicarMac(res);
        if (res?.nova) {
          if (!res.dmgUrl) {
            setBuscando(false);
            iniciarAtualizacaoMac(res, setPct);
            return;
          }
          toast(`Nova versão ${res.nova} disponível para instalar!`);
        } else {
          toast(`Dito para Mac já está na versão mais nova${res?.atual ? ` (${res.atual})` : ''}.`);
        }
        return;
      }
      if (ios) {
        const res = await checarAtualizacaoIOS(false);
        if (res) publicarIOS(res);
        if (res?.nova) toast(`Nova versão ${res.nova} pronta para o iPhone!`);
        else toast(`Dito para iPhone já está na versão mais nova${res?.atual ? ` (${res.atual})` : ''}.`);
        return;
      }
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        await reg?.update();
      }
      toast('O Dito já está na versão mais nova.');
    } catch {
      toast('Não consegui verificar agora. Confira a internet.');
    } finally {
      setBuscando(false);
    }
  };

  if (desk) {
    const ocupado = !!modal || !!mac?.instalando;
    const rotuloInstalar = !ocupado
      ? `Instalar versão ${mac?.nova}`
      : pct === null
        ? 'Baixando atualização'
        : pct >= 100
          ? 'Instalando e reiniciando'
          : `Baixando atualização (${pct}%)`;
    return (
      <section className="card col" style={{ gap: 10 }}>
        <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
          <div>
            <b>Atualizações do Dito</b>
            <div className="small muted">
              {mac?.nova
                ? `Versão ${mac.nova} pronta para instalar (atual: ${mac.atual}).`
                : `Dito para Mac${mac?.atual ? ` · versão ${mac.atual}` : ''} · verifica automaticamente na nuvem.`}
            </div>
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          {mac?.nova && (
            <button
              type="button"
              className="btn"
              disabled={ocupado}
              onClick={() => iniciarAtualizacaoMac(mac, setPct)}
            >
              <Ic e="🚀" /> {rotuloInstalar}
            </button>
          )}
          {!ocupado && (
            <button type="button" className="btn ghost" disabled={buscando} onClick={buscar}>
              <Ic e="🔄" /> {buscando ? 'Verificando agora' : 'Buscar atualizações'}
            </button>
          )}
        </div>
      </section>
    );
  }

  if (ios) {
    return (
      <section className="card col" style={{ gap: 10 }}>
        <div>
          <b>Atualizações do Dito</b>
          <div className="small muted">
            {iphone?.nova
              ? `Versão ${iphone.nova} pronta (atual: ${iphone.atual}). Conecte no mesmo Wi-Fi do Mac com o AltServer aberto.`
              : `Dito para iPhone${iphone?.atual ? ` · versão ${iphone.atual}` : ''} · avisa quando sair pacote novo.`}
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          {iphone?.nova && iphone.url && (
            <>
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  const modo = await instalarPeloAltStore(iphone.url!);
                  toast(modo === 'altstore' ? 'Abrindo o AltStore para instalar a atualização.' : 'Abrindo o download da nova versão.');
                }}
              >
                <Ic e="🚀" /> Atualizar pelo AltStore ({iphone.nova})
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => { abrirUrlExternaIOS(iphone.url!); }}
              >
                Baixar arquivo .ipa
              </button>
            </>
          )}
          <button type="button" className="btn ghost" disabled={buscando} onClick={buscar}>
            <Ic e="🔄" /> {buscando ? 'Verificando agora' : 'Buscar atualizações'}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="card row" style={{ justifyContent: 'space-between', gap: 10 }}>
      <div>
        <b>Atualizações do Dito</b>
        <div className="small muted">No navegador, o Dito atualiza automaticamente a cada abertura.</div>
      </div>
      <button type="button" className="btn ghost" disabled={buscando} onClick={buscar}>
        <Ic e="🔄" /> {buscando ? 'Verificando agora' : 'Buscar atualizações'}
      </button>
    </section>
  );
}
