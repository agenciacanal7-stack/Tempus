-- Tempus: banco de dados. Cole tudo isto no Supabase em SQL Editor > New query > Run.
-- Cada pessoa só enxerga os próprios dados (Row Level Security).

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  notes text,
  first_step text,
  list text not null default 'Geral',
  due_date date,
  due_time time,
  minutes integer,
  essential boolean not null default false,
  planned boolean not null default true,
  postponed integer not null default 0,
  source text not null default 'app',
  done_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.xp_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  points integer not null,
  reason text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  theme text not null default 'calma',
  mode text not null default 'claro',
  auto_mode boolean not null default true,
  daily_limit integer not null default 5,
  hyperfocus_min integer not null default 120,
  water_every_min integer not null default 90,
  meds_times text not null default '08:00',
  meal_times text not null default '12:30, 19:30',
  sounds boolean not null default true,
  updated_at timestamptz not null default now()
);

create index if not exists tasks_user_due on public.tasks (user_id, due_date);
create index if not exists xp_user on public.xp_events (user_id, created_at desc);

alter table public.tasks enable row level security;
alter table public.xp_events enable row level security;
alter table public.settings enable row level security;

drop policy if exists "dono das tarefas" on public.tasks;
create policy "dono das tarefas" on public.tasks for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "dono do xp" on public.xp_events;
create policy "dono do xp" on public.xp_events for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "dono dos ajustes" on public.settings;
create policy "dono dos ajustes" on public.settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on public.tasks, public.xp_events, public.settings to authenticated;
grant all on public.tasks, public.xp_events, public.settings to service_role;

-- Sincronização ao vivo entre Mac e iPhone.
do $$
begin
  begin alter publication supabase_realtime add table public.tasks; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.xp_events; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.settings; exception when duplicate_object then null; end;
end $$;
