import { useEffect, useState } from 'react';
import { supabase, configured } from '../supabase';
import { SloganAnimado } from '../components/SloganAnimado';
import {
  mapearErroAuthSeguro,
  obterUrlRetornoAuthSeguro,
  registrarTentativaAuth,
  TAMANHO_MAX_NOVA_SENHA,
  TAMANHO_MIN_NOVA_SENHA,
  validarNovaSenha,
  verificarRateLimitAuth,
} from '../segurancaAuth';

export type ModoLogin = 'entrar' | 'criar' | 'esqueci' | 'redefinir';

type LoginProps = {
  modoInicial?: ModoLogin;
  erroInicial?: string | null;
  aoConcluirRedefinicao?: () => void;
};

export function Login({ modoInicial = 'entrar', erroInicial = null, aoConcluirRedefinicao }: LoginProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [mode, setMode] = useState<ModoLogin>(modoInicial);
  const [msg, setMsg] = useState<string | null>(erroInicial);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setMode(modoInicial);
  }, [modoInicial]);

  useEffect(() => {
    if (erroInicial) setMsg(erroInicial);
  }, [erroInicial]);

  const trocarModo = (novo: ModoLogin) => {
    setMode(novo);
    setMsg(null);
    setPassword('');
    setConfirmPassword('');
  };

  const submit = async () => {
    setMsg(null);
    const emailLimpo = email.trim();

    if (mode === 'entrar') {
      const rl = verificarRateLimitAuth('entrar');
      if (!rl.permitido) {
        setMsg(`Muitas tentativas seguidas. Aguarde ${rl.aguardarSegundos}s para tentar novamente.`);
        return;
      }
      setBusy(true);
      const r = await supabase.auth.signInWithPassword({ email: emailLimpo, password });
      setBusy(false);
      if (r.error) {
        const resRl = registrarTentativaAuth('entrar', false);
        const base = mapearErroAuthSeguro('entrar', r.error);
        setMsg(resRl.aguardarSegundos > 0 ? `${base} Aguarde ${resRl.aguardarSegundos}s antes de tentar novamente.` : base);
      } else {
        registrarTentativaAuth('entrar', true);
      }
      return;
    }

    if (mode === 'criar') {
      const rl = verificarRateLimitAuth('criar');
      if (!rl.permitido) {
        setMsg(`Aguarde ${rl.aguardarSegundos}s antes de tentar criar outra conta.`);
        return;
      }
      const val = validarNovaSenha(password, emailLimpo);
      if (!val.valida) {
        setMsg(val.motivo || 'Escolha uma senha mais segura.');
        return;
      }
      if (password !== confirmPassword) {
        setMsg('As duas senhas precisam ser iguais.');
        return;
      }
      setBusy(true);
      const r = await supabase.auth.signUp({
        email: emailLimpo,
        password,
        options: { emailRedirectTo: obterUrlRetornoAuthSeguro('inicio') },
      });
      setBusy(false);
      if (r.error) {
        registrarTentativaAuth('criar', false);
        setMsg(mapearErroAuthSeguro('criar', r.error));
      } else {
        registrarTentativaAuth('criar', true);
        if (!r.data.session) {
          // Mensagem neutra: evita confirmar se o e-mail já estava cadastrado.
          setMsg('Se este e-mail ainda não tiver cadastro, enviamos um link de confirmação. Confira sua caixa de entrada e o spam.');
        }
      }
      return;
    }

    if (mode === 'esqueci') {
      const rl = verificarRateLimitAuth('recuperar');
      if (!rl.permitido) {
        setMsg(`Aguarde ${rl.aguardarSegundos}s antes de solicitar um novo link de recuperação.`);
        return;
      }
      setBusy(true);
      const r = await supabase.auth.resetPasswordForEmail(emailLimpo, {
        redirectTo: obterUrlRetornoAuthSeguro('redefinir'),
      });
      setBusy(false);
      registrarTentativaAuth('recuperar', !r.error);
      if (r.error) {
        setMsg(mapearErroAuthSeguro('recuperar', r.error));
      } else {
        setMsg('Se encontrarmos uma conta com este e-mail, enviaremos um link temporário para redefinir sua senha. Verifique também o spam.');
      }
      return;
    }

    if (mode === 'redefinir') {
      const rl = verificarRateLimitAuth('redefinir');
      if (!rl.permitido) {
        setMsg(`Aguarde ${rl.aguardarSegundos}s para tentar novamente.`);
        return;
      }
      const val = validarNovaSenha(password);
      if (!val.valida) {
        setMsg(val.motivo || 'Escolha uma senha mais segura.');
        return;
      }
      if (password !== confirmPassword) {
        setMsg('As duas senhas precisam ser iguais.');
        return;
      }
      setBusy(true);
      const r = await supabase.auth.updateUser({ password });
      setBusy(false);
      if (r.error) {
        registrarTentativaAuth('redefinir', false);
        setMsg(mapearErroAuthSeguro('redefinir', r.error));
      } else {
        registrarTentativaAuth('redefinir', true);
        setPassword('');
        setConfirmPassword('');
        setMsg('Senha atualizada com segurança!');
        aoConcluirRedefinicao?.();
      }
    }
  };

  const google = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: obterUrlRetornoAuthSeguro('inicio'),
          queryParams: { prompt: 'select_account' },
        },
      });
      if (error) throw error;
    } catch (error) {
      setBusy(false);
      setMsg(mapearErroAuthSeguro('google', error));
    }
  };

  const validacaoAtual = (mode === 'criar' || mode === 'redefinir') && password
    ? validarNovaSenha(password, email)
    : null;

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <form
        className="card col"
        style={{ width: '100%', maxWidth: 420, gap: 14, padding: 30 }}
        onSubmit={(e) => { e.preventDefault(); submit(); }}
      >
        <div className="col" style={{ gap: 4 }}>
          <img className="logo-claro" src="/logo-claro.png" alt="Dito" style={{ height: 38, width: 'auto', alignSelf: 'flex-start' }} />
          <img className="logo-escuro" src="/logo-escuro.png" alt="Dito" style={{ height: 38, width: 'auto', alignSelf: 'flex-start' }} />
          <SloganAnimado tamanho={14} />
        </div>

        <div className="muted">
          {mode === 'esqueci'
            ? 'Recuperar acesso à sua conta.'
            : mode === 'redefinir'
              ? 'Crie uma nova senha para voltar ao Dito.'
              : 'Uma coisa de cada vez.'}
        </div>

        {(mode === 'entrar' || mode === 'criar') && (
          <>
            <button type="button" className="btn big" onClick={google} disabled={busy} style={{ gap: 10 }}>
              <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
              Entrar com Google
            </button>
            <div className="row small muted" style={{ gap: 8 }}>
              <span style={{ flex: 1, height: 1, background: 'var(--line)' }} />
              ou com e-mail
              <span style={{ flex: 1, height: 1, background: 'var(--line)' }} />
            </div>
          </>
        )}

        {!configured && <div className="helpbox">Falta ligar o banco de dados (variáveis VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY).</div>}

        {mode !== 'redefinir' && (
          <label className="col small">
            E-mail
            <input
              className="input"
              type="email"
              name="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
        )}

        {mode !== 'esqueci' && (
          <label className="col small">
            {mode === 'redefinir' ? 'Nova senha' : 'Senha'}
            <input
              className="input"
              type="password"
              name={mode === 'entrar' ? 'password' : 'new-password'}
              autoComplete={mode === 'entrar' ? 'current-password' : 'new-password'}
              minLength={mode === 'entrar' ? 1 : TAMANHO_MIN_NOVA_SENHA}
              maxLength={TAMANHO_MAX_NOVA_SENHA}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {(mode === 'criar' || mode === 'redefinir') && (
              <span className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                {validacaoAtual
                  ? (validacaoAtual.valida
                      ? `Força: ${validacaoAtual.forca === 'forte' ? 'Forte' : 'Boa'} · Aceita frases-senha e gerenciador de senhas.`
                      : validacaoAtual.motivo)
                  : `Mínimo ${TAMANHO_MIN_NOVA_SENHA} caracteres. Frases-senha com espaços e gerenciadores de senhas são aceitos.`}
              </span>
            )}
          </label>
        )}

        {(mode === 'criar' || mode === 'redefinir') && (
          <label className="col small">
            Confirmar senha
            <input
              className="input"
              type="password"
              name="confirm-password"
              autoComplete="new-password"
              minLength={TAMANHO_MIN_NOVA_SENHA}
              maxLength={TAMANHO_MAX_NOVA_SENHA}
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </label>
        )}

        {msg && <div className="helpbox" role="status">{msg}</div>}

        <button className="btn big primary" disabled={busy}>
          {mode === 'entrar'
            ? 'Entrar'
            : mode === 'criar'
              ? 'Criar conta'
              : mode === 'esqueci'
                ? 'Enviar link de recuperação'
                : 'Salvar nova senha'}
        </button>

        {mode === 'entrar' && (
          <div className="col" style={{ gap: 4 }}>
            <button type="button" className="btn link" onClick={() => trocarModo('esqueci')}>Esqueci minha senha</button>
            <button type="button" className="btn link" onClick={() => trocarModo('criar')}>Primeira vez? Criar conta</button>
          </div>
        )}

        {mode === 'criar' && (
          <button type="button" className="btn link" onClick={() => trocarModo('entrar')}>Já tenho conta</button>
        )}

        {mode === 'esqueci' && (
          <button type="button" className="btn link" onClick={() => trocarModo('entrar')}>Voltar para entrar</button>
        )}

        {mode === 'redefinir' && (
          <button
            type="button"
            className="btn link"
            onClick={() => { aoConcluirRedefinicao?.(); trocarModo('esqueci'); }}
          >
            Link expirado? Pedir novo link
          </button>
        )}

        <div className="col" style={{ gap: 6, marginTop: 6, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
          <p className="small muted" style={{ margin: 0, lineHeight: 1.5 }}>
            O Dito organiza tarefas, rotinas, hábitos e compromissos do dia em um só lugar, com sincronização opcional em uma agenda dedicada no Google Agenda.
          </p>
          <div className="row small muted" style={{ gap: 12, flexWrap: 'wrap' }}>
            <a href="/privacidade.html" style={{ color: 'inherit', textDecoration: 'underline' }}>Política de Privacidade</a>
            <a href="/termos.html" style={{ color: 'inherit', textDecoration: 'underline' }}>Termos de Uso</a>
          </div>
        </div>
      </form>
    </div>
  );
}
