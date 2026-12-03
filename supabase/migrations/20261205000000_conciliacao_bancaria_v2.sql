-- Conciliação Bancária v2:
-- 1) lançamento padrão para empresas escolhidas (cb_regras.clientes); cliente_id null + clientes vazio = todas
-- 2) gravação em lote da classificação (uma chamada em vez de uma por movimento)

alter table public.cb_regras add column if not exists clientes uuid[] not null default '{}';

create or replace function public.cb_classificar_lote(p_itens jsonb)
returns integer
language sql
security invoker
set search_path = ''
as $$
  with alterados as (
    update public.cb_movimentos m
       set contrapartida = x.contrapartida,
           historico = x.historico,
           complemento = x.complemento,
           tem_nf = x.tem_nf,
           regra_id = x.regra_id
      from jsonb_to_recordset(p_itens) as x(id uuid, contrapartida text, historico text, complemento text, tem_nf boolean, regra_id uuid)
     where m.id = x.id
    returning 1
  )
  select count(*)::integer from alterados;
$$;

revoke execute on function public.cb_classificar_lote(jsonb) from public, anon;
grant execute on function public.cb_classificar_lote(jsonb) to authenticated;
