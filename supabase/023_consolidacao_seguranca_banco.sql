-- Dito 3.0 Turbo — Tarefa 1.4.3: Consolidação de Proteções e Compatibilidade do Banco (C2 + M1 + M2 + B2)
-- Migração SQL segura, idempotente e reversível (sem perda de dados e sem ativar cobrança).
-- NÃO aplicar em produção sem autorização explícita.
--
-- ============================================================================
-- CAMINHOS DE EXECUÇÃO, ORDEM E DEPENDÊNCIAS
-- ============================================================================
-- 1) Instalação limpa (banco zerado):
--    schema.sql -> 002 -> 003 -> 004 -> 005 -> 006 -> 007 -> 008 -> 009 -> 010
--    -> 011 -> 012 -> 013 -> 014 -> 015 -> 016 -> 017 -> 018 -> 019 -> 020
--    -> 021 -> 022 -> 023_consolidacao_seguranca_banco.sql
--
-- 2) Atualização de ambiente existente (ex.: produção atualmente em 015, ou
--    com subset de 016–022 já aplicado):
--    - NÃO reescreve nem exige reaplicação de 002–015.
--    - Pode ser executada após 015 + migrations pendentes de 016–022, OU
--      diretamente após qualquer subconjunto já aplicado (os blocos de 019–021
--      são protegidos por to_regclass(...) e só ajustam tabelas existentes).
--    - Dependências mínimas obrigatórias: public.convites (013),
--      public.erros_aparelho (013), public.push_log (002), auth.users (Supabase).
-- ============================================================================

begin;

-- ============================================================================
-- 1. M2: Vincular autorização de public.convites ao auth.users.id (UID)
--    com fallback legado apenas para e-mail verificado em fonte confiável (auth.users).
-- ============================================================================
alter table public.convites
  add column if not exists user_id uuid references auth.users (id) on delete set null;

create unique index if not exists convites_user_id_uidx
  on public.convites (user_id)
  where user_id is not null;

-- Backfill seguro de user_id somente quando o e-mail está confirmado em auth.users
-- e não gera conflito de titularidade.
update public.convites c
set user_id = u.id
from auth.users u
where c.user_id is null
  and u.email_confirmed_at is not null
  and lower(c.email) = lower(coalesce(u.email, ''))
  and not exists (
    select 1 from public.convites c2
    where c2.user_id = u.id
  );

-- ============================================================================
-- 2. M2 + C2: Funções SECURITY DEFINER endurecidas (search_path fixo, sem
--    parâmetro de user_id externo, sem confiar em user_metadata ou claim
--    email_verified do JWT, e com aliases de compatibilidade para 017/019-021).
-- ============================================================================

-- Compara um e-mail alvo apenas com o e-mail verificado do próprio auth.uid() em auth.users.
create or replace function public.usuario_email_verificado_igual(p_email text)
returns boolean
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select
    auth.uid() is not null
    and nullif(trim(coalesce(p_email, '')), '') is not null
    and exists (
      select 1
      from auth.users u
      where u.id = auth.uid()
        and (u.banned_until is null or u.banned_until <= now())
        and u.email_confirmed_at is not null
        and lower(coalesce(u.email, '')) = lower(trim(p_email))
    );
$$;

-- Função canônica de aprovação da conta autenticada (UID prioritário; fallback legado exige email_confirmed_at).
create or replace function public.usuario_aprovado()
returns boolean
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select
    auth.uid() is not null
    and exists (
      select 1
      from auth.users u
      join public.convites c
        on (
          c.user_id = u.id
          or (
            c.user_id is null
            and u.email_confirmed_at is not null
            and lower(c.email) = lower(coalesce(u.email, ''))
          )
        )
      where u.id = auth.uid()
        and (u.banned_until is null or u.banned_until <= now())
        and c.status = 'aprovado'
    );
$$;

-- Função canônica de aprovação + flag de recurso específico (ex.: 'integracoes').
create or replace function public.usuario_recurso_liberado(recurso text)
returns boolean
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select
    auth.uid() is not null
    and exists (
      select 1
      from auth.users u
      join public.convites c
        on (
          c.user_id = u.id
          or (
            c.user_id is null
            and u.email_confirmed_at is not null
            and lower(c.email) = lower(coalesce(u.email, ''))
          )
        )
      where u.id = auth.uid()
        and (u.banned_until is null or u.banned_until <= now())
        and c.status = 'aprovado'
        and coalesce((c.flags ->> recurso)::boolean, true) = true
    );
$$;

-- Aliases de compatibilidade (C2) para ambientes que possuam políticas criadas com nomes das migrations 019–021.
create or replace function public.conta_usuario_aprovada()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.usuario_aprovado();
$$;

create or replace function public.recurso_usuario_ativo(recurso text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.usuario_recurso_liberado(recurso);
$$;

-- Menor privilégio de EXECUTE nas funções auxiliares
revoke all on function public.usuario_email_verificado_igual(text) from public, anon;
grant execute on function public.usuario_email_verificado_igual(text) to authenticated, service_role;

revoke all on function public.usuario_aprovado() from public, anon;
grant execute on function public.usuario_aprovado() to authenticated, service_role;

revoke all on function public.usuario_recurso_liberado(text) from public, anon;
grant execute on function public.usuario_recurso_liberado(text) to authenticated, service_role;

revoke all on function public.conta_usuario_aprovada() from public, anon;
grant execute on function public.conta_usuario_aprovada() to authenticated, service_role;

revoke all on function public.recurso_usuario_ativo(text) from public, anon;
grant execute on function public.recurso_usuario_ativo(text) to authenticated, service_role;

-- Endurecer search_path e EXECUTE de funções SECURITY DEFINER/triggers já existentes (018 e 021), quando presentes.
do $$
begin
  if to_regprocedure('public.consumir_limite_ferramenta(uuid,text,text,text,integer,integer,boolean,integer,text)') is not null then
    alter function public.consumir_limite_ferramenta(uuid, text, text, text, integer, integer, boolean, integer, text)
      set search_path = public, pg_temp;
    revoke all on function public.consumir_limite_ferramenta(uuid, text, text, text, integer, integer, boolean, integer, text)
      from public, anon, authenticated;
    grant execute on function public.consumir_limite_ferramenta(uuid, text, text, text, integer, integer, boolean, integer, text)
      to service_role;
  end if;

  if to_regprocedure('public.impedir_alteracao_audit_log()') is not null then
    alter function public.impedir_alteracao_audit_log()
      set search_path = public, pg_temp;
    revoke all on function public.impedir_alteracao_audit_log()
      from public, anon, authenticated;
  end if;
end $$;

-- ============================================================================
-- 3. M2: Atualizar políticas de public.convites e public.avisos_globais
--    para usar UID prioritário e verificação confiável via auth.users.
-- ============================================================================
alter table public.convites enable row level security;
revoke all on public.convites from public, anon;
revoke insert, update, delete on public.convites from authenticated;
grant select on public.convites to authenticated;
grant all on public.convites to service_role;

drop policy if exists "proprio convite" on public.convites;
create policy "proprio convite" on public.convites
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (
      user_id is null
      and public.usuario_email_verificado_igual(email)
    )
  );

do $$
declare
  pol record;
begin
  if to_regclass('public.avisos_globais') is not null then
    alter table public.avisos_globais enable row level security;
    revoke all on public.avisos_globais from public, anon;
    revoke insert, update, delete on public.avisos_globais from authenticated;
    grant select on public.avisos_globais to authenticated;
    grant select, insert, update, delete on public.avisos_globais to service_role;

    for pol in
      select policyname from pg_policies
      where schemaname = 'public' and tablename = 'avisos_globais'
    loop
      execute format('drop policy if exists %I on public.avisos_globais', pol.policyname);
    end loop;

    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'avisos_globais' and column_name = 'destino_user_id'
    ) then
      create policy "ler proprios avisos ou globais" on public.avisos_globais
        for select to authenticated
        using (
          lower(coalesce(destino, '')) = 'todos'
          or (
            destino_user_id is not null
            and destino_user_id = (select auth.uid())
          )
          or (
            destino_user_id is null
            and lower(coalesce(destino, '')) <> ''
            and lower(coalesce(destino, '')) <> 'todos'
            and public.usuario_email_verificado_igual(destino)
          )
        );
    else
      create policy "ler proprios avisos ou globais" on public.avisos_globais
        for select to authenticated
        using (
          lower(coalesce(destino, '')) = 'todos'
          or (
            lower(coalesce(destino, '')) <> ''
            and lower(coalesce(destino, '')) <> 'todos'
            and public.usuario_email_verificado_igual(destino)
          )
        );
    end if;
  end if;
end $$;

-- ============================================================================
-- 4. M1: Eliminar políticas permissivas concorrentes e INSERT direto em public.erros_aparelho.
--    Inserção passa a ocorrer exclusivamente pela rota autenticada /api/acesso (acao='erro')
--    com sanitização server-side e menor privilégio (service_role: select/insert/update).
-- ============================================================================
alter table public.erros_aparelho enable row level security;

do $$
declare
  pol record;
begin
  for pol in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'erros_aparelho'
  loop
    execute format('drop policy if exists %I on public.erros_aparelho', pol.policyname);
  end loop;
end $$;

revoke all on public.erros_aparelho from public, anon, authenticated;
revoke all on public.erros_aparelho from service_role;
grant select, insert, update on public.erros_aparelho to service_role;

-- ============================================================================
-- 5. B2: Revogar qualquer acesso indevido a public.push_log, preservando cron/admin legítimos.
-- ============================================================================
alter table public.push_log enable row level security;

do $$
declare
  pol record;
begin
  for pol in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'push_log'
  loop
    execute format('drop policy if exists %I on public.push_log', pol.policyname);
  end loop;
end $$;

revoke all on public.push_log from public, anon, authenticated;
revoke all on public.push_log from service_role;
grant select, insert, delete on public.push_log to service_role;

-- ============================================================================
-- 6. C2: Alinhar políticas das migrations 019, 020 e 021 para as funções canônicas
--    public.usuario_aprovado() e public.usuario_recurso_liberado('integracoes')
--    (executado de forma condicional e segura conforme tabelas existentes).
-- ============================================================================
do $$
begin
  -- 019: google_calendar_connections
  if to_regclass('public.google_calendar_connections') is not null then
    drop policy if exists "dono le conexao google" on public.google_calendar_connections;
    create policy "dono le conexao google" on public.google_calendar_connections
      for select to authenticated
      using (
        user_id = (select auth.uid())
        and public.usuario_aprovado()
        and public.usuario_recurso_liberado('integracoes')
      );
  end if;

  -- 020: desktop_queue
  if to_regclass('public.desktop_queue') is not null then
    drop policy if exists "dono le desktop_queue do dispositivo" on public.desktop_queue;
    create policy "dono le desktop_queue do dispositivo" on public.desktop_queue
      for select to authenticated
      using (
        user_id = (select auth.uid())
        and public.usuario_aprovado()
        and exists (
          select 1 from public.push_subscriptions ps
          where ps.user_id = (select auth.uid())
            and ps.endpoint = desktop_queue.endpoint
        )
      );

    drop policy if exists "dono remove desktop_queue do dispositivo" on public.desktop_queue;
    create policy "dono remove desktop_queue do dispositivo" on public.desktop_queue
      for delete to authenticated
      using (
        user_id = (select auth.uid())
        and public.usuario_aprovado()
        and exists (
          select 1 from public.push_subscriptions ps
          where ps.user_id = (select auth.uid())
            and ps.endpoint = desktop_queue.endpoint
        )
      );
  end if;

  -- 020: uso_diario
  if to_regclass('public.uso_diario') is not null then
    drop policy if exists "proprio uso diario" on public.uso_diario;
    create policy "proprio uso diario" on public.uso_diario
      for select to authenticated
      using (
        user_id = (select auth.uid())
        and public.usuario_aprovado()
      );
  end if;

  -- 020: feedbacks
  if to_regclass('public.feedbacks') is not null then
    drop policy if exists "enviar proprio feedback" on public.feedbacks;
    create policy "enviar proprio feedback" on public.feedbacks
      for insert to authenticated
      with check (
        user_id = (select auth.uid())
        and public.usuario_aprovado()
      );
  end if;

  -- 021: planos e limites
  if to_regclass('public.planos_catalogo') is not null then
    drop policy if exists "autenticado le planos ativos" on public.planos_catalogo;
    create policy "autenticado le planos ativos" on public.planos_catalogo
      for select to authenticated
      using (ativo = true and public.usuario_aprovado());
  end if;

  if to_regclass('public.plano_limites_padrao') is not null then
    drop policy if exists "autenticado le limites padrao ativos" on public.plano_limites_padrao;
    create policy "autenticado le limites padrao ativos" on public.plano_limites_padrao
      for select to authenticated
      using (
        public.usuario_aprovado()
        and exists (
          select 1 from public.planos_catalogo pc
          where pc.codigo = plano_limites_padrao.plano_codigo and pc.ativo = true
        )
      );
  end if;

  if to_regclass('public.assinaturas_conta') is not null then
    drop policy if exists "dono le propria assinatura" on public.assinaturas_conta;
    create policy "dono le propria assinatura" on public.assinaturas_conta
      for select to authenticated
      using (user_id = (select auth.uid()) and public.usuario_aprovado());
  end if;

  if to_regclass('public.conta_permissoes_ferramenta') is not null then
    drop policy if exists "dono le proprias permissoes ferramenta" on public.conta_permissoes_ferramenta;
    create policy "dono le proprias permissoes ferramenta" on public.conta_permissoes_ferramenta
      for select to authenticated
      using (user_id = (select auth.uid()) and public.usuario_aprovado());
  end if;

  if to_regclass('public.consumo_ferramenta') is not null then
    drop policy if exists "dono le proprio consumo ferramenta" on public.consumo_ferramenta;
    create policy "dono le proprio consumo ferramenta" on public.consumo_ferramenta
      for select to authenticated
      using (user_id = (select auth.uid()) and public.usuario_aprovado());
  end if;
end $$;

commit;

-- ============================================================================
-- ROLLBACK SEGURO (execute somente se precisar reverter a migration 023)
-- Não apaga dados nem colunas existentes; restaura estado anterior das políticas.
-- ============================================================================
-- begin;
--   -- Restaura INSERT sanitizado em erros_aparelho apenas se necessário voltar ao fluxo JWT anterior:
--   grant insert on public.erros_aparelho to authenticated;
--   create policy "registrar erro sanitizado" on public.erros_aparelho
--     for insert to authenticated
--     with check (user_id is null and email = '' and public.usuario_aprovado());
--
--   -- Restaura grant amplo de service_role em push_log (mantendo bloqueio para anon/authenticated):
--   grant all on public.push_log to service_role;
--
--   -- Remove aliases somente se nenhuma política os referenciar:
--   drop function if exists public.recurso_usuario_ativo(text);
--   drop function if exists public.conta_usuario_aprovada();
--   drop function if exists public.usuario_email_verificado_igual(text);
-- commit;
