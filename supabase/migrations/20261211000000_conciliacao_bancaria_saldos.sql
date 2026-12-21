-- Saldos da conta bancária para fechar com o razão: o saldo inicial e o final que vêm no extrato (gravados na
-- importação) e saldos informados à mão. O saldo de qualquer dia = saldo conhecido mais próximo ± movimentos.

create table if not exists public.cb_saldos (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.adm_clientes (id) on delete cascade,
  conta_bancaria_id uuid not null references public.cb_contas_bancarias (id) on delete cascade,
  -- saldo no fim deste dia
  data date not null,
  saldo numeric(15, 2) not null,
  origem text not null check (origem in ('extrato', 'manual')),
  arquivo text not null default '',
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (conta_bancaria_id, data, origem)
);
create index if not exists cb_saldos_cliente_idx on public.cb_saldos (cliente_id);

alter table public.cb_saldos enable row level security;
drop policy if exists "contábil acessa cb_saldos" on public.cb_saldos;
create policy "contábil acessa cb_saldos" on public.cb_saldos for all to authenticated
  using ((select public.portal_tem_acesso_slug('contabil')))
  with check ((select public.portal_tem_acesso_slug('contabil')));

-- Por conta bancária da empresa: saldo no fim do dia anterior a p_ini (base: o saldo conhecido mais recente até
-- esse dia, senão o primeiro depois dele, ajustado pelos movimentos) e o último saldo conhecido dentro do período.
create or replace function public.cb_saldos_periodo(p_cliente uuid, p_ini date, p_fim date)
returns table (
  conta_bancaria_id uuid, saldo_inicial numeric, base_data date, base_origem text, base_arquivo text,
  ext_data date, ext_saldo numeric, ext_origem text
)
language sql
stable
security invoker
set search_path = ''
as $$
  with contas as (
    select c.id from public.cb_contas_bancarias c where c.cliente_id = p_cliente
  ),
  antes as (
    select distinct on (s.conta_bancaria_id) s.*
      from public.cb_saldos s
     where s.cliente_id = p_cliente and s.data <= p_ini - 1
     order by s.conta_bancaria_id, s.data desc, (s.origem = 'manual') desc, s.created_at desc
  ),
  depois as (
    select distinct on (s.conta_bancaria_id) s.*
      from public.cb_saldos s
     where s.cliente_id = p_cliente and s.data > p_ini - 1
     order by s.conta_bancaria_id, s.data, (s.origem = 'manual') desc, s.created_at desc
  ),
  dentro as (
    select distinct on (s.conta_bancaria_id) s.*
      from public.cb_saldos s
     where s.cliente_id = p_cliente and s.data between p_ini and p_fim
     order by s.conta_bancaria_id, s.data desc, (s.origem = 'manual') desc, s.created_at desc
  )
  select c.id,
         case
           when a.id is not null then a.saldo + coalesce((
             select sum(case when m.natureza = 'C' then m.valor else -m.valor end) from public.cb_movimentos m
              where m.conta_bancaria_id = c.id and m.data > a.data and m.data <= p_ini - 1), 0)
           when d.id is not null then d.saldo - coalesce((
             select sum(case when m.natureza = 'C' then m.valor else -m.valor end) from public.cb_movimentos m
              where m.conta_bancaria_id = c.id and m.data > p_ini - 1 and m.data <= d.data), 0)
         end,
         coalesce(a.data, d.data), coalesce(a.origem, d.origem), coalesce(a.arquivo, d.arquivo),
         x.data, x.saldo, x.origem
    from contas c
    left join antes a on a.conta_bancaria_id = c.id
    left join depois d on d.conta_bancaria_id = c.id
    left join dentro x on x.conta_bancaria_id = c.id;
$$;

-- Excluir um extrato também apaga os saldos gravados por ele.
create or replace function public.cb_excluir_extrato(p_cliente uuid, p_conta uuid, p_arquivo text, p_importado date, p_exportados boolean)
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
    from public.cb_movimentos m, jsonb_array_elements(m.vinculos) v
   where m.cliente_id = p_cliente and m.conta_bancaria_id = p_conta and m.arquivo = p_arquivo
     and (m.created_at at time zone 'America/Sao_Paulo')::date = p_importado
     and (p_exportados or m.exportado_em is null)
     and v ->> 'origem' = 'nota';

  delete from public.cb_movimentos m
   where m.cliente_id = p_cliente and m.conta_bancaria_id = p_conta and m.arquivo = p_arquivo
     and (m.created_at at time zone 'America/Sao_Paulo')::date = p_importado
     and (p_exportados or m.exportado_em is null);
  get diagnostics v_n = row_count;

  delete from public.cb_saldos s
   where s.cliente_id = p_cliente and s.conta_bancaria_id = p_conta and s.origem = 'extrato' and s.arquivo = p_arquivo;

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

revoke execute on function public.cb_saldos_periodo(uuid, date, date) from public, anon;
grant execute on function public.cb_saldos_periodo(uuid, date, date) to authenticated;
