-- Projeção de alíquota do Simples Nacional (Departamento Fiscal).
-- Um registro por empresa: `dados` guarda o início de atividade, as atividades (anexos) e,
-- por competência, a receita de cada atividade e a folha do mês (para o Fator R).
-- Base legal: LC 123/2006, art. 18 e Anexos I a V; Res. CGSN 140/2018, arts. 21, 22, 25 e 26.

create table if not exists public.sn_projecoes (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null unique references public.adm_clientes (id) on delete cascade,
  dados jsonb not null default '{}'::jsonb,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.sn_set_atualizacao()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

drop trigger if exists sn_projecoes_atualizacao on public.sn_projecoes;
create trigger sn_projecoes_atualizacao
  before update on public.sn_projecoes
  for each row execute function public.sn_set_atualizacao();

alter table public.sn_projecoes enable row level security;

drop policy if exists "fiscal acessa projeção do simples" on public.sn_projecoes;
create policy "fiscal acessa projeção do simples" on public.sn_projecoes
  for all to authenticated
  using ((select public.portal_tem_acesso_slug('fiscal')))
  with check ((select public.portal_tem_acesso_slug('fiscal')));

-- Atalho no Departamento Fiscal
insert into public.portal_modulos (departamento_id, nome, descricao, icone, link, status, ordem)
select d.id, 'Projeção Simples Nacional',
       'Alíquota efetiva e imposto mês a mês pela RBT12 (com a regra dos 12 primeiros meses), Anexos I a V, várias atividades com receitas segregadas e Fator R. Salvo por empresa, com Excel e PDF.',
       'Calculator', '/fiscal/projecao-simples', 'disponivel',
       coalesce((select max(m.ordem) + 1 from public.portal_modulos m where m.departamento_id = d.id), 1)
from public.portal_departamentos d
where d.slug = 'fiscal'
  and not exists (select 1 from public.portal_modulos m where m.link = '/fiscal/projecao-simples');
