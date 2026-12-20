-- ============================================================================
-- MIGRATION 029 — CONTROLES DE PRIVACIDADE E SOLICITAÇÕES DE TITULARES (LGPD)
-- Etapa 1.8 — PREPARADA LOCALMENTE (NÃO APLICAR EM PRODUÇÃO SEM AUTORIZAÇÃO)
--   - Tabela `public.solicitacoes_privacidade` para rastrear o estado real de
--     solicitações de exportação, exclusão de conta/dados e revogação.
--   - Armazena EXCLUSIVAMENTE metadados operacionais (zero conteúdo pessoal
--     exportado, zero tokens, zero senhas, zero links públicos).
--   - Índice único parcial impede solicitações duplicadas abertas de exclusão.
--   - RLS estrito por `auth.uid() = user_id`: titular lê/cria apenas as próprias
--     solicitações e pode cancelar apenas enquanto pendente/em_analise.
--   - Preserva integralmente migrations 002..028 e auditoria administrativa.
-- ============================================================================

create table if not exists public.solicitacoes_privacidade (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  tipo text not null check (tipo in ('exportacao', 'exclusao_conta', 'revogacao_integracao')),
  status text not null default 'pendente'
    check (status in ('pendente', 'em_analise', 'em_execucao', 'concluida', 'cancelada', 'falha')),
  confirmacao_explicita boolean not null default false,
  reautenticado_em timestamptz,
  motivo_categoria text,
  request_id text,
  escopo jsonb not null default '{}'::jsonb,
  etapas_estado jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  concluido_em timestamptz,
  constraint solicitacoes_privacidade_request_id_len
    check (request_id is null or char_length(request_id) between 8 and 128),
  constraint solicitacoes_privacidade_motivo_len
    check (motivo_categoria is null or char_length(motivo_categoria) <= 64)
);

create index if not exists idx_solicitacoes_privacidade_user_criado
  on public.solicitacoes_privacidade (user_id, criado_em desc);

create index if not exists idx_solicitacoes_privacidade_status_criado
  on public.solicitacoes_privacidade (status, criado_em desc);

create unique index if not exists uq_solicitacoes_privacidade_request_id
  on public.solicitacoes_privacidade (request_id)
  where request_id is not null;

-- Impede solicitações duplicadas abertas de exclusão para o mesmo usuário.
create unique index if not exists uq_solicitacoes_privacidade_exclusao_aberta
  on public.solicitacoes_privacidade (user_id)
  where tipo = 'exclusao_conta' and status in ('pendente', 'em_analise', 'em_execucao');

alter table public.solicitacoes_privacidade enable row level security;

revoke all on table public.solicitacoes_privacidade from public, anon;
grant select, insert, update on table public.solicitacoes_privacidade to authenticated;
grant select, insert, update, delete on table public.solicitacoes_privacidade to service_role;

drop policy if exists "privacidade_select_own" on public.solicitacoes_privacidade;
create policy "privacidade_select_own"
  on public.solicitacoes_privacidade
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "privacidade_insert_own" on public.solicitacoes_privacidade;
create policy "privacidade_insert_own"
  on public.solicitacoes_privacidade
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and status in ('pendente', 'concluida')
    and (tipo <> 'exclusao_conta' or (status = 'pendente' and confirmacao_explicita = true))
  );

-- Titular pode apenas cancelar a própria solicitação de exclusão enquanto ainda não entrou em execução.
drop policy if exists "privacidade_cancel_own" on public.solicitacoes_privacidade;
create policy "privacidade_cancel_own"
  on public.solicitacoes_privacidade
  for update
  to authenticated
  using (
    auth.uid() = user_id
    and tipo = 'exclusao_conta'
    and status in ('pendente', 'em_analise')
  )
  with check (
    auth.uid() = user_id
    and tipo = 'exclusao_conta'
    and status = 'cancelada'
  );

-- ============================================================================
-- ROLLBACK SEGURO (executar somente se precisar reverter a migration 029):
--   drop table if exists public.solicitacoes_privacidade;
-- ============================================================================
