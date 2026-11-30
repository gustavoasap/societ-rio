-- Conciliação de Fornecedores (Departamento Contábil): a partir do razão da conta de fornecedores a pagar,
-- cada NF vira um título; os pagamentos são vinculados (à vista ou parcela a parcela) e as baixas sem pagamento
-- pela conta (ex.: despesa paga no cartão PF do sócio) viram ajustes com o lançamento sugerido.
-- Um registro por empresa e conta contábil; `dados` guarda lançamentos, títulos, vínculos, ajustes e anotações.

create table if not exists public.conc_fornecedores (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.adm_clientes (id) on delete cascade,
  conta text not null default 'Fornecedores a pagar',
  dados jsonb not null default '{}'::jsonb,
  saldo_contabil numeric(15, 2) not null default 0,
  saldo_conciliado numeric(15, 2) not null default 0,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cliente_id, conta)
);

create index if not exists conc_fornecedores_cliente_idx on public.conc_fornecedores (cliente_id);

create or replace function public.conc_set_atualizacao()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

drop trigger if exists conc_fornecedores_atualizacao on public.conc_fornecedores;
create trigger conc_fornecedores_atualizacao
  before update on public.conc_fornecedores
  for each row execute function public.conc_set_atualizacao();

alter table public.conc_fornecedores enable row level security;

drop policy if exists "contábil acessa conciliação de fornecedores" on public.conc_fornecedores;
create policy "contábil acessa conciliação de fornecedores" on public.conc_fornecedores
  for all to authenticated
  using ((select public.portal_tem_acesso_slug('contabil')))
  with check ((select public.portal_tem_acesso_slug('contabil')));

-- Atalho no Departamento Contábil
insert into public.portal_modulos (departamento_id, nome, descricao, icone, link, status, ordem)
select d.id, 'Conciliação de Fornecedores',
       'Concilia a conta de fornecedores a partir do razão: notas à vista e parceladas, pagamentos, ajustes (ex.: pago no cartão PF do sócio) e o saldo que deve ficar por mês, bimestre, trimestre, semestre ou ano.',
       'Wallet', '/contabil/conciliacao-fornecedores', 'disponivel',
       coalesce((select max(m.ordem) + 1 from public.portal_modulos m where m.departamento_id = d.id), 1)
from public.portal_departamentos d
where d.slug = 'contabil'
  and not exists (select 1 from public.portal_modulos m where m.link = '/contabil/conciliacao-fornecedores');
