-- eSocial sem movimento: todas as empresas da Base de Clientes entram como "sem movimento" (o portal cria a
-- linha de configuração), e o Departamento Pessoal marca as que têm movimento, que saem do envio.
-- O CNAE deixa de ser obrigatório no cadastro: no S-1005, se faltar, o servidor busca o CNAE principal na Receita.

alter table public.esoc_empresas add column if not exists com_movimento boolean not null default false;
alter table public.esoc_empresas alter column cnae_prep drop not null;
alter table public.esoc_empresas drop constraint if exists esoc_empresas_cnae_prep_check;
alter table public.esoc_empresas add constraint esoc_empresas_cnae_prep_check check (cnae_prep is null or cnae_prep ~ '^\d{7}$');
