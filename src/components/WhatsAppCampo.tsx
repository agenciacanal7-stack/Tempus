import { useState } from 'react';

type Pais = { ddi: string; sigla: string; nome: string };

const PAISES: Pais[] = [
  { ddi: '55', sigla: 'BR', nome: 'Brasil' },
  { ddi: '1', sigla: 'US', nome: 'EUA / Canadá' },
  { ddi: '351', sigla: 'PT', nome: 'Portugal' },
  { ddi: '54', sigla: 'AR', nome: 'Argentina' },
  { ddi: '34', sigla: 'ES', nome: 'Espanha' },
  { ddi: '44', sigla: 'UK', nome: 'Reino Unido' },
  { ddi: '33', sigla: 'FR', nome: 'França' },
  { ddi: '49', sigla: 'DE', nome: 'Alemanha' },
  { ddi: '39', sigla: 'IT', nome: 'Itália' },
];

export function BandeiraSVG({ sigla }: { sigla: string }) {
  const s = 22;
  const h = 15;
  if (sigla === 'BR') {
    return (
      <svg width={s} height={h} viewBox="0 0 22 15" aria-hidden="true" style={{ borderRadius: 3, flexShrink: 0 }}>
        <rect width="22" height="15" fill="#009B3A" />
        <polygon points="11,2 20,7.5 11,13 2,7.5" fill="#FEDF00" />
        <circle cx="11" cy="7.5" r="3.2" fill="#002776" />
      </svg>
    );
  }
  if (sigla === 'US') {
    return (
      <svg width={s} height={h} viewBox="0 0 22 15" aria-hidden="true" style={{ borderRadius: 3, flexShrink: 0 }}>
        <rect width="22" height="15" fill="#B22234" />
        <path d="M0 3h22M0 7h22M0 11h22" stroke="#FFF" strokeWidth="1.6" />
        <rect width="10" height="8" fill="#3C3B6E" />
      </svg>
    );
  }
  if (sigla === 'PT') {
    return (
      <svg width={s} height={h} viewBox="0 0 22 15" aria-hidden="true" style={{ borderRadius: 3, flexShrink: 0 }}>
        <rect width="9" height="15" fill="#006600" />
        <rect x="9" width="13" height="15" fill="#FF0000" />
        <circle cx="9" cy="7.5" r="2.6" fill="#FFCC00" />
      </svg>
    );
  }
  if (sigla === 'AR') {
    return (
      <svg width={s} height={h} viewBox="0 0 22 15" aria-hidden="true" style={{ borderRadius: 3, flexShrink: 0 }}>
        <rect width="22" height="5" fill="#74ACDF" />
        <rect y="5" width="22" height="5" fill="#FFF" />
        <rect y="10" width="22" height="5" fill="#74ACDF" />
        <circle cx="11" cy="7.5" r="1.8" fill="#F6B40E" />
      </svg>
    );
  }
  if (sigla === 'ES') {
    return (
      <svg width={s} height={h} viewBox="0 0 22 15" aria-hidden="true" style={{ borderRadius: 3, flexShrink: 0 }}>
        <rect width="22" height="3.8" fill="#AA151B" />
        <rect y="3.8" width="22" height="7.4" fill="#F1BF00" />
        <rect y="11.2" width="22" height="3.8" fill="#AA151B" />
      </svg>
    );
  }
  if (sigla === 'UK') {
    return (
      <svg width={s} height={h} viewBox="0 0 22 15" aria-hidden="true" style={{ borderRadius: 3, flexShrink: 0 }}>
        <rect width="22" height="15" fill="#012169" />
        <path d="M0 0L22 15M22 0L0 15" stroke="#FFF" strokeWidth="2.5" />
        <path d="M11 0v15M0 7.5h22" stroke="#FFF" strokeWidth="4" />
        <path d="M11 0v15M0 7.5h22" stroke="#C8102E" strokeWidth="2.2" />
      </svg>
    );
  }
  if (sigla === 'FR' || sigla === 'IT') {
    const c1 = sigla === 'FR' ? '#0055A4' : '#009246';
    const c3 = sigla === 'FR' ? '#EF4135' : '#CE2B37';
    return (
      <svg width={s} height={h} viewBox="0 0 22 15" aria-hidden="true" style={{ borderRadius: 3, flexShrink: 0 }}>
        <rect width="7.3" height="15" fill={c1} />
        <rect x="7.3" width="7.4" height="15" fill="#FFF" />
        <rect x="14.7" width="7.3" height="15" fill={c3} />
      </svg>
    );
  }
  if (sigla === 'DE') {
    return (
      <svg width={s} height={h} viewBox="0 0 22 15" aria-hidden="true" style={{ borderRadius: 3, flexShrink: 0 }}>
        <rect width="22" height="5" fill="#000" />
        <rect y="5" width="22" height="5" fill="#DD0000" />
        <rect y="10" width="22" height="5" fill="#FFCE00" />
      </svg>
    );
  }
  return (
    <svg width={s} height={h} viewBox="0 0 22 15" aria-hidden="true" style={{ borderRadius: 3, flexShrink: 0 }}>
      <rect width="22" height="15" fill="#4A90C2" />
      <circle cx="11" cy="7.5" r="4.5" fill="none" stroke="#FFF" strokeWidth="1.2" />
    </svg>
  );
}

export function reconhecerPais(ddi: string): Pais {
  const limpo = ddi.replace(/\D/g, '');
  return PAISES.find((p) => p.ddi === limpo) || { ddi: limpo, sigla: 'INT', nome: limpo ? `País +${limpo}` : 'Outro país' };
}

export function quebrarWhatsapp(valor?: string): { ddi: string; ddd: string; numero: string } {
  const dig = (valor || '').replace(/\D/g, '');
  if (!dig) return { ddi: '55', ddd: '', numero: '' };
  const pais = PAISES.slice().sort((a, b) => b.ddi.length - a.ddi.length).find((p) => dig.startsWith(p.ddi));
  const ddi = pais ? pais.ddi : '55';
  const resto = pais ? dig.slice(ddi.length) : dig;
  const ddd = resto.slice(0, 2);
  const numero = resto.slice(2, 11);
  return { ddi, ddd, numero };
}

export function formatarWhatsappVisivel(valor?: string): string {
  if (!valor) return 'Não informado';
  const { ddi, ddd, numero } = quebrarWhatsapp(valor);
  if (!ddd && !numero) return 'Não informado';
  const numFmt = numero.length > 5 ? `${numero.slice(0, numero.length - 4)}-${numero.slice(-4)}` : numero;
  return `+${ddi} (${ddd}) ${numFmt}`.trim();
}

export function WhatsAppCampo({ valor, aoSalvar, aoCancelar }: {
  valor?: string;
  aoSalvar: (completo: string) => void;
  aoCancelar: () => void;
}) {
  const init = quebrarWhatsapp(valor);
  const [ddi, setDdi] = useState(init.ddi);
  const [ddd, setDdd] = useState(init.ddd);
  const [numero, setNumero] = useState(init.numero);
  const pais = reconhecerPais(ddi);

  const salvar = () => {
    const ddiL = ddi.replace(/\D/g, '') || '55';
    const dddL = ddd.replace(/\D/g, '');
    const numL = numero.replace(/\D/g, '');
    if (!dddL || numL.length < 8) {
      aoSalvar('');
      return;
    }
    aoSalvar(`+${ddiL}${dddL}${numL}`);
  };

  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="row" style={{ gap: 8, alignItems: 'center' }}>
        <div className="row" style={{ gap: 6, padding: '0 10px', minHeight: 44, border: '1px solid var(--line)', borderRadius: 12, background: 'var(--soft)' }}>
          <BandeiraSVG sigla={pais.sigla} />
          <span className="small" style={{ fontWeight: 700 }}>+</span>
          <input
            className="input"
            style={{ width: 52, minHeight: 36, border: 0, background: 'transparent', padding: '4px 2px', fontWeight: 700 }}
            value={ddi}
            onChange={(e) => setDdi(e.target.value.replace(/\D/g, '').slice(0, 4))}
            aria-label="Código do país"
            placeholder="55"
          />
        </div>
        <input
          className="input"
          style={{ width: 78 }}
          value={ddd}
          onChange={(e) => setDdd(e.target.value.replace(/\D/g, '').slice(0, 3))}
          aria-label="Código da cidade (DDD)"
          placeholder="DDD"
        />
        <input
          className="input grow"
          style={{ minWidth: 140 }}
          value={numero}
          onChange={(e) => setNumero(e.target.value.replace(/\D/g, '').slice(0, 10))}
          aria-label="Número do WhatsApp"
          placeholder="99999-9999"
        />
      </div>
      <div className="small muted">{pais.nome} · será usado para conectar sua conta ao WhatsApp do Dito</div>
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn primary" onClick={salvar}>Salvar</button>
        <button type="button" className="btn ghost" onClick={aoCancelar}>Cancelar</button>
      </div>
    </div>
  );
}
