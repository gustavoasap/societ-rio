-- eSocial sem movimento: empresas que já têm S-1000 e S-1005 no eSocial (enviados por outro sistema) vão direto
-- para o S-1299; e eventos recusados porque a informação já existe no eSocial passam a contar como cumpridos.

alter table public.esoc_empresas add column if not exists tabelas_enviadas boolean not null default false;

-- origem 'existente': o eSocial informou que o evento já existia lá (não foi enviado por nós; não conta como atraso)
alter table public.esoc_eventos drop constraint if exists esoc_eventos_origem_check;
alter table public.esoc_eventos add constraint esoc_eventos_origem_check check (origem in ('api', 'manual', 'existente'));
