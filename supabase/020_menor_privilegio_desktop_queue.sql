-- Dito 3.0 Turbo — Tarefa 1.2.7: Menor Privilégio no Banco de Dados e desktop_queue
-- Migração SQL segura, idempotente e reversível (sem perda de dados).
-- NÃO aplicar em produção sem autorização explícita.
-- Compatível com as migrações 016, 017, 018 e 019.

begin;

-- 1. Índice composto para leituras/remoções seguras por conta + dispositivo em desktop_queue
create index if not exists desktop_queue_user_ep_idx on public.desktop_queue (user_id, endpoint);

-- 2. Menor privilégio em public.desktop_queue:
--    - Usuário autenticado e aprovado pode apenas LER e REMOVER avisos da própria conta
--      cujo endpoint pertença a um dispositivo registrado em push_subscriptions para sua conta.
--    - Inserção e alteração continuam exclusivas do servidor (service_role).
alter table public.desktop_queue enable row level security;
revoke all on public.desktop_queue from public, anon;
revoke insert, update, truncate on public.desktop_queue from authenticated;
grant select, delete on public.desktop_queue to authenticated;
grant all on public.desktop_queue to service_role;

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

-- 3. Proteger public.uso_diario contra manipulação direta de cotas pelo cliente:
--    - Usuário autenticado e aprovado pode apenas LER o próprio uso; gravações ocorrem somente via servidor.
alter table public.uso_diario enable row level security;
revoke all on public.uso_diario from public, anon;
revoke insert, update, delete, truncate on public.uso_diario from authenticated;
grant select on public.uso_diario to authenticated;
grant all on public.uso_diario to service_role;

drop policy if exists "proprio uso diario" on public.uso_diario;
create policy "proprio uso diario" on public.uso_diario
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and public.usuario_aprovado()
  );

-- 4. Alinhar políticas de INSERT em feedbacks e erros_aparelho para uso via cliente JWT (RLS)
drop policy if exists "enviar proprio feedback" on public.feedbacks;
create policy "enviar proprio feedback" on public.feedbacks
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and public.usuario_aprovado()
  );

-- M1: elimina políticas permissivas concorrentes e INSERT direto em erros_aparelho
-- (registro sanitizado ocorre exclusivamente via rota autenticada /api/acesso com service_role).
drop policy if exists "registrar proprio erro" on public.erros_aparelho;
drop policy if exists "registrar erro sanitizado" on public.erros_aparelho;
revoke all on public.erros_aparelho from public, anon, authenticated;
grant select, insert, update on public.erros_aparelho to service_role;

commit;

-- ============================================================================
-- ROLLBACK SEGURO (execute somente se precisar reverter esta migração)
-- ============================================================================
-- begin;
-- drop policy if exists "dono le desktop_queue do dispositivo" on public.desktop_queue;
-- drop policy if exists "dono remove desktop_queue do dispositivo" on public.desktop_queue;
-- revoke select, delete on public.desktop_queue from authenticated;
--
-- drop policy if exists "proprio uso diario" on public.uso_diario;
-- grant select, insert, update on public.uso_diario to authenticated;
-- create policy "proprio uso diario" on public.uso_diario
--   for all to authenticated
--   using (user_id = (select auth.uid()))
--   with check (user_id = (select auth.uid()));
--
-- drop policy if exists "registrar erro sanitizado" on public.erros_aparelho;
-- drop policy if exists "enviar proprio feedback" on public.feedbacks;
-- create policy "enviar proprio feedback" on public.feedbacks
--   for insert to authenticated
--   with check (user_id = (select auth.uid()));
-- commit;
