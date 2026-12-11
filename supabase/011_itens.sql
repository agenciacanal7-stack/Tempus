-- Itens livres do Tempus: hábitos, Minha Gaveta, Baú de ideias, rotinas, viagens, cápsulas, metas e fotos.
-- Uma tabela só, com o tipo e os dados em JSON, para não precisar de uma migração por ferramenta.
create table if not exists public.itens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tipo text not null,
  dados jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists itens_tipo on public.itens (user_id, tipo);
alter table public.itens enable row level security;
drop policy if exists "dono dos itens" on public.itens;
create policy "dono dos itens" on public.itens for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.itens to authenticated;
grant all on public.itens to service_role;
do $$ begin
  begin alter publication supabase_realtime add table public.itens; exception when duplicate_object then null; end;
end $$;
select 'ok';
