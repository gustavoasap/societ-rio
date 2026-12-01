-- eSocial sem movimento (Departamento Pessoal): envio por API dos eventos S-1000 e S-1005 a partir do mês de
-- abertura e do S-1299 mensal (sem movimento, com transmissão da DCTFWeb), assinados com o certificado da ASAP
-- (procuradora). O envio é feito pelas funções em /api (Vercel); aqui ficam o cadastro e o histórico de eventos.

create table if not exists public.esoc_empresas (
  -- CNPJ, razão social, abertura e regime vêm sempre da Base de Clientes (adm_clientes)
  cliente_id uuid primary key references public.adm_clientes (id) on delete cascade,
  -- Mês de início no eSocial; vazio = mês da data de abertura da Base de Clientes
  competencia_inicio date check (competencia_inicio is null or extract(day from competencia_inicio) = 1),
  -- Classificação tributária; vazia = sugerida pelo regime da Base (Simples 01, MEI 04, demais 99)
  class_trib text check (class_trib is null or class_trib ~ '^\d{2}$'),
  cnae_prep text not null check (cnae_prep ~ '^\d{7}$'),
  aliq_rat smallint check (aliq_rat in (1, 2, 3)),
  fap numeric(5, 4) check (fap between 0.5 and 2),
  ind_porte boolean not null default false,
  transmitir_dctfweb boolean not null default true,
  -- Desligado: não entra no envio automático nem no "processar todas"
  ativo boolean not null default true,
  observacao text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid default auth.uid() references auth.users (id) on delete set null
);

create table if not exists public.esoc_eventos (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.esoc_empresas (cliente_id) on delete cascade,
  tipo text not null check (tipo in ('S-1000', 'S-1005', 'S-1299')),
  -- S-1299: competência; S-1000/S-1005: início da validade
  competencia date,
  -- 1 = produção; 2 = produção restrita (testes)
  ambiente smallint not null check (ambiente in (1, 2)),
  id_evento text,
  xml text,
  -- enviado = lote recebido, aguardando processamento; processado = aceito (com recibo); erro = recusado
  status text not null check (status in ('enviado', 'processado', 'erro')),
  -- manual: enviado por fora (outro sistema) e só registrado aqui para seguir para o próximo passo
  origem text not null default 'api' check (origem in ('api', 'manual')),
  protocolo text,
  recibo text,
  cd_resposta integer,
  desc_resposta text,
  ocorrencias jsonb not null default '[]'::jsonb,
  -- Erro lido e liberado para reenviar
  resolvido boolean not null default false,
  -- Recusado por falta (ou insuficiência) de procuração eletrônica da empresa para a ASAP no e-CAC
  falta_procuracao boolean not null default false,
  -- S-1299 transmitido depois do prazo (dia 15 do mês seguinte): controle da MAED da DCTFWeb
  maed_valor numeric(12, 2),
  maed_paga boolean not null default false,
  maed_paga_em date,
  maed_observacao text,
  enviado_em timestamptz not null default now(),
  processado_em timestamptz,
  enviado_por uuid default auth.uid() references auth.users (id) on delete set null
);

create index if not exists esoc_eventos_cliente_idx on public.esoc_eventos (cliente_id, ambiente, tipo, competencia);
create index if not exists esoc_eventos_protocolo_idx on public.esoc_eventos (protocolo) where status = 'enviado';
-- Nunca dois eventos aceitos para o mesmo passo
create unique index if not exists esoc_eventos_unico_processado on public.esoc_eventos (cliente_id, ambiente, tipo, coalesce(competencia, '1900-01-01'::date))
  where status = 'processado';

-- Registro das rodadas automáticas (cron)
create table if not exists public.esoc_execucoes (
  id bigserial primary key,
  origem text not null default 'cron',
  resultados jsonb not null default '[]'::jsonb,
  criado_em timestamptz not null default now()
);

create or replace function public.esoc_set_atualizacao()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.atualizado_em := now();
  new.atualizado_por := auth.uid();
  return new;
end;
$$;

drop trigger if exists esoc_empresas_atualizacao on public.esoc_empresas;
create trigger esoc_empresas_atualizacao before update on public.esoc_empresas
  for each row execute function public.esoc_set_atualizacao();

alter table public.esoc_empresas enable row level security;
alter table public.esoc_eventos enable row level security;
alter table public.esoc_execucoes enable row level security;

drop policy if exists "pessoal acessa esocial empresas" on public.esoc_empresas;
create policy "pessoal acessa esocial empresas" on public.esoc_empresas for all to authenticated
  using ((select public.portal_tem_acesso_slug('pessoal')))
  with check ((select public.portal_tem_acesso_slug('pessoal')));

-- Eventos: o histórico não é apagado pelo navegador (só o servidor envia e registra o retorno); pelo portal dá
-- para registrar um envio manual, liberar o reenvio de um erro e controlar o pagamento da MAED
drop policy if exists "pessoal lê esocial eventos" on public.esoc_eventos;
create policy "pessoal lê esocial eventos" on public.esoc_eventos for select to authenticated
  using ((select public.portal_tem_acesso_slug('pessoal')));
drop policy if exists "pessoal registra esocial eventos" on public.esoc_eventos;
create policy "pessoal registra esocial eventos" on public.esoc_eventos for insert to authenticated
  with check ((select public.portal_tem_acesso_slug('pessoal')));
drop policy if exists "pessoal atualiza esocial eventos" on public.esoc_eventos;
create policy "pessoal atualiza esocial eventos" on public.esoc_eventos for update to authenticated
  using ((select public.portal_tem_acesso_slug('pessoal')))
  with check ((select public.portal_tem_acesso_slug('pessoal')));

drop policy if exists "pessoal lê esocial execucoes" on public.esoc_execucoes;
create policy "pessoal lê esocial execucoes" on public.esoc_execucoes for select to authenticated
  using ((select public.portal_tem_acesso_slug('pessoal')));

-- O Departamento Pessoal escolhe as empresas na Base de Clientes e o envio lê os dados de lá (só leitura)
drop policy if exists "pessoal lê clientes" on public.adm_clientes;
create policy "pessoal lê clientes" on public.adm_clientes for select to authenticated
  using ((select public.portal_tem_acesso_slug('pessoal')));

-- Ferramenta no Departamento Pessoal (oculta: só administradores veem até terminar os testes na produção restrita)
insert into public.portal_modulos (departamento_id, nome, descricao, icone, link, status, ordem)
select d.id, 'eSocial sem movimento', 'Envio de S-1000, S-1005 e S-1299 mensal (com DCTFWeb) das empresas sem movimento.', 'Send', '/pessoal/esocial', 'oculto', 2
from public.portal_departamentos d
where d.slug = 'pessoal'
  and not exists (select 1 from public.portal_modulos m where m.link = '/pessoal/esocial');
