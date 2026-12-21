-- Regimes do Simples a partir de 2027 (Reforma Tributária, LC 214/2025): Simples "puro" (IBS/CBS dentro do DAS)
-- e Simples "híbrido" (IBS/CBS recolhidos por fora, pelo regime regular). E a marca de "sem parceiro de fato".
alter table public.adm_clientes drop constraint adm_clientes_regime_tributario_check;
alter table public.adm_clientes add constraint adm_clientes_regime_tributario_check
  check (regime_tributario = any (array['simples', 'simples_puro', 'simples_hibrido', 'mei', 'presumido', 'real', 'outro']));
alter table public.crm_oportunidades drop constraint crm_oportunidades_regime_tributario_check;
alter table public.crm_oportunidades add constraint crm_oportunidades_regime_tributario_check
  check (regime_tributario = any (array['simples', 'simples_puro', 'simples_hibrido', 'mei', 'presumido', 'real', 'outro']));

-- parceiro_id nulo + sem_parceiro = false: parceiro não informado; sem_parceiro = true: confirmado que ninguém indicou
alter table public.adm_clientes add column if not exists sem_parceiro boolean not null default false;
