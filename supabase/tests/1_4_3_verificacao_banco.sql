-- ============================================================================
-- DITO 3.0 TURBO — TAREFA 1.4.3 — SUÍTE SQL REPRODUZÍVEL (POSTGRESQL / SUPABASE LOCAL)
-- ============================================================================
-- Pré-requisito: executar em um PostgreSQL/Supabase LOCAL ISOLADO (NUNCA em produção!)
-- após aplicar: schema.sql -> 002 -> ... -> 022 -> 023_consolidacao_seguranca_banco.sql
--
-- Cobre roles reais: anon, authenticated (Conta A aprovada, Conta B aprovada,
-- Conta C não verificada, Conta D bloqueada) e service_role.
-- Cada teste falha com RAISE EXCEPTION caso alguma proteção seja violada.
-- Tudo roda dentro de transação com ROLLBACK ao final (zero resíduo no banco).
-- ============================================================================

begin;

-- 0. Preparar contas fictícias em auth.users e dados base com service_role
do $$
declare
  v_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_b uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  v_c uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  v_d uuid := 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
begin
  -- Insere usuários fictícios em auth.users (esquema padrão do Supabase)
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role)
  values
    (v_a, 'conta.a@teste.local', now(), '{}'::jsonb, 'authenticated', 'authenticated'),
    (v_b, 'conta.b@teste.local', now(), '{}'::jsonb, 'authenticated', 'authenticated'),
    -- Conta C: e-mail NÃO verificado, tentando forjar metadata editável com e-mail da Conta A
    (v_c, 'conta.a@teste.local', null, '{"email":"conta.a@teste.local","email_verified":true}'::jsonb, 'authenticated', 'authenticated'),
    (v_d, 'conta.d@teste.local', now(), '{}'::jsonb, 'authenticated', 'authenticated')
  on conflict (id) do nothing;

  insert into public.convites (nome, email, user_id, status, flags)
  values
    ('Conta A', 'conta.a@teste.local', v_a, 'aprovado', '{}'::jsonb),
    ('Conta B', 'conta.b@teste.local', v_b, 'aprovado', '{"integracoes": false}'::jsonb),
    ('Conta D', 'conta.d@teste.local', v_d, 'bloqueado', '{}'::jsonb)
  on conflict (email) do update
    set user_id = excluded.user_id, status = excluded.status, flags = excluded.flags;

  insert into public.tasks (id, user_id, title)
  values
    ('10000000-0000-4000-8000-000000000001', v_a, 'Tarefa Privada Conta A'),
    ('20000000-0000-4000-8000-000000000002', v_b, 'Tarefa Privada Conta B')
  on conflict (id) do nothing;

  insert into public.push_log (user_id, key, day)
  values (v_b, 'lemb-privado-b', current_date)
  on conflict do nothing;

  insert into public.avisos_globais (titulo, mensagem, destino, destino_user_id)
  values
    ('Aviso Geral', 'Para todos', 'todos', null),
    ('Aviso Privado B', 'Somente Conta B', 'conta.b@teste.local', v_b),
    ('Aviso Legado A', 'Fallback e-mail verificado A', 'conta.a@teste.local', null);
end $$;

-- ============================================================================
-- TESTE 1 (C2 + M2): Funções existem, têm search_path seguro e grants mínimos
-- ============================================================================
do $$
declare
  v_fn text;
  v_proconfig text[];
begin
  foreach v_fn in array array[
    'public.usuario_aprovado()',
    'public.usuario_recurso_liberado(text)',
    'public.conta_usuario_aprovada()',
    'public.recurso_usuario_ativo(text)',
    'public.usuario_email_verificado_igual(text)',
    'public.consumir_limite_ferramenta(uuid,text,text,text,integer,integer,boolean,integer,text)'
  ] loop
    select proconfig into v_proconfig
    from pg_proc
    where oid = to_regprocedure(v_fn);

    if v_proconfig is null or not exists (
      select 1 from unnest(v_proconfig) c where c like 'search_path=%pg_temp%'
    ) then
      raise exception 'FALHA M2: função % sem search_path seguro com pg_temp (atual: %)', v_fn, v_proconfig;
    end if;

    if has_function_privilege('anon', v_fn, 'EXECUTE') then
      raise exception 'FALHA M2: role anon não deve ter EXECUTE em %', v_fn;
    end if;
  end loop;

  if has_function_privilege('authenticated', 'public.consumir_limite_ferramenta(uuid,text,text,text,integer,integer,boolean,integer,text)', 'EXECUTE') then
    raise exception 'FALHA M2: role authenticated não deve ter EXECUTE em consumir_limite_ferramenta';
  end if;

  if not has_function_privilege('service_role', 'public.consumir_limite_ferramenta(uuid,text,text,text,integer,integer,boolean,integer,text)', 'EXECUTE') then
    raise exception 'FALHA M2: role service_role deve manter EXECUTE em consumir_limite_ferramenta';
  end if;
end $$;

-- ============================================================================
-- TESTE 2 (M1 + B2): Grants em erros_aparelho e push_log
-- ============================================================================
do $$
begin
  if has_table_privilege('anon', 'public.erros_aparelho', 'INSERT')
     or has_table_privilege('authenticated', 'public.erros_aparelho', 'INSERT')
     or has_table_privilege('authenticated', 'public.erros_aparelho', 'SELECT') then
    raise exception 'FALHA M1: anon/authenticated não podem ter acesso direto a erros_aparelho';
  end if;

  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'erros_aparelho') then
    raise exception 'FALHA M1: erros_aparelho não deve manter políticas permissivas concorrentes';
  end if;

  if not has_table_privilege('service_role', 'public.erros_aparelho', 'INSERT')
     or not has_table_privilege('service_role', 'public.erros_aparelho', 'SELECT')
     or not has_table_privilege('service_role', 'public.erros_aparelho', 'UPDATE') then
    raise exception 'FALHA M1: service_role deve manter SELECT/INSERT/UPDATE em erros_aparelho';
  end if;

  if has_table_privilege('anon', 'public.push_log', 'SELECT')
     or has_table_privilege('authenticated', 'public.push_log', 'SELECT')
     or has_table_privilege('authenticated', 'public.push_log', 'INSERT') then
    raise exception 'FALHA B2: anon/authenticated não podem acessar push_log';
  end if;

  if not has_table_privilege('service_role', 'public.push_log', 'SELECT')
     or not has_table_privilege('service_role', 'public.push_log', 'INSERT')
     or not has_table_privilege('service_role', 'public.push_log', 'DELETE') then
    raise exception 'FALHA B2: service_role deve manter SELECT/INSERT/DELETE em push_log';
  end if;
end $$;

-- ============================================================================
-- TESTE 3: Role ANON não lê tasks, convites, erros_aparelho nem push_log
-- ============================================================================
set local role anon;
do $$
begin
  begin
    perform 1 from public.tasks limit 1;
    raise exception 'FALHA: anon conseguiu consultar public.tasks';
  exception when insufficient_privilege then null;
  end;

  begin
    perform 1 from public.push_log limit 1;
    raise exception 'FALHA B2: anon conseguiu consultar public.push_log';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.erros_aparelho (mensagem) values ('pii@vazado.com');
    raise exception 'FALHA M1: anon conseguiu inserir em public.erros_aparelho';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- ============================================================================
-- TESTE 4: Role AUTHENTICATED (Conta A aprovada) — acesso legítimo + bloqueio cruzado
-- ============================================================================
set local role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","email":"conta.a@teste.local"}', true);

do $$
declare
  v_cnt integer;
begin
  if not public.usuario_aprovado() or not public.conta_usuario_aprovada() then
    raise exception 'FALHA C2/M2: Conta A aprovada deveria passar em usuario_aprovado() e conta_usuario_aprovada()';
  end if;

  if not public.usuario_recurso_liberado('integracoes') or not public.recurso_usuario_ativo('integracoes') then
    raise exception 'FALHA C2/M2: Conta A deveria ter integracoes liberado';
  end if;

  -- Vê apenas a própria tarefa (nunca a tarefa da Conta B)
  select count(*) into v_cnt from public.tasks;
  if v_cnt <> 1 then
    raise exception 'FALHA RLS: Conta A deveria ver exatamente 1 tarefa, viu %', v_cnt;
  end if;

  -- Não vê aviso privado da Conta B
  select count(*) into v_cnt from public.avisos_globais where titulo = 'Aviso Privado B';
  if v_cnt <> 0 then
    raise exception 'FALHA M2: Conta A viu aviso privado da Conta B';
  end if;

  -- Vê aviso legado destinado ao seu e-mail verificado (sem depender de claim email_verified no JWT!)
  select count(*) into v_cnt from public.avisos_globais where titulo = 'Aviso Legado A';
  if v_cnt <> 1 then
    raise exception 'FALHA M2: Conta A com e-mail verificado em auth.users deveria ver Aviso Legado A';
  end if;

  -- Não consegue inserir diretamente em erros_aparelho (M1)
  begin
    insert into public.erros_aparelho (user_id, email, mensagem)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'vazado@teste.com', 'Bearer token123');
    raise exception 'FALHA M1: authenticated conseguiu INSERT direto em erros_aparelho';
  exception when insufficient_privilege then null;
  end;

  -- Não consegue ler push_log (B2)
  begin
    perform 1 from public.push_log limit 1;
    raise exception 'FALHA B2: authenticated conseguiu SELECT em push_log';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- ============================================================================
-- TESTE 5: Role AUTHENTICATED (Conta B aprovada com integracoes=false)
-- ============================================================================
set local role authenticated;
select set_config('request.jwt.claim.sub', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true);
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","email":"conta.b@teste.local"}', true);

do $$
begin
  if not public.usuario_aprovado() then
    raise exception 'FALHA: Conta B aprovada deveria passar em usuario_aprovado()';
  end if;
  if public.usuario_recurso_liberado('integracoes') or public.recurso_usuario_ativo('integracoes') then
    raise exception 'FALHA M2/C2: Conta B com integracoes=false deveria ter recurso bloqueado';
  end if;
end $$;
reset role;

-- ============================================================================
-- TESTE 6 (M2): Conta C NÃO VERIFICADA tentando sequestrar convite/aviso da Conta A
-- ============================================================================
set local role authenticated;
select set_config('request.jwt.claim.sub', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', true);
select set_config('request.jwt.claims', '{"sub":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","email":"conta.a@teste.local","email_verified":true}', true);

do $$
declare
  v_cnt integer;
begin
  if public.usuario_aprovado() or public.conta_usuario_aprovada() then
    raise exception 'FALHA M2: Conta C não verificada passou em usuario_aprovado()';
  end if;

  select count(*) into v_cnt from public.convites;
  if v_cnt <> 0 then
    raise exception 'FALHA M2: Conta C não verificada leu convite da Conta A (linhas: %)', v_cnt;
  end if;

  select count(*) into v_cnt from public.avisos_globais where titulo = 'Aviso Legado A';
  if v_cnt <> 0 then
    raise exception 'FALHA M2: Conta C não verificada leu aviso privado legado da Conta A';
  end if;
end $$;
reset role;

-- ============================================================================
-- TESTE 7: Conta D BLOQUEADA não acessa tasks
-- ============================================================================
set local role authenticated;
select set_config('request.jwt.claim.sub', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', true);
select set_config('request.jwt.claims', '{"sub":"dddddddd-dddd-4ddd-8ddd-dddddddddddd","email":"conta.d@teste.local"}', true);

do $$
begin
  if public.usuario_aprovado() then
    raise exception 'FALHA: Conta D bloqueada passou em usuario_aprovado()';
  end if;
end $$;
reset role;

-- ============================================================================
-- TESTE 8: Role SERVICE_ROLE mantém cron (push_log) e diagnóstico sanitizado (erros_aparelho)
-- ============================================================================
set local role service_role;
do $$
begin
  insert into public.erros_aparelho (user_id, email, aparelho, tela, mensagem)
  values (null, '', 'Navegador', 'hoje', '[ERR_TEST] v=3.0 | diagnostico sanitizado');

  insert into public.push_log (user_id, key, day)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'teste-143', current_date)
  on conflict do nothing;

  delete from public.push_log
  where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and key = 'teste-143';
end $$;
reset role;

-- Desfaz dados fictícios de teste sem deixar resíduos
rollback;
