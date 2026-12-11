-- Tempus: permissões das tabelas (projetos novos do Supabase não dão acesso automático).
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on public.tasks, public.xp_events, public.settings, public.push_subscriptions, public.google_tokens to authenticated;
grant all on public.tasks, public.xp_events, public.settings, public.push_subscriptions, public.google_tokens, public.push_log to service_role;
