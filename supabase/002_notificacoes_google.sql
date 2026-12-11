-- Tempus: notificações com o app fechado e Google Agenda.
-- Cole no Supabase em SQL Editor > New query > Run.

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  tz text not null default 'America/Sao_Paulo',
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists "dono das inscricoes" on public.push_subscriptions;
create policy "dono das inscricoes" on public.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Registro do que o servidor já avisou (só o servidor usa).
create table if not exists public.push_log (
  user_id uuid not null references auth.users (id) on delete cascade,
  key text not null,
  day date not null,
  created_at timestamptz not null default now(),
  primary key (user_id, key, day)
);
alter table public.push_log enable row level security;

create table if not exists public.google_tokens (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  refresh_token text,
  email text,
  calendar_id text,
  updated_at timestamptz not null default now()
);
alter table public.google_tokens enable row level security;
drop policy if exists "dono do google" on public.google_tokens;
create policy "dono do google" on public.google_tokens for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

alter table public.tasks add column if not exists gcal_event_id text;

-- Relógio que chama o Tempus a cada minuto para enviar os avisos.
create extension if not exists pg_cron;
create extension if not exists pg_net;
