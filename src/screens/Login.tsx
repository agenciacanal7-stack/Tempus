import { useState } from 'react';
import { supabase, configured } from '../supabase';
import { SloganAnimado } from '../components/SloganAnimado';

export function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'entrar' | 'criar'>('entrar');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true); setMsg(null);
    const r = mode === 'entrar'
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin } });
    setBusy(false);
    if (r.error) setMsg(r.error.message === 'Invalid login credentials' ? 'E-mail ou senha não conferem.' : r.error.message);
    else if (mode === 'criar' && !r.data.session) setMsg('Conta criada! Confirme pelo link que chegou no seu e-mail e depois entre aqui.');
  };

  const google = async () => {
    setBusy(true); setMsg(null);
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${window.location.origin}/`, queryParams: { prompt: 'select_account' } } });
    if (error) { setBusy(false); setMsg(error.message); }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <form className="card col" style={{ width: '100%', maxWidth: 400, gap: 14, padding: 30 }} onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="col" style={{ gap: 4 }}><img className="logo-claro" src="/logo-claro.png" alt="Dito" style={{ height: 38, width: 'auto', alignSelf: 'flex-start' }} /><img className="logo-escuro" src="/logo-escuro.png" alt="Dito" style={{ height: 38, width: 'auto', alignSelf: 'flex-start' }} /><SloganAnimado tamanho={14} /></div>
        <div className="muted">Uma coisa de cada vez.</div>
        <button type="button" className="btn big" onClick={google} disabled={busy} style={{ gap: 10 }}>
          <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
          Entrar com Google
        </button>
        <div className="row small muted" style={{ gap: 8 }}><span style={{ flex: 1, height: 1, background: 'var(--line)' }} />ou com e-mail<span style={{ flex: 1, height: 1, background: 'var(--line)' }} /></div>
        {!configured && <div className="helpbox">Falta ligar o banco de dados (variáveis VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY).</div>}
        <label className="col small">E-mail<input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="col small">Senha<input className="input" type="password" autoComplete={mode === 'entrar' ? 'current-password' : 'new-password'} minLength={6} required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {msg && <div className="helpbox">{msg}</div>}
        <button className="btn big primary" disabled={busy}>{mode === 'entrar' ? 'Entrar' : 'Criar conta'}</button>
        <button type="button" className="btn link" onClick={() => setMode(mode === 'entrar' ? 'criar' : 'entrar')}>{mode === 'entrar' ? 'Primeira vez? Criar conta' : 'Já tenho conta'}</button>
      </form>
    </div>
  );
}
