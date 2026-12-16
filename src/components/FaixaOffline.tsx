import { useEstadoOffline } from '../offline';
import { Ic } from './Ic';

// Faixa discreta e calma no topo: só aparece sem internet ou quando há alterações aguardando envio.
export function FaixaOffline() {
  const { online, pendentes, sincronizando, sincronizarAgora } = useEstadoOffline();
  if (online && !sincronizando && pendentes === 0) return null;

  return (
    <div className={`faixa-offline ${online ? 'sync' : 'off'}`} role="status" aria-live="polite">
      <Ic e={online ? '🔁' : '🌥️'} size={16} />
      <span className="grow small">
        {!online ? (
          <>
            <b>Modo offline ativo</b> — tudo que você anotar fica salvo aqui e sincroniza sozinho quando a internet voltar
            {pendentes > 0 ? ` (${pendentes} ${pendentes === 1 ? 'alteração guardada' : 'alterações guardadas'})` : ''}.
          </>
        ) : sincronizando ? (
          <>Sincronizando {pendentes} {pendentes === 1 ? 'alteração' : 'alterações'} com a nuvem</>
        ) : (
          <>{pendentes} {pendentes === 1 ? 'alteração aguardando envio' : 'alterações aguardando envio'}</>
        )}
      </span>
      {online && !sincronizando && pendentes > 0 && (
        <button type="button" className="btn ghost pequeno" onClick={() => sincronizarAgora()}>
          Sincronizar agora
        </button>
      )}
    </div>
  );
}
