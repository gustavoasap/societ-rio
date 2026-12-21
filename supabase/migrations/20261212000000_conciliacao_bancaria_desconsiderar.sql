-- Movimento desconsiderado: continua no extrato (entradas, saídas e saldo), mas não é exportado e não conta como
-- "sem conta" (o lançamento foi feito de outra forma no sistema contábil).
alter table public.cb_movimentos add column if not exists desconsiderado boolean not null default false;

-- Extratos importados: "classificados" inclui os desconsiderados (já resolvidos)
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
         (count(*) filter (where m.contrapartida <> '' or m.desconsiderado))::integer,
         coalesce(sum(m.valor) filter (where m.natureza = 'C'), 0),
         coalesce(sum(m.valor) filter (where m.natureza = 'D'), 0)
    from public.cb_movimentos m
   where m.cliente_id = p_cliente
   group by 1, 2, 3
   order by 3 desc, 5 desc;
$$;
