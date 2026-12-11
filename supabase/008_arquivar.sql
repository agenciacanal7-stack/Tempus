-- Tarefas arquivadas ou marcadas como "não farei" saem das listas, mas não são apagadas.
alter table public.tasks add column if not exists status text check (status in ('arquivada', 'nao_farei'));
alter table public.tasks add column if not exists status_at timestamptz;
select 'ok';
