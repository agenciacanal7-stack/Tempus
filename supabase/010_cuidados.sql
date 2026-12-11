-- Cuidados: remédios com nome e horários, meta de água do dia e registro do que foi feito.
alter table public.settings add column if not exists remedios jsonb not null default '[]'::jsonb;
alter table public.settings add column if not exists agua_meta_ml integer not null default 2000;
alter table public.settings add column if not exists agua_copo_ml integer not null default 250;

create table if not exists public.cuidados_log (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  dia date not null,
  tipo text not null check (tipo in ('agua', 'remedio', 'comida')),
  ref text,
  ml integer,
  created_at timestamptz not null default now()
);
create index if not exists cuidados_log_dia on public.cuidados_log (user_id, dia);
alter table public.cuidados_log enable row level security;
drop policy if exists "dono dos cuidados" on public.cuidados_log;
create policy "dono dos cuidados" on public.cuidados_log for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.cuidados_log to authenticated;
grant all on public.cuidados_log to service_role;
do $$ begin
  begin alter publication supabase_realtime add table public.cuidados_log; exception when duplicate_object then null; end;
end $$;
select 'ok';
