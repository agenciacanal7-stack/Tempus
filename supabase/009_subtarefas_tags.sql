-- Subtarefas (checklist dentro da tarefa), tags, prioridade e tipo (tarefa, anotação ou compromisso).
alter table public.tasks add column if not exists subtasks jsonb not null default '[]'::jsonb;
alter table public.tasks add column if not exists tags text[] not null default '{}';
alter table public.tasks add column if not exists priority text not null default 'normal' check (priority in ('essencial', 'importante', 'normal', 'pode_esperar'));
alter table public.tasks add column if not exists kind text not null default 'tarefa' check (kind in ('tarefa', 'nota', 'compromisso'));
update public.tasks set priority = 'essencial' where essential and priority = 'normal';
select 'ok';
