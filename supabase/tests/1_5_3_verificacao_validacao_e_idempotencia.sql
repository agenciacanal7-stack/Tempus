-- Dito 3.0 Turbo — Tarefa 1.5.3 — Teste SQL Isolado da Migration 026
-- Executar SOMENTE em banco de teste/staging (toda a execução ocorre em transação com ROLLBACK ao final).
-- Valida:
--   1. Menor privilégio em admin_notificar_idempotencia e nas novas RPCs.
--   2. Validadores admin_validar_url_https_segura e admin_validar_flags_convite.
--   3. Idempotência de notificar: iniciado -> em_andamento -> conflito -> finalizar (parcial) -> replay.
--   4. Rollback atômico de admin_notificar_iniciar se admin_audit_log falhar (zero lock órfão).

begin;

do $$
declare
  v_dono_id uuid := '00000000-0000-4000-8000-000000000001';
  v_fp_a text := repeat('a', 64);
  v_fp_b text := repeat('b', 64);
  v_res jsonb;
  v_lock_existe boolean;
begin
  -- 1. Grants mínimos
  if has_table_privilege('anon', 'public.admin_notificar_idempotencia', 'SELECT')
     or has_table_privilege('authenticated', 'public.admin_notificar_idempotencia', 'SELECT') then
    raise exception 'FALHA 1: anon/authenticated não podem ler admin_notificar_idempotencia';
  end if;
  if has_function_privilege('authenticated', 'public.admin_notificar_iniciar(uuid,text,text,text,text)', 'EXECUTE') then
    raise exception 'FALHA 1: authenticated não pode executar admin_notificar_iniciar';
  end if;
  if not has_function_privilege('service_role', 'public.admin_notificar_iniciar(uuid,text,text,text,text)', 'EXECUTE') then
    raise exception 'FALHA 1: service_role precisa de EXECUTE em admin_notificar_iniciar';
  end if;

  -- 2. Validadores A3 no banco
  if not public.admin_validar_url_https_segura('https://tempus-mu-three.vercel.app') then
    raise exception 'FALHA 2: URL HTTPS legítima deveria ser aceita';
  end if;
  if public.admin_validar_url_https_segura('http' || '://tempus-mu-three.vercel.app')
     or public.admin_validar_url_https_segura('ftp' || '://tempus-mu-three.vercel.app')
     or public.admin_validar_url_https_segura('https' || '://localhost/teste')
     or public.admin_validar_url_https_segura('https' || '://127.0.0.1/teste')
     or public.admin_validar_url_https_segura('https' || '://user@tempus-mu-three.vercel.app/x') then
    raise exception 'FALHA 2: URL insegura foi aceita incorretamente';
  end if;

  if not public.admin_validar_flags_convite('{"ia": true, "voz": false, "beta": true}'::jsonb) then
    raise exception 'FALHA 2: flags válidas deveriam ser aceitas';
  end if;
  if public.admin_validar_flags_convite('{"ia": "sim"}'::jsonb)
     or public.admin_validar_flags_convite('{"chave_desconhecida": true}'::jsonb) then
    raise exception 'FALHA 2: flags inválidas foram aceitas incorretamente';
  end if;

  -- 3. Fluxo de idempotência: iniciado -> em_andamento -> conflito -> finalizar -> replay
  v_res := public.admin_notificar_iniciar(v_dono_id, 'req_teste_153_0001', v_fp_a, 'todos', 'AVISO_GLOBAL_INTENT');
  if v_res->>'status' <> 'iniciado' then
    raise exception 'FALHA 3a: esperado iniciado, veio %', v_res;
  end if;

  v_res := public.admin_notificar_iniciar(v_dono_id, 'req_teste_153_0001', v_fp_a, 'todos', 'AVISO_GLOBAL_INTENT');
  if v_res->>'status' <> 'em_andamento' then
    raise exception 'FALHA 3b: esperado em_andamento, veio %', v_res;
  end if;

  v_res := public.admin_notificar_iniciar(v_dono_id, 'req_teste_153_0001', v_fp_b, 'todos', 'AVISO_GLOBAL_INTENT');
  if v_res->>'status' <> 'conflito' then
    raise exception 'FALHA 3c: esperado conflito, veio %', v_res;
  end if;

  perform public.admin_notificar_finalizar(
    v_dono_id,
    'req_teste_153_0001',
    'parcial',
    502,
    jsonb_build_object('ok', false, 'parcial', true, 'enviados', 1, 'falhas', 1),
    'todos',
    'erro',
    'AVISO_GLOBAL_PARCIAL'
  );

  v_res := public.admin_notificar_iniciar(v_dono_id, 'req_teste_153_0001', v_fp_a, 'todos', 'AVISO_GLOBAL_INTENT');
  if v_res->>'status' <> 'replay' or v_res->>'estado' <> 'parcial' or (v_res->>'http_status')::integer <> 502 then
    raise exception 'FALHA 3d: esperado replay parcial 502, veio %', v_res;
  end if;

  -- 4. Atomicidade: se admin_audit_log falhar no iniciar, não sobra lock órfão
  create or replace function pg_temp.forcar_falha_audit_153()
  returns trigger language plpgsql as $f$
  begin
    raise exception 'SIMULACAO_FALHA_AUDITORIA_153';
  end;
  $f$;

  create trigger trg_test_falha_audit_153
    before insert on public.admin_audit_log
    for each row execute function pg_temp.forcar_falha_audit_153();

  begin
    perform public.admin_notificar_iniciar(v_dono_id, 'req_teste_153_rollback', v_fp_a, 'todos', 'AVISO_GLOBAL_INTENT');
    raise exception 'FALHA 4: deveria falhar quando auditoria falha';
  exception when others then
    if sqlerrm not like '%SIMULACAO_FALHA_AUDITORIA_153%' then
      raise;
    end if;
  end;

  drop trigger trg_test_falha_audit_153 on public.admin_audit_log;

  select exists (
    select 1 from public.admin_notificar_idempotencia
    where admin_user_id = v_dono_id and request_id = 'req_teste_153_rollback'
  ) into v_lock_existe;
  if v_lock_existe then
    raise exception 'FALHA 4: lock de idempotência órfão mantido após falha de auditoria';
  end if;

  raise notice 'OK: Todos os 4 blocos de verificação isolada da migration 026 passaram.';
end $$;

rollback;
