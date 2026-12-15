-- Dito: painel administrativo, controle de convites, erros por aparelho e avisos globais.

create table if not exists public.convites (
  id uuid primary key default gen_random_uuid(),
  nome text not null default '',
  email text not null unique,
  plataforma text not null default 'android',
  status text not null default 'pendente',
  observacao text not null default '',
  flags jsonb not null default '{}'::jsonb,
  ultimo_acesso timestamptz,
  ultimo_aparelho text not null default '',
  versao_app text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.convites enable row level security;
grant select, insert, update, delete on public.convites to authenticated, service_role;

drop policy if exists "proprio convite" on public.convites;
create policy "proprio convite" on public.convites
  for select to authenticated
  using (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));

-- Garante que o dono (Micael) já entra aprovado.
insert into public.convites (nome, email, plataforma, status, observacao)
values ('Micael', 'agenciacanal7@gmail.com', 'mac', 'aprovado', 'Dono do aplicativo')
on conflict (email) do update set status = 'aprovado';

create table if not exists public.erros_aparelho (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  email text not null default '',
  aparelho text not null default '',
  tela text not null default '',
  mensagem text not null,
  resolvido boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.erros_aparelho enable row level security;
grant select, insert, update, delete on public.erros_aparelho to authenticated, service_role;

drop policy if exists "registrar proprio erro" on public.erros_aparelho;
create policy "registrar proprio erro" on public.erros_aparelho
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create table if not exists public.avisos_globais (
  id uuid primary key default gen_random_uuid(),
  titulo text not null default 'Dito',
  mensagem text not null,
  destino text not null default 'todos',
  aparelhos_enviados integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.avisos_globais enable row level security;
grant select on public.avisos_globais to authenticated;
grant select, insert, update, delete on public.avisos_globais to service_role;

drop policy if exists "ler avisos globais" on public.avisos_globais;
create policy "ler avisos globais" on public.avisos_globais
  for select to authenticated
  using (true);
