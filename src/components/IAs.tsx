import { useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { Help } from './Help';
import { toast } from './Toast';

const BASE = 'https://tempus-mu-three.vercel.app';

function novaChave() {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return 'tps_' + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

function Copiar({ label, value }: { label: string; value: string }) {
  return (
    <div className="col" style={{ gap: 4 }}>
      <div className="small muted">{label}</div>
      <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
        <input readOnly value={value} onFocus={(e) => e.target.select()} style={{ flex: 1, minWidth: 0, fontFamily: 'monospace', fontSize: 13 }} />
        <button className="btn" onClick={() => navigator.clipboard.writeText(value).then(() => toast('Copiado!'))}>Copiar</button>
      </div>
    </div>
  );
}

export function IAs() {
  const [key, setKey] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [aba, setAba] = useState<'claude' | 'chatgpt' | 'gemini' | 'siri'>('claude');

  useEffect(() => {
    supabase.from('ai_keys').select('key').maybeSingle().then(({ data }) => { setKey(data?.key || null); setLoaded(true); });
  }, []);

  const gerar = async () => {
    const k = novaChave();
    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase.from('ai_keys').upsert({ user_id: u.user?.id, key: k, created_at: new Date().toISOString() });
    if (error) return toast(`Não deu: ${error.message}`);
    setKey(k);
    toast('Chave pronta!');
  };

  const mcpUrl = `${BASE}/api/mcp`;
  const tarefasUrl = `${BASE}/api/tarefas`;
  const bearerHeader = key ? `Bearer ${key}` : '';

  return (
    <section className="card col">
      <div className="row" style={{ gap: 8 }}>
        <h2 className="h2 grow">Conectar IAs</h2>
        <Help label="Como as IAs entram no Dito?">
          Fale com o Claude, ChatGPT ou Siri para criar tarefas direto no Dito. A chave é só sua e vai sempre no cabeçalho Authorization (nunca na URL).
        </Help>
      </div>
      {!loaded ? <div className="small muted">Carregando…</div> : !key ? (
        <>
          <div className="small muted">Primeiro, gere a sua chave pessoal. Leva 1 segundo.</div>
          <button className="btn primary" style={{ alignSelf: 'flex-start' }} onClick={gerar}>Gerar minha chave</button>
        </>
      ) : (
        <>
          <div className="row" style={{ gap: 6 }}>
            {(['claude', 'chatgpt', 'gemini', 'siri'] as const).map((a) => (
              <button key={a} className={`btn ${aba === a ? 'primary' : 'ghost'}`} style={{ minHeight: 38, padding: '6px 14px', borderRadius: 999 }} onClick={() => setAba(a)}>
                {a === 'claude' ? 'Claude' : a === 'chatgpt' ? 'ChatGPT' : a === 'gemini' ? 'Gemini' : 'Siri'}
              </button>
            ))}
          </div>

          {aba === 'claude' && (
            <div className="col" style={{ gap: 10 }}>
              <ol className="small" style={{ margin: 0, paddingLeft: 20, lineHeight: 1.7 }}>
                <li>No cliente MCP compatível com cabeçalho <b>Authorization</b> (ex.: Claude Desktop / CLI / conector com Bearer), adicione o servidor remoto abaixo.</li>
                <li>Use a URL limpa (sem chave na URL) e configure o cabeçalho <b>Authorization</b> com o valor Bearer abaixo.</li>
                <li>Numa conversa, peça: "anota no Dito: …".</li>
              </ol>
              <Copiar label="URL do servidor MCP (sem chave)" value={mcpUrl} />
              <Copiar label="Cabeçalho Authorization" value={bearerHeader} />
              <div className="small muted">Nota: conectores web que exigem OAuth sem opção de cabeçalho Bearer precisarão de suporte OAuth dedicado em etapa futura.</div>
            </div>
          )}

          {aba === 'chatgpt' && (
            <div className="col" style={{ gap: 10 }}>
              <div className="small"><b>Jeito 1 (conector MCP com Bearer):</b> use a URL abaixo (sem chave) e envie o cabeçalho <b>Authorization</b> com o valor Bearer.</div>
              <Copiar label="URL do servidor MCP (sem chave)" value={mcpUrl} />
              <Copiar label="Cabeçalho Authorization" value={bearerHeader} />
              <div className="small" style={{ marginTop: 6 }}><b>Jeito 2 (GPT próprio, recomendado no Plus):</b></div>
              <ol className="small" style={{ margin: 0, paddingLeft: 20, lineHeight: 1.7 }}>
                <li>Em chatgpt.com, vá em <b>Explorar GPTs › Criar</b> › aba <b>Configurar</b>.</li>
                <li>Nome: <b>Dito</b>. Em Instruções, cole: "Quando eu pedir para anotar ou agendar algo, use criarTarefas. Fale em português."</li>
                <li>Em <b>Ações › Criar nova ação › Importar de URL</b>, cole o link do esquema abaixo.</li>
                <li>Em <b>Autenticação</b>: Chave de API › <b>Bearer</b> › cole apenas a sua chave.</li>
                <li>Salve como <b>Somente eu</b>.</li>
              </ol>
              <Copiar label="Link do esquema" value={`${BASE}/openapi.json`} />
              <Copiar label="Sua chave (Bearer)" value={key} />
            </div>
          )}

          {aba === 'siri' && (
            <div className="col" style={{ gap: 10 }}>
              <div className="small">Diga só <b>"E aí Siri, Dito"</b> ou toque duas vezes nas costas do iPhone, e fale a tarefa. Ela cai na sua caixa de entrada. Monte uma vez no app <b>Atalhos</b> do iPhone:</div>
              <ol className="small" style={{ margin: 0, paddingLeft: 20, lineHeight: 1.7 }}>
                <li>Abra <b>Atalhos</b> › <b>+</b> (novo atalho). Dê o nome <b>Dito</b> (é o que você vai falar para a Siri). Não use "anota" nem "lembra" no nome: a Siri manda essas palavras para as Notas e os Lembretes dela.</li>
                <li>Adicione a ação <b>Ditar Texto</b> (idioma: Português do Brasil).</li>
                <li>Adicione <b>Obter Conteúdo do URL</b>. Cole a URL abaixo (sem chave na URL).</li>
                <li>Toque em <b>Mostrar Mais</b>: Método <b>POST</b>.</li>
                <li>Em <b>Cabeçalhos</b>, adicione a chave <b>Authorization</b> com o valor Bearer abaixo.</li>
                <li>Em <b>Corpo da Requisição</b>: escolha <b>JSON</b> e adicione o campo de texto <b>titulo</b> com o valor <b>Texto Ditado</b>.</li>
                <li>(Opcional) Adicione <b>Mostrar Notificação</b> com "Anotado no Dito ✓".</li>
                <li>Sem falar com a Siri: <b>Ajustes</b> › <b>Acessibilidade</b> › <b>Toque</b> › <b>Tocar Atrás</b> › <b>Toque Duplo</b> › escolha o atalho <b>Dito</b>.</li>
                <li>Pronto. Teste falando: "E aí Siri, Dito".</li>
              </ol>
              <Copiar label="URL para o atalho (sem chave)" value={tarefasUrl} />
              <Copiar label="Cabeçalho Authorization" value={bearerHeader} />
            </div>
          )}

          {aba === 'gemini' && (
            <div className="small" style={{ lineHeight: 1.7 }}>
              O Gemini não aceita conectores próprios, mas ele mexe no seu <b>Google Agenda</b>. Então é só pedir: "Gemini, coloca na minha agenda ligar pro banco sexta às 10h". O evento aparece no Dito (Hoje e Agenda) em poucos minutos, porque o Google Agenda já está conectado.
            </div>
          )}

          <div className="small muted">Segurança: se você já usou um link antigo com <code>?k=...</code>, clique em <b>Trocar chave</b> depois de atualizar seus atalhos para invalidar a chave antiga.</div>
          <button className="btn ghost small" style={{ alignSelf: 'flex-start' }} onClick={() => { if (confirm('Gerar uma chave nova? As IAs e atalhos conectados vão precisar do novo cabeçalho Authorization.')) gerar(); }}>Trocar chave</button>
        </>
      )}
    </section>
  );
}
