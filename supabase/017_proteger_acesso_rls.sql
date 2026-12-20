-- Dito 3.0 Turbo — Tarefa 1.2.4: Proteção RLS de acesso direto ao Supabase
-- Migração segura, idempotente e reversível (sem perda de dados).
-- NÃO aplicar em produção sem autorização explícita.
--
-- Objetivo:
-- 1) Impedir que contas pendentes, bloqueadas ou sem convite aprovado acessem
--    diretamente tasks, itens, xp_events, settings, cuidados_log, ai_keys,
--    google_tokens e push_subscriptions via PostgREST/Supabase client.
-- 2) Impedir que o usuário altere suas próprias permissões ou status em public.convites.
-- 3) Manter o menor privilégio (sem acesso para anon/public).

begin;

-- 1. Função auxiliar determinística (SECURITY DEFINER com search_path fixo)
-- Verifica se o usuário autenticado possui convite com status = 'aprovado'.
create or replace function public.usuario_aprovado()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    auth.uid() is not null
    and exists (
      select 1
      from public.convites c
      where lower(c.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
        and c.status = 'aprovado'
    );
$$;

-- Verifica aprovação + flag de recurso específica (ex.: 'integracoes').
create or replace function public.usuario_recurso_liberado(recurso text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    auth.uid() is not null
    and exists (
      select 1
      from public.convites c
      where lower(c.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
        and c.status = 'aprovado'
        and coalesce((c.flags ->> recurso)::boolean, true) = true
    );
$$;

revoke all on function public.usuario_aprovado() from public, anon;
grant execute on function public.usuario_aprovado() to authenticated, service_role;

revoke all on function public.usuario_recurso_liberado(text) from public, anon;
grant execute on function public.usuario_recurso_liberado(text) to authenticated, service_role;

-- 2. Proteger public.convites: usuário autenticado só lê seu próprio registro;
-- nunca pode inserir, atualizar ou excluir status/flags/plano.
alter table public.convites enable row level security;
revoke all on public.convites from public, anon;
revoke insert, update, delete on public.convites from authenticated;
grant select on public.convites to authenticated;
grant all on public.convites to service_role;

drop policy if exists "proprio convite" on public.convites;
create policy "proprio convite" on public.convites
  for select to authenticated
  using (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));

-- 3. Proteger public.tasks
alter table public.tasks enable row level security;
revoke all on public.tasks from public, anon;
grant select, insert, update, delete on public.tasks to authenticated;
grant all on public.tasks to service_role;

drop policy if exists "dono das tarefas" on public.tasks;
create policy "dono das tarefas" on public.tasks
  for all to authenticated
  using (user_id = (select auth.uid()) and public.usuario_aprovado())
  with check (user_id = (select auth.uid()) and public.usuario_aprovado());

-- 4. Proteger public.itens
alter table public.itens enable row level security;
revoke all on public.itens from public, anon;
grant select, insert, update, delete on public.itens to authenticated;
grant all on public.itens to service_role;

drop policy if exists "dono dos itens" on public.itens;
create policy "dono dos itens" on public.itens
  for all to authenticated
  using (user_id = (select auth.uid()) and public.usuario_aprovado())
  with check (user_id = (select auth.uid()) and public.usuario_aprovado());

-- 5. Proteger public.xp_events
alter table public.xp_events enable row level security;
revoke all on public.xp_events from public, anon;
grant select, insert, update, delete on public.xp_events to authenticated;
grant all on public.xp_events to service_role;

drop policy if exists "dono do xp" on public.xp_events;
create policy "dono do xp" on public.xp_events
  for all to authenticated
  using (user_id = (select auth.uid()) and public.usuario_aprovado())
  with check (user_id = (select auth.uid()) and public.usuario_aprovado());

-- 6. Proteger public.settings
alter table public.settings enable row level security;
revoke all on public.settings from public, anon;
grant select, insert, update, delete on public.settings to authenticated;
grant all on public.settings to service_role;

drop policy if exists "dono dos ajustes" on public.settings;
create policy "dono dos ajustes" on public.settings
  for all to authenticated
  using (user_id = (select auth.uid()) and public.usuario_aprovado())
  with check (user_id = (select auth.uid()) and public.usuario_aprovado());

-- 7. Proteger public.cuidados_log
alter table public.cuidados_log enable row level security;
revoke all on public.cuidados_log from public, anon;
grant select, insert, update, delete on public.cuidados_log to authenticated;
grant all on public.cuidados_log to service_role;

drop policy if exists "dono dos cuidados" on public.cuidados_log;
create policy "dono dos cuidados" on public.cuidados_log
  for all to authenticated
  using (user_id = (select auth.uid()) and public.usuario_aprovado())
  with check (user_id = (select auth.uid()) and public.usuario_aprovado());

-- 8. Proteger public.ai_keys (exige conta aprovada + recurso integracoes ativo)
alter table public.ai_keys enable row level security;
revoke all on public.ai_keys from public, anon;
grant select, insert, update, delete on public.ai_keys to authenticated;
grant all on public.ai_keys to service_role;

drop policy if exists "dono da chave" on public.ai_keys;
create policy "dono da chave" on public.ai_keys
  for all to authenticated
  using (user_id = (select auth.uid()) and public.usuario_recurso_liberado('integracoes'))
  with check (user_id = (select auth.uid()) and public.usuario_recurso_liberado('integracoes'));

-- 9. Proteger public.google_tokens (exige conta aprovada + recurso integracoes ativo)
alter table public.google_tokens enable row level security;
revoke all on public.google_tokens from public, anon;
grant select, insert, update, delete on public.google_tokens to authenticated;
grant all on public.google_tokens to service_role;

drop policy if exists "dono do google" on public.google_tokens;
create policy "dono do google" on public.google_tokens
  for all to authenticated
  using (user_id = (select auth.uid()) and public.usuario_recurso_liberado('integracoes'))
  with check (user_id = (select auth.uid()) and public.usuario_recurso_liberado('integracoes'));

-- 10. Proteger public.push_subscriptions
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public, anon;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions to service_role;

drop policy if exists "dono das inscricoes" on public.push_subscriptions;
create policy "dono das inscricoes" on public.push_subscriptions
  for all to authenticated
  using (user_id = (select auth.uid()) and public.usuario_aprovado())
  with check (user_id = (select auth.uid()) and public.usuario_aprovado());

commit;

-- ============================================================================
-- ROLLBACK SEGURO (execute somente se precisar reverter para as políticas anteriores)
-- ============================================================================
-- begin;
-- drop policy if exists "dono das tarefas" on public.tasks;
-- create policy "dono das tarefas" on public.tasks for all to authenticated
--   using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
--
-- drop policy if exists "dono dos itens" on public.itens;
-- create policy "dono dos itens" on public.itens for all to authenticated
--   using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
--
-- drop policy if exists "dono do xp" on public.xp_events;
-- create policy "dono do xp" on public.xp_events for all to authenticated
--   using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
--
-- drop policy if exists "dono dos ajustes" on public.settings;
-- create policy "dono dos ajustes" on public.settings for all to authenticated
--   using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
--
-- drop policy if exists "dono dos cuidados" on public.cuidados_log;
-- create policy "dono dos cuidados" on public.cuidados_log for all to authenticated
--   using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
--
-- drop policy if exists "dono da chave" on public.ai_keys;
-- create policy "dono da chave" on public.ai_keys for all to authenticated
--   using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
--
-- drop policy if exists "dono do google" on public.google_tokens;
-- create policy "dono do google" on public.google_tokens for all to authenticated
--   using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
--
-- drop policy if exists "dono das inscricoes" on public.push_subscriptions;
-- create policy "dono das inscricoes" on public.push_subscriptions for all to authenticated
--   using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
--
-- drop function if exists public.usuario_recurso_liberado(text);
-- drop function if exists public.usuario_aprovado();
-- commit;
