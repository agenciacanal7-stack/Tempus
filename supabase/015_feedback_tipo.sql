-- Dito: adiciona categoria (ideia, melhoria, falha) na tabela feedbacks.
alter table public.feedbacks add column if not exists tipo text not null default 'melhoria';
