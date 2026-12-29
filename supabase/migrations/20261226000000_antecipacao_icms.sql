-- Calculadora de Antecipação de ICMS (Departamento Fiscal).
-- icms_antec_apuracoes: apuração mensal por empresa da Base de Clientes (um registro por empresa e competência);
--   `itens` guarda as linhas (NF, UFs, NCM, produto, valor unitário, quantidade, ST, MVA e alíquotas).
-- icms_antec_projecoes: projeções (cotações) gerais, sem empresa; cada uma é exportada sozinha.
-- icms_aliquotas_internas: memória da alíquota interna (e da MVA-ST) por UF de destino e NCM, usada para
--   preencher automaticamente as duas telas.
-- Base legal: CF, art. 155, §2º, VII e VIII; LC 87/1996, arts. 6º e 8º; LC 123/2006, art. 13, §1º, XIII, "a" e "g";
-- Convênio ICMS 142/2018 (MVA ajustada); Resoluções do Senado 22/1989 e 13/2012.

create table if not exists public.icms_antec_apuracoes (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.adm_clientes (id) on delete cascade,
  competencia text not null check (competencia ~ '^\d{4}-\d{2}$'),
  itens jsonb not null default '[]'::jsonb,
  observacoes text not null default '',
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cliente_id, competencia)
);

create table if not exists public.icms_antec_projecoes (
  id uuid primary key default gen_random_uuid(),
  titulo text not null default '',
  cliente text not null default '',
  itens jsonb not null default '[]'::jsonb,
  observacoes text not null default '',
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.icms_aliquotas_internas (
  uf text not null check (uf ~ '^[A-Z]{2}$'),
  ncm text not null check (ncm ~ '^\d{8}$'),
  aliquota numeric check (aliquota >= 0 and aliquota < 1),
  mva numeric check (mva >= 0),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (uf, ncm)
);

create or replace function public.icms_antec_set_atualizacao()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

drop trigger if exists icms_antec_apuracoes_atualizacao on public.icms_antec_apuracoes;
create trigger icms_antec_apuracoes_atualizacao
  before update on public.icms_antec_apuracoes
  for each row execute function public.icms_antec_set_atualizacao();

drop trigger if exists icms_antec_projecoes_atualizacao on public.icms_antec_projecoes;
create trigger icms_antec_projecoes_atualizacao
  before update on public.icms_antec_projecoes
  for each row execute function public.icms_antec_set_atualizacao();

drop trigger if exists icms_aliquotas_internas_atualizacao on public.icms_aliquotas_internas;
create trigger icms_aliquotas_internas_atualizacao
  before update on public.icms_aliquotas_internas
  for each row execute function public.icms_antec_set_atualizacao();

alter table public.icms_antec_apuracoes enable row level security;
alter table public.icms_antec_projecoes enable row level security;
alter table public.icms_aliquotas_internas enable row level security;

drop policy if exists "fiscal acessa apuração da antecipação" on public.icms_antec_apuracoes;
create policy "fiscal acessa apuração da antecipação" on public.icms_antec_apuracoes
  for all to authenticated
  using ((select public.portal_tem_acesso_slug('fiscal')))
  with check ((select public.portal_tem_acesso_slug('fiscal')));

drop policy if exists "fiscal acessa projeção da antecipação" on public.icms_antec_projecoes;
create policy "fiscal acessa projeção da antecipação" on public.icms_antec_projecoes
  for all to authenticated
  using ((select public.portal_tem_acesso_slug('fiscal')))
  with check ((select public.portal_tem_acesso_slug('fiscal')));

drop policy if exists "fiscal acessa alíquotas internas" on public.icms_aliquotas_internas;
create policy "fiscal acessa alíquotas internas" on public.icms_aliquotas_internas
  for all to authenticated
  using ((select public.portal_tem_acesso_slug('fiscal')))
  with check ((select public.portal_tem_acesso_slug('fiscal')));

-- Atalho no Departamento Fiscal
insert into public.portal_modulos (departamento_id, nome, descricao, icone, link, status, ordem)
select d.id, 'Calculadora de Antecipação de ICMS',
       'Apuração mensal por empresa (NF a NF, com ou sem ST e MVA ajustada) e projeção para cotações: % de antecipação, valor unitário e total. Lembra a alíquota interna por UF e NCM. Excel e PDF para o cliente.',
       'Calculator', '/fiscal/antecipacao-icms', 'disponivel',
       coalesce((select max(m.ordem) + 1 from public.portal_modulos m where m.departamento_id = d.id), 1)
from public.portal_departamentos d
where d.slug = 'fiscal'
  and not exists (select 1 from public.portal_modulos m where m.link = '/fiscal/antecipacao-icms');
