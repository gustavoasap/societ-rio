-- Movimentação Bancária pelo cliente: antes de gerar o link o escritório vê os movimentos pendentes e pode
-- escrever uma pergunta em cada um (o cliente lê e responde) ou tirá-lo do link ("Desconsiderar" para o cliente:
-- continua pendente na conciliação, só não aparece para o cliente). Também: notas em aberto da Conciliação de
-- Fornecedores escolhidas pelo escritório, com observação e resposta do cliente.

alter table public.cb_movimentos add column if not exists pergunta text not null default '';
alter table public.cb_movimentos add column if not exists ocultar_cliente boolean not null default false;

create or replace function public.cbl_visivel(p_link public.cb_links, m public.cb_movimentos)
returns boolean
language sql
stable
set search_path = ''
as $$
  select m.cliente_id = p_link.cliente_id and not m.desconsiderado and not m.ocultar_cliente
     and (p_link.ini is null or m.data >= p_link.ini) and (p_link.fim is null or m.data <= p_link.fim)
     and ((m.contrapartida = '' and m.exportado_em is null) or public.cb_eh_pendencia(m.contrapartida));
$$;
revoke execute on function public.cbl_visivel(public.cb_links, public.cb_movimentos) from public, anon, authenticated;



-- Notas da Conciliação de Fornecedores que o escritório escolhe mostrar ao cliente (sem pagamento / em aberto),
-- com a observação do escritório e a resposta do cliente. Os dados da nota são uma cópia do momento da escolha
-- (atualizada quando o escritório abre a tela); a conciliação (conc_fornecedores.dados) não é alterada.
create table if not exists public.cb_link_notas (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.adm_clientes(id) on delete cascade,
  conc_id uuid not null references public.conc_fornecedores(id) on delete cascade,
  titulo_id text not null,
  conta text not null default '',
  fornecedor text not null default '',
  nf text not null default '',
  data date,
  valor numeric(14,2) not null default 0,
  aberto numeric(14,2) not null default 0,
  enviar boolean not null default true,
  pergunta text not null default '',
  resposta text not null default '',
  resposta_em timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (conc_id, titulo_id)
);
create index if not exists cb_link_notas_cliente on public.cb_link_notas (cliente_id) where enviar;
alter table public.cb_link_notas enable row level security;
drop policy if exists "contabil acessa notas do link" on public.cb_link_notas;
create policy "contabil acessa notas do link" on public.cb_link_notas for all to authenticated
  using (public.portal_tem_acesso_slug('contabil')) with check (public.portal_tem_acesso_slug('contabil'));

create or replace function public.cbl_notas(p_cliente uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'fornecedor', n.fornecedor, 'nf', n.nf, 'data', n.data, 'valor', n.valor,
                                               'aberto', n.aberto, 'pergunta', n.pergunta, 'resposta', n.resposta) order by n.data, n.fornecedor, n.nf), '[]'::jsonb)
    from public.cb_link_notas n where n.cliente_id = p_cliente and n.enviar;
$$;
revoke execute on function public.cbl_notas(uuid) from public, anon, authenticated;

-- O cliente responde uma nota (só as que o escritório escolheu, da empresa do link)
create or replace function public.cbl_responder_nota(p_token text, p_id uuid, p_texto text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cliente uuid := public.cbl_cliente(p_token);
  v_n integer;
begin
  update public.cb_link_notas n
     set resposta = left(trim(coalesce(p_texto, '')), 1000),
         resposta_em = case when trim(coalesce(p_texto, '')) = '' then null else now() end,
         updated_at = now()
   where n.id = p_id and n.cliente_id = v_cliente and n.enviar;
  get diagnostics v_n = row_count;
  return v_n > 0;
end;
$$;
revoke execute on function public.cbl_responder_nota(text, uuid, text) from public;
grant execute on function public.cbl_responder_nota(text, uuid, text) to anon, authenticated;

-- A página do cliente recebe também as notas escolhidas
create or replace function public.cbl_abrir(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cliente uuid := public.cbl_cliente(p_token);
  l public.cb_links;
  r jsonb;
begin
  update public.cb_links set ultimo_acesso = now(), acessos = acessos + 1 where token = p_token returning * into l;
  select jsonb_build_object(
    'empresa', (select c.razao_social from public.adm_clientes c where c.id = v_cliente),
    'expira_em', l.expira_em,
    'ini', l.ini,
    'fim', l.fim,
    'permite_extrato', l.permite_extrato,
    'contas', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'banco_codigo', b.banco_codigo, 'banco_nome', b.banco_nome, 'agencia', b.agencia, 'conta', b.conta, 'apelido', b.apelido) order by b.created_at)
        from public.cb_contas_bancarias b where b.cliente_id = v_cliente), '[]'::jsonb),
    'movimentos', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'conta_bancaria_id', m.conta_bancaria_id, 'data', m.data, 'descricao', m.descricao,
                                          'valor', m.valor, 'natureza', m.natureza, 'obs_cliente', m.obs_cliente, 'pergunta', m.pergunta) order by m.data, m.created_at)
        from (select * from public.cb_movimentos m
               where m.cliente_id = v_cliente and public.cbl_visivel(l, m)
               order by m.data desc limit 3000) m), '[]'::jsonb),
    'notas', public.cbl_notas(v_cliente)
  ) into r;
  return r;
end;
$$;
