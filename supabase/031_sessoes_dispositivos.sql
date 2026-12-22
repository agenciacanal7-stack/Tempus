-- Migration 031: Sessões/dispositivos conectados e região agregada (cidade/estado/país).
-- Sem IP bruto e sem tokens. Segue o padrão de menor privilégio (somente servidor / service_role).

create table if not exists public.sessoes_dispositivos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id text not null check (char_length(device_id) between 8 and 128),
  aparelho text not null default 'web' check (char_length(aparelho) between 1 and 40),
  descricao text not null default '' check (char_length(descricao) <= 120),
  versao_app text not null default '' check (char_length(versao_app) <= 40),
  cidade text not null default '' check (char_length(cidade) <= 120),
  estado text not null default '' check (char_length(estado) <= 60),
  pais text not null default '' check (char_length(pais) <= 10),
  ultimo_acesso timestamptz not null default now(),
  revogado_em timestamptz,
  created_at timestamptz not null default now(),
  constraint sessoes_dispositivos_user_device_key unique (user_id, device_id)
);

create index if not exists sessoes_dispositivos_user_idx
  on public.sessoes_dispositivos (user_id, ultimo_acesso desc);

create index if not exists sessoes_dispositivos_regiao_idx
  on public.sessoes_dispositivos (pais, estado, cidade)
  where revogado_em is null;

alter table public.sessoes_dispositivos enable row level security;

revoke all on table public.sessoes_dispositivos from public, anon, authenticated;
grant all on table public.sessoes_dispositivos to service_role;

-- Rollback seguro (executar manualmente apenas se necessário):
-- drop table if exists public.sessoes_dispositivos;
