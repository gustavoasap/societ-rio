-- Verificação antes do envio (eSocial: Consulta aos Identificadores dos Eventos; DCTFWeb: Integra Contador).
-- esoc_consultas controla o limite de 10 consultas por dia por empregador ao eSocial (regra do eSocial) e guarda
-- o retorno de cada uma; esoc_empresas guarda o resumo da última verificação.

create table if not exists public.esoc_consultas (
  id bigserial primary key,
  cliente_id uuid not null references public.esoc_empresas (cliente_id) on delete cascade,
  ambiente smallint not null check (ambiente in (1, 2)),
  -- Dia em Brasília (o limite do eSocial é por dia)
  dia date not null,
  servico text not null,
  cd_resposta integer,
  desc_resposta text,
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid() references auth.users (id) on delete set null
);

create index if not exists esoc_consultas_dia_idx on public.esoc_consultas (cliente_id, ambiente, dia);

alter table public.esoc_consultas enable row level security;
drop policy if exists "pessoal acessa esocial consultas" on public.esoc_consultas;
create policy "pessoal acessa esocial consultas" on public.esoc_consultas for all to authenticated
  using ((select public.portal_tem_acesso_slug('pessoal')))
  with check ((select public.portal_tem_acesso_slug('pessoal')));

alter table public.esoc_empresas add column if not exists verificado_em timestamptz;
alter table public.esoc_empresas add column if not exists verificacao jsonb;
