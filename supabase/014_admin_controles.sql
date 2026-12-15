-- Dito: controles gerais do painel, termômetro de uso (sem conteúdo privado), limites de IA/voz e feedbacks.

create table if not exists public.admin_config (
  id integer primary key default 1,
  ia_pausada boolean not null default false,
  limite_vagas integer not null default 5,
  limite_voz_dia integer not null default 5,
  limite_ia_dia integer not null default 40,
  feedback_ativo boolean not null default true,
  link_convite text not null default 'https://tempus-mu-three.vercel.app',
  updated_at timestamptz not null default now()
);

alter table public.admin_config enable row level security;
grant select on public.admin_config to authenticated;
grant select, insert, update, delete on public.admin_config to service_role;

drop policy if exists "ler config admin" on public.admin_config;
create policy "ler config admin" on public.admin_config
  for select to authenticated
  using (true);

insert into public.admin_config (id, ia_pausada, limite_vagas, limite_voz_dia, limite_ia_dia, feedback_ativo, link_convite)
values (1, false, 5, 5, 40, true, 'https://tempus-mu-three.vercel.app')
on conflict (id) do nothing;

alter table public.convites add column if not exists plano text not null default 'teste';
alter table public.convites add column if not exists limite_voz_dia integer;
alter table public.convites add column if not exists limite_ia_dia integer;

create table if not exists public.uso_diario (
  user_id uuid not null references auth.users (id) on delete cascade,
  dia date not null,
  aberturas integer not null default 0,
  minutos_uso integer not null default 0,
  voz_usos integer not null default 0,
  ia_usos integer not null default 0,
  telas jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, dia)
);

alter table public.uso_diario enable row level security;
grant select, insert, update on public.uso_diario to authenticated;
grant select, insert, update, delete on public.uso_diario to service_role;

drop policy if exists "proprio uso diario" on public.uso_diario;
create policy "proprio uso diario" on public.uso_diario
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create table if not exists public.feedbacks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  email text not null default '',
  nota integer,
  mensagem text not null,
  lido boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.feedbacks enable row level security;
grant select, insert on public.feedbacks to authenticated;
grant select, insert, update, delete on public.feedbacks to service_role;

drop policy if exists "enviar proprio feedback" on public.feedbacks;
create policy "enviar proprio feedback" on public.feedbacks
  for insert to authenticated
  with check (user_id = (select auth.uid()));
