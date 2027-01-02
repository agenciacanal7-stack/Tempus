// Envio de e-mails transacionais com a identidade visual do Dito (sem custo adicional).
// Suporta Brevo (grátis: 300 e-mails/dia para qualquer destinatário) e Resend (fallback opcional).

const APP_URL_PADRAO = 'https://tempus-mu-three.vercel.app';
const LOGO_URL_PADRAO = `${APP_URL_PADRAO}/logo-claro.png`;

function escaparHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function obterRemetente(): { email: string; nome: string } {
  const email = (process.env.EMAIL_REMETENTE || 'suportedito@gmail.com').trim();
  const nome = (process.env.EMAIL_REMETENTE_NOME || 'Dito').trim();
  return { email, nome };
}

function obterChaveBrevo(): string {
  return (process.env.BREVO_API_KEY || process.env.Mail_Dito || process.env.brevo_mail || '').trim();
}

export function provedorEmailAtivo(): 'brevo' | 'resend' | null {
  if (obterChaveBrevo()) return 'brevo';
  if ((process.env.RESEND_API_KEY || '').trim()) return 'resend';
  return null;
}

export function emailConfigurado(): boolean {
  return provedorEmailAtivo() !== null;
}

export function gerarHtmlEmailAprovacao(params: {
  nome?: string | null;
  urlApp?: string | null;
}): { assunto: string; html: string; texto: string } {
  const primeiroNome = String(params.nome || '')
    .trim()
    .split(/\s+/)[0]
    .slice(0, 40);
  const saudacao = primeiroNome ? `Olá, ${escaparHtml(primeiroNome)}!` : 'Olá!';
  const saudacaoTexto = primeiroNome ? `Olá, ${primeiroNome}!` : 'Olá!';
  const urlApp = /^https:\/\//i.test(String(params.urlApp || '')) ? String(params.urlApp) : APP_URL_PADRAO;
  const assunto = 'Sua conta no Dito foi aprovada!';

  const texto = [
    saudacaoTexto,
    '',
    'Boa notícia: seu acesso ao Dito foi aprovado.',
    'Agora você já pode entrar e começar a organizar seu dia com calma — uma coisa de cada vez.',
    '',
    `Abrir o Dito: ${urlApp}`,
    '',
    'Dica para iPhone: abra o link no Safari, toque em Compartilhar e depois em "Adicionar à Tela de Início".',
    '',
    'Pensou. Falou. Feito.',
    'Equipe Dito',
  ].join('\n');

  const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escaparHtml(assunto)}</title>
</head>
<body style="margin:0;padding:0;background:#F6F3EC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1F2B26;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F6F3EC;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#FFFFFF;border-radius:24px;border:1px solid #E6E0D3;overflow:hidden;">
          <tr>
            <td style="padding:28px 32px 20px;border-bottom:1px solid #EFEAE0;background:#FBF9F4;">
              <img src="${LOGO_URL_PADRAO}" alt="Dito" height="34" style="display:block;height:34px;width:auto;border:0;" />
              <p style="margin:8px 0 0;font-size:13px;color:#5D6B64;letter-spacing:0.01em;">Pensou. Falou. Feito.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px 24px;">
              <span style="display:inline-block;padding:5px 12px;border-radius:999px;background:#E8F1EC;color:#3E644B;font-size:12px;font-weight:700;letter-spacing:0.02em;">Acesso aprovado</span>
              <h1 style="margin:14px 0 12px;font-size:24px;line-height:1.25;color:#1F2B26;">${saudacao}</h1>
              <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#3D4A44;">
                Boa notícia: sua conta no <strong>Dito</strong> acabou de ser aprovada. Agora você já pode entrar e organizar seu dia com leveza — uma coisa de cada vez.
              </p>
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:22px 0 20px;">
                <tr>
                  <td style="border-radius:14px;background:#4F7A5E;">
                    <a href="${escaparHtml(urlApp)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 26px;font-size:15px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:14px;">
                      Abrir o Dito
                    </a>
                  </td>
                </tr>
              </table>
              <div style="padding:14px 16px;border-radius:14px;background:#F6F3EC;font-size:13px;line-height:1.5;color:#516058;">
                <strong>Dica rápida no iPhone:</strong> abra o link no Safari, toque em <strong>Compartilhar</strong> e depois em <strong>Adicionar à Tela de Início</strong> para usar como app.
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px 24px;border-top:1px solid #EFEAE0;font-size:12px;line-height:1.5;color:#7A867F;">
              Você recebeu este e-mail porque solicitou ou foi convidado para testar o Dito.<br />
              Se não reconhece este acesso, pode ignorar esta mensagem com segurança.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { assunto, html, texto };
}

export async function enviarEmailAprovacao(params: {
  para: string;
  nome?: string | null;
  urlApp?: string | null;
}): Promise<{ ok: boolean; naoConfigurado?: boolean; erro?: string }> {
  const provedor = provedorEmailAtivo();
  if (!provedor) {
    return { ok: false, naoConfigurado: true, erro: 'Serviço de e-mail ainda não configurado.' };
  }
  const emailDestino = String(params.para || '').trim().toLowerCase();
  if (!emailDestino || !emailDestino.includes('@')) {
    return { ok: false, erro: 'E-mail de destino inválido.' };
  }

  const { assunto, html, texto } = gerarHtmlEmailAprovacao({
    nome: params.nome,
    urlApp: params.urlApp,
  });
  const remetente = obterRemetente();

  try {
    if (provedor === 'brevo') {
      const apiKey = obterChaveBrevo();
      const r = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-key': apiKey,
        },
        body: JSON.stringify({
          sender: { name: remetente.nome, email: remetente.email },
          to: [{ email: emailDestino, name: String(params.nome || emailDestino).slice(0, 80) }],
          subject: assunto,
          htmlContent: html,
          textContent: texto,
        }),
      });
      if (!r.ok) {
        let detalhe = '';
        try {
          const j = (await r.json()) as { code?: unknown; message?: unknown };
          const cod = typeof j?.code === 'string' ? j.code : '';
          const msg = typeof j?.message === 'string' ? j.message.slice(0, 140) : '';
          detalhe = [cod, msg].filter(Boolean).join(': ');
        } catch { /* sem corpo JSON */ }
        return { ok: false, erro: `Brevo ${r.status}${detalhe ? ` — ${detalhe}` : ''}` };
      }
      return { ok: true };
    }

    const resendKey = (process.env.RESEND_API_KEY || '').trim();
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${resendKey}`,
      },
      body: JSON.stringify({
        from: `${remetente.nome} <${remetente.email}>`,
        to: [emailDestino],
        subject: assunto,
        html,
        text: texto,
      }),
    });
    if (!r.ok) {
      let detalhe = '';
      try {
        const j = (await r.json()) as { message?: unknown };
        if (typeof j?.message === 'string') detalhe = j.message.slice(0, 140);
      } catch { /* sem corpo JSON */ }
      return { ok: false, erro: `Resend ${r.status}${detalhe ? ` — ${detalhe}` : ''}` };
    }
    return { ok: true };
  } catch {
    return { ok: false, erro: 'Erro de conexão com o serviço de e-mail.' };
  }
}
