-- Tempus: chave pessoal para as IAs (Claude, ChatGPT) criarem tarefas.
create table if not exists public.ai_keys (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  key text not null unique,
  created_at timestamptz not null default now()
);
alter table public.ai_keys enable row level security;
drop policy if exists "dono da chave" on public.ai_keys;
create policy "dono da chave" on public.ai_keys for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.ai_keys to authenticated;
grant all on public.ai_keys to service_role;
