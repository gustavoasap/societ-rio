-- Movimentação Bancária pelo cliente: link exclusivo por empresa, sem login no portal. Pelo link o cliente
-- importa o extrato e escreve o que é cada movimento. O cliente nunca lê tabelas: só chama as funções cbl_*,
-- que conferem o link (existe, não revogado, não vencido) e só enxergam a empresa dele.

create table if not exists public.cb_links (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.adm_clientes (id) on delete cascade,
  -- 32 caracteres aleatórios (24 bytes): impossível de adivinhar
  token text not null unique default translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/', '-_'),
  descricao text not null default '',
  expira_em timestamptz not null default now() + interval '30 days',
  revogado_em timestamptz,
  ultimo_acesso timestamptz,
  acessos integer not null default 0,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists cb_links_cliente_idx on public.cb_links (cliente_id);

alter table public.cb_links enable row level security;
drop policy if exists "contábil acessa cb_links" on public.cb_links;
create policy "contábil acessa cb_links" on public.cb_links for all to authenticated
  using ((select public.portal_tem_acesso_slug('contabil')))
  with check ((select public.portal_tem_acesso_slug('contabil')));

-- resposta do cliente em cada movimento e de qual link o movimento veio
alter table public.cb_movimentos add column if not exists obs_cliente text not null default '';
alter table public.cb_movimentos add column if not exists obs_cliente_em timestamptz;
alter table public.cb_movimentos add column if not exists link_id uuid references public.cb_links (id) on delete set null;

-- Link válido → cliente_id; senão erro. Interna (não liberada para ninguém chamar direto).
create or replace function public.cbl_cliente(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.cb_links;
begin
  if p_token is null or length(p_token) < 20 then
    raise exception 'Link inválido.' using errcode = 'P0001';
  end if;
  select * into v from public.cb_links where token = p_token;
  if v.id is null or v.revogado_em is not null then
    raise exception 'Link inválido ou cancelado. Peça um novo link ao escritório.' using errcode = 'P0001';
  end if;
  if v.expira_em < now() then
    raise exception 'Este link venceu. Peça um novo link ao escritório.' using errcode = 'P0001';
  end if;
  return v.cliente_id;
end;
$$;
revoke execute on function public.cbl_cliente(text) from public, anon, authenticated;

-- Abre a página do cliente: nome da empresa, contas bancárias e os movimentos que precisam de resposta
-- (não exportados, não desconsiderados e: sem conta, ou vindos de um link, ou já respondidos).
create or replace function public.cbl_abrir(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cliente uuid := public.cbl_cliente(p_token);
  r jsonb;
begin
  update public.cb_links set ultimo_acesso = now(), acessos = acessos + 1 where token = p_token;
  select jsonb_build_object(
    'empresa', (select c.razao_social from public.adm_clientes c where c.id = v_cliente),
    'expira_em', (select l.expira_em from public.cb_links l where l.token = p_token),
    'contas', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'banco_codigo', b.banco_codigo, 'banco_nome', b.banco_nome, 'agencia', b.agencia, 'conta', b.conta, 'apelido', b.apelido) order by b.created_at)
        from public.cb_contas_bancarias b where b.cliente_id = v_cliente), '[]'::jsonb),
    'movimentos', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'conta_bancaria_id', m.conta_bancaria_id, 'data', m.data, 'descricao', m.descricao,
                                          'valor', m.valor, 'natureza', m.natureza, 'obs_cliente', m.obs_cliente) order by m.data, m.created_at)
        from (select * from public.cb_movimentos m
               where m.cliente_id = v_cliente and m.exportado_em is null and not m.desconsiderado
                 and (m.contrapartida = '' or m.link_id is not null or m.obs_cliente <> '')
               order by m.data desc limit 3000) m), '[]'::jsonb)
  ) into r;
  return r;
end;
$$;

-- O cliente importa o extrato (lido no navegador). Conta bancária: uma das dele ou nova (mesmo banco/agência/
-- conta não duplica). Movimentos repetidos (mesma chave na conta) são ignorados. Saldos só quando conferem.
create or replace function public.cbl_importar(p_token text, p_conta jsonb, p_arquivo text, p_movs jsonb, p_saldo_inicial numeric, p_saldo_final numeric)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cliente uuid := public.cbl_cliente(p_token);
  v_link uuid;
  v_conta uuid;
  v_n integer;
  v_total integer;
  v_ini date;
  v_fim date;
  v_liq numeric;
begin
  select id into v_link from public.cb_links where token = p_token;
  if jsonb_typeof(p_movs) <> 'array' or jsonb_array_length(p_movs) = 0 then
    raise exception 'Nenhum movimento no arquivo.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_movs) > 5000 then
    raise exception 'Arquivo grande demais (mais de 5.000 movimentos): envie um período menor.' using errcode = 'P0001';
  end if;

  if coalesce(p_conta ->> 'id', '') <> '' then
    select b.id into v_conta from public.cb_contas_bancarias b where b.id = (p_conta ->> 'id')::uuid and b.cliente_id = v_cliente;
    if v_conta is null then
      raise exception 'Conta bancária não encontrada.' using errcode = 'P0001';
    end if;
  else
    insert into public.cb_contas_bancarias (cliente_id, banco_codigo, banco_nome, agencia, conta)
    values (v_cliente, left(coalesce(p_conta ->> 'banco_codigo', ''), 3), left(coalesce(p_conta ->> 'banco_nome', ''), 60),
            left(coalesce(p_conta ->> 'agencia', ''), 20), left(coalesce(p_conta ->> 'conta', ''), 30))
    on conflict (cliente_id, banco_codigo, agencia, conta) do nothing
    returning id into v_conta;
    if v_conta is null then
      select b.id into v_conta from public.cb_contas_bancarias b
       where b.cliente_id = v_cliente and b.banco_codigo = left(coalesce(p_conta ->> 'banco_codigo', ''), 3)
         and b.agencia = left(coalesce(p_conta ->> 'agencia', ''), 20) and b.conta = left(coalesce(p_conta ->> 'conta', ''), 30);
    end if;
  end if;

  with dados as (
    select (x ->> 'data')::date as data, round((x ->> 'valor')::numeric, 2) as valor, x ->> 'natureza' as natureza
      from jsonb_array_elements(p_movs) x
  )
  select count(*), min(data), max(data), sum(case when natureza = 'C' then valor else -valor end) into v_total, v_ini, v_fim, v_liq from dados;
  if exists (
    select 1 from jsonb_array_elements(p_movs) x
     where (x ->> 'natureza') not in ('C', 'D') or (x ->> 'valor')::numeric <= 0 or (x ->> 'valor')::numeric >= 1e12
        or coalesce(x ->> 'chave', '') = '' or (x ->> 'data')::date not between date '2000-01-01' and current_date + 31
  ) then
    raise exception 'Arquivo com movimento inválido (data, valor ou entrada/saída).' using errcode = 'P0001';
  end if;

  insert into public.cb_movimentos (cliente_id, conta_bancaria_id, data, descricao, documento, valor, natureza, chave, arquivo, link_id, created_by, updated_by)
  select v_cliente, v_conta, (x ->> 'data')::date, left(coalesce(x ->> 'descricao', ''), 500), left(coalesce(x ->> 'documento', ''), 60),
         round((x ->> 'valor')::numeric, 2), x ->> 'natureza', left(x ->> 'chave', 300), left(coalesce(p_arquivo, ''), 200), v_link, null, null
    from jsonb_array_elements(p_movs) x
  on conflict (conta_bancaria_id, chave) do nothing;
  get diagnostics v_n = row_count;

  if p_saldo_inicial is not null and p_saldo_final is not null and abs(p_saldo_inicial + v_liq - p_saldo_final) < 0.011 then
    insert into public.cb_saldos (cliente_id, conta_bancaria_id, data, saldo, origem, arquivo, created_by)
    values (v_cliente, v_conta, v_ini - 1, round(p_saldo_inicial, 2), 'extrato', left(coalesce(p_arquivo, ''), 200), null),
           (v_cliente, v_conta, v_fim, round(p_saldo_final, 2), 'extrato', left(coalesce(p_arquivo, ''), 200), null)
    on conflict (conta_bancaria_id, data, origem) do update set saldo = excluded.saldo, arquivo = excluded.arquivo, created_at = now();
  end if;

  return jsonb_build_object('conta_id', v_conta, 'novos', v_n, 'repetidos', v_total - v_n);
end;
$$;

-- O cliente escreve o que é o movimento (só da empresa dele e ainda não exportado).
create or replace function public.cbl_informar(p_token text, p_id uuid, p_texto text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cliente uuid := public.cbl_cliente(p_token);
  v_n integer;
begin
  update public.cb_movimentos
     set obs_cliente = left(trim(coalesce(p_texto, '')), 1000),
         obs_cliente_em = case when trim(coalesce(p_texto, '')) = '' then null else now() end
   where id = p_id and cliente_id = v_cliente and exportado_em is null;
  get diagnostics v_n = row_count;
  return v_n > 0;
end;
$$;

revoke execute on function public.cbl_abrir(text) from public;
revoke execute on function public.cbl_importar(text, jsonb, text, jsonb, numeric, numeric) from public;
revoke execute on function public.cbl_informar(text, uuid, text) from public;
grant execute on function public.cbl_abrir(text) to anon, authenticated;
grant execute on function public.cbl_importar(text, jsonb, text, jsonb, numeric, numeric) to anon, authenticated;
grant execute on function public.cbl_informar(text, uuid, text) to anon, authenticated;

-- Módulo no Departamento Contábil (gera os links), logo depois da Conciliação Bancária
insert into public.portal_modulos (departamento_id, nome, descricao, icone, link, status, ordem)
select d.id, 'Movimentação Bancária (cliente)',
       'Gera um link exclusivo por empresa: o cliente, sem entrar no portal, importa o extrato e informa o que é cada movimento. A resposta aparece na Conciliação Bancária.',
       'Send', '/contabil/movimentacao-cliente', 'disponivel',
       coalesce((select m.ordem + 1 from public.portal_modulos m where m.link = '/contabil/conciliacao-bancaria'), 1)
from public.portal_departamentos d
where d.slug = 'contabil'
  and not exists (select 1 from public.portal_modulos m where m.link = '/contabil/movimentacao-cliente');
