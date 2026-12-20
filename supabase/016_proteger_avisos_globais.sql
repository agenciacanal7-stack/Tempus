-- Dito 3.0 Turbo — Tarefa 1.2.2: Proteção dos avisos individuais em public.avisos_globais.
-- Migração segura, idempotente, sem perda de dados e reversível (NÃO aplicada automaticamente em produção).

begin;

-- 1. Adiciona identificador único da conta destinatária (sem remover ou apagar dados existentes).
alter table public.avisos_globais
  add column if not exists destino_user_id uuid references auth.users (id) on delete set null;

create index if not exists avisos_globais_destino_user_idx
  on public.avisos_globais (destino_user_id, created_at desc);

-- 2. Preenche destino_user_id em avisos individuais legados quando houver conta com e-mail verificado.
update public.avisos_globais a
set destino_user_id = u.id
from auth.users u
where a.destino_user_id is null
  and lower(coalesce(a.destino, '')) <> 'todos'
  and lower(coalesce(a.destino, '')) <> ''
  and lower(a.destino) = lower(coalesce(u.email, ''))
  and u.email_confirmed_at is not null;

-- 3. Ativa RLS e garante menor privilégio (nenhum acesso para anon/public; somente SELECT para authenticated).
alter table public.avisos_globais enable row level security;

revoke all on public.avisos_globais from public, anon;
revoke insert, update, delete on public.avisos_globais from authenticated;
grant select on public.avisos_globais to authenticated;
grant select, insert, update, delete on public.avisos_globais to service_role;

-- 4. Remove quaisquer políticas concorrentes existentes em public.avisos_globais para evitar brechas permissivas.
do $$
declare
  pol record;
begin
  for pol in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'avisos_globais'
  loop
    execute format('drop policy if exists %I on public.avisos_globais', pol.policyname);
  end loop;
end $$;

-- 5. Política única de leitura: somente avisos gerais ('todos') ou destinados à conta autenticada.
-- Prioriza destino_user_id = auth.uid(); para registros legados sem destino_user_id, exige e-mail verificado do JWT.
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
      and lower(destino) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
      and coalesce(((select auth.jwt()) ->> 'email_verified')::boolean, false) = true
    )
  );

commit;

-- ============================================================================
-- ROLLBACK (reversão manual segura, sem perda de dados):
-- begin;
--   drop policy if exists "ler proprios avisos ou globais" on public.avisos_globais;
--   create policy "ler avisos globais" on public.avisos_globais
--     for select to authenticated using (true);
--   -- A coluna destino_user_id e os registros existentes são preservados sem perda.
-- commit;
-- ============================================================================
