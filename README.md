# Dito

**Pensou. Falou. Feito.** — App de tarefas, foco e calma. Uma coisa de cada vez.

Feito para funcionar na web (PWA), no **Mac** (Tauri) e no **iPhone** (Capacitor): no navegador, atualiza sozinho a cada publicação.

## O que o Dito faz

- **Agora:** uma tarefa por vez, com *Feito*, *Começar foco*, *Travei* e *Modo dia calmo*.
- **IA Coach e Voz natural:** planeja o dia, destrava em passos de 2 minutos, organiza ditado por voz, conduz pausas para ansiedade e narra o resumo do dia.
- **Hoje e Agenda:** despejo mental, limite saudável de tarefas do dia, remarcação sem culpa e sincronização nos dois sentidos com o **Google Agenda**.
- **Foco:** timer visual, música integrada, alerta de hiperfoco e pausas boas.
- **Cuidados:** lembretes de água, remédios por dia da semana (com repetição gentil até marcar *Tomei*) e alimentação.
- **Arcade e Oficina dos Sonhos:** XP, níveis, conquistas, metas e mural de sonhos guiado pelo coach.
- **Integrações:** Siri (Atalhos), ChatGPT e Claude.

## Como rodar localmente

1. No Supabase, aplique os scripts de `supabase/` no SQL Editor.
2. Copie `.env.example` para `.env` e preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.
3. Rode `npm install` e `npm run dev` (build de produção: `npm run build`).
