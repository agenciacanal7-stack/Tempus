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

type ListenerMac = (i: InfoAtualizacao | null) => void;
type ListenerIOS = (i: InfoAtualizacaoIOS | null) => void;

let estadoMac: InfoAtualizacao | null = null;
let estadoIOS: InfoAtualizacaoIOS | null = null;
const ouvintesMac = new Set<ListenerMac>();
const ouvintesIOS = new Set<ListenerIOS>();

function publicarMac(i: InfoAtualizacao | null) {
  estadoMac = i;
  ouvintesMac.forEach((fn) => fn(i));
}

function publicarIOS(i: InfoAtualizacaoIOS | null) {
  estadoIOS = i;
  ouvintesIOS.forEach((fn) => fn(i));
}

function usarEstadoAtualizacao() {
  const desk = isDesktop();
  const ios = isIOSApp();
  const [mac, setMac] = useState<InfoAtualizacao | null>(estadoMac);
  const [iphone, setIphone] = useState<InfoAtualizacaoIOS | null>(estadoIOS);
  const [pct, setPct] = useState<number | null>(null);

  useEffect(() => {
    if (desk) {
      const fn: ListenerMac = (i) => setMac(i);
      ouvintesMac.add(fn);
      if (!estadoMac) lerInfoAtualizacao().then((i) => i && publicarMac(i));
      const offA = ouvirDesktop<InfoAtualizacao>('atualizacao', (i) => {
        publicarMac(i);
        if (!i.instalando) setPct(null);
      });
      const offB = ouvirDesktop<number>('atualizacao-progresso', (p) => setPct(p));
      return () => { ouvintesMac.delete(fn); offA(); offB(); };
    }
    if (ios) {
      const fn: ListenerIOS = (i) => setIphone(i);
      ouvintesIOS.add(fn);
      if (!estadoIOS) {
        versaoIOS().then((atual) => {
          if (!estadoIOS && atual) publicarIOS({ atual, nova: null, url: null });
        });
      }
      return () => { ouvintesIOS.delete(fn); };
    }
  }, [desk, ios]);

  return { desk, ios, mac, iphone, pct, setPct };
}

// Aviso flutuante global (fica montado em App.tsx) + vigia automático no iPhone.
export function AtualizacaoApp() {
  const { desk, ios, mac, iphone, pct, setPct } = usarEstadoAtualizacao();
  const [baixando, setBaixando] = useState(false);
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

  if (desk && mac?.nova && fechado !== mac.nova) {
    const ocupado = baixando || mac.instalando;
    const titulo = !ocupado
      ? 'Atualização disponível'
      : pct === null
        ? 'Baixando atualização'
        : pct >= 100
          ? 'Instalando e reiniciando'
          : `Baixando atualização (${pct}%)`;
    return (
      <div className="atualizacao-flutuante">
        <button
          type="button"
          className="atualizacao-botao"
          disabled={ocupado}
          onClick={() => {
            if (mac.dmgUrl) {
              window.open(mac.dmgUrl, '_blank');
              toast('Baixando o instalador novo do Dito para Mac.');
              return;
            }
            setBaixando(true);
            instalarAtualizacao().catch((e) => {
              setBaixando(false);
              setPct(null);
              toast(`Não foi possível atualizar agora: ${String(e)}`);
            });
          }}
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

  return null;
}

// Cartão fixo dentro de Ajustes para procurar e instalar atualizações a qualquer momento.
export function PainelAtualizacaoApp() {
  const { desk, ios, mac, iphone, pct, setPct } = usarEstadoAtualizacao();
  const [buscando, setBuscando] = useState(false);
  const [baixando, setBaixando] = useState(false);

  const buscar = async () => {
    setBuscando(true);
    try {
      if (desk) {
        const res = await checarAtualizacao();
        if (res) publicarMac(res);
        if (res?.nova) toast(`Nova versão ${res.nova} disponível para instalar!`);
        else toast(`Dito para Mac já está na versão mais nova${res?.atual ? ` (${res.atual})` : ''}.`);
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
    const ocupado = baixando || !!mac?.instalando;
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
              onClick={() => {
                if (mac.dmgUrl) {
                  window.open(mac.dmgUrl, '_blank');
                  toast('Baixando o instalador novo do Dito para Mac.');
                  return;
                }
                setBaixando(true);
                instalarAtualizacao().catch((e) => {
                  setBaixando(false);
                  setPct(null);
                  toast(`Não foi possível atualizar agora: ${String(e)}`);
                });
              }}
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
