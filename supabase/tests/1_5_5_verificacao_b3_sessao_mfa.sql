-- ============================================================================
-- TESTE ISOLADO SQL — ETAPA 1.5.5 (B3: SESSÃO ADMIN, MFA E INATIVIDADE)
-- Executar em Postgres/Supabase de homologação após aplicar a migration 028.
-- Roda dentro de transação com ROLLBACK ao final (sem alterar dados reais).
-- ============================================================================

begin;

do $$
declare
  v_admin_a uuid := '00000000-0000-4000-8000-00000000a001';
  v_admin_b uuid := '00000000-0000-4000-8000-00000000b002';
  v_chave text := repeat('a', 64);
  v_res jsonb;
  v_ultima_antes timestamptz;
  v_ultima_depois timestamptz;
begin
  -- 1. Sessao nova com MFA recente (ha 1 min) -> ok
  v_res := public.admin_validar_sessao_inatividade(
    v_admin_a,
    v_chave,
    now() - interval '1 minute',
    1800,
    14400,
    true
  );
  if coalesce((v_res->>'ok')::boolean, false) is not true then
    raise exception 'Falha caso 1: esperado ok=true, obtido %', v_res;
  end if;

  -- 2. Polling (p_renovar_atividade = false) NAO renova ultima_atividade_em
  update public.admin_sessoes_controle
     set ultima_atividade_em = now() - interval '10 minutes'
   where sessao_chave = v_chave;

  select ultima_atividade_em into v_ultima_antes
    from public.admin_sessoes_controle
   where sessao_chave = v_chave;

  v_res := public.admin_validar_sessao_inatividade(
    v_admin_a,
    v_chave,
    now() - interval '1 minute',
    1800,
    14400,
    false
  );
  if coalesce((v_res->>'ok')::boolean, false) is not true then
    raise exception 'Falha caso 2a: esperado ok=true no polling dentro do prazo, obtido %', v_res;
  end if;

  select ultima_atividade_em into v_ultima_depois
    from public.admin_sessoes_controle
   where sessao_chave = v_chave;

  if v_ultima_depois <> v_ultima_antes then
    raise exception 'Falha caso 2b: polling alterou ultima_atividade_em (% -> %)', v_ultima_antes, v_ultima_depois;
  end if;

  -- 3. Inatividade acima do limite -> bloqueia com ADMIN_IDLE_TIMEOUT
  update public.admin_sessoes_controle
     set ultima_atividade_em = now() - interval '35 minutes'
   where sessao_chave = v_chave;

  v_res := public.admin_validar_sessao_inatividade(
    v_admin_a,
    v_chave,
    now() - interval '1 minute',
    1800,
    14400,
    true
  );
  if coalesce((v_res->>'ok')::boolean, true) is not false or (v_res->>'codigo') <> 'ADMIN_IDLE_TIMEOUT' then
    raise exception 'Falha caso 3: esperado ADMIN_IDLE_TIMEOUT, obtido %', v_res;
  end if;

  -- 4. Revalidacao oficial do MFA (mfa_verified_at mais recente) desbloqueia e renova janela
  v_res := public.admin_validar_sessao_inatividade(
    v_admin_a,
    v_chave,
    now() - interval '5 seconds',
    1800,
    14400,
    true
  );
  if coalesce((v_res->>'ok')::boolean, false) is not true or coalesce((v_res->>'revalidado_mfa')::boolean, false) is not true then
    raise exception 'Falha caso 4: esperado revalidacao MFA com ok=true, obtido %', v_res;
  end if;

  -- 5. MFA expirado (acima de mfa_max_age_segundos) -> bloqueia com MFA_EXPIRED
  v_res := public.admin_validar_sessao_inatividade(
    v_admin_a,
    repeat('b', 64),
    now() - interval '5 hours',
    1800,
    14400,
    true
  );
  if coalesce((v_res->>'ok')::boolean, true) is not false or (v_res->>'codigo') <> 'MFA_EXPIRED' then
    raise exception 'Falha caso 5: esperado MFA_EXPIRED, obtido %', v_res;
  end if;

  -- 6. Outro admin tentando reusar sessao_chave -> bloqueia com MFA_REAUTH_REQUIRED
  v_res := public.admin_validar_sessao_inatividade(
    v_admin_b,
    v_chave,
    now() - interval '10 seconds',
    1800,
    14400,
    true
  );
  if coalesce((v_res->>'ok')::boolean, true) is not false or (v_res->>'codigo') <> 'MFA_REAUTH_REQUIRED' then
    raise exception 'Falha caso 6: esperado MFA_REAUTH_REQUIRED para uid divergente, obtido %', v_res;
  end if;

  -- 7. Timestamp MFA forjado no futuro -> bloqueia com MFA_REAUTH_REQUIRED
  v_res := public.admin_validar_sessao_inatividade(
    v_admin_a,
    repeat('c', 64),
    now() + interval '10 minutes',
    1800,
    14400,
    true
  );
  if coalesce((v_res->>'ok')::boolean, true) is not false or (v_res->>'codigo') <> 'MFA_REAUTH_REQUIRED' then
    raise exception 'Falha caso 7: esperado MFA_REAUTH_REQUIRED para timestamp futuro, obtido %', v_res;
  end if;

  -- 8. Verifica que anon e authenticated nao possuem permissao na tabela nem na RPC
  if has_table_privilege('anon', 'public.admin_sessoes_controle', 'SELECT')
     or has_table_privilege('authenticated', 'public.admin_sessoes_controle', 'SELECT')
     or has_table_privilege('authenticated', 'public.admin_sessoes_controle', 'INSERT') then
    raise exception 'Falha caso 8a: anon/authenticated nao podem acessar admin_sessoes_controle';
  end if;

  if has_function_privilege('anon', 'public.admin_validar_sessao_inatividade(uuid, text, timestamptz, integer, integer, boolean)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.admin_validar_sessao_inatividade(uuid, text, timestamptz, integer, integer, boolean)', 'EXECUTE') then
    raise exception 'Falha caso 8b: anon/authenticated nao podem executar admin_validar_sessao_inatividade';
  end if;

  raise notice 'OK — Todos os 8 testes SQL da Etapa 1.5.5 (B3) passaram.';
end $$;

rollback;
