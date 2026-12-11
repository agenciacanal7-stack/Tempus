-- Preferências livres (notificações, água etc.) num jsonb, sem precisar de migração nova a cada opção.
alter table public.settings add column if not exists prefs jsonb not null default '{}'::jsonb;
select 'ok' as resultado;
