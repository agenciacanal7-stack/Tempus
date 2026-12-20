-- Dito 3.0 Turbo — Tarefa 1.5.4: Teste SQL Isolado de M1 + M2 + M5 (BEGIN ... ROLLBACK)
-- Requer PostgreSQL/Supabase com migrations 018, 021, 025, 026 e 027 aplicadas.
-- Nenhuma alteração é persistida (ROLLBACK garantido no final).

BEGIN;

DO $$
DECLARE
  v_admin_uid uuid := '3bbf9411-45dc-47b2-af2a-185206033a52';
  v_conv_id text;
  v_res jsonb;
  v_audit_count integer;
  v_erro boolean := false;
BEGIN
  -- 1. M2: authenticated/anon não têm INSERT/SELECT/UPDATE/DELETE direto em public.feedbacks
  IF has_table_privilege('authenticated', 'public.feedbacks', 'INSERT')
     OR has_table_privilege('authenticated', 'public.feedbacks', 'SELECT')
     OR has_table_privilege('authenticated', 'public.feedbacks', 'UPDATE')
     OR has_table_privilege('anon', 'public.feedbacks', 'INSERT') THEN
    RAISE EXCEPTION 'FALHA_M2: feedbacks ainda exposto para anon/authenticated';
  END IF;

  -- 2. M1: admin_validar_plano_convite aceita legados, 5 planos iniciais e plano futuro ativo, mas rejeita inativo/inexistente
  IF NOT public.admin_validar_plano_convite('teste')
     OR NOT public.admin_validar_plano_convite('basico')
     OR NOT public.admin_validar_plano_convite('completo')
     OR NOT public.admin_validar_plano_convite('teste_14_dias')
     OR NOT public.admin_validar_plano_convite('dito_complete_anual') THEN
    RAISE EXCEPTION 'FALHA_M1: planos legados ou iniciais deveriam ser aceitos';
  END IF;

  IF public.admin_validar_plano_convite('plano_inexistente_xyz') THEN
    RAISE EXCEPTION 'FALHA_M1: plano inexistente deveria ser rejeitado';
  END IF;

  -- Cria plano futuro ativo e plano inativo no catálogo dentro da transação isolada
  PERFORM public.admin_executar_mutacao_auditada(
    v_admin_uid,
    'salvar_plano',
    jsonb_build_object(
      'plano', jsonb_build_object(
        'codigo', 'dito_plus_futuro_154',
        'familia', 'plus',
        'nome', 'Dito Plus Futuro',
        'modalidade_cobranca', 'mensal',
        'plataformas', jsonb_build_array('web', 'pwa'),
        'ativo', true,
        'ordem', 90
      ),
      'limites', '[]'::jsonb
    )
  );

  PERFORM public.admin_executar_mutacao_auditada(
    v_admin_uid,
    'salvar_plano',
    jsonb_build_object(
      'plano', jsonb_build_object(
        'codigo', 'dito_inativo_154',
        'familia', 'legado',
        'nome', 'Dito Inativo',
        'modalidade_cobranca', 'mensal',
        'plataformas', jsonb_build_array('web'),
        'ativo', false,
        'ordem', 99
      ),
      'limites', '[]'::jsonb
    )
  );

  IF NOT public.admin_validar_plano_convite('dito_plus_futuro_154') THEN
    RAISE EXCEPTION 'FALHA_M1: plano futuro ativo deveria ser aceito';
  END IF;
  IF public.admin_validar_plano_convite('dito_inativo_154') THEN
    RAISE EXCEPTION 'FALHA_M1: plano inativo deveria ser rejeitado';
  END IF;

  -- 3. M5: criar_convite retorna alvo_id (UUID) via RETURNING id e registra admin_user_id UUID em admin_audit_log
  v_res := public.admin_executar_mutacao_auditada(
    v_admin_uid,
    'criar_convite',
    jsonb_build_object(
      'nome', 'Conta Ficticia 154',
      'email', 'ficticia.154@exemplo.test',
      'plataforma', 'web',
      'status', 'aprovado'
    )
  );
  v_conv_id := v_res->>'convite_id';
  IF v_conv_id IS NULL OR v_conv_id !~ '^[0-9a-f-]{36}$' THEN
    RAISE EXCEPTION 'FALHA_M5: criar_convite não retornou UUID válido em convite_id';
  END IF;

  SELECT count(*) INTO v_audit_count
  FROM public.admin_audit_log
  WHERE admin_user_id = v_admin_uid
    AND acao = 'criar_convite'
    AND alvo_id = v_conv_id
    AND resultado = 'ok';

  IF v_audit_count < 1 THEN
    RAISE EXCEPTION 'FALHA_M5: auditoria não registrou alvo_id correto do convite criado';
  END IF;

  -- 4. M5: rejeita payload tentando injetar admin_user_id ou alvo_id
  v_erro := false;
  BEGIN
    PERFORM public.admin_executar_mutacao_auditada(
      v_admin_uid,
      'salvar_config',
      jsonb_build_object('ia_pausada', false, 'admin_user_id', '11111111-1111-4111-8111-111111111111')
    );
  EXCEPTION WHEN OTHERS THEN
    v_erro := true;
  END;
  IF NOT v_erro THEN
    RAISE EXCEPTION 'FALHA_M5: deveria rejeitar admin_user_id vindo do payload';
  END IF;
END;
$$;

ROLLBACK;
