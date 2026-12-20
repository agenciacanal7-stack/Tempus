-- Dito 3.0 Turbo — Tarefa 1.2.5: Segurança do Dito Control Center e admin_audit_log
-- Migração segura, idempotente e reversível (sem perda de dados).
-- NÃO aplicar em produção sem autorização explícita.
--
-- Retenção sugerida para admin_audit_log: 12 a 24 meses (365 a 730 dias),
-- conforme boas práticas de segurança e prestação de contas da LGPD.
-- Nenhuma exclusão automática é executada nesta migração.

begin;

-- 1. Tabela de auditoria administrativa (append-only, sem e-mails, tokens, senhas ou conteúdo pessoal)
create table if not exists public.admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  admin_user_id uuid not null,
  acao text not null,
  resultado text not null check (resultado in ('ok', 'negado', 'erro')),
  alvo_id text,
  detalhes_codigo text
);

create index if not exists admin_audit_log_created_idx on public.admin_audit_log (created_at desc);
create index if not exists admin_audit_log_admin_idx on public.admin_audit_log (admin_user_id, created_at desc);

alter table public.admin_audit_log enable row level security;

-- Menor privilégio: nenhum usuário comum ou anônimo pode ler, inserir, alterar ou excluir.
revoke all on public.admin_audit_log from public, anon, authenticated;
revoke update, delete, truncate on public.admin_audit_log from service_role;
grant select, insert on public.admin_audit_log to service_role;

-- Trigger de imutabilidade: impede manipulação ou exclusão de registros de auditoria.
create or replace function public.impedir_alteracao_audit_log()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'admin_audit_log é imutável: alterações e exclusões são bloqueadas por segurança.';
end;
$$;

drop trigger if exists trg_admin_audit_log_imutavel on public.admin_audit_log;
create trigger trg_admin_audit_log_imutavel
  before update or delete on public.admin_audit_log
  for each row
  execute function public.impedir_alteracao_audit_log();

-- 2. Reforço de privilégios nas tabelas administrativas existentes (sem expor dados a usuários comuns)
alter table public.admin_config enable row level security;
revoke all on public.admin_config from public, anon;
revoke insert, update, delete on public.admin_config from authenticated;
-- Leitura de admin_config ocorre apenas via backend autorizado (api/acesso e api/admin).
drop policy if exists "ler config admin" on public.admin_config;
revoke select on public.admin_config from authenticated;
grant all on public.admin_config to service_role;

alter table public.erros_aparelho enable row level security;
revoke all on public.erros_aparelho from public, anon;
revoke select, update, delete on public.erros_aparelho from authenticated;
grant insert on public.erros_aparelho to authenticated;
grant all on public.erros_aparelho to service_role;

alter table public.feedbacks enable row level security;
revoke all on public.feedbacks from public, anon;
revoke select, update, delete on public.feedbacks from authenticated;
grant insert on public.feedbacks to authenticated;
grant all on public.feedbacks to service_role;

commit;

-- ============================================================================
-- ROLLBACK SEGURO (execute somente se precisar reverter esta migração)
-- ============================================================================
-- begin;
-- drop trigger if exists trg_admin_audit_log_imutavel on public.admin_audit_log;
-- drop function if exists public.impedir_alteracao_audit_log();
-- drop table if exists public.admin_audit_log;
--
-- grant select on public.admin_config to authenticated;
-- drop policy if exists "ler config admin" on public.admin_config;
-- create policy "ler config admin" on public.admin_config for select to authenticated using (true);
--
-- grant select, insert, update, delete on public.erros_aparelho to authenticated;
-- grant select, insert on public.feedbacks to authenticated;
-- commit;
