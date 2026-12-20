-- Dito 3.0 Turbo — Tarefa 1.4.5-A: Fechamento de bypass direto via PostgREST em push_subscriptions
-- Migração incremental após 023 (segura, idempotente, reversível e sem perda de dados).
-- NÃO aplicar em produção sem autorização explícita.
--
-- Problema corrigido:
--   A migration 017 concede SELECT/INSERT/UPDATE/DELETE em public.push_subscriptions para `authenticated`
--   sob RLS (user_id = auth.uid() AND usuario_aprovado()). Embora o frontend tenha migrado para /api/dispositivo,
--   um cliente autenticado ainda poderia chamar a REST API diretamente para inserir URL arbitrária/SSRF
--   ou alterar `endpoint` / `user_id` de uma linha existente.
--
-- Solução compatível com /api/dispositivo (cliente JWT + RLS, sem service_role) e clientes legítimos:
--   1) Função determinística `public.endpoint_push_valido(text)` validando exclusivamente:
--      - desktop:<uuid/hex-hífen 30..80>
--      - ntfy:<tópico 20..64 chars>
--      - https://<host oficial Web Push>/<caminho não vazio> (sem HTTP, IPs, localhost, portas não padrão ou credenciais).
--   2) Trigger BEFORE INSERT OR UPDATE em public.push_subscriptions impondo:
--      - Imutabilidade de `user_id` e `endpoint` em UPDATE (força revogação + nova inscrição/rotação).
--      - Validação obrigatória de `endpoint` e formato de `p256dh`/`auth` em INSERT e UPDATE.
--   3) Não altera nem quebra linhas legadas já existentes até que sejam atualizadas; os emissores
--      continuam revalidando endpoints e elegibilidade em tempo de envio.

begin;

create or replace function public.endpoint_push_valido(ep text)
returns boolean
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  limpo text;
  resto text;
  host_part text;
  path_part text;
begin
  if ep is null then
    return false;
  end if;
  limpo := btrim(ep);
  if length(limpo) = 0 or length(limpo) > 1024 then
    return false;
  end if;
  -- Bloqueia espaços e caracteres de controle
  if limpo ~ '[\s[:cntrl:]]' then
    return false;
  end if;

  -- Canais internos / ntfy
  if limpo ~* '^desktop:[a-f0-9-]{30,80}$' then
    return true;
  end if;
  if limpo ~ '^ntfy:[A-Za-z0-9_-]{20,64}$' then
    return true;
  end if;

  -- Web Push HTTPS oficial
  if limpo !~ '^https://' then
    return false;
  end if;
  resto := substr(limpo, 9);
  if position('/' in resto) <= 1 then
    return false;
  end if;

  host_part := lower(split_part(resto, '/', 1));
  path_part := substr(resto, position('/' in resto));

  -- Bloqueia credenciais na URL (@), portas explícitas (:), IPs literais, localhost e domínios internos
  if host_part = '' or length(host_part) > 253 then
    return false;
  end if;
  if position('@' in host_part) > 0 or position(':' in host_part) > 0 then
    return false;
  end if;
  host_part := rtrim(host_part, '.');
  if host_part = 'localhost'
     or host_part like '%.local'
     or host_part like '%.internal'
     or host_part like '%.localhost'
     or host_part ~ '^[0-9.]+$' then
    return false;
  end if;

  -- Caminho obrigatório além de "/"
  if length(path_part) <= 1 then
    return false;
  end if;

  -- Allowlist de provedores oficiais de Web Push (exatos ou subdomínios legítimos)
  if host_part in (
    'fcm.googleapis.com',
    'android.googleapis.com',
    'updates.push.services.mozilla.com',
    'push.services.mozilla.com',
    'web.push.apple.com'
  ) then
    return true;
  end if;

  if host_part ~ '^[a-z0-9-]+(\.[a-z0-9-]+)*\.(push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com|push\.samsungosp\.com|fcm\.googleapis\.com)$' then
    return true;
  end if;

  return false;
end;
$$;

create or replace function public.validar_push_subscription_trigger()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id then
      raise exception 'user_id de push_subscriptions é imutável.' using errcode = '42501';
    end if;
    if new.endpoint is distinct from old.endpoint then
      raise exception 'endpoint de push_subscriptions é imutável; revogue e crie nova inscrição.' using errcode = '42501';
    end if;
  end if;

  new.endpoint := btrim(coalesce(new.endpoint, ''));
  if not public.endpoint_push_valido(new.endpoint) then
    raise exception 'Endpoint de notificação inválido ou não autorizado.' using errcode = '22023';
  end if;

  if new.endpoint like 'https://%' then
    if coalesce(btrim(new.p256dh), '') !~ '^[A-Za-z0-9_-]{16,200}$'
       or coalesce(btrim(new.auth), '') !~ '^[A-Za-z0-9_-]{12,100}$' then
      raise exception 'Chaves Web Push inválidas.' using errcode = '22023';
    end if;
  else
    if length(coalesce(new.p256dh, '')) > 64 or length(coalesce(new.auth, '')) > 64 then
      raise exception 'Chaves de dispositivo inválidas.' using errcode = '22023';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_validar_push_subscription on public.push_subscriptions;
create trigger trg_validar_push_subscription
  before insert or update on public.push_subscriptions
  for each row
  execute function public.validar_push_subscription_trigger();

revoke all on function public.endpoint_push_valido(text) from public, anon;
grant execute on function public.endpoint_push_valido(text) to authenticated, service_role;

commit;

-- ============================================================================
-- ROLLBACK SEGURO (execute somente se precisar reverter esta migração)
-- ============================================================================
-- begin;
-- drop trigger if exists trg_validar_push_subscription on public.push_subscriptions;
-- drop function if exists public.validar_push_subscription_trigger();
-- drop function if exists public.endpoint_push_valido(text);
-- commit;
