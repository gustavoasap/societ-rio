-- Conciliação Bancária × notas fiscais: o pagamento/recebimento do extrato baixa notas em aberto.
-- Origens: relatório de notas importado na própria conciliação (entradas, saídas, serviços tomados e prestados)
-- e as notas em aberto da Conciliação de Fornecedores (conc_fornecedores). O vínculo fica no movimento (vinculos).

create table if not exists public.cb_notas (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.adm_clientes (id) on delete cascade,
  tipo text not null check (tipo in ('entrada', 'saida', 'servico_tomado', 'servico_prestado')),
  numero text not null default '',
  data date not null,
  vencimento date,
  cnpj text not null default '',
  nome text not null default '',
  valor numeric(15, 2) not null default 0,
  -- valor que deve passar no banco (serviços: líquido das retenções; parcelas: valor da parcela)
  valor_liquido numeric(15, 2) not null default 0,
  pago numeric(15, 2) not null default 0,
  aberto numeric(15, 2) generated always as (valor_liquido - pago) stored,
  chave text not null,
  arquivo text not null default '',
  created_at timestamptz not null default now(),
  unique (cliente_id, chave)
);
create index if not exists cb_notas_abertas_idx on public.cb_notas (cliente_id, tipo) where aberto > 0.004;

alter table public.cb_movimentos add column if not exists vinculos jsonb not null default '[]'::jsonb;
create index if not exists cb_movimentos_vinculos_idx on public.cb_movimentos (cliente_id) where vinculos <> '[]'::jsonb;

-- Conta e histórico de cada tipo de nota (cliente_id null = padrão de todas as empresas).
create table if not exists public.cb_notas_contas (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid references public.adm_clientes (id) on delete cascade,
  tipo text not null check (tipo in ('entrada', 'saida', 'servico_tomado', 'servico_prestado')),
  conta text not null default '',
  historico text not null default '',
  unique nulls not distinct (cliente_id, tipo)
);

-- Exceções: movimentos com este texto na descrição nunca procuram nota (ex.: AMAZON).
create table if not exists public.cb_excecoes (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid references public.adm_clientes (id) on delete cascade,
  texto text not null,
  created_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['cb_notas', 'cb_notas_contas', 'cb_excecoes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "contábil acessa %s" on public.%I', t, t);
    execute format('create policy "contábil acessa %s" on public.%I for all to authenticated using ((select public.portal_tem_acesso_slug(''contabil''))) with check ((select public.portal_tem_acesso_slug(''contabil'')))', t, t);
  end loop;
end $$;

-- Grava a baixa (ou o desfazer) de vários movimentos e recalcula o pago das notas envolvidas.
create or replace function public.cb_baixar_notas(p_itens jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_notas uuid[];
  v_n integer;
begin
  select coalesce(array_agg(distinct (v ->> 'id')::uuid), '{}') into v_notas
    from (
      select v from public.cb_movimentos m, jsonb_array_elements(m.vinculos) v
       where m.id in (select (x ->> 'id')::uuid from jsonb_array_elements(p_itens) x) and v ->> 'origem' = 'nota'
      union all
      select v from jsonb_array_elements(p_itens) x, jsonb_array_elements(coalesce(x -> 'vinculos', '[]'::jsonb)) v
       where v ->> 'origem' = 'nota'
    ) s;

  with alterados as (
    update public.cb_movimentos m
       set contrapartida = x.contrapartida,
           historico = x.historico,
           complemento = x.complemento,
           tem_nf = x.tem_nf,
           nf_numero = x.nf_numero,
           regra_id = null,
           vinculos = coalesce(x.vinculos, '[]'::jsonb)
      from jsonb_to_recordset(p_itens) as x(id uuid, contrapartida text, historico text, complemento text, tem_nf boolean, nf_numero text, vinculos jsonb)
     where m.id = x.id
    returning 1
  )
  select count(*)::integer into v_n from alterados;

  update public.cb_notas n
     set pago = coalesce((
       select sum((v ->> 'valor')::numeric)
         from public.cb_movimentos m, jsonb_array_elements(m.vinculos) v
        where m.cliente_id = n.cliente_id and m.vinculos <> '[]'::jsonb and v ->> 'origem' = 'nota' and v ->> 'id' = n.id::text
     ), 0)
   where n.id = any (v_notas);

  return v_n;
end;
$$;

revoke execute on function public.cb_baixar_notas(jsonb) from public, anon;
grant execute on function public.cb_baixar_notas(jsonb) to authenticated;
