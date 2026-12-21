import { createClient } from '@supabase/supabase-js';
import { criarStorageMemoriaNativo, detectarPlataformaSessao, ehAmbienteNativo } from './sessaoSegura';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

const plataforma = detectarPlataformaSessao();
const nativo = ehAmbienteNativo();
const urlCliente = url || 'https://exemplo.supabase.co';
const chaveAuth = 'sb-' + new URL(urlCliente).hostname.split('.')[0] + '-auth-token';

export const supabaseUrl = url || '';
export const supabaseAnonKey = key || '';
export const configured = Boolean(url && key);
export const supabase = createClient(urlCliente, key || 'chave-ausente', {
  auth: {
    flowType: 'pkce',
    detectSessionInUrl: true,
    persistSession: true,
    // No macOS Desktop (Tauri), a renovação é serializada pelo coordenador nativo (mutex no Rust + Keychain),
    // evitando corrida entre WebView e processo em segundo plano com o mesmo refresh_token.
    autoRefreshToken: plataforma !== 'macos-tauri',
    // Em apps nativos (Mac, iOS, futuro Android), impede gravação de tokens em localStorage;
    // a persistência real é feita exclusivamente no Keychain / Android Keystore via sessaoSegura.ts.
    ...(nativo ? { storageKey: chaveAuth, storage: criarStorageMemoriaNativo({ chaveAuth }) } : {}),
  },
});
