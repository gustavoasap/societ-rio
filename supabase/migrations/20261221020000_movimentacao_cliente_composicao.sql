-- Movimentação Bancária pelo cliente: nas notas de fornecedor pagas em parte, o escritório escolhe se o cliente vê a
-- composição das baixas (pagamentos e ajustes já registrados na Conciliação de Fornecedores) ou só o saldo em aberto.
alter table public.cb_link_notas add column if not exists mostrar_composicao boolean not null default false;
-- cópia das baixas no momento (atualizada quando o escritório abre a tela): [{data, descricao, valor, tipo}]
alter table public.cb_link_notas add column if not exists composicao jsonb not null default '[]'::jsonb;

create or replace function public.cbl_notas(p_cliente uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'fornecedor', n.fornecedor, 'nf', n.nf, 'data', n.data, 'valor', n.valor,
                                               'aberto', n.aberto, 'pergunta', n.pergunta, 'resposta', n.resposta,
                                               'composicao', case when n.mostrar_composicao then n.composicao else '[]'::jsonb end)
                            order by n.data, n.fornecedor, n.nf), '[]'::jsonb)
    from public.cb_link_notas n where n.cliente_id = p_cliente and n.enviar;
$$;
revoke execute on function public.cbl_notas(uuid) from public, anon, authenticated;
