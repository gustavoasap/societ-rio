-- Calculadora de CMV (Departamento Contábil): apuração mensal por NCM pelo custo médio ponderado,
-- a partir dos Registros de Entradas e Saídas detalhados. Empresas com filiais são apuradas na matriz.
-- Cada apuração guarda o movimento importado (agregado por CFOP × NCM × parceiro × nota), o estoque inicial,
-- os filtros (CFOP, fornecedor/cliente, notas) e o resultado por NCM, para ser refeita e conferida depois.

create table if not exists public.cmv_apuracoes (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.adm_clientes (id) on delete cascade,
  competencia date not null check (extract(day from competencia) = 1),
  status text not null default 'aberta' check (status in ('aberta', 'fechada')),
  arquivos jsonb not null default '[]'::jsonb,
  movimento jsonb not null default '[]'::jsonb,
  estoque_inicial jsonb not null default '[]'::jsonb,
  origem_estoque_inicial text not null default 'nenhum' check (origem_estoque_inicial in ('anterior', 'manual', 'nenhum')),
  config jsonb not null default '{}'::jsonb,
  resultado jsonb not null default '[]'::jsonb,
  ei_valor numeric(15, 2) not null default 0,
  compras_valor numeric(15, 2) not null default 0,
  ef_valor numeric(15, 2) not null default 0,
  cmv_valor numeric(15, 2) not null default 0,
  receita_valor numeric(15, 2) not null default 0,
  observacao text,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cliente_id, competencia)
);

create index if not exists cmv_apuracoes_cliente_idx on public.cmv_apuracoes (cliente_id, competencia);

create or replace function public.cmv_set_atualizacao()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

drop trigger if exists cmv_apuracoes_atualizacao on public.cmv_apuracoes;
create trigger cmv_apuracoes_atualizacao
  before update on public.cmv_apuracoes
  for each row execute function public.cmv_set_atualizacao();

alter table public.cmv_apuracoes enable row level security;

drop policy if exists "contábil acessa apurações de cmv" on public.cmv_apuracoes;
create policy "contábil acessa apurações de cmv" on public.cmv_apuracoes
  for all to authenticated
  using ((select public.portal_tem_acesso_slug('contabil')))
  with check ((select public.portal_tem_acesso_slug('contabil')));

-- Atalho no Departamento Contábil (as empresas vêm da Base de Clientes pela função fech_empresas('contabil'))
insert into public.portal_modulos (departamento_id, nome, descricao, icone, link, status, ordem)
select d.id, 'Calculadora de CMV',
       'CMV mensal por NCM pelo custo médio ponderado, a partir dos registros de entradas e saídas. Filtros por CFOP, fornecedor/cliente e nota.',
       'Calculator', '/contabil/cmv', 'disponivel',
       coalesce((select max(m.ordem) + 1 from public.portal_modulos m where m.departamento_id = d.id), 1)
from public.portal_departamentos d
where d.slug = 'contabil'
  and not exists (select 1 from public.portal_modulos m where m.link = '/contabil/cmv');
