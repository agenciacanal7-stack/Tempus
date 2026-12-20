-- Dito 3.0 Turbo — Tarefa 1.2.8: Catálogo de Planos, Cortesias e Limites Personalizados
-- Migração SQL segura, idempotente e reversível (sem perda de dados e sem impor cobranças/restrições comerciais).
-- NÃO aplicar em produção sem autorização explícita.
-- Compatível com as migrações 016, 017, 018, 019 e 020.

begin;

-- 1. Catálogo extensível de planos (permite cadastrar novos planos como Complete Plus no banco sem alterar código)
create table if not exists public.planos_catalogo (
  codigo text primary key,
  familia text not null,
  nome text not null,
  modalidade_cobranca text not null check (modalidade_cobranca in ('trial', 'mensal', 'anual', 'cortesia', 'personalizado')),
  duracao_dias integer check (duracao_dias is null or duracao_dias > 0),
  plataformas text[] not null default array['web', 'pwa']::text[],
  ferramentas_padrao jsonb not null default '{}'::jsonb,
  preco_centavos integer check (preco_centavos is null or preco_centavos >= 0),
  moeda text,
  ativo boolean not null default true,
  ordem integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Limites padrão por plano e ferramenta (sem inventar preços ou quantidades comerciais definitivas)
create table if not exists public.plano_limites_padrao (
  plano_codigo text not null references public.planos_catalogo (codigo) on delete cascade,
  ferramenta text not null,
  habilitada boolean not null default true,
  visivel boolean not null default true,
  quantidade integer check (quantidade is null or quantidade >= 0),
  unidade text not null default 'requisicoes',
  periodo_renovacao text not null default 'diario' check (periodo_renovacao in ('diario', 'semanal', 'mensal', 'anual', 'vitalicio')),
  ilimitado boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (plano_codigo, ferramenta)
);

-- 3. Assinatura / vigência / cortesia por conta (separada de permissões administrativas: concede_admin é sempre false)
create table if not exists public.assinaturas_conta (
  user_id uuid primary key references auth.users (id) on delete cascade,
  plano_codigo text not null references public.planos_catalogo (codigo),
  modalidade_cobranca text not null default 'legado' check (modalidade_cobranca in ('trial', 'mensal', 'anual', 'cortesia', 'legado')),
  origem text not null default 'legado' check (origem in ('legado', 'trial', 'cortesia_temporaria', 'cortesia_permanente', 'proprietario_app', 'assinatura_futura')),
  status text not null default 'ativa' check (status in ('ativa', 'expirada', 'suspensa', 'cancelada')),
  cortesia boolean not null default false,
  cortesia_permanente boolean not null default false,
  cortesia_motivo text,
  vigencia_inicio timestamptz not null default now(),
  vigencia_fim timestamptz,
  restricoes_comerciais_ativas boolean not null default false,
  concede_admin boolean not null default false check (concede_admin = false),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists assinaturas_conta_plano_idx on public.assinaturas_conta (plano_codigo);

-- 4. Exceções individuais por ferramenta (prevalecem sobre o plano, nunca sobre segurança/privacidade/pausa IA/limites técnicos)
--    Diferencia explicitamente `visivel` (exibição na interface) de `habilitada` (permissão efetiva de uso).
create table if not exists public.conta_permissoes_ferramenta (
  user_id uuid not null references auth.users (id) on delete cascade,
  ferramenta text not null,
  habilitada boolean,
  visivel boolean,
  quantidade integer check (quantidade is null or quantidade >= 0),
  unidade text,
  periodo_renovacao text check (periodo_renovacao is null or periodo_renovacao in ('diario', 'semanal', 'mensal', 'anual', 'vitalicio')),
  ilimitado boolean,
  motivo text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, ferramenta)
);

-- 5. Contagem persistente por conta, ferramenta e período de renovação (reaproveita uso_diario quando aplicável)
create table if not exists public.consumo_ferramenta (
  user_id uuid not null references auth.users (id) on delete cascade,
  ferramenta text not null,
  periodo_chave text not null,
  unidade text not null default 'requisicoes',
  consumo integer not null default 0 check (consumo >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, ferramenta, periodo_chave)
);

-- 6. Registro de idempotência para evitar duplicação de consumo em retentativas de rede (exclusivo do servidor)
create table if not exists public.consumo_idempotencia (
  user_id uuid not null references auth.users (id) on delete cascade,
  ferramenta text not null,
  periodo_chave text not null,
  request_id text not null,
  quantidade integer not null default 1 check (quantidade >= 0),
  consumo_apos integer not null default 0 check (consumo_apos >= 0),
  created_at timestamptz not null default now(),
  primary key (user_id, ferramenta, periodo_chave, request_id)
);

create index if not exists consumo_idempotencia_created_idx on public.consumo_idempotencia (created_at);

-- 7. Seed das 5 opções comerciais iniciais (sem preços nem quantidades comerciais definitivas inventadas)
insert into public.planos_catalogo (
  codigo, familia, nome, modalidade_cobranca, duracao_dias, plataformas, ferramentas_padrao, preco_centavos, moeda, ativo, ordem
) values
  (
    'teste_14_dias', 'teste', 'Teste gratuito de 14 dias', 'trial', 14,
    array['web', 'pwa', 'desktop', 'ios', 'android']::text[],
    '{"ia":{"habilitada":true,"visivel":true},"voz":{"habilitada":true,"visivel":true},"ditado":{"habilitada":true,"visivel":true},"sonhos":{"habilitada":true,"visivel":true},"cuidados":{"habilitada":true,"visivel":true},"foco":{"habilitada":true,"visivel":true},"arcade":{"habilitada":true,"visivel":true},"integracoes":{"habilitada":true,"visivel":true}}'::jsonb,
    null, null, true, 10
  ),
  (
    'dito_basic_mensal', 'basic', 'Dito Basic Mensal', 'mensal', 30,
    array['web', 'pwa']::text[],
    '{"ia":{"habilitada":false,"visivel":false},"voz":{"habilitada":false,"visivel":false},"ditado":{"habilitada":false,"visivel":false},"sonhos":{"habilitada":true,"visivel":true},"cuidados":{"habilitada":true,"visivel":true},"foco":{"habilitada":true,"visivel":true},"arcade":{"habilitada":true,"visivel":true},"integracoes":{"habilitada":true,"visivel":true}}'::jsonb,
    null, null, true, 20
  ),
  (
    'dito_basic_anual', 'basic', 'Dito Basic Anual', 'anual', 365,
    array['web', 'pwa']::text[],
    '{"ia":{"habilitada":false,"visivel":false},"voz":{"habilitada":false,"visivel":false},"ditado":{"habilitada":false,"visivel":false},"sonhos":{"habilitada":true,"visivel":true},"cuidados":{"habilitada":true,"visivel":true},"foco":{"habilitada":true,"visivel":true},"arcade":{"habilitada":true,"visivel":true},"integracoes":{"habilitada":true,"visivel":true}}'::jsonb,
    null, null, true, 30
  ),
  (
    'dito_complete_mensal', 'complete', 'Dito Complete Mensal', 'mensal', 30,
    array['web', 'pwa', 'desktop', 'ios', 'android']::text[],
    '{"ia":{"habilitada":true,"visivel":true},"voz":{"habilitada":true,"visivel":true},"ditado":{"habilitada":true,"visivel":true},"sonhos":{"habilitada":true,"visivel":true},"cuidados":{"habilitada":true,"visivel":true},"foco":{"habilitada":true,"visivel":true},"arcade":{"habilitada":true,"visivel":true},"integracoes":{"habilitada":true,"visivel":true}}'::jsonb,
    null, null, true, 40
  ),
  (
    'dito_complete_anual', 'complete', 'Dito Complete Anual', 'anual', 365,
    array['web', 'pwa', 'desktop', 'ios', 'android']::text[],
    '{"ia":{"habilitada":true,"visivel":true},"voz":{"habilitada":true,"visivel":true},"ditado":{"habilitada":true,"visivel":true},"sonhos":{"habilitada":true,"visivel":true},"cuidados":{"habilitada":true,"visivel":true},"foco":{"habilitada":true,"visivel":true},"arcade":{"habilitada":true,"visivel":true},"integracoes":{"habilitada":true,"visivel":true}}'::jsonb,
    null, null, true, 50
  )
on conflict (codigo) do nothing;

-- Limites padrão iniciais (quantidade = null onde o valor comercial definitivo ainda será definido pelo proprietário)
insert into public.plano_limites_padrao (
  plano_codigo, ferramenta, habilitada, visivel, quantidade, unidade, periodo_renovacao, ilimitado
) values
  ('teste_14_dias', 'ia', true, true, null, 'requisicoes', 'diario', false),
  ('teste_14_dias', 'voz', true, true, null, 'requisicoes', 'diario', false),
  ('teste_14_dias', 'ditado', true, true, null, 'requisicoes', 'diario', false),
  ('teste_14_dias', 'integracoes', true, true, null, 'requisicoes', 'diario', true),
  ('dito_basic_mensal', 'ia', false, false, 0, 'requisicoes', 'diario', false),
  ('dito_basic_mensal', 'voz', false, false, 0, 'requisicoes', 'diario', false),
  ('dito_basic_mensal', 'ditado', false, false, 0, 'requisicoes', 'diario', false),
  ('dito_basic_mensal', 'integracoes', true, true, null, 'requisicoes', 'diario', true),
  ('dito_basic_anual', 'ia', false, false, 0, 'requisicoes', 'diario', false),
  ('dito_basic_anual', 'voz', false, false, 0, 'requisicoes', 'diario', false),
  ('dito_basic_anual', 'ditado', false, false, 0, 'requisicoes', 'diario', false),
  ('dito_basic_anual', 'integracoes', true, true, null, 'requisicoes', 'diario', true),
  ('dito_complete_mensal', 'ia', true, true, null, 'requisicoes', 'diario', false),
  ('dito_complete_mensal', 'voz', true, true, null, 'requisicoes', 'diario', false),
  ('dito_complete_mensal', 'ditado', true, true, null, 'requisicoes', 'diario', false),
  ('dito_complete_mensal', 'integracoes', true, true, null, 'requisicoes', 'diario', true),
  ('dito_complete_anual', 'ia', true, true, null, 'requisicoes', 'diario', false),
  ('dito_complete_anual', 'voz', true, true, null, 'requisicoes', 'diario', false),
  ('dito_complete_anual', 'ditado', true, true, null, 'requisicoes', 'diario', false),
  ('dito_complete_anual', 'integracoes', true, true, null, 'requisicoes', 'diario', true)
on conflict (plano_codigo, ferramenta) do nothing;

-- 8. Função SQL atômica para contagem persistente sem duplicação e sem contorno por chamadas simultâneas
create or replace function public.consumir_limite_ferramenta(
  p_user_id uuid,
  p_ferramenta text,
  p_periodo_chave text,
  p_unidade text,
  p_quantidade integer,
  p_limite integer,
  p_ilimitado boolean,
  p_teto_tecnico integer,
  p_request_id text default null
)
returns table (
  permitido boolean,
  duplicado boolean,
  consumo_atual integer,
  saldo_disponivel integer,
  motivo text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existente integer;
  v_atual integer;
  v_novo integer;
  v_teto_efetivo integer;
begin
  if p_quantidade is null or p_quantidade <= 0 then
    return query select false, false, 0, 0, 'quantidade_invalida'::text;
    return;
  end if;

  -- Garante linha para serializar chamadas simultâneas do mesmo usuário/ferramenta/período via FOR UPDATE
  insert into public.consumo_ferramenta (user_id, ferramenta, periodo_chave, unidade, consumo)
  values (p_user_id, p_ferramenta, p_periodo_chave, coalesce(nullif(p_unidade, ''), 'requisicoes'), 0)
  on conflict (user_id, ferramenta, periodo_chave) do nothing;

  select cf.consumo into v_atual
  from public.consumo_ferramenta cf
  where cf.user_id = p_user_id
    and cf.ferramenta = p_ferramenta
    and cf.periodo_chave = p_periodo_chave
  for update;

  -- Idempotência: se request_id já foi debitado neste período, devolve sem duplicar consumo
  if p_request_id is not null and length(trim(p_request_id)) > 0 then
    select ci.consumo_apos into v_existente
    from public.consumo_idempotencia ci
    where ci.user_id = p_user_id
      and ci.ferramenta = p_ferramenta
      and ci.periodo_chave = p_periodo_chave
      and ci.request_id = trim(p_request_id);

    if found then
      v_teto_efetivo := case
        when p_ilimitado then p_teto_tecnico
        when p_limite is not null and p_teto_tecnico is not null then least(p_limite, p_teto_tecnico)
        else coalesce(p_limite, p_teto_tecnico)
      end;
      return query select
        true,
        true,
        v_atual,
        case when v_teto_efetivo is null then null else greatest(0, v_teto_efetivo - v_atual) end,
        'idempotente'::text;
      return;
    end if;
  end if;

  -- Limite técnico de proteção sempre prevalece, mesmo com ilimitado = true
  if p_teto_tecnico is not null and (v_atual + p_quantidade) > p_teto_tecnico then
    return query select false, false, v_atual, greatest(0, p_teto_tecnico - v_atual), 'limite_tecnico'::text;
    return;
  end if;

  -- Limite do plano / exceção individual (quando não ilimitado)
  if not coalesce(p_ilimitado, false) and p_limite is not null and (v_atual + p_quantidade) > p_limite then
    return query select false, false, v_atual, greatest(0, p_limite - v_atual), 'limite_ferramenta'::text;
    return;
  end if;

  v_novo := v_atual + p_quantidade;

  update public.consumo_ferramenta
  set consumo = v_novo, updated_at = now()
  where user_id = p_user_id
    and ferramenta = p_ferramenta
    and periodo_chave = p_periodo_chave;

  if p_request_id is not null and length(trim(p_request_id)) > 0 then
    insert into public.consumo_idempotencia (user_id, ferramenta, periodo_chave, request_id, quantidade, consumo_apos)
    values (p_user_id, p_ferramenta, p_periodo_chave, trim(p_request_id), p_quantidade, v_novo)
    on conflict do nothing;
  end if;

  v_teto_efetivo := case
    when p_ilimitado then p_teto_tecnico
    when p_limite is not null and p_teto_tecnico is not null then least(p_limite, p_teto_tecnico)
    else coalesce(p_limite, p_teto_tecnico)
  end;

  return query select
    true,
    false,
    v_novo,
    case when p_ilimitado then null when v_teto_efetivo is null then null else greatest(0, v_teto_efetivo - v_novo) end,
    'ok'::text;
end;
$$;

-- 9. Permissões e RLS (menor privilégio: cliente autenticado só lê seus próprios dados; escrita é exclusiva do servidor)
alter table public.planos_catalogo enable row level security;
alter table public.plano_limites_padrao enable row level security;
alter table public.assinaturas_conta enable row level security;
alter table public.conta_permissoes_ferramenta enable row level security;
alter table public.consumo_ferramenta enable row level security;
alter table public.consumo_idempotencia enable row level security;

revoke all on public.planos_catalogo from public, anon, authenticated;
revoke all on public.plano_limites_padrao from public, anon, authenticated;
revoke all on public.assinaturas_conta from public, anon, authenticated;
revoke all on public.conta_permissoes_ferramenta from public, anon, authenticated;
revoke all on public.consumo_ferramenta from public, anon, authenticated;
revoke all on public.consumo_idempotencia from public, anon, authenticated;
revoke all on function public.consumir_limite_ferramenta(uuid, text, text, text, integer, integer, boolean, integer, text) from public, anon, authenticated;

grant select on public.planos_catalogo to authenticated;
grant select on public.plano_limites_padrao to authenticated;
grant select on public.assinaturas_conta to authenticated;
grant select on public.conta_permissoes_ferramenta to authenticated;
grant select on public.consumo_ferramenta to authenticated;

grant all on public.planos_catalogo to service_role;
grant all on public.plano_limites_padrao to service_role;
grant all on public.assinaturas_conta to service_role;
grant all on public.conta_permissoes_ferramenta to service_role;
grant all on public.consumo_ferramenta to service_role;
grant all on public.consumo_idempotencia to service_role;
grant execute on function public.consumir_limite_ferramenta(uuid, text, text, text, integer, integer, boolean, integer, text) to service_role;

drop policy if exists "autenticado le planos ativos" on public.planos_catalogo;
create policy "autenticado le planos ativos" on public.planos_catalogo
  for select to authenticated
  using (ativo = true and public.usuario_aprovado());

drop policy if exists "autenticado le limites padrao ativos" on public.plano_limites_padrao;
create policy "autenticado le limites padrao ativos" on public.plano_limites_padrao
  for select to authenticated
  using (
    public.usuario_aprovado()
    and exists (
      select 1 from public.planos_catalogo pc
      where pc.codigo = plano_limites_padrao.plano_codigo and pc.ativo = true
    )
  );

drop policy if exists "dono le propria assinatura" on public.assinaturas_conta;
create policy "dono le propria assinatura" on public.assinaturas_conta
  for select to authenticated
  using (user_id = (select auth.uid()) and public.usuario_aprovado());

drop policy if exists "dono le proprias permissoes ferramenta" on public.conta_permissoes_ferramenta;
create policy "dono le proprias permissoes ferramenta" on public.conta_permissoes_ferramenta
  for select to authenticated
  using (user_id = (select auth.uid()) and public.usuario_aprovado());

drop policy if exists "dono le proprio consumo ferramenta" on public.consumo_ferramenta;
create policy "dono le proprio consumo ferramenta" on public.consumo_ferramenta
  for select to authenticated
  using (user_id = (select auth.uid()) and public.usuario_aprovado());

commit;

-- ============================================================================
-- ROLLBACK SEGURO (execute somente se precisar reverter esta migração)
-- ============================================================================
-- begin;
-- drop function if exists public.consumir_limite_ferramenta(uuid, text, text, text, integer, integer, boolean, integer, text);
-- drop table if exists public.consumo_idempotencia;
-- drop table if exists public.consumo_ferramenta;
-- drop table if exists public.conta_permissoes_ferramenta;
-- drop table if exists public.assinaturas_conta;
-- drop table if exists public.plano_limites_padrao;
-- drop table if exists public.planos_catalogo;
-- commit;
