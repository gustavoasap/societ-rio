-- Conciliação Bancária (Departamento Contábil): importa o extrato (OFX, CSV, Excel ou PDF), classifica cada
-- movimento numa conta do plano (crédito no extrato = débito no banco; débito no extrato = crédito no banco)
-- e exporta os lançamentos no layout de importação simples do sistema contábil.
--
-- Plano de contas e históricos padrão são únicos para todas as empresas (importar de novo só acrescenta
-- o que não existia). Contas bancárias, movimentos e lançamentos padrão (regras) ficam por empresa;
-- uma regra sem empresa vale para todas.

-- Plano de contas -------------------------------------------------------------------------------
create table if not exists public.cb_plano_contas (
  id uuid primary key default gen_random_uuid(),
  reduzido text not null unique,
  classificacao text not null default '',
  descricao text not null,
  -- 'A' analítica (recebe lançamento) / 'S' sintética
  tipo text not null default 'A' check (tipo in ('A', 'S')),
  created_at timestamptz not null default now()
);
create index if not exists cb_plano_contas_classificacao_idx on public.cb_plano_contas (classificacao);

-- Históricos padrão -----------------------------------------------------------------------------
create table if not exists public.cb_historicos (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique,
  descricao text not null,
  created_at timestamptz not null default now()
);

-- Contas bancárias de cada empresa --------------------------------------------------------------
create table if not exists public.cb_contas_bancarias (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.adm_clientes (id) on delete cascade,
  banco_codigo text not null default '',
  banco_nome text not null default '',
  agencia text not null default '',
  conta text not null default '',
  -- código reduzido da conta do banco no plano de contas
  conta_contabil text not null default '',
  -- históricos padrão sugeridos para os movimentos desta conta (podem ser trocados em cada lançamento)
  historico_credito text not null default '',
  historico_debito text not null default '',
  apelido text not null default '',
  created_at timestamptz not null default now(),
  unique (cliente_id, banco_codigo, agencia, conta)
);
create index if not exists cb_contas_bancarias_cliente_idx on public.cb_contas_bancarias (cliente_id);

-- Lançamentos padrão (regras de classificação automática) ---------------------------------------
create table if not exists public.cb_regras (
  id uuid primary key default gen_random_uuid(),
  -- null = vale para todas as empresas
  cliente_id uuid references public.adm_clientes (id) on delete cascade,
  nome text not null default '',
  -- trechos procurados na descrição do extrato, separados por ";" (basta um)
  texto text not null,
  -- 'C' só créditos do extrato (recebimentos), 'D' só débitos (pagamentos), 'A' ambos
  natureza text not null default 'A' check (natureza in ('C', 'D', 'A')),
  conta text not null default '',
  historico text not null default '',
  -- complemento do histórico; vazio = descrição do extrato; {descricao} é trocado pela descrição
  complemento text not null default '',
  tem_nf boolean not null default false,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists cb_regras_cliente_idx on public.cb_regras (cliente_id);

-- Movimentos do extrato -------------------------------------------------------------------------
create table if not exists public.cb_movimentos (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.adm_clientes (id) on delete cascade,
  conta_bancaria_id uuid not null references public.cb_contas_bancarias (id) on delete cascade,
  data date not null,
  descricao text not null default '',
  documento text not null default '',
  valor numeric(15, 2) not null check (valor >= 0),
  -- natureza no extrato: 'C' entrada (débito no banco), 'D' saída (crédito no banco)
  natureza text not null check (natureza in ('C', 'D')),
  -- identificação para não duplicar ao importar de novo (FITID do OFX ou data+valor+descrição)
  chave text not null,
  contrapartida text not null default '',
  historico text not null default '',
  complemento text not null default '',
  tem_nf boolean not null default false,
  nf_numero text not null default '',
  regra_id uuid references public.cb_regras (id) on delete set null,
  arquivo text not null default '',
  exportado_em timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (conta_bancaria_id, chave)
);
create index if not exists cb_movimentos_cliente_data_idx on public.cb_movimentos (cliente_id, data);

create or replace function public.cb_set_atualizacao()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

drop trigger if exists cb_movimentos_atualizacao on public.cb_movimentos;
create trigger cb_movimentos_atualizacao
  before update on public.cb_movimentos
  for each row execute function public.cb_set_atualizacao();

-- Acesso: quem tem o departamento Contábil (ou é administrador) ---------------------------------
do $$
declare t text;
begin
  foreach t in array array['cb_plano_contas', 'cb_historicos', 'cb_contas_bancarias', 'cb_regras', 'cb_movimentos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "contábil acessa %s" on public.%I', t, t);
    execute format(
      'create policy "contábil acessa %s" on public.%I for all to authenticated '
      'using ((select public.portal_tem_acesso_slug(''contabil''))) '
      'with check ((select public.portal_tem_acesso_slug(''contabil'')))', t, t);
  end loop;
end $$;

-- Atalho no Departamento Contábil (começa oculto: só administradores veem até liberar)
insert into public.portal_modulos (departamento_id, nome, descricao, icone, link, status, ordem)
select d.id, 'Conciliação Bancária',
       'Importa o extrato (OFX, CSV, Excel ou PDF), classifica cada movimento no plano de contas com lançamentos padrão por cliente/fornecedor e exporta os lançamentos para o sistema contábil.',
       'Landmark', '/contabil/conciliacao-bancaria', 'oculto',
       coalesce((select max(m.ordem) + 1 from public.portal_modulos m where m.departamento_id = d.id), 1)
from public.portal_departamentos d
where d.slug = 'contabil'
  and not exists (select 1 from public.portal_modulos m where m.link = '/contabil/conciliacao-bancaria');

-- Posição no Departamento Contábil: logo antes da Conciliação de Fornecedores (pode rodar de novo sem efeito)
do $$
declare
  dep uuid;
  ord_forn int;
  ord_banc int;
begin
  select departamento_id, ordem into dep, ord_forn from public.portal_modulos where link = '/contabil/conciliacao-fornecedores';
  select ordem into ord_banc from public.portal_modulos where link = '/contabil/conciliacao-bancaria';
  if dep is null or ord_banc is null or ord_banc < ord_forn then
    return;
  end if;
  update public.portal_modulos set ordem = ordem + 1
   where departamento_id = dep and ordem >= ord_forn and link <> '/contabil/conciliacao-bancaria';
  update public.portal_modulos set ordem = ord_forn, departamento_id = dep where link = '/contabil/conciliacao-bancaria';
end $$;
