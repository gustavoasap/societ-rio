-- Movimentação Bancária pelo cliente: anexos (planilha, PDF, foto, comprovante…) que o cliente envia pelo link para
-- explicar melhor as respostas, num movimento, numa nota ou gerais. Bucket privado: o cliente (anon) só envia para a
-- pasta do próprio link ativo e não lê nada; o Contábil lê, baixa e exclui.

insert into storage.buckets (id, name, public, file_size_limit)
values ('movimentacao-cliente', 'movimentacao-cliente', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

create table if not exists public.cb_link_anexos (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.adm_clientes(id) on delete cascade,
  link_id uuid references public.cb_links(id) on delete set null,
  movimento_id uuid references public.cb_movimentos(id) on delete set null,
  nota_id uuid references public.cb_link_notas(id) on delete set null,
  caminho text not null unique,
  nome text not null,
  tamanho bigint not null default 0,
  tipo text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists cb_link_anexos_cliente on public.cb_link_anexos (cliente_id);
alter table public.cb_link_anexos enable row level security;
drop policy if exists "contabil acessa anexos do link" on public.cb_link_anexos;
create policy "contabil acessa anexos do link" on public.cb_link_anexos for all to authenticated
  using (public.portal_tem_acesso_slug('contabil')) with check (public.portal_tem_acesso_slug('contabil'));

-- Pasta de envio = id de um link ativo (o id só é entregue a quem abre o link com o token)
create or replace function public.cbl_pasta_ativa(p_pasta text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.cb_links l
                  where l.id::text = p_pasta and l.revogado_em is null and l.expira_em > now());
$$;
revoke execute on function public.cbl_pasta_ativa(text) from public;
grant execute on function public.cbl_pasta_ativa(text) to anon, authenticated;

drop policy if exists "cliente envia anexo pelo link" on storage.objects;
create policy "cliente envia anexo pelo link" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'movimentacao-cliente' and public.cbl_pasta_ativa((storage.foldername(name))[1]));
drop policy if exists "contabil le anexos do cliente" on storage.objects;
create policy "contabil le anexos do cliente" on storage.objects for select to authenticated
  using (bucket_id = 'movimentacao-cliente' and (select public.portal_tem_acesso_slug('contabil')));
drop policy if exists "contabil exclui anexos do cliente" on storage.objects;
create policy "contabil exclui anexos do cliente" on storage.objects for delete to authenticated
  using (bucket_id = 'movimentacao-cliente' and (select public.portal_tem_acesso_slug('contabil')));

-- Registra o anexo enviado (confere link, pasta, arquivo e a quem ele se refere)
create or replace function public.cbl_anexar(p_token text, p_caminho text, p_nome text, p_tamanho bigint, p_tipo text, p_movimento uuid, p_nota uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cliente uuid := public.cbl_cliente(p_token);
  l public.cb_links;
  a public.cb_link_anexos;
begin
  select * into l from public.cb_links where token = p_token;
  if split_part(coalesce(p_caminho, ''), '/', 1) <> l.id::text
     or not exists (select 1 from storage.objects o where o.bucket_id = 'movimentacao-cliente' and o.name = p_caminho) then
    raise exception 'Arquivo não encontrado. Tente enviar de novo.' using errcode = 'P0001';
  end if;
  if p_movimento is not null and not exists (select 1 from public.cb_movimentos m where m.id = p_movimento and public.cbl_visivel(l, m)) then
    raise exception 'Movimento não encontrado.' using errcode = 'P0001';
  end if;
  if p_nota is not null and not exists (select 1 from public.cb_link_notas n where n.id = p_nota and n.cliente_id = v_cliente and n.enviar) then
    raise exception 'Nota não encontrada.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.cb_link_anexos x where x.link_id = l.id) >= 200 then
    raise exception 'Limite de 200 anexos por link.' using errcode = 'P0001';
  end if;
  insert into public.cb_link_anexos (cliente_id, link_id, movimento_id, nota_id, caminho, nome, tamanho, tipo)
  values (v_cliente, l.id, p_movimento, p_nota, p_caminho, left(coalesce(nullif(trim(p_nome), ''), 'arquivo'), 200), coalesce(p_tamanho, 0), left(coalesce(p_tipo, ''), 100))
  returning * into a;
  return jsonb_build_object('id', a.id, 'nome', a.nome, 'tamanho', a.tamanho, 'movimento_id', a.movimento_id, 'nota_id', a.nota_id, 'created_at', a.created_at);
end;
$$;
revoke execute on function public.cbl_anexar(text, text, text, bigint, text, uuid, uuid) from public;
grant execute on function public.cbl_anexar(text, text, text, bigint, text, uuid, uuid) to anon, authenticated;

-- O cliente tira da lista um anexo enviado por este link (o arquivo fica com o escritório até ele excluir)
create or replace function public.cbl_remover_anexo(p_token text, p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cliente uuid := public.cbl_cliente(p_token);
  v_n integer;
begin
  delete from public.cb_link_anexos x
   where x.id = p_id and x.cliente_id = v_cliente and x.link_id = (select l.id from public.cb_links l where l.token = p_token);
  get diagnostics v_n = row_count;
  return v_n > 0;
end;
$$;
revoke execute on function public.cbl_remover_anexo(text, uuid) from public;
grant execute on function public.cbl_remover_anexo(text, uuid) to anon, authenticated;

-- A página do cliente recebe o id do link (pasta de envio) e os anexos já enviados por ele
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
    'notas', public.cbl_notas(v_cliente),
    'link_id', l.id,
    'anexos', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.nome, 'tamanho', x.tamanho, 'movimento_id', x.movimento_id, 'nota_id', x.nota_id, 'created_at', x.created_at) order by x.created_at)
        from public.cb_link_anexos x where x.link_id = l.id), '[]'::jsonb)
  ) into r;
  return r;
end;
$$;
