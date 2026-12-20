export type GoogleStatus = 'carregando' | 'desconectado' | 'conectado' | 'erro' | 'expirado';

export type GoogleState = {
  status: GoogleStatus;
  connected: boolean;
  loading: boolean;
  email: string | null;
  calendarId: string | null;
  error: string | null;
  needsReconnect: boolean;
  needsCalendarConfirm?: boolean;
  syncedAt: number | null;
};

export const GOOGLE_INICIAL: GoogleState = {
  status: 'carregando',
  connected: false,
  loading: true,
  email: null,
  calendarId: null,
  error: null,
  needsReconnect: false,
  needsCalendarConfirm: false,
  syncedAt: null,
};

export function classificarErroGoogle(msg: string): { status: 'erro' | 'expirado'; error: string; needsReconnect: boolean } {
  const m = (msg || '').trim();
  const expirado = /recusou|conecte.*novo|invalid_grant|unauthorized|insufficient|permission|revoked|expired|401|403/i.test(m);
  if (expirado) {
    return {
      status: 'expirado',
      error: 'A autorização do Google Agenda expirou ou foi revogada.',
      needsReconnect: true,
    };
  }
  return {
    status: 'erro',
    error: m || 'Não foi possível consultar o Google Agenda agora.',
    needsReconnect: false,
  };
}

export type ResumoAgendaGoogle = {
  status: GoogleStatus;
  podeMostrarLivre: boolean;
  eventosConsultados: boolean;
  titulo: string;
  acao: 'ajustes' | 'tentar' | 'reconectar' | null;
};

export function estadoAgendaGoogle(google: GoogleState): ResumoAgendaGoogle {
  if (google.status === 'carregando' || google.loading) {
    return {
      status: 'carregando',
      podeMostrarLivre: false,
      eventosConsultados: false,
      titulo: 'Carregando compromissos…',
      acao: null,
    };
  }
  if (google.status === 'desconectado' || !google.connected) {
    return {
      status: 'desconectado',
      podeMostrarLivre: false,
      eventosConsultados: false,
      titulo: 'Google Agenda não conectado',
      acao: 'ajustes',
    };
  }
  if (google.status === 'expirado' || google.needsReconnect) {
    return {
      status: 'expirado',
      podeMostrarLivre: false,
      eventosConsultados: false,
      titulo: google.error || 'A autorização do Google Agenda expirou.',
      acao: 'reconectar',
    };
  }
  if (google.status === 'erro' || google.error) {
    return {
      status: 'erro',
      podeMostrarLivre: false,
      eventosConsultados: false,
      titulo: google.error || 'Não foi possível consultar o Google Agenda agora.',
      acao: 'tentar',
    };
  }
  return {
    status: 'conectado',
    podeMostrarLivre: true,
    eventosConsultados: true,
    titulo: 'Google Agenda conectado',
    acao: null,
  };
}
