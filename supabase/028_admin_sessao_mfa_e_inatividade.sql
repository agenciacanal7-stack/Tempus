-- ============================================================================
-- MIGRATION 028 — CONTROLE SERVIDOR DE SESSÃO ADMINISTRATIVA, MFA E INATIVIDADE
-- Etapa 1.5.5 (B3):
--   - Tabela `public.admin_sessoes_controle` restrita a `service_role` (RLS ativo,
--     sem policies públicas/autenticadas) para rastrear atividade real da sessão
--     administrativa no servidor sem depender de relógio ou estado do cliente.
--   - RPC `public.admin_validar_sessao_inatividade` (SECURITY DEFINER,
--     search_path = public, pg_temp, execução restrita a `service_role`):
--       * Valida frescor do último MFA (`p_mfa_verified_at`) contra `now()` do banco.
--       * Valida inatividade da sessão contra `p_idle_timeout_segundos`.
--       * Só renova `ultima_atividade_em` quando `p_renovar_atividade = true`
--         (polling/auto-refresh passa `false` e nunca estende a janela de inatividade).
--       * Quando o dono revalida o MFA via challenge/verify oficial (novo
--         `p_mfa_verified_at` estritamente mais recente que o registrado), reinicia
--         a janela de atividade daquela sessão com segurança.
--   - Preserva integralmente migrations 002..027, planos, auditoria e outras sessões.
-- ============================================================================

create table if not exists public.admin_sessoes_controle (
  sessao_chave text primary key,
  admin_user_id uuid not null,
  mfa_verified_at timestamptz not null,
  criado_em timestamptz not null default now(),
  ultima_atividade_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint admin_sessoes_controle_chave_len check (char_length(sessao_chave) between 16 and 128)
);

create index if not exists idx_admin_sessoes_controle_admin_atualizado
  on public.admin_sessoes_controle (admin_user_id, atualizado_em desc);

alter table public.admin_sessoes_controle enable row level security;

revoke all on table public.admin_sessoes_controle from public, anon, authenticated;
grant select, insert, update, delete on table public.admin_sessoes_controle to service_role;

create or replace function public.admin_validar_sessao_inatividade(
  p_admin_user_id uuid,
  p_sessao_chave text,
  p_mfa_verified_at timestamptz,
  p_idle_timeout_segundos integer,
  p_mfa_max_age_segundos integer,
  p_renovar_atividade boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_agora timestamptz := now();
  v_reg public.admin_sessoes_controle%rowtype;
  v_mfa_idade_seg double precision;
  v_inativo_seg double precision;
  v_ultima_atividade timestamptz;
begin
  if p_admin_user_id is null then
    raise exception 'ADMIN_USER_ID_OBRIGATORIO' using errcode = '22023';
  end if;

  if p_sessao_chave is null or char_length(trim(p_sessao_chave)) < 16 or char_length(trim(p_sessao_chave)) > 128 then
    raise exception 'SESSAO_CHAVE_INVALIDA' using errcode = '22023';
  end if;

  if p_mfa_verified_at is null then
    raise exception 'MFA_VERIFIED_AT_OBRIGATORIO' using errcode = '22023';
  end if;

  -- Tolera no maximo 60s de clock skew futuro; rejeita timestamps forjados no futuro
  if p_mfa_verified_at > v_agora + interval '60 seconds' then
    return jsonb_build_object(
      'ok', false,
      'codigo', 'MFA_REAUTH_REQUIRED',
      'motivo', 'mfa_timestamp_futuro'
    );
  end if;

  if p_idle_timeout_segundos is null or p_idle_timeout_segundos < 60 or p_idle_timeout_segundos > 86400 then
    raise exception 'IDLE_TIMEOUT_INVALIDO' using errcode = '22023';
  end if;

  if p_mfa_max_age_segundos is null or p_mfa_max_age_segundos < 60 or p_mfa_max_age_segundos > 86400 then
    raise exception 'MFA_MAX_AGE_INVALIDO' using errcode = '22023';
  end if;

  -- Verifica frescor do ultimo MFA usando o relogio autoritativo do banco
  v_mfa_idade_seg := extract(epoch from (v_agora - p_mfa_verified_at));
  if v_mfa_idade_seg > p_mfa_max_age_segundos then
    return jsonb_build_object(
      'ok', false,
      'codigo', 'MFA_EXPIRED',
      'mfa_idade_segundos', greatest(0, floor(v_mfa_idade_seg)::bigint),
      'mfa_max_age_segundos', p_mfa_max_age_segundos
    );
  end if;

  -- Limpeza oportuna de registros expirados ha mais de 7 dias do mesmo admin
  delete from public.admin_sessoes_controle
   where admin_user_id = p_admin_user_id
     and atualizado_em < v_agora - interval '7 days';

  select *
    into v_reg
    from public.admin_sessoes_controle
   where sessao_chave = p_sessao_chave
     for update;

  if not found then
    if coalesce(p_renovar_atividade, true) then
      insert into public.admin_sessoes_controle (
        sessao_chave,
        admin_user_id,
        mfa_verified_at,
        criado_em,
        ultima_atividade_em,
        atualizado_em
      ) values (
        p_sessao_chave,
        p_admin_user_id,
        p_mfa_verified_at,
        v_agora,
        v_agora,
        v_agora
      );

      return jsonb_build_object(
        'ok', true,
        'nova_sessao', true,
        'renovou_atividade', true,
        'ultima_atividade_em', v_agora,
        'mfa_verified_at', p_mfa_verified_at
      );
    else
      -- Polling/auto-refresh nunca estende a janela de inatividade; ancora na hora do MFA
      v_inativo_seg := extract(epoch from (v_agora - p_mfa_verified_at));
      if v_inativo_seg > p_idle_timeout_segundos then
        return jsonb_build_object(
          'ok', false,
          'codigo', 'ADMIN_IDLE_TIMEOUT',
          'inativo_segundos', greatest(0, floor(v_inativo_seg)::bigint),
          'idle_timeout_segundos', p_idle_timeout_segundos
        );
      end if;

      insert into public.admin_sessoes_controle (
        sessao_chave,
        admin_user_id,
        mfa_verified_at,
        criado_em,
        ultima_atividade_em,
        atualizado_em
      ) values (
        p_sessao_chave,
        p_admin_user_id,
        p_mfa_verified_at,
        v_agora,
        p_mfa_verified_at,
        v_agora
      );

      return jsonb_build_object(
        'ok', true,
        'nova_sessao', true,
        'renovou_atividade', false,
        'ultima_atividade_em', p_mfa_verified_at,
        'mfa_verified_at', p_mfa_verified_at
      );
    end if;
  end if;

  if v_reg.admin_user_id <> p_admin_user_id then
    return jsonb_build_object(
      'ok', false,
      'codigo', 'MFA_REAUTH_REQUIRED',
      'motivo', 'sessao_admin_divergente'
    );
  end if;

  -- Revalidacao oficial via challenge/verify gera p_mfa_verified_at mais recente
  if p_mfa_verified_at > v_reg.mfa_verified_at then
    update public.admin_sessoes_controle
       set mfa_verified_at = p_mfa_verified_at,
           ultima_atividade_em = v_agora,
           atualizado_em = v_agora
     where sessao_chave = p_sessao_chave;

    return jsonb_build_object(
      'ok', true,
      'revalidado_mfa', true,
      'renovou_atividade', true,
      'ultima_atividade_em', v_agora,
      'mfa_verified_at', p_mfa_verified_at
    );
  end if;

  -- Mesmo MFA: verifica inatividade acumulada desde a ultima interacao real
  v_inativo_seg := extract(epoch from (v_agora - v_reg.ultima_atividade_em));
  if v_inativo_seg > p_idle_timeout_segundos then
    return jsonb_build_object(
      'ok', false,
      'codigo', 'ADMIN_IDLE_TIMEOUT',
      'inativo_segundos', greatest(0, floor(v_inativo_seg)::bigint),
      'idle_timeout_segundos', p_idle_timeout_segundos
    );
  end if;

  if coalesce(p_renovar_atividade, true) then
    update public.admin_sessoes_controle
       set ultima_atividade_em = v_agora,
           atualizado_em = v_agora
     where sessao_chave = p_sessao_chave;
    v_ultima_atividade := v_agora;
  else
    v_ultima_atividade := v_reg.ultima_atividade_em;
  end if;

  return jsonb_build_object(
    'ok', true,
    'renovou_atividade', coalesce(p_renovar_atividade, true),
    'ultima_atividade_em', v_ultima_atividade,
    'mfa_verified_at', v_reg.mfa_verified_at
  );
end;
$$;

revoke all on function public.admin_validar_sessao_inatividade(uuid, text, timestamptz, integer, integer, boolean)
  from public, anon, authenticated;
grant execute on function public.admin_validar_sessao_inatividade(uuid, text, timestamptz, integer, integer, boolean)
  to service_role;

-- ============================================================================
-- ROLLBACK SEGURO (executar somente se precisar reverter a migration 028):
--   drop function if exists public.admin_validar_sessao_inatividade(uuid, text, timestamptz, integer, integer, boolean);
--   drop table if exists public.admin_sessoes_controle;
-- ============================================================================
