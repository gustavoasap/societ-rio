-- Fluxo de Caixa - Receitas e Despesas (Administrativo, só sócios).
-- Controla tudo que entra e sai das contas da ASAP, com projeção, orçamento, indicadores e simulações.
--
-- Entram automaticamente (sem lançar de novo aqui):
--   - honorários recebidos (adm_hon_mensal.recebido_em) na conta de honorários da configuração;
--   - cauções recebidos, taxas da junta e certificados pagos (soc_caucoes) na conta de cauções;
--   - DAS do Simples Nacional previsto sobre o faturamento (fc_nfse) e, no futuro, sobre a receita projetada.
-- Aqui ficam as contas, as despesas/receitas recorrentes, os lançamentos realizados, o faturamento
-- importado do Conta Azul (NFS-e emitidas), os saldos conferidos com o banco e as simulações.

create table if not exists public.fc_contas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  banco text,
  finalidade text not null default 'administrativa' check (finalidade in ('administrativa', 'operacional')),
  descricao text,
  saldo_inicial numeric(14,2) not null default 0,
  -- Saldo do extrato no fim deste dia. Movimentos até esta data já estão no saldo inicial.
  data_saldo_inicial date,
  cor text,
  ordem smallint not null default 0,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.fc_categorias (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  tipo text not null check (tipo in ('receita', 'despesa')),
  grupo text not null,
  -- Despesa fixa (entra no ponto de equilíbrio e nos meses de fôlego)
  fixa boolean not null default false,
  -- Não operacional (aporte, empréstimo, retirada de sócio, investimento): fora da margem operacional
  operacional boolean not null default true,
  orcamento_mensal numeric(14,2) check (orcamento_mensal >= 0),
  -- Categorias usadas pelos lançamentos automáticos (honorarios, das, caucao_*, iss_fixo)
  chave text unique,
  ordem smallint not null default 0,
  ativo boolean not null default true,
  unique (tipo, nome)
);

create table if not exists public.fc_recorrencias (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('receita', 'despesa')),
  descricao text not null,
  categoria_id uuid references public.fc_categorias (id) on delete set null,
  conta_id uuid references public.fc_contas (id) on delete set null,
  fornecedor text,
  valor numeric(14,2) not null check (valor > 0),
  periodicidade text not null check (periodicidade in ('unica', 'mensal', 'bimestral', 'trimestral', 'semestral', 'anual', 'parcelada')),
  -- Só para 'parcelada'
  parcelas smallint check (parcelas is null or parcelas between 1 and 360),
  primeiro_vencimento date not null,
  -- Última data em que ainda vence (null = sem fim)
  fim date,
  -- Reajuste anual (%), aplicado a cada 12 meses contados do primeiro vencimento
  reajuste_pct numeric(6,2) not null default 0,
  ativo boolean not null default true,
  observacao text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.fc_lancamentos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('entrada', 'saida', 'transferencia')),
  conta_id uuid not null references public.fc_contas (id) on delete cascade,
  conta_destino_id uuid references public.fc_contas (id) on delete cascade,
  data date not null,
  valor numeric(14,2) not null check (valor > 0),
  descricao text not null,
  categoria_id uuid references public.fc_categorias (id) on delete set null,
  -- Baixa de uma recorrência: qual vencimento previsto foi pago/recebido
  recorrencia_id uuid references public.fc_recorrencias (id) on delete set null,
  ocorrencia date,
  -- Competência (ex.: DAS de 11/2026 pago em 12/2026)
  competencia date check (competencia is null or extract(day from competencia) = 1),
  origem text not null default 'manual' check (origem in ('manual', 'recorrencia', 'ajuste_saldo')),
  observacao text,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check ((tipo = 'transferencia') = (conta_destino_id is not null)),
  check (conta_destino_id is null or conta_destino_id <> conta_id)
);
create index if not exists fc_lancamentos_data_idx on public.fc_lancamentos (data);
create unique index if not exists fc_lancamentos_ocorrencia_idx on public.fc_lancamentos (recorrencia_id, ocorrencia)
  where recorrencia_id is not null and ocorrencia is not null;

-- Saldo real do extrato numa data, para conferir com o saldo calculado
create table if not exists public.fc_saldos_conferidos (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.fc_contas (id) on delete cascade,
  data date not null,
  saldo numeric(14,2) not null,
  observacao text,
  created_at timestamptz not null default now(),
  unique (conta_id, data)
);

-- Faturamento: relatório de NFS-e emitidas do Conta Azul
create table if not exists public.fc_nfse (
  id uuid primary key default gen_random_uuid(),
  -- série|RPS: reimportar atualiza em vez de duplicar
  chave text not null unique,
  serie text,
  rps text,
  numero text,
  data_emissao date not null,
  cnpj text,
  cliente_nome text not null,
  cliente_id uuid references public.adm_clientes (id) on delete set null,
  descricao text,
  status text not null,
  valor_base numeric(14,2) not null default 0,
  valor_total numeric(14,2) not null default 0,
  iss_retido boolean not null default false,
  valor_iss numeric(14,2) not null default 0,
  -- INSS + PIS + COFINS + CSLL + IRRF retidos pelo tomador
  valor_retencoes numeric(14,2) not null default 0,
  arquivo text,
  importado_em timestamptz not null default now()
);
create index if not exists fc_nfse_data_idx on public.fc_nfse (data_emissao);

create table if not exists public.fc_simulacoes (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  -- [{ tipo: 'contratacao_clt'|'contratacao_pj'|'despesa'|'receita'|'aporte'|'retirada'|'pagamento', descricao, valor, inicio, meses?, beneficios? }]
  itens jsonb not null default '[]'::jsonb,
  ativa boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.fc_config (
  id smallint primary key default 1 check (id = 1),
  -- Simples Nacional: início de atividade (regra da RBT12 nos primeiros meses) e anexo
  inicio_atividade date not null default '2026-06-01',
  anexo text not null default 'III' check (anexo in ('I', 'II', 'III', 'IV', 'V')),
  -- ISS em valor fixo mensal pela lei municipal (LC 123, art. 18, §22-A): sai do DAS e é pago à parte
  iss_fixo boolean not null default false,
  iss_fixo_valor numeric(14,2) not null default 0,
  dia_das smallint not null default 20 check (dia_das between 1 and 31),
  reserva_meses numeric(4,1) not null default 3,
  conta_honorarios_id uuid references public.fc_contas (id) on delete set null,
  conta_caucao_id uuid references public.fc_contas (id) on delete set null,
  -- Fatores sobre o honorário cadastrado (null = calculado pelos meses fechados)
  fator_recebimento numeric(6,4),
  fator_faturamento numeric(6,4),
  -- Cenários (%): pessimista reduz a receita e aumenta a despesa; otimista cresce a receita ao mês
  cen_pess_receita numeric(6,2) not null default 10,
  cen_pess_despesa numeric(6,2) not null default 5,
  cen_otim_crescimento numeric(6,2) not null default 2,
  horizonte_meses smallint not null default 12 check (horizonte_meses between 3 and 36),
  updated_at timestamptz not null default now()
);

alter table public.fc_contas enable row level security;
alter table public.fc_categorias enable row level security;
alter table public.fc_recorrencias enable row level security;
alter table public.fc_lancamentos enable row level security;
alter table public.fc_saldos_conferidos enable row level security;
alter table public.fc_nfse enable row level security;
alter table public.fc_simulacoes enable row level security;
alter table public.fc_config enable row level security;

-- Só os sócios (administradores do portal)
do $$
declare t text;
begin
  foreach t in array array['fc_contas', 'fc_categorias', 'fc_recorrencias', 'fc_lancamentos', 'fc_saldos_conferidos', 'fc_nfse', 'fc_simulacoes', 'fc_config'] loop
    execute format('drop policy if exists "socios acessam" on public.%I', t);
    execute format('create policy "socios acessam" on public.%I for all to authenticated using ((select public.portal_is_admin())) with check ((select public.portal_is_admin()))', t);
  end loop;
end $$;

-- Contas atuais
insert into public.fc_contas (nome, banco, finalidade, descricao, cor, ordem)
select * from (values
  ('Inter', 'Banco Inter', 'administrativa', 'Conta administrativa', '#f97316', 1),
  ('Conta Azul', 'Conta Azul', 'administrativa', 'Conta administrativa - cobrança dos honorários', '#2563eb', 2),
  ('C6 Bank', 'C6 Bank', 'operacional', 'Operacional - cauções (dinheiro dos clientes até pagar taxa da junta e certificado)', '#334155', 3),
  ('Cora', 'Cora', 'operacional', 'Operacional - comissões (receita da ASAP)', '#e11d48', 4)
) v(nome, banco, finalidade, descricao, cor, ordem)
where not exists (select 1 from public.fc_contas);

insert into public.fc_config (id, conta_honorarios_id, conta_caucao_id)
values (1, (select id from public.fc_contas where nome = 'Conta Azul' limit 1), (select id from public.fc_contas where nome = 'C6 Bank' limit 1))
on conflict (id) do nothing;

insert into public.fc_categorias (tipo, grupo, nome, fixa, operacional, chave, ordem) values
  ('receita', 'Receita operacional', 'Honorários contábeis', false, true, 'honorarios', 1),
  ('receita', 'Receita operacional', 'Comissões', false, true, null, 2),
  ('receita', 'Receita operacional', 'Serviços avulsos (abertura, alteração, legalização)', false, true, null, 3),
  ('receita', 'Receita operacional', 'Cauções recebidos', false, true, 'caucao_entrada', 4),
  ('receita', 'Receita operacional', 'Outras receitas', false, true, null, 5),
  ('receita', 'Receita financeira', 'Rendimentos de aplicações', false, true, null, 6),
  ('receita', 'Não operacional', 'Aporte dos sócios', false, false, null, 7),
  ('receita', 'Não operacional', 'Empréstimos recebidos', false, false, null, 8),
  ('despesa', 'Pessoal', 'Salários', true, true, null, 10),
  ('despesa', 'Pessoal', 'Pró-labore', true, true, null, 11),
  ('despesa', 'Pessoal', 'Encargos (FGTS, INSS retido)', true, true, null, 12),
  ('despesa', 'Pessoal', 'Benefícios (VT, VR, plano de saúde)', true, true, null, 13),
  ('despesa', 'Pessoal', '13º salário e férias', true, true, null, 14),
  ('despesa', 'Pessoal', 'Estagiários e prestadores PJ', true, true, null, 15),
  ('despesa', 'Ocupação', 'Aluguel e condomínio', true, true, null, 20),
  ('despesa', 'Ocupação', 'Energia, água, internet e telefone', true, true, null, 21),
  ('despesa', 'Tecnologia', 'Sistemas contábeis e softwares', true, true, null, 30),
  ('despesa', 'Tecnologia', 'Equipamentos e manutenção', false, true, null, 31),
  ('despesa', 'Tributos', 'DAS - Simples Nacional', false, true, 'das', 40),
  ('despesa', 'Tributos', 'ISS fixo', true, true, 'iss_fixo', 41),
  ('despesa', 'Tributos', 'Taxas, licenças e CRC', true, true, null, 42),
  ('despesa', 'Comercial', 'Marketing', false, true, null, 50),
  ('despesa', 'Comercial', 'Comissões de parceiros', false, true, null, 51),
  ('despesa', 'Administrativas', 'Material de escritório', false, true, null, 60),
  ('despesa', 'Administrativas', 'Tarifas bancárias e boletos', true, true, null, 61),
  ('despesa', 'Administrativas', 'Serviços de terceiros', false, true, null, 62),
  ('despesa', 'Administrativas', 'Cursos e treinamentos', false, true, null, 63),
  ('despesa', 'Administrativas', 'Seguros', true, true, null, 64),
  ('despesa', 'Operacional cauções', 'Taxas da junta comercial', false, true, 'caucao_taxa', 70),
  ('despesa', 'Operacional cauções', 'Certificados digitais', false, true, 'caucao_certificado', 71),
  ('despesa', 'Financeiras', 'Juros e multas', false, true, null, 80),
  ('despesa', 'Financeiras', 'Parcelas de empréstimos', true, false, null, 81),
  ('despesa', 'Sócios', 'Distribuição de lucros', false, false, null, 90),
  ('despesa', 'Investimentos', 'Investimentos e imobilizado', false, false, null, 95),
  ('despesa', 'Outras', 'Outras despesas', false, true, null, 99)
on conflict (tipo, nome) do nothing;

insert into public.portal_modulos (departamento_id, nome, descricao, icone, link, status, ordem, somente_socios)
select d.id, 'Fluxo de Caixa - Receitas e Despesas',
       'Tudo que entra e sai das contas (Inter, Conta Azul, C6 e Cora): caixa livre, projeção, orçamento, indicadores, pontos de atenção e simulador de contratações. Só sócios.',
       'PiggyBank', '/administrativo/fluxo-caixa', 'disponivel',
       coalesce((select max(m.ordem) + 1 from public.portal_modulos m where m.departamento_id = d.id), 1), true
from public.portal_departamentos d
where d.slug = 'administrativo'
  and not exists (select 1 from public.portal_modulos m where m.link = '/administrativo/fluxo-caixa');
