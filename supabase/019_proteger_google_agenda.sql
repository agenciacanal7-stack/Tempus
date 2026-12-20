-- Dito 3.0 Turbo — Tarefa 1.2.6: Segurança da Integração com Google Agenda
-- Migração SQL segura, idempotente e reversível (sem perda de dados e sem revogar tokens existentes).
-- NÃO aplicar em produção sem autorização explícita.
--
-- Plano seguro de transição para credenciais existentes:
-- 1. Aplicar esta migração (mantém todos os refresh_tokens atuais intactos, porém inacessíveis ao frontend).
-- 2. Configurar GOOGLE_TOKENS_ENCRYPTION_KEY (32+ bytes aleatórios) somente nas variáveis do servidor (Vercel).
-- 3. Novas conexões e renovações gravam automaticamente em formato cifrado (enc:v1:, token_encrypted = true).
-- 4. Tokens legados continuam funcionando em leitura compatível no servidor até recifragem gradual ou reconexão,
--    sem desconectar nem revogar usuários existentes abruptamente.

begin;

-- 1. Bloquear completamente acesso direto do frontend à tabela de credenciais privadas public.google_tokens
alter table public.google_tokens enable row level security;
revoke all on public.google_tokens from public, anon, authenticated;
grant all on public.google_tokens to service_role;

drop policy if exists "dono do google" on public.google_tokens;

-- Metadados de transição para criptografia em repouso (sem alterar tokens existentes)
alter table public.google_tokens
  add column if not exists token_encrypted boolean not null default false,
  add column if not exists token_key_version smallint not null default 0,
  add column if not exists status text not null default 'ativo',
  add column if not exists revoked_at timestamptz;

-- 2. Separar metadados não sensíveis da conexão (sem refresh_token / access_token)
create table if not exists public.google_calendar_connections (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text,
  calendar_id text,
  connected boolean not null default true,
  needs_reconnect boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Preencher metadados iniciais a partir de google_tokens existentes (sem copiar credenciais)
insert into public.google_calendar_connections (user_id, email, calendar_id, connected, needs_reconnect, updated_at)
select
  user_id,
  email,
  calendar_id,
  (refresh_token is not null and length(trim(refresh_token)) > 0),
  false,
  coalesce(updated_at, now())
from public.google_tokens
on conflict (user_id) do update
set
  email = excluded.email,
  calendar_id = excluded.calendar_id,
  connected = excluded.connected,
  updated_at = excluded.updated_at;

alter table public.google_calendar_connections enable row level security;
revoke all on public.google_calendar_connections from public, anon;
revoke insert, update, delete on public.google_calendar_connections from authenticated;
grant select on public.google_calendar_connections to authenticated;
grant all on public.google_calendar_connections to service_role;

drop policy if exists "dono le conexao google" on public.google_calendar_connections;
create policy "dono le conexao google" on public.google_calendar_connections
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and public.usuario_aprovado()
    and public.usuario_recurso_liberado('integracoes')
  );

-- 3. Tabela exclusiva do servidor para controle de state + PKCE de uso único e com expiração
create table if not exists public.google_oauth_states (
  state_hash text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  code_verifier text not null,
  origin_retorno text not null,
  redirect_uri text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);

create index if not exists google_oauth_states_user_idx on public.google_oauth_states (user_id, created_at desc);
create index if not exists google_oauth_states_exp_idx on public.google_oauth_states (expires_at);

alter table public.google_oauth_states enable row level security;
revoke all on public.google_oauth_states from public, anon, authenticated;
grant all on public.google_oauth_states to service_role;

commit;

-- ============================================================================
-- ROLLBACK SEGURO (execute somente se precisar reverter esta migração)
-- ============================================================================
-- begin;
-- drop table if exists public.google_oauth_states;
-- drop policy if exists "dono le conexao google" on public.google_calendar_connections;
-- drop table if exists public.google_calendar_connections;
--
-- grant select, insert, update, delete on public.google_tokens to authenticated;
-- drop policy if exists "dono do google" on public.google_tokens;
-- create policy "dono do google" on public.google_tokens
--   for all to authenticated
--   using (
--     user_id = (select auth.uid())
--     and public.usuario_aprovado()
--     and public.usuario_recurso_liberado('integracoes')
--   )
--   with check (
--     user_id = (select auth.uid())
--     and public.usuario_aprovado()
--     and public.usuario_recurso_liberado('integracoes')
--   );
-- commit;
