-- Dito 3.0 Turbo — Tarefa 1.5.3: Validação Estrita no Banco e Idempotência Durável de Notificações (A3 + M3)
-- Migração SQL incremental, idempotente e reversível (NÃO reescreve 025 nem migrações anteriores).
-- NÃO aplicar em produção sem autorização explícita.
--
-- ============================================================================
-- ORDEM DE EXECUÇÃO E DEPENDÊNCIAS
-- ============================================================================
-- Executar após:
--   - 018_admin_audit_log_e_protecao.sql (public.admin_audit_log)
--   - 021_planos_cortesias_limites.sql (planos_catalogo, plano_limites_padrao, assinaturas_conta, conta_permissoes_ferramenta)
--   - 025_admin_mutacoes_atomicas.sql (public.admin_sanitizar_alvo_id, public.admin_executar_mutacao_auditada)
-- ============================================================================

begin;

-- 1. Validadores determinísticos auxiliares (A3 no banco)
create or replace function public.admin_validar_url_https_segura(p_url text)
returns boolean
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_limpo text;
  v_resto text;
  v_host text;
begin
  if p_url is null then
    return false;
  end if;
  v_limpo := btrim(p_url);
  if length(v_limpo) = 0 or length(v_limpo) > 300 then
    return false;
  end if;
  if v_limpo ~ '[\s[:cntrl:]]' then
    return false;
  end if;
  if v_limpo !~ '^https://' then
    return false;
  end if;
  v_resto := substr(v_limpo, 9);
  v_host := lower(split_part(split_part(v_resto, '/', 1), '?', 1));
  if v_host = '' or length(v_host) > 253 then
    return false;
  end if;
  if position('@' in v_host) > 0 or position(':' in v_host) > 0 then
    return false;
  end if;
  v_host := rtrim(v_host, '.');
  if position('.' in v_host) = 0
     or v_host = 'localhost'
     or v_host like '%.local'
     or v_host like '%.internal'
     or v_host like '%.localhost'
     or v_host ~ '^[0-9.]+$' then
    return false;
  end if;
  return true;
end;
$$;

create or replace function public.admin_validar_flags_convite(p_flags jsonb)
returns boolean
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_key text;
  v_val jsonb;
begin
  if p_flags is null or jsonb_typeof(p_flags) <> 'object' then
    return false;
  end if;
  for v_key, v_val in select key, value from jsonb_each(p_flags)
  loop
    if v_key not in ('ia', 'voz', 'ditado', 'sonhos', 'cuidados', 'foco', 'arcade', 'integracoes', 'beta', 'sem_ia') then
      return false;
    end if;
    if jsonb_typeof(v_val) <> 'boolean' then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

-- 2. Reforço incremental da RPC admin_executar_mutacao_auditada com validações essenciais (A3)
create or replace function public.admin_executar_mutacao_auditada(
  p_admin_user_id uuid,
  p_acao text,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_acao text := btrim(coalesce(p_acao, ''));
  v_alvo_id text := null;
  v_detalhes_codigo text := null;
  v_resultado_extra jsonb := '{}'::jsonb;
  v_email_alvo text;
  v_dono_email text;
  v_id_uuid uuid;
  v_target_user_id uuid;
  v_codigo text;
  v_limite_item jsonb;
  v_assinatura_row public.assinaturas_conta%rowtype;
  v_agora timestamptz := now();
  v_num integer;
  v_vig_inicio timestamptz;
  v_vig_fim timestamptz;
begin
  if p_admin_user_id is null then
    raise exception 'ADMIN_USER_ID_OBRIGATORIO' using errcode = '22023';
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'PAYLOAD_INVALIDO' using errcode = '22023';
  end if;

  if to_regclass('public.admin_audit_log') is null then
    raise exception 'AUDIT_TABLE_UNAVAILABLE' using errcode = '42P01';
  end if;

  if v_acao = 'salvar_config' then
    if p_payload ? 'limite_vagas' then
      v_num := (p_payload->>'limite_vagas')::integer;
      if v_num < 1 or v_num > 500 then
        raise exception 'LIMITE_VAGAS_FORA_FAIXA' using errcode = '22023';
      end if;
    end if;
    if p_payload ? 'limite_voz_dia' then
      v_num := (p_payload->>'limite_voz_dia')::integer;
      if v_num < 0 or v_num > 200 then
        raise exception 'LIMITE_VOZ_FORA_FAIXA' using errcode = '22023';
      end if;
    end if;
    if p_payload ? 'limite_ia_dia' then
      v_num := (p_payload->>'limite_ia_dia')::integer;
      if v_num < 0 or v_num > 500 then
        raise exception 'LIMITE_IA_FORA_FAIXA' using errcode = '22023';
      end if;
    end if;
    if p_payload ? 'link_convite' and not public.admin_validar_url_https_segura(p_payload->>'link_convite') then
      raise exception 'LINK_CONVITE_INVALIDO' using errcode = '22023';
    end if;

    update public.admin_config
    set
      ia_pausada = case when p_payload ? 'ia_pausada' then (p_payload->>'ia_pausada')::boolean else ia_pausada end,
      feedback_ativo = case when p_payload ? 'feedback_ativo' then (p_payload->>'feedback_ativo')::boolean else feedback_ativo end,
      limite_vagas = case when p_payload ? 'limite_vagas' then (p_payload->>'limite_vagas')::integer else limite_vagas end,
      limite_voz_dia = case when p_payload ? 'limite_voz_dia' then (p_payload->>'limite_voz_dia')::integer else limite_voz_dia end,
      limite_ia_dia = case when p_payload ? 'limite_ia_dia' then (p_payload->>'limite_ia_dia')::integer else limite_ia_dia end,
      link_convite = case when p_payload ? 'link_convite' then btrim(p_payload->>'link_convite') else link_convite end,
      updated_at = v_agora
    where id = 1;

    if not found then
      raise exception 'REGISTRO_NAO_ENCONTRADO' using errcode = 'P0002';
    end if;

    v_alvo_id := 'admin_config_1';
    v_detalhes_codigo := coalesce(nullif(p_payload->>'detalhes_codigo', ''), 'CONFIG_ATUALIZADA');

  elsif v_acao = 'criar_convite' then
    if coalesce(p_payload->>'email', '') !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' then
      raise exception 'EMAIL_INVALIDO' using errcode = '22023';
    end if;
    if coalesce(p_payload->>'plataforma', 'android') not in ('android', 'iphone', 'mac', 'web') then
      raise exception 'PLATAFORMA_INVALIDA' using errcode = '22023';
    end if;
    if coalesce(p_payload->>'status', 'aprovado') not in ('aprovado', 'pendente', 'bloqueado') then
      raise exception 'STATUS_INVALIDO' using errcode = '22023';
    end if;

    insert into public.convites (nome, email, plataforma, status, updated_at)
    values (
      coalesce(nullif(btrim(p_payload->>'nome'), ''), split_part(lower(btrim(p_payload->>'email')), '@', 1)),
      lower(btrim(p_payload->>'email')),
      coalesce(nullif(btrim(p_payload->>'plataforma'), ''), 'android'),
      coalesce(nullif(btrim(p_payload->>'status'), ''), 'aprovado'),
      v_agora
    )
    on conflict (email) do update
      set nome = excluded.nome,
          plataforma = excluded.plataforma,
          status = excluded.status,
          updated_at = excluded.updated_at
    returning id::text into v_alvo_id;

    v_detalhes_codigo := 'STATUS_' || upper(coalesce(nullif(btrim(p_payload->>'status'), ''), 'aprovado'));
    v_resultado_extra := jsonb_build_object('convite_id', v_alvo_id);

  elsif v_acao = 'status_convite' then
    v_id_uuid := (p_payload->>'id')::uuid;
    v_dono_email := lower(btrim(coalesce(p_payload->>'dono_email', '')));
    if coalesce(p_payload->>'status', '') not in ('aprovado', 'pendente', 'bloqueado') then
      raise exception 'STATUS_INVALIDO' using errcode = '22023';
    end if;

    select lower(coalesce(email, '')) into v_email_alvo
    from public.convites
    where id = v_id_uuid;

    if not found then
      raise exception 'REGISTRO_NAO_ENCONTRADO' using errcode = 'P0002';
    end if;

    if v_dono_email <> '' and v_email_alvo = v_dono_email and (p_payload->>'status') <> 'aprovado' then
      raise exception 'BLOQUEIO_DONO_IMPEDIDO' using errcode = '42501';
    end if;

    update public.convites
    set status = p_payload->>'status',
        updated_at = v_agora
    where id = v_id_uuid;

    v_alvo_id := v_id_uuid::text;
    v_detalhes_codigo := 'STATUS_' || upper(coalesce(p_payload->>'status', ''));

  elsif v_acao = 'salvar_convite' then
    v_id_uuid := (p_payload->>'id')::uuid;
    if not public.admin_validar_flags_convite(coalesce(p_payload->'flags', '{}'::jsonb)) then
      raise exception 'FLAGS_INVALIDAS' using errcode = '22023';
    end if;
    if coalesce(p_payload->>'plano', 'teste') not in ('teste', 'basico', 'completo') then
      raise exception 'PLANO_CONVITE_INVALIDO' using errcode = '22023';
    end if;
    if p_payload->>'limite_voz_dia' is not null then
      v_num := (p_payload->>'limite_voz_dia')::integer;
      if v_num < 0 or v_num > 200 then
        raise exception 'LIMITE_VOZ_FORA_FAIXA' using errcode = '22023';
      end if;
    end if;
    if p_payload->>'limite_ia_dia' is not null then
      v_num := (p_payload->>'limite_ia_dia')::integer;
      if v_num < 0 or v_num > 500 then
        raise exception 'LIMITE_IA_FORA_FAIXA' using errcode = '22023';
      end if;
    end if;

    update public.convites
    set observacao = left(coalesce(p_payload->>'observacao', ''), 400),
        flags = coalesce(p_payload->'flags', '{}'::jsonb),
        plano = coalesce(nullif(p_payload->>'plano', ''), 'teste'),
        limite_voz_dia = case when p_payload->>'limite_voz_dia' is null then null else (p_payload->>'limite_voz_dia')::integer end,
        limite_ia_dia = case when p_payload->>'limite_ia_dia' is null then null else (p_payload->>'limite_ia_dia')::integer end,
        updated_at = v_agora
    where id = v_id_uuid;

    if not found then
      raise exception 'REGISTRO_NAO_ENCONTRADO' using errcode = 'P0002';
    end if;

    v_alvo_id := v_id_uuid::text;
    v_detalhes_codigo := 'PLANO_' || upper(coalesce(nullif(p_payload->>'plano', ''), 'teste'));

  elsif v_acao = 'apagar_convite' then
    v_id_uuid := (p_payload->>'id')::uuid;
    v_dono_email := lower(btrim(coalesce(p_payload->>'dono_email', '')));

    select lower(coalesce(email, '')) into v_email_alvo
    from public.convites
    where id = v_id_uuid;

    if not found then
      raise exception 'REGISTRO_NAO_ENCONTRADO' using errcode = 'P0002';
    end if;

    if v_dono_email <> '' and v_email_alvo = v_dono_email then
      raise exception 'REMOCAO_DONO_IMPEDIDA' using errcode = '42501';
    end if;

    delete from public.convites where id = v_id_uuid;

    v_alvo_id := v_id_uuid::text;
    v_detalhes_codigo := 'CONVITE_REMOVIDO';

  elsif v_acao = 'resolver_erro' then
    v_id_uuid := (p_payload->>'id')::uuid;
    if not (p_payload ? 'resolvido') or jsonb_typeof(p_payload->'resolvido') <> 'boolean' then
      raise exception 'RESOLVIDO_INVALIDO' using errcode = '22023';
    end if;

    update public.erros_aparelho
    set resolvido = (p_payload->>'resolvido')::boolean
    where id = v_id_uuid;

    if not found then
      raise exception 'REGISTRO_NAO_ENCONTRADO' using errcode = 'P0002';
    end if;

    v_alvo_id := v_id_uuid::text;
    v_detalhes_codigo := case when (p_payload->>'resolvido')::boolean then 'ERRO_RESOLVIDO' else 'ERRO_REABERTO' end;

  elsif v_acao = 'ler_feedback' then
    v_id_uuid := (p_payload->>'id')::uuid;
    if not (p_payload ? 'lido') or jsonb_typeof(p_payload->'lido') <> 'boolean' then
      raise exception 'LIDO_INVALIDO' using errcode = '22023';
    end if;

    update public.feedbacks
    set lido = (p_payload->>'lido')::boolean
    where id = v_id_uuid;

    if not found then
      raise exception 'REGISTRO_NAO_ENCONTRADO' using errcode = 'P0002';
    end if;

    v_alvo_id := v_id_uuid::text;
    v_detalhes_codigo := case when (p_payload->>'lido')::boolean then 'FEEDBACK_LIDO' else 'FEEDBACK_NAO_LIDO' end;

  elsif v_acao = 'salvar_plano' then
    v_codigo := lower(btrim(coalesce(p_payload->'plano'->>'codigo', '')));
    if v_codigo !~ '^[a-z0-9_]{3,60}$' then
      raise exception 'PLANO_CODIGO_INVALIDO' using errcode = '22023';
    end if;
    if p_payload->'plano'->>'duracao_dias' is not null then
      v_num := (p_payload->'plano'->>'duracao_dias')::integer;
      if v_num < 1 or v_num > 3650 then
        raise exception 'DURACAO_FORA_FAIXA' using errcode = '22023';
      end if;
    end if;
    if p_payload->'plano'->>'preco_centavos' is not null then
      v_num := (p_payload->'plano'->>'preco_centavos')::integer;
      if v_num < 0 or v_num > 100000000 then
        raise exception 'PRECO_FORA_FAIXA' using errcode = '22023';
      end if;
    end if;

    insert into public.planos_catalogo (
      codigo, familia, nome, modalidade_cobranca, duracao_dias, plataformas,
      ferramentas_padrao, preco_centavos, moeda, ativo, ordem, updated_at
    ) values (
      v_codigo,
      coalesce(nullif(p_payload->'plano'->>'familia', ''), 'personalizado'),
      p_payload->'plano'->>'nome',
      p_payload->'plano'->>'modalidade_cobranca',
      case when p_payload->'plano'->>'duracao_dias' is null then null else (p_payload->'plano'->>'duracao_dias')::integer end,
      coalesce(
        (select array_agg(x) from jsonb_array_elements_text(p_payload->'plano'->'plataformas') as t(x)),
        array['web', 'pwa']::text[]
      ),
      coalesce(p_payload->'plano'->'ferramentas_padrao', '{}'::jsonb),
      case when p_payload->'plano'->>'preco_centavos' is null then null else (p_payload->'plano'->>'preco_centavos')::integer end,
      nullif(p_payload->'plano'->>'moeda', ''),
      coalesce((p_payload->'plano'->>'ativo')::boolean, true),
      coalesce((p_payload->'plano'->>'ordem')::integer, 100),
      v_agora
    )
    on conflict (codigo) do update
      set familia = excluded.familia,
          nome = excluded.nome,
          modalidade_cobranca = excluded.modalidade_cobranca,
          duracao_dias = excluded.duracao_dias,
          plataformas = excluded.plataformas,
          ferramentas_padrao = excluded.ferramentas_padrao,
          preco_centavos = excluded.preco_centavos,
          moeda = excluded.moeda,
          ativo = excluded.ativo,
          ordem = excluded.ordem,
          updated_at = excluded.updated_at;

    if jsonb_typeof(p_payload->'limites') = 'array' then
      for v_limite_item in select value from jsonb_array_elements(p_payload->'limites')
      loop
        if v_limite_item->>'quantidade' is not null then
          v_num := (v_limite_item->>'quantidade')::integer;
          if v_num < 0 or v_num > 100000 then
            raise exception 'QUANTIDADE_FORA_FAIXA' using errcode = '22023';
          end if;
        end if;
        insert into public.plano_limites_padrao (
          plano_codigo, ferramenta, habilitada, visivel, quantidade,
          unidade, periodo_renovacao, ilimitado, updated_at
        ) values (
          v_codigo,
          v_limite_item->>'ferramenta',
          coalesce((v_limite_item->>'habilitada')::boolean, true),
          coalesce((v_limite_item->>'visivel')::boolean, true),
          case when v_limite_item->>'quantidade' is null then null else (v_limite_item->>'quantidade')::integer end,
          coalesce(nullif(v_limite_item->>'unidade', ''), 'requisicoes'),
          coalesce(nullif(v_limite_item->>'periodo_renovacao', ''), 'diario'),
          coalesce((v_limite_item->>'ilimitado')::boolean, false),
          v_agora
        )
        on conflict (plano_codigo, ferramenta) do update
          set habilitada = excluded.habilitada,
              visivel = excluded.visivel,
              quantidade = excluded.quantidade,
              unidade = excluded.unidade,
              periodo_renovacao = excluded.periodo_renovacao,
              ilimitado = excluded.ilimitado,
              updated_at = excluded.updated_at;
      end loop;
    end if;

    v_alvo_id := v_codigo;
    v_detalhes_codigo := 'PLANO_' || upper(coalesce(p_payload->'plano'->>'modalidade_cobranca', ''));
    v_resultado_extra := jsonb_build_object('codigo', v_codigo);

  elsif v_acao = 'salvar_assinatura_conta' then
    v_target_user_id := (p_payload->>'user_id')::uuid;
    v_vig_inicio := coalesce((p_payload->>'vigencia_inicio')::timestamptz, v_agora);
    v_vig_fim := case when p_payload->>'vigencia_fim' is null then null else (p_payload->>'vigencia_fim')::timestamptz end;

    if v_vig_fim is not null and v_vig_fim <= v_vig_inicio then
      raise exception 'VIGENCIA_INCOERENTE' using errcode = '22023';
    end if;
    if coalesce((p_payload->>'cortesia_permanente')::boolean, false) and v_vig_fim is not null then
      raise exception 'CORTESIA_PERMANENTE_COM_FIM' using errcode = '22023';
    end if;

    insert into public.assinaturas_conta (
      user_id, plano_codigo, modalidade_cobranca, origem, status,
      cortesia, cortesia_permanente, cortesia_motivo,
      vigencia_inicio, vigencia_fim, restricoes_comerciais_ativas,
      concede_admin, updated_at
    ) values (
      v_target_user_id,
      lower(btrim(p_payload->>'plano_codigo')),
      p_payload->>'modalidade_cobranca',
      p_payload->>'origem',
      coalesce(nullif(p_payload->>'status', ''), 'ativa'),
      coalesce((p_payload->>'cortesia')::boolean, false),
      coalesce((p_payload->>'cortesia_permanente')::boolean, false),
      nullif(p_payload->>'cortesia_motivo', ''),
      v_vig_inicio,
      v_vig_fim,
      coalesce((p_payload->>'restricoes_comerciais_ativas')::boolean, false),
      false,
      v_agora
    )
    on conflict (user_id) do update
      set plano_codigo = excluded.plano_codigo,
          modalidade_cobranca = excluded.modalidade_cobranca,
          origem = excluded.origem,
          status = excluded.status,
          cortesia = excluded.cortesia,
          cortesia_permanente = excluded.cortesia_permanente,
          cortesia_motivo = excluded.cortesia_motivo,
          vigencia_inicio = excluded.vigencia_inicio,
          vigencia_fim = excluded.vigencia_fim,
          restricoes_comerciais_ativas = excluded.restricoes_comerciais_ativas,
          concede_admin = false,
          updated_at = excluded.updated_at
    returning * into v_assinatura_row;

    v_alvo_id := v_target_user_id::text;
    v_detalhes_codigo := coalesce(nullif(p_payload->>'detalhes_codigo', ''), 'ASSINATURA_ATUALIZADA');
    v_resultado_extra := jsonb_build_object('assinatura', to_jsonb(v_assinatura_row));

  elsif v_acao = 'salvar_excecao_ferramenta' then
    v_target_user_id := (p_payload->>'user_id')::uuid;
    if coalesce(p_payload->>'ferramenta', '') !~ '^[a-z0-9_]{1,40}$' then
      raise exception 'FERRAMENTA_INVALIDA' using errcode = '22023';
    end if;
    if p_payload->>'quantidade' is not null then
      v_num := (p_payload->>'quantidade')::integer;
      if v_num < 0 or v_num > 100000 then
        raise exception 'QUANTIDADE_FORA_FAIXA' using errcode = '22023';
      end if;
    end if;

    insert into public.conta_permissoes_ferramenta (
      user_id, ferramenta, habilitada, visivel, quantidade,
      unidade, periodo_renovacao, ilimitado, motivo, updated_at
    ) values (
      v_target_user_id,
      p_payload->>'ferramenta',
      case when p_payload->>'habilitada' is null then null else (p_payload->>'habilitada')::boolean end,
      case when p_payload->>'visivel' is null then null else (p_payload->>'visivel')::boolean end,
      case when p_payload->>'quantidade' is null then null else (p_payload->>'quantidade')::integer end,
      nullif(p_payload->>'unidade', ''),
      nullif(p_payload->>'periodo_renovacao', ''),
      case when p_payload->>'ilimitado' is null then null else (p_payload->>'ilimitado')::boolean end,
      nullif(p_payload->>'motivo', ''),
      v_agora
    )
    on conflict (user_id, ferramenta) do update
      set habilitada = excluded.habilitada,
          visivel = excluded.visivel,
          quantidade = excluded.quantidade,
          unidade = excluded.unidade,
          periodo_renovacao = excluded.periodo_renovacao,
          ilimitado = excluded.ilimitado,
          motivo = excluded.motivo,
          updated_at = excluded.updated_at;

    v_alvo_id := v_target_user_id::text;
    v_detalhes_codigo := 'EXC_' || upper(coalesce(p_payload->>'ferramenta', ''));

  elsif v_acao = 'restaurar_padrao_ferramenta' then
    v_target_user_id := (p_payload->>'user_id')::uuid;
    if coalesce(p_payload->>'ferramenta', '') !~ '^[a-z0-9_]{1,40}$' then
      raise exception 'FERRAMENTA_INVALIDA' using errcode = '22023';
    end if;

    delete from public.conta_permissoes_ferramenta
    where user_id = v_target_user_id
      and ferramenta = p_payload->>'ferramenta';

    v_alvo_id := v_target_user_id::text;
    v_detalhes_codigo := 'REST_' || upper(coalesce(p_payload->>'ferramenta', ''));

  else
    raise exception 'ACAO_INVALIDA' using errcode = '22023';
  end if;

  insert into public.admin_audit_log (
    admin_user_id, acao, resultado, alvo_id, detalhes_codigo
  ) values (
    p_admin_user_id,
    left(v_acao, 64),
    'ok',
    public.admin_sanitizar_alvo_id(v_alvo_id),
    left(regexp_replace(upper(coalesce(v_detalhes_codigo, 'OK')), '[^A-Z0-9_:-]', '_', 'g'), 64)
  );

  return jsonb_build_object(
    'ok', true,
    'acao', v_acao,
    'alvo_id', public.admin_sanitizar_alvo_id(v_alvo_id)
  ) || v_resultado_extra;
end;
$$;

-- 3. M3: Tabela de idempotência durável para notificar (sem conteúdo privado, apenas fingerprint SHA-256)
create table if not exists public.admin_notificar_idempotencia (
  admin_user_id uuid not null,
  acao text not null default 'notificar' check (acao = 'notificar'),
  request_id text not null check (request_id ~ '^[A-Za-z0-9_-]{8,128}$'),
  payload_fingerprint text not null check (payload_fingerprint ~ '^[a-f0-9]{64}$'),
  alvo_id text,
  estado text not null check (estado in ('em_andamento', 'concluido', 'parcial', 'erro', 'incerto')),
  http_status integer,
  resposta_resumo jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (admin_user_id, acao, request_id)
);

create index if not exists admin_notificar_idempotencia_created_idx
  on public.admin_notificar_idempotencia (created_at desc);

alter table public.admin_notificar_idempotencia enable row level security;
revoke all on public.admin_notificar_idempotencia from public, anon, authenticated;
revoke all on public.admin_notificar_idempotencia from service_role;
grant select, insert, update on public.admin_notificar_idempotencia to service_role;

-- 4. M3 + A1: RPC atômica para reservar idempotência + gravar intenção na auditoria ANTES do despacho
create or replace function public.admin_notificar_iniciar(
  p_admin_user_id uuid,
  p_request_id text,
  p_payload_fingerprint text,
  p_alvo_id text,
  p_detalhes_codigo text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existente public.admin_notificar_idempotencia%rowtype;
  v_inserido boolean := false;
  v_alvo_limpo text;
begin
  if p_admin_user_id is null then
    raise exception 'ADMIN_USER_ID_OBRIGATORIO' using errcode = '22023';
  end if;
  if coalesce(p_request_id, '') !~ '^[A-Za-z0-9_-]{8,128}$' then
    raise exception 'REQUEST_ID_INVALIDO' using errcode = '22023';
  end if;
  if coalesce(p_payload_fingerprint, '') !~ '^[a-f0-9]{64}$' then
    raise exception 'FINGERPRINT_INVALIDO' using errcode = '22023';
  end if;
  if to_regclass('public.admin_audit_log') is null then
    raise exception 'AUDIT_TABLE_UNAVAILABLE' using errcode = '42P01';
  end if;

  v_alvo_limpo := public.admin_sanitizar_alvo_id(p_alvo_id);

  insert into public.admin_notificar_idempotencia (
    admin_user_id, acao, request_id, payload_fingerprint, alvo_id, estado
  ) values (
    p_admin_user_id, 'notificar', p_request_id, p_payload_fingerprint, v_alvo_limpo, 'em_andamento'
  )
  on conflict (admin_user_id, acao, request_id) do nothing
  returning true into v_inserido;

  if coalesce(v_inserido, false) then
    -- A1: Intenção durável gravada na mesma transação do bloqueio de idempotência.
    insert into public.admin_audit_log (
      admin_user_id, acao, resultado, alvo_id, detalhes_codigo
    ) values (
      p_admin_user_id,
      'notificar_inicio',
      'ok',
      v_alvo_limpo,
      left(regexp_replace(upper(coalesce(p_detalhes_codigo, 'AVISO_INTENT')), '[^A-Z0-9_:-]', '_', 'g'), 64)
    );
    return jsonb_build_object('status', 'iniciado');
  end if;

  select * into v_existente
  from public.admin_notificar_idempotencia
  where admin_user_id = p_admin_user_id
    and acao = 'notificar'
    and request_id = p_request_id
  for share;

  if not found then
    raise exception 'IDEMPOTENCIA_INCONSISTENTE' using errcode = 'P0001';
  end if;

  if v_existente.payload_fingerprint <> p_payload_fingerprint then
    return jsonb_build_object('status', 'conflito');
  end if;

  if v_existente.estado = 'em_andamento' then
    return jsonb_build_object('status', 'em_andamento');
  end if;

  return jsonb_build_object(
    'status', 'replay',
    'estado', v_existente.estado,
    'http_status', v_existente.http_status,
    'resposta_resumo', coalesce(v_existente.resposta_resumo, '{}'::jsonb)
  );
end;
$$;

-- 5. M3 + A1: RPC atômica para concluir estado de idempotência + gravar resultado real na auditoria
create or replace function public.admin_notificar_finalizar(
  p_admin_user_id uuid,
  p_request_id text,
  p_estado text,
  p_http_status integer,
  p_resposta_resumo jsonb,
  p_alvo_id text,
  p_resultado_audit text,
  p_detalhes_codigo text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_alvo_limpo text;
begin
  if p_estado not in ('concluido', 'parcial', 'erro', 'incerto') then
    raise exception 'ESTADO_IDEMPOTENCIA_INVALIDO' using errcode = '22023';
  end if;
  if p_resultado_audit not in ('ok', 'erro', 'negado') then
    raise exception 'RESULTADO_AUDIT_INVALIDO' using errcode = '22023';
  end if;

  v_alvo_limpo := public.admin_sanitizar_alvo_id(p_alvo_id);

  update public.admin_notificar_idempotencia
  set estado = p_estado,
      http_status = p_http_status,
      resposta_resumo = coalesce(p_resposta_resumo, '{}'::jsonb),
      updated_at = now()
  where admin_user_id = p_admin_user_id
    and acao = 'notificar'
    and request_id = p_request_id;

  if not found then
    raise exception 'REGISTRO_IDEMPOTENCIA_NAO_ENCONTRADO' using errcode = 'P0002';
  end if;

  insert into public.admin_audit_log (
    admin_user_id, acao, resultado, alvo_id, detalhes_codigo
  ) values (
    p_admin_user_id,
    'notificar',
    p_resultado_audit,
    v_alvo_limpo,
    left(regexp_replace(upper(coalesce(p_detalhes_codigo, 'AVISO_RESULTADO')), '[^A-Z0-9_:-]', '_', 'g'), 64)
  );

  return jsonb_build_object('ok', true, 'estado', p_estado);
end;
$$;

-- 6. Menor privilégio em todas as funções
revoke all on function public.admin_validar_url_https_segura(text) from public, anon, authenticated;
grant execute on function public.admin_validar_url_https_segura(text) to service_role;

revoke all on function public.admin_validar_flags_convite(jsonb) from public, anon, authenticated;
grant execute on function public.admin_validar_flags_convite(jsonb) to service_role;

revoke all on function public.admin_executar_mutacao_auditada(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.admin_executar_mutacao_auditada(uuid, text, jsonb) to service_role;

revoke all on function public.admin_notificar_iniciar(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_notificar_iniciar(uuid, text, text, text, text) to service_role;

revoke all on function public.admin_notificar_finalizar(uuid, text, text, integer, jsonb, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_notificar_finalizar(uuid, text, text, integer, jsonb, text, text, text) to service_role;

commit;

-- ============================================================================
-- ROLLBACK SEGURO (execute somente se precisar reverter a migration 026)
-- ============================================================================
-- begin;
--   drop function if exists public.admin_notificar_finalizar(uuid, text, text, integer, jsonb, text, text, text);
--   drop function if exists public.admin_notificar_iniciar(uuid, text, text, text, text);
--   drop table if exists public.admin_notificar_idempotencia;
--   drop function if exists public.admin_validar_flags_convite(jsonb);
--   drop function if exists public.admin_validar_url_https_segura(text);
--   -- Se necessário restaurar a versão anterior de admin_executar_mutacao_auditada, reaplique 025.
-- commit;
