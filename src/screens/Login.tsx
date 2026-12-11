import { useState } from 'react';
import { supabase, configured } from '../supabase';
import { Icon } from '../components/Icon';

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

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <form className="card col" style={{ width: '100%', maxWidth: 400, gap: 14, padding: 30 }} onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="row" style={{ gap: 10 }}><Icon name="logo" size={30} color="var(--primary)" /><span style={{ fontSize: 26, fontWeight: 800 }}>Tempus</span></div>
        <div className="muted">Uma coisa de cada vez.</div>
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
