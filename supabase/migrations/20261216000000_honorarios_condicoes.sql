-- Controle de Honorários: planos de isenção de cada parceiro (ex.: Way Group 3 meses) e a condição de cada cliente.
-- Regra do dia 20: CNPJ aberto do dia 20 ao fim do mês começa a contar a mensalidade só no mês seguinte
-- (o mês de abertura não tem mensalidade). A partir desse 1º mês:
--   * plano do parceiro com N meses: o parceiro paga os N primeiros meses; o cliente paga a partir do seguinte;
--   * sem cobertura: o caução pago na abertura vira a 1ª mensalidade; o cliente paga a partir do 2º mês.

create table if not exists public.adm_hon_plano (
  id uuid primary key default gen_random_uuid(),
  parceiro_id uuid not null references public.soc_parceiros(id) on delete cascade,
  nome text not null check (length(trim(nome)) > 0),
  meses smallint not null check (meses between 1 and 120),
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists adm_hon_plano_parceiro_idx on public.adm_hon_plano (parceiro_id);

create table if not exists public.adm_hon_condicao (
  cliente_id uuid primary key references public.adm_clientes(id) on delete cascade,
  -- null = sem cobertura (1ª mensalidade paga pelo caução)
  plano_id uuid references public.adm_hon_plano(id) on delete restrict,
  observacao text,
  atualizado_por uuid default auth.uid() references auth.users(id) on delete set null,
  atualizado_em timestamptz not null default now()
);

alter table public.adm_hon_plano enable row level security;
alter table public.adm_hon_condicao enable row level security;

create policy "administrativo acessa planos de parceiros" on public.adm_hon_plano for all to authenticated
  using ((select public.portal_tem_acesso_slug('administrativo')))
  with check ((select public.portal_tem_acesso_slug('administrativo')));
create policy "administrativo acessa condicoes de honorarios" on public.adm_hon_condicao for all to authenticated
  using ((select public.portal_tem_acesso_slug('administrativo')))
  with check ((select public.portal_tem_acesso_slug('administrativo')));
