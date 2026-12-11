# Tempus

App pessoal de tarefas, foco e calma. Uma coisa de cada vez.

Feito para funcionar como site instalável (PWA): no Mac pelo Safari (Arquivo › Adicionar ao Dock) e no iPhone pelo Safari (Compartilhar › Adicionar à Tela de Início). Atualiza sozinho a cada publicação.

## O que tem na versão 1

- **Agora:** uma tarefa por vez, com Feito, Começar foco e Agora não.
- **Travei:** sugere um passo de 2 minutos.
- **Dia ruim:** mostra só as tarefas essenciais.
- **Hoje:** despejo mental, limite de tarefas do dia, remarcar atrasadas sem culpa, horários e feito hoje.
- **Despejo mental:** entende português simples, como "ligar pro banco amanhã às 15h 10 min". No computador, tecla N.
- **Foco:** timer visual, som de chuva, alerta de hiperfoco e pausas boas.
- **Cuidados:** lembretes de água, remédio e comida.
- **Arcade:** XP, níveis, sequência de dias e conquistas.
- **Temas:** Calma natural, Noite aconchegante e Arcade suave, cada um claro e escuro.
- **Notificações** enquanto o app está aberto, e sincronização ao vivo entre aparelhos.

## Como rodar

1. No Supabase, rode `supabase/schema.sql` em SQL Editor.
2. Copie `.env.example` para `.env` e preencha com a Project URL e a chave anon public.
3. `npm install` e `npm run dev`.

Na Vercel, as mesmas duas variáveis vão em Settings › Environment Variables.

## Próximas versões

- 1.1: notificações com o app fechado (enviadas pelo servidor).
- 2: Google Agenda nos dois sentidos e as portas de IA (Claude, ChatGPT, Gemini).
- 3: missões, loja de recompensas, chefão da semana e outros extras.

<!-- deploy 2026-12-11T17:03:44Z -->

