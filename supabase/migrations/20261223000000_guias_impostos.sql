-- Guias de Imposto, Relatórios de Apuração e Notas Fiscais emitidas (Departamento Fiscal).
-- Os arquivos (PDF; XML nas notas) ficam no bucket privado `guias-impostos` (pasta = id do cliente / competência) e
-- cada um tem um registro em `fis_guias`, com a empresa (Base de Clientes), a competência (AAAA-MM), o tipo (guia,
-- relatório de apuração ou nota fiscal) e o que foi lido do documento (tributo ou modelo da nota, vencimento, valor,
-- CNPJ; nas notas, número, emissão e destinatário/tomador). O mesmo arquivo (hash SHA-256) não é salvo duas vezes
-- para a mesma empresa. Só quem tem acesso ao Fiscal (ou é administrador) vê e envia.

insert into storage.buckets (id, name, public, file_size_limit)
values ('guias-impostos', 'guias-impostos', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

create table if not exists public.fis_guias (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.adm_clientes (id) on delete cascade,
  competencia text not null check (competencia ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  tipo text not null default 'guia' check (tipo in ('guia', 'relatorio', 'nota')),
  tributo text not null default '',
  vencimento date,
  valor numeric(15, 2),
  numero text,
  emissao date,
  contraparte text,
  cnpj_lido text,
  caminho text not null unique,
  nome text not null,
  tamanho bigint not null default 0,
  hash text not null,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cliente_id, hash)
);
create index if not exists fis_guias_cliente_comp on public.fis_guias (cliente_id, competencia);
create index if not exists fis_guias_comp on public.fis_guias (competencia);

create or replace function public.fis_guias_atualizacao()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists fis_guias_atualizacao on public.fis_guias;
create trigger fis_guias_atualizacao before update on public.fis_guias
  for each row execute function public.fis_guias_atualizacao();

alter table public.fis_guias enable row level security;
drop policy if exists "fiscal acessa guias de imposto" on public.fis_guias;
create policy "fiscal acessa guias de imposto" on public.fis_guias for all to authenticated
  using ((select public.portal_tem_acesso_slug('fiscal')))
  with check ((select public.portal_tem_acesso_slug('fiscal')));

drop policy if exists "fiscal envia guias" on storage.objects;
create policy "fiscal envia guias" on storage.objects for insert to authenticated
  with check (bucket_id = 'guias-impostos' and (select public.portal_tem_acesso_slug('fiscal')));
drop policy if exists "fiscal le guias" on storage.objects;
create policy "fiscal le guias" on storage.objects for select to authenticated
  using (bucket_id = 'guias-impostos' and (select public.portal_tem_acesso_slug('fiscal')));
drop policy if exists "fiscal exclui guias" on storage.objects;
create policy "fiscal exclui guias" on storage.objects for delete to authenticated
  using (bucket_id = 'guias-impostos' and (select public.portal_tem_acesso_slug('fiscal')));

-- Atalho no Departamento Fiscal
insert into public.portal_modulos (departamento_id, nome, descricao, icone, link, status, ordem)
select d.id, 'Guias de Imposto, Apurações e Notas',
       'Guias de imposto, relatórios de apuração e notas fiscais emitidas (PDF e XML), em abas. Envie vários de uma vez: o portal lê o CNPJ, identifica a empresa e guarda por mês. Escolha o cliente e o mês para consultar e baixar.',
       'Receipt', '/fiscal/guias-impostos', 'disponivel',
       coalesce((select max(m.ordem) + 1 from public.portal_modulos m where m.departamento_id = d.id), 1)
from public.portal_departamentos d
where d.slug = 'fiscal'
  and not exists (select 1 from public.portal_modulos m where m.link = '/fiscal/guias-impostos');
