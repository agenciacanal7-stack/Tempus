type Props = { etapa?: 'sessao' | 'acesso'; falhou?: boolean };
export function TelaAbertura({ etapa = 'sessao', falhou = false }: Props) {
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <div className="card col" style={{ width: '100%', maxWidth: 360, textAlign: 'center', gap: 16 }} role="status" aria-live="polite">
        <img src="/logo-claro.png" alt="Dito" style={{ maxWidth: 110, margin: '0 auto' }} />
        <p>{falhou ? 'Não foi possível abrir o Dito agora.' : etapa === 'acesso' ? 'Verificando acesso…' : 'Preparando sua sessão…'}</p>
        {falhou && <><p className="muted">Confira sua conexão e tente novamente. Seus dados locais serão preservados.</p><button className="btn primary" onClick={() => window.location.reload()}>Tentar novamente</button></>}
      </div>
    </main>
  );
}
