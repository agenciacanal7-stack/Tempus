-- Tempus: tarefas que se repetem.
alter table public.tasks add column if not exists repeat text;
