-- Tempus: fila de avisos para o app de Mac (ele busca a cada 30 segundos).
create table if not exists public.desktop_queue (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null,
  title text not null,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists desktop_queue_ep on public.desktop_queue (endpoint);
alter table public.desktop_queue enable row level security;
grant all on public.desktop_queue to service_role;
