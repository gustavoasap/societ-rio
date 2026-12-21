-- Acompanhamento do limite do MEI (Departamento Fiscal).
-- mei_acompanhamentos: uma linha por empresa da Base de Clientes marcada para acompanhamento.
--   `inicio` sobrepõe a data de abertura da base (início efetivo das atividades); `dados` guarda as notas importadas
--   (pela chave de acesso), a receita sem nota por competência e observações.
-- mei_config: configuração geral ('geral': limites por ano editados; chaves de notas canceladas).
-- Base legal: LC 123/2006, art. 18-A, §§1º, 2º, 7º e 10 (limites da LC 155/2016 e da LC 238/2026); Res. CGSN 140/2018.

create table if not exists public.mei_acompanhamentos (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null unique references public.adm_clientes (id) on delete cascade,
  ativo boolean not null default true,
  inicio date,
  dados jsonb not null default '{}'::jsonb,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mei_config (
  id text primary key,
  dados jsonb not null default '{}'::jsonb,
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

create or replace function public.mei_set_atualizacao()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

drop trigger if exists mei_acompanhamentos_atualizacao on public.mei_acompanhamentos;
create trigger mei_acompanhamentos_atualizacao
  before update on public.mei_acompanhamentos
  for each row execute function public.mei_set_atualizacao();

drop trigger if exists mei_config_atualizacao on public.mei_config;
create trigger mei_config_atualizacao
  before update on public.mei_config
  for each row execute function public.mei_set_atualizacao();

alter table public.mei_acompanhamentos enable row level security;
alter table public.mei_config enable row level security;

drop policy if exists "fiscal acessa limite do mei" on public.mei_acompanhamentos;
create policy "fiscal acessa limite do mei" on public.mei_acompanhamentos
  for all to authenticated
  using ((select public.portal_tem_acesso_slug('fiscal')))
  with check ((select public.portal_tem_acesso_slug('fiscal')));

drop policy if exists "fiscal acessa configuração do mei" on public.mei_config;
create policy "fiscal acessa configuração do mei" on public.mei_config
  for all to authenticated
  using ((select public.portal_tem_acesso_slug('fiscal')))
  with check ((select public.portal_tem_acesso_slug('fiscal')));

insert into public.mei_config (id, dados) values ('geral', '{"limites": {}, "canceladas": {}}'::jsonb)
on conflict (id) do nothing;

-- Atalho no Departamento Fiscal
insert into public.portal_modulos (departamento_id, nome, descricao, icone, link, status, ordem)
select d.id, 'Limite do MEI',
       'Acompanhamento do faturamento das empresas MEI no ano: importa os XMLs de NF-e, NFC-e e NFS-e, mostra a receita mês a mês, quanto falta para o limite (R$ 81 mil até 2026, R$ 110 mil em 2027, R$ 140 mil a partir de 2028, proporcional no início de atividade) e orienta o desenquadramento. Excel e PDF.',
       'ChartColumn', '/fiscal/limite-mei', 'disponivel',
       coalesce((select max(m.ordem) + 1 from public.portal_modulos m where m.departamento_id = d.id), 1)
from public.portal_departamentos d
where d.slug = 'fiscal'
  and not exists (select 1 from public.portal_modulos m where m.link = '/fiscal/limite-mei');
