-- Alteração de MEI (departamento Societário)
-- Cada pedido de alteração escolhe uma empresa da Base de Clientes (adm_clientes),
-- guarda o que vai mudar (nome, nome fantasia, CNAEs/ocupações, objeto, endereço,
-- forma de atuação, contato) e o andamento das etapas no Portal do Empreendedor.

create table if not exists public.soc_alteracoes_mei (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.adm_clientes (id) on delete cascade,
  status text not null default 'pendente'
    check (status in ('pendente', 'andamento', 'concluido', 'desistiu')),
  data_inicio date not null default current_date,
  data_conclusao date,
  -- O que será alterado: razao_social, nome_fantasia, cnaes, objeto, endereco, forma_atuacao, contato, outros
  itens text[] not null default '{}',
  -- Dados atuais (Cartão CNPJ no momento do pedido), para comparar antes x depois
  atual jsonb,
  -- Dados novos
  nova_razao_social text,
  novo_nome_fantasia text,
  cnae_principal text,
  cnaes_secundarios text[] not null default '{}',
  objeto_social text,
  cep text,
  logradouro text,
  numero text,
  complemento text,
  bairro text,
  municipio text,
  uf text check (uf is null or uf ~ '^[A-Z]{2}$'),
  formas_atuacao text[] not null default '{}',
  email text,
  telefone text,
  outros_descricao text,
  -- Etapas
  status_documentos text not null default 'pendente',
  status_viabilidade text not null default 'pendente',
  status_portal text not null default 'pendente',
  status_ccmei text not null default 'pendente',
  status_inscricoes text not null default 'pendente',
  status_cliente text not null default 'pendente',
  observacoes text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists soc_alteracoes_mei_cliente_idx on public.soc_alteracoes_mei (cliente_id);

drop trigger if exists soc_alteracoes_mei_updated_at on public.soc_alteracoes_mei;
create trigger soc_alteracoes_mei_updated_at
  before update on public.soc_alteracoes_mei
  for each row execute function public.soc_set_updated_at();

alter table public.soc_alteracoes_mei enable row level security;

drop policy if exists "societário acessa alterações de MEI" on public.soc_alteracoes_mei;
create policy "societário acessa alterações de MEI" on public.soc_alteracoes_mei
  for all to authenticated
  using ((select public.portal_tem_acesso_slug('societario')))
  with check ((select public.portal_tem_acesso_slug('societario')));

-- O Societário já lê a Base de Clientes (policy criada em 20261009000000_controle_legalizacao.sql)

-- Atalho no portal
insert into public.portal_modulos (departamento_id, nome, descricao, icone, link, status, ordem)
select d.id, 'Alteração de MEI', 'Alterações cadastrais de MEI no Portal do Empreendedor: nome, nome fantasia, CNAEs, objeto, endereço e forma de atuação.', 'FilePen', '/societario/alteracao-mei', 'disponivel', 2
from public.portal_departamentos d
where d.slug = 'societario'
  and not exists (select 1 from public.portal_modulos m where m.link = '/societario/alteracao-mei');

-- Documentos do processo (bucket privado, um diretório por alteração: <id da alteração>/arquivo)
-- PDF, imagens, Word, Excel e .zip, até 20 MB por arquivo
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('alteracao-mei', 'alteracao-mei', false, 20971520, array[
  'application/pdf', 'image/png', 'image/jpeg', 'image/webp',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/zip', 'application/x-zip-compressed', 'text/plain', 'text/xml', 'application/xml'
])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "societário lê documentos de alteração de MEI" on storage.objects;
create policy "societário lê documentos de alteração de MEI" on storage.objects
  for select to authenticated
  using (bucket_id = 'alteracao-mei' and (select public.portal_tem_acesso_slug('societario')));

drop policy if exists "societário envia documentos de alteração de MEI" on storage.objects;
create policy "societário envia documentos de alteração de MEI" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'alteracao-mei' and (select public.portal_tem_acesso_slug('societario')));

drop policy if exists "societário exclui documentos de alteração de MEI" on storage.objects;
create policy "societário exclui documentos de alteração de MEI" on storage.objects
  for delete to authenticated
  using (bucket_id = 'alteracao-mei' and (select public.portal_tem_acesso_slug('societario')));

-- Quantidade de documentos de cada alteração (para mostrar na lista sem abrir uma por uma)
create or replace function public.soc_alteracoes_mei_qtd_docs()
returns table (alteracao_id uuid, qtd bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select (split_part(o.name, '/', 1))::uuid, count(*)
  from storage.objects o
  where o.bucket_id = 'alteracao-mei'
    and split_part(o.name, '/', 1) ~ '^[0-9a-f-]{36}$'
  group by 1
$$;

grant execute on function public.soc_alteracoes_mei_qtd_docs() to authenticated;
