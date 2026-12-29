-- Módulo Impressão 3D do Hub Lamartine.
-- Tabelas novas com o prefixo i3d_; nenhuma tabela existente é alterada.
-- Mesmo controle de acesso do resto do app: só o dono (pes_eh_dono) lê e grava.
--
-- Custos: o app calcula o custo médio ponderado móvel de cada material a partir das compras
-- (com frete e desconto rateados) e das impressões (consumo). Nada de custo fica "congelado"
-- no banco: se uma compra antiga for corrigida, os custos seguintes se recalculam.

-- ---------------------------------------------------------------- cadastros
create table public.i3d_tipos_material (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  criado_em timestamptz not null default now()
);

create table public.i3d_fornecedores (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  contato text,
  site text,
  observacao text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

-- Materiais controlados em estoque: filamentos (em gramas) e outros insumos (unidade livre).
create table public.i3d_materiais (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  categoria text not null default 'filamento' check (categoria in ('filamento', 'insumo')),
  tipo_id uuid references public.i3d_tipos_material (id) on delete set null,
  cor text,
  cor_hex text,
  marca text,
  unidade text not null default 'g',
  estoque_minimo numeric(14, 3),
  ativo boolean not null default true,
  observacao text,
  criado_em timestamptz not null default now()
);

-- Impressoras, ferramentas e acessórios (investimento, não vai para o estoque).
create table public.i3d_equipamentos (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  tipo text not null default 'impressora' check (tipo in ('impressora', 'ferramenta', 'acessorio', 'outro')),
  valor numeric(14, 2) not null default 0 check (valor >= 0),
  data_compra date not null,
  fornecedor_id uuid references public.i3d_fornecedores (id) on delete set null,
  potencia_w numeric(8, 1),
  vida_util_horas numeric(10, 1),
  ativo boolean not null default true,
  observacao text,
  criado_em timestamptz not null default now()
);

-- ---------------------------------------------------------------- compras de materiais
create table public.i3d_compras (
  id uuid primary key default gen_random_uuid(),
  data date not null,
  fornecedor_id uuid references public.i3d_fornecedores (id) on delete set null,
  frete numeric(14, 2) not null default 0 check (frete >= 0),
  desconto numeric(14, 2) not null default 0 check (desconto >= 0),
  observacao text,
  criado_em timestamptz not null default now()
);

create table public.i3d_compra_itens (
  id uuid primary key default gen_random_uuid(),
  compra_id uuid not null references public.i3d_compras (id) on delete cascade,
  material_id uuid not null references public.i3d_materiais (id) on delete restrict,
  quantidade numeric(14, 3) not null check (quantidade > 0),
  -- valor total da linha (sem frete; o frete do pedido é rateado pelo valor)
  valor numeric(14, 2) not null check (valor >= 0)
);
create index i3d_compra_itens_compra on public.i3d_compra_itens (compra_id);
create index i3d_compra_itens_material on public.i3d_compra_itens (material_id);

-- ---------------------------------------------------------------- projetos
create table public.i3d_projetos (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  descricao text,
  foto text,
  origem_url text,
  licenca text,
  -- tempo de UMA impressão (placa inteira)
  tempo_min int check (tempo_min >= 0),
  -- quantas peças saem de uma impressão
  unidades_por_impressao int not null default 1 check (unidades_por_impressao >= 1),
  pos_processo_min int not null default 0 check (pos_processo_min >= 0),
  preco_venda numeric(14, 2) check (preco_venda >= 0),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

-- Material por impressão (uma linha por cor/material)
create table public.i3d_projeto_materiais (
  id uuid primary key default gen_random_uuid(),
  projeto_id uuid not null references public.i3d_projetos (id) on delete cascade,
  material_id uuid not null references public.i3d_materiais (id) on delete restrict,
  quantidade numeric(14, 3) not null check (quantidade > 0),
  ordem int not null default 0
);
create index i3d_projeto_materiais_projeto on public.i3d_projeto_materiais (projeto_id);
create index i3d_projeto_materiais_material on public.i3d_projeto_materiais (material_id);

create table public.i3d_projeto_arquivos (
  id uuid primary key default gen_random_uuid(),
  projeto_id uuid not null references public.i3d_projetos (id) on delete cascade,
  nome text not null,
  caminho text not null,
  tamanho bigint,
  criado_em timestamptz not null default now()
);
create index i3d_projeto_arquivos_projeto on public.i3d_projeto_arquivos (projeto_id);

-- ---------------------------------------------------------------- impressões (produção)
create table public.i3d_impressoes (
  id uuid primary key default gen_random_uuid(),
  data date not null,
  projeto_id uuid not null references public.i3d_projetos (id) on delete restrict,
  equipamento_id uuid references public.i3d_equipamentos (id) on delete set null,
  placas int not null default 1 check (placas >= 1),
  -- peças boas que entraram no estoque de produtos
  quantidade int not null default 0 check (quantidade >= 0),
  resultado text not null default 'ok' check (resultado in ('ok', 'falha')),
  tempo_min int check (tempo_min >= 0),
  observacao text,
  criado_em timestamptz not null default now()
);
create index i3d_impressoes_projeto on public.i3d_impressoes (projeto_id);
create index i3d_impressoes_equipamento on public.i3d_impressoes (equipamento_id);
create index i3d_impressoes_data on public.i3d_impressoes (data);

create table public.i3d_impressao_materiais (
  id uuid primary key default gen_random_uuid(),
  impressao_id uuid not null references public.i3d_impressoes (id) on delete cascade,
  material_id uuid not null references public.i3d_materiais (id) on delete restrict,
  quantidade numeric(14, 3) not null check (quantidade > 0)
);
create index i3d_impressao_materiais_impressao on public.i3d_impressao_materiais (impressao_id);
create index i3d_impressao_materiais_material on public.i3d_impressao_materiais (material_id);

-- ---------------------------------------------------------------- vendas
create table public.i3d_canais (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  tipo text not null default 'avulsa' check (tipo in ('avulsa', 'marketplace')),
  comissao_pct numeric(6, 3) not null default 0,
  tarifa_fixa numeric(14, 2) not null default 0,
  anuncio_pct numeric(6, 3) not null default 0,
  imposto_pct numeric(6, 3) not null default 0,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create table public.i3d_vendas (
  id uuid primary key default gen_random_uuid(),
  data date not null,
  canal_id uuid not null references public.i3d_canais (id) on delete restrict,
  cliente text,
  frete_cobrado numeric(14, 2) not null default 0 check (frete_cobrado >= 0),
  desconto numeric(14, 2) not null default 0 check (desconto >= 0),
  -- comissão e tarifas do marketplace
  taxas numeric(14, 2) not null default 0 check (taxas >= 0),
  impostos numeric(14, 2) not null default 0 check (impostos >= 0),
  frete_pago numeric(14, 2) not null default 0 check (frete_pago >= 0),
  observacao text,
  criado_em timestamptz not null default now()
);
create index i3d_vendas_data on public.i3d_vendas (data);
create index i3d_vendas_canal on public.i3d_vendas (canal_id);

create table public.i3d_venda_itens (
  id uuid primary key default gen_random_uuid(),
  venda_id uuid not null references public.i3d_vendas (id) on delete cascade,
  projeto_id uuid not null references public.i3d_projetos (id) on delete restrict,
  quantidade int not null check (quantidade > 0),
  preco_unitario numeric(14, 2) not null check (preco_unitario >= 0)
);
create index i3d_venda_itens_venda on public.i3d_venda_itens (venda_id);
create index i3d_venda_itens_projeto on public.i3d_venda_itens (projeto_id);

-- ---------------------------------------------------------------- despesas gerais
create table public.i3d_tipos_despesa (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  criado_em timestamptz not null default now()
);

create table public.i3d_despesas (
  id uuid primary key default gen_random_uuid(),
  data date not null,
  tipo_id uuid not null references public.i3d_tipos_despesa (id) on delete restrict,
  descricao text not null,
  valor numeric(14, 2) not null check (valor > 0),
  canal_id uuid references public.i3d_canais (id) on delete set null,
  observacao text,
  criado_em timestamptz not null default now()
);
create index i3d_despesas_data on public.i3d_despesas (data);
create index i3d_despesas_tipo on public.i3d_despesas (tipo_id);
create index i3d_despesas_canal on public.i3d_despesas (canal_id);

-- ---------------------------------------------------------------- parâmetros de custo
create table public.i3d_config (
  unico boolean primary key default true check (unico),
  kwh numeric(8, 4) not null default 0.95,
  mao_obra_hora numeric(14, 2) not null default 0,
  margem_pct numeric(6, 2) not null default 50,
  falha_pct numeric(6, 2) not null default 5,
  embalagem numeric(14, 2) not null default 0,
  atualizado_em timestamptz not null default now()
);

-- ---------------------------------------------------------------- acesso: só o dono
do $$
declare
  t text;
begin
  foreach t in array array[
    'i3d_tipos_material', 'i3d_fornecedores', 'i3d_materiais', 'i3d_equipamentos', 'i3d_compras', 'i3d_compra_itens',
    'i3d_projetos', 'i3d_projeto_materiais', 'i3d_projeto_arquivos', 'i3d_impressoes', 'i3d_impressao_materiais',
    'i3d_canais', 'i3d_vendas', 'i3d_venda_itens', 'i3d_tipos_despesa', 'i3d_despesas', 'i3d_config'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy "somente o dono" on public.%I for all to authenticated using ((select public.pes_eh_dono())) with check ((select public.pes_eh_dono()))',
      t
    );
  end loop;
end;
$$;

-- ---------------------------------------------------------------- arquivos (fotos, STL, 3MF)
insert into storage.buckets (id, name, public) values ('i3d', 'i3d', false) on conflict (id) do nothing;

create policy "i3d: só o dono lê" on storage.objects
  for select to authenticated using (bucket_id = 'i3d' and (select public.pes_eh_dono()));
create policy "i3d: só o dono envia" on storage.objects
  for insert to authenticated with check (bucket_id = 'i3d' and (select public.pes_eh_dono()));
create policy "i3d: só o dono altera" on storage.objects
  for update to authenticated using (bucket_id = 'i3d' and (select public.pes_eh_dono()));
create policy "i3d: só o dono apaga" on storage.objects
  for delete to authenticated using (bucket_id = 'i3d' and (select public.pes_eh_dono()));

-- ---------------------------------------------------------------- valores iniciais (editáveis no app)
insert into public.i3d_tipos_material (nome) values
  ('PLA'), ('PLA Silk'), ('PLA Matte'), ('PETG'), ('ABS'), ('ASA'), ('TPU')
on conflict do nothing;

insert into public.i3d_tipos_despesa (nome) values
  ('Anúncios'), ('Taxas de marketplace'), ('Embalagens'), ('Fretes'), ('Energia elétrica'),
  ('Manutenção e peças'), ('Softwares e assinaturas'), ('Impostos'), ('Outras')
on conflict do nothing;

insert into public.i3d_canais (nome, tipo) values ('Venda avulsa', 'avulsa') on conflict do nothing;

insert into public.i3d_config (unico) values (true) on conflict do nothing;
