-- Migration 030 (AG-03.5): Vínculos confiáveis no servidor para eventos do Google Agenda.
-- Segue o padrão de menor privilégio da migration 019 (tabela exclusiva do servidor / service_role).
-- ATENÇÃO: NÃO aplicar em produção sem autorização explícita do proprietário.

create table if not exists public.google_event_links (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('task', 'birthday')),
  ref_key text not null check (char_length(ref_key) between 1 and 128),
  calendar_id text not null check (char_length(calendar_id) between 1 and 256),
  event_id text not null check (char_length(event_id) between 5 and 256),
  status text not null check (status in ('pending', 'active')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint google_event_links_user_kind_ref_key unique (user_id, kind, ref_key),
  constraint google_event_links_user_cal_event_key unique (user_id, calendar_id, event_id)
);

create index if not exists google_event_links_user_status_idx
  on public.google_event_links (user_id, status);

alter table public.google_event_links enable row level security;

revoke all on table public.google_event_links from public, anon, authenticated;
grant all on table public.google_event_links to service_role;

-- Rollback seguro (executar manualmente apenas se necessário):
-- drop table if exists public.google_event_links;
