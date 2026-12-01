-- Relatório Gerencial (Departamento Contábil): a partir dos balancetes, DREs e razões importados, monta para qualquer
-- período (mês, bimestre, trimestre, semestre, ano ou datas livres) um relatório em linguagem simples para o cliente:
-- resultado, balanço, caixa, indicadores, comparativos, alertas e recomendações, exportável em PDF.
-- Um registro por empresa; `dados` guarda as bases importadas (resumidas), a classificação das contas e as observações.

create table if not exists public.ger_relatorios (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null unique references public.adm_clientes (id) on delete cascade,
  dados jsonb not null default '{}'::jsonb,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.ger_set_atualizacao()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

drop trigger if exists ger_relatorios_atualizacao on public.ger_relatorios;
create trigger ger_relatorios_atualizacao
  before update on public.ger_relatorios
  for each row execute function public.ger_set_atualizacao();

alter table public.ger_relatorios enable row level security;

drop policy if exists "contábil acessa relatórios gerenciais" on public.ger_relatorios;
create policy "contábil acessa relatórios gerenciais" on public.ger_relatorios
  for all to authenticated
  using ((select public.portal_tem_acesso_slug('contabil')))
  with check ((select public.portal_tem_acesso_slug('contabil')));

-- Atalho no Departamento Contábil
insert into public.portal_modulos (departamento_id, nome, descricao, icone, link, status, ordem)
select d.id, 'Relatório Gerencial',
       'Relatório para o cliente, em linguagem simples, a partir do balancete, da DRE e do razão: resultado, caixa, dívidas, indicadores, comparativos e alertas, em PDF.',
       'ChartColumn', '/contabil/relatorio-gerencial', 'disponivel',
       coalesce((select max(m.ordem) + 1 from public.portal_modulos m where m.departamento_id = d.id), 1)
from public.portal_departamentos d
where d.slug = 'contabil'
  and not exists (select 1 from public.portal_modulos m where m.link = '/contabil/relatorio-gerencial');
