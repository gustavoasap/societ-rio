-- Extratos importados por empresa (agrupados por conta bancária, arquivo e dia da importação) e exclusão de um extrato
-- inteiro: as baixas de notas feitas pelos movimentos excluídos são desfeitas (a nota volta a ficar em aberto).

create or replace function public.cb_extratos(p_cliente uuid)
returns table (
  conta_bancaria_id uuid, arquivo text, importado date, movimentos integer, ini date, fim date,
  exportados integer, baixas integer, classificados integer, entradas numeric, saidas numeric
)
language sql
stable
security invoker
set search_path = ''
as $$
  select m.conta_bancaria_id, m.arquivo, (m.created_at at time zone 'America/Sao_Paulo')::date,
         count(*)::integer, min(m.data), max(m.data),
         count(m.exportado_em)::integer,
         (count(*) filter (where m.vinculos <> '[]'::jsonb))::integer,
         (count(*) filter (where m.contrapartida <> ''))::integer,
         coalesce(sum(m.valor) filter (where m.natureza = 'C'), 0),
         coalesce(sum(m.valor) filter (where m.natureza = 'D'), 0)
    from public.cb_movimentos m
   where m.cliente_id = p_cliente
   group by 1, 2, 3
   order by 3 desc, 5 desc;
$$;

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

revoke execute on function public.cb_extratos(uuid) from public, anon;
revoke execute on function public.cb_excluir_extrato(uuid, uuid, text, date, boolean) from public, anon;
grant execute on function public.cb_extratos(uuid) to authenticated;
grant execute on function public.cb_excluir_extrato(uuid, uuid, text, date, boolean) to authenticated;
