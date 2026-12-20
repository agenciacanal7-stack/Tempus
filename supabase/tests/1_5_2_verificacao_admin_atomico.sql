-- Dito 3.0 Turbo — Tarefa 1.5.2 — Teste SQL Isolado da Migration 025
-- Executar SOMENTE em banco de teste/staging (toda a execução ocorre em transação com ROLLBACK ao final).
-- Valida:
--   1. Menor privilégio (anon/authenticated sem EXECUTE; service_role com EXECUTE).
--   2. SECURITY DEFINER e search_path seguro (public, pg_temp).
--   3. Sanitização de alvo_id (zero e-mails/espaços/PII).
--   4. Atomicidade A1: falha na gravação de admin_audit_log reverte a mutação em admin_config.
--   5. Atomicidade A2: falha em um limite de plano_limites_padrao reverte também planos_catalogo.

begin;

do $$
declare
  v_dono_id uuid := '00000000-0000-4000-8000-000000000001';
  v_ia_antes boolean;
  v_ia_depois boolean;
  v_plano_existe boolean;
  v_search_path text[];
  v_secdef boolean;
begin
  -- 1. Grants mínimos
  if has_function_privilege('anon', 'public.admin_executar_mutacao_auditada(uuid,text,jsonb)', 'EXECUTE') then
    raise exception 'FALHA 1: anon não pode executar admin_executar_mutacao_auditada';
  end if;
  if has_function_privilege('authenticated', 'public.admin_executar_mutacao_auditada(uuid,text,jsonb)', 'EXECUTE') then
    raise exception 'FALHA 1: authenticated não pode executar admin_executar_mutacao_auditada';
  end if;
  if not has_function_privilege('service_role', 'public.admin_executar_mutacao_auditada(uuid,text,jsonb)', 'EXECUTE') then
    raise exception 'FALHA 1: service_role precisa de EXECUTE em admin_executar_mutacao_auditada';
  end if;

  -- 2. SECURITY DEFINER + search_path fixo
  select p.prosecdef, p.proconfig
    into v_secdef, v_search_path
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'admin_executar_mutacao_auditada';

  if not coalesce(v_secdef, false) then
    raise exception 'FALHA 2: admin_executar_mutacao_auditada deve ser SECURITY DEFINER';
  end if;
  if not ('search_path=public, pg_temp' = any(coalesce(v_search_path, array[]::text[]))) then
    raise exception 'FALHA 2: search_path inesperado: %', v_search_path;
  end if;

  -- 3. Sanitização de alvo_id (zero PII)
  if public.admin_sanitizar_alvo_id('pessoa@exemplo.test') is not null then
    raise exception 'FALHA 3: e-mail não deveria ser aceito como alvo_id';
  end if;
  if public.admin_sanitizar_alvo_id('texto com espaco') is not null then
    raise exception 'FALHA 3: texto livre com espaço não deveria ser aceito como alvo_id';
  end if;
  if public.admin_sanitizar_alvo_id('admin_config_1') <> 'admin_config_1' then
    raise exception 'FALHA 3: identificador interno válido deveria ser preservado';
  end if;

  -- 4. Atomicidade A1: força falha temporária na tabela admin_audit_log e garante rollback de admin_config
  select ia_pausada into v_ia_antes from public.admin_config where id = 1;

  create or replace function pg_temp.forcar_falha_audit_152()
  returns trigger language plpgsql as $f$
  begin
    raise exception 'SIMULACAO_FALHA_AUDITORIA_152';
  end;
  $f$;

  create trigger trg_test_falha_audit_152
    before insert on public.admin_audit_log
    for each row execute function pg_temp.forcar_falha_audit_152();

  begin
    perform public.admin_executar_mutacao_auditada(
      v_dono_id,
      'salvar_config',
      jsonb_build_object('ia_pausada', not coalesce(v_ia_antes, false))
    );
    raise exception 'FALHA 4: RPC deveria ter falhado quando admin_audit_log falha';
  exception when others then
    if sqlerrm not like '%SIMULACAO_FALHA_AUDITORIA_152%' then
      raise;
    end if;
  end;

  drop trigger trg_test_falha_audit_152 on public.admin_audit_log;

  select ia_pausada into v_ia_depois from public.admin_config where id = 1;
  if v_ia_depois is distinct from v_ia_antes then
    raise exception 'FALHA 4: admin_config foi alterada apesar da falha de auditoria (mutação não atômica)!';
  end if;

  -- 5. Atomicidade A2: salvar_plano com 1 limite inválido reverte também planos_catalogo
  begin
    perform public.admin_executar_mutacao_auditada(
      v_dono_id,
      'salvar_plano',
      jsonb_build_object(
        'plano', jsonb_build_object(
          'codigo', 'plano_rollback_teste_152',
          'familia', 'teste',
          'nome', 'Plano Rollback 152',
          'modalidade_cobranca', 'mensal',
          'plataformas', jsonb_build_array('web')
        ),
        'limites', jsonb_build_array(
          jsonb_build_object('ferramenta', 'ia', 'habilitada', true, 'visivel', true, 'quantidade', 10, 'unidade', 'requisicoes', 'periodo_renovacao', 'diario', 'ilimitado', false),
          jsonb_build_object('ferramenta', 'voz', 'habilitada', true, 'visivel', true, 'quantidade', 5, 'unidade', 'requisicoes', 'periodo_renovacao', 'periodo_invalido_forca_rollback', 'ilimitado', false)
        )
      )
    );
    raise exception 'FALHA 5: salvar_plano deveria falhar quando um limite viola CHECK';
  exception when check_violation then
    null; -- esperado: erro de constraint no segundo limite
  end;

  select exists (select 1 from public.planos_catalogo where codigo = 'plano_rollback_teste_152')
    into v_plano_existe;
  if v_plano_existe then
    raise exception 'FALHA 5: planos_catalogo manteve registro parcial após falha em plano_limites_padrao!';
  end if;

  raise notice 'OK: Todos os 5 blocos de verificação isolada da migration 025 passaram.';
end $$;

rollback;
