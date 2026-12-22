import { useCallback, useEffect, useState } from 'react';
import { Ic } from './Ic';
import {
  desconectarDispositivoRemoto,
  formatarLocalizacao,
  formatarTempoRelativo,
  listarDispositivosConectados,
  type DispositivoConectado,
} from '../dispositivos';

function iconeAparelho(aparelho: string, descricao: string): string {
  const txt = `${aparelho} ${descricao}`.toLowerCase();
  if (txt.includes('iphone') || txt.includes('android') || txt.includes('celular')) return '📱';
  if (txt.includes('ipad')) return '📱';
  if (txt.includes('mac') || txt.includes('windows') || txt.includes('linux')) return '💻';
  return '🌐';
}

export function DispositivosConectados({
  accessToken,
  onToast,
  onSairEste,
}: {
  accessToken?: string;
  onToast: (msg: string) => void;
  onSairEste: () => void | Promise<void>;
}) {
  const [lista, setLista] = useState<DispositivoConectado[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [saindoId, setSaindoId] = useState<string | null>(null);
  const [erro, setErro] = useState('');
  const [migracaoPendente, setMigracaoPendente] = useState(false);

  const carregar = useCallback(async () => {
    if (!accessToken) return;
    setCarregando(true);
    setErro('');
    const res = await listarDispositivosConectados(accessToken);
    if (res.ok) {
      setLista(res.dispositivos);
      setMigracaoPendente(Boolean(res.migracaoPendente));
    } else {
      setErro(res.erro || 'Não foi possível carregar os aparelhos.');
    }
    setCarregando(false);
  }, [accessToken]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const desconectar = async (d: DispositivoConectado) => {
    if (!accessToken) return;
    setSaindoId(d.id);
    const res = await desconectarDispositivoRemoto(accessToken, { id: d.id, device_id: d.device_id });
    setSaindoId(null);
    if (!res.ok) {
      onToast(res.erro || 'Não foi possível desconectar este aparelho.');
      return;
    }
    if (d.atual) {
      await onSairEste();
      return;
    }
    setLista((prev) => prev.filter((item) => item.id !== d.id));
    onToast(`${d.descricao} foi desconectado.`);
  };

  return (
    <div className="ajuste-grupo">
      <div className="ajuste-grupo-titulo" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span>Onde sua conta está conectada</span>
        <button
          type="button"
          className="btn ghost"
          style={{ padding: '4px 10px', fontSize: 12 }}
          onClick={() => void carregar()}
          disabled={carregando || !accessToken}
        >
          <Ic e="refresh" size={14} /> {carregando ? 'Atualizando...' : 'Atualizar'}
        </button>
      </div>

      <div className="card col" style={{ gap: 10 }}>
        {migracaoPendente ? (
          <span className="small muted">
            A lista completa de aparelhos ficará disponível assim que a atualização do banco for aplicada.
          </span>
        ) : erro ? (
          <span className="small muted">{erro}</span>
        ) : lista.length === 0 && !carregando ? (
          <span className="small muted">
            Nenhum outro aparelho registrado ainda. Assim que você abrir o Dito em cada aparelho, ele aparecerá aqui.
          </span>
        ) : (
          lista.map((d) => (
            <div
              key={d.id}
              className="row"
              style={{
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                padding: '10px 12px',
                borderRadius: 12,
                border: '1px solid var(--line)',
                flexWrap: 'wrap',
              }}
            >
              <div className="row" style={{ gap: 10, alignItems: 'center', minWidth: 0, flex: '1 1 200px' }}>
                <Ic e={iconeAparelho(d.aparelho, d.descricao)} size={20} />
                <div className="col" style={{ gap: 2, minWidth: 0 }}>
                  <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <b style={{ fontSize: 14 }}>{d.descricao}</b>
                    {d.atual && (
                      <span
                        className="small"
                        style={{
                          padding: '2px 8px',
                          borderRadius: 999,
                          background: 'rgba(134, 210, 174, 0.16)',
                          color: 'var(--accent)',
                          fontWeight: 600,
                        }}
                      >
                        Este aparelho
                      </span>
                    )}
                  </div>
                  <span className="small muted">
                    {formatarLocalizacao(d)} · {formatarTempoRelativo(d.ultimo_acesso)}
                    {d.versao_app ? ` · v${d.versao_app}` : ''}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="btn ghost"
                style={{ padding: '6px 12px', fontSize: 13 }}
                disabled={saindoId === d.id}
                onClick={() => void desconectar(d)}
              >
                {saindoId === d.id ? 'Desconectando...' : d.atual ? 'Sair daqui' : 'Desconectar'}
              </button>
            </div>
          ))
        )}
        <span className="small muted">
          Ao desconectar um aparelho, só ele sai da conta. Seus outros aparelhos continuam conectados.
        </span>
      </div>
    </div>
  );
}
