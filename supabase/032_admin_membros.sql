-- Migration 032: Administradores convidados do portal (/admin).
-- Somente o proprietário pode conceder/revogar acesso. 2FA (AAL2) continua obrigatório.
-- Padrão de menor privilégio: acesso exclusivo do servidor (service_role).

create table if not exists public.admin_membros (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (char_length(email) between 5 and 160),
  user_id uuid references auth.users(id) on delete set null,
  nome text not null default '' check (char_length(nome) <= 120),
  ativo boolean not null default true,
  concedido_por uuid references auth.users(id) on delete set null,
  revogado_em timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists admin_membros_ativo_idx
  on public.admin_membros (ativo)
  where ativo = true and revogado_em is null;

alter table public.admin_membros enable row level security;

revoke all on table public.admin_membros from public, anon, authenticated;
grant all on table public.admin_membros to service_role;

-- Rollback seguro (executar manualmente apenas se necessário):
-- drop table if exists public.admin_membros;
