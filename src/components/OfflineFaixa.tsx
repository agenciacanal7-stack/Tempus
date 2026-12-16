import { useStatusOffline } from '../offline';

// Faixa calma no topo quando está sem internet ou sincronizando alterações pendentes.
// Quando está online e tudo salvo na nuvem, não ocupa espaço nenhum.
export function OfflineFaixa() {
  const { online, pendentes, sincronizando, sincronizarAgora } = useStatusOffline();
  if (online && !sincronizando && pendentes === 0) return null;

  return (
    <div className={`offline-faixa ${online ? 'sync' : ''}`} role="status" aria-live="polite">
      <span className="offline-faixa-icone" aria-hidden="true">
        {online ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 12a8 8 0 0 1 14-5.3M20 4v4h-4M20 12a8 8 0 0 1-14 5.3M4 20v-4h4" />
          </svg>
        ) : (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M7 18a4 4 0 1 1 1-7.9A5 5 0 0 1 18 12a3 3 0 0 1 0 6z" />
            <path d="M4 4l16 16" />
          </svg>
        )}
      </span>
      <span className="grow small">
        {!online ? (
          <>
            <b>Modo offline</b> · Tudo continua sendo salvo neste aparelho
            {pendentes > 0 ? ` (${pendentes} ${pendentes === 1 ? 'alteração' : 'alterações'} aguardando internet)` : ''}
          </>
        ) : sincronizando ? (
          <><b>Sincronizando</b> · Salvando {pendentes || 1} {pendentes === 1 ? 'alteração' : 'alterações'} na nuvem…</>
        ) : (
          <><b>{pendentes} {pendentes === 1 ? 'alteração' : 'alterações'} para sincronizar</b></>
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
