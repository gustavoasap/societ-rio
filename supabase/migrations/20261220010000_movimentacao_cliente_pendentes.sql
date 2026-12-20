-- Movimentação Bancária pelo cliente: o link mostra só o que está PENDENTE na conciliação do escritório (sem conta,
-- ou lançado na conta de pendência), dentro do período do link; e pode ou não deixar o cliente enviar extrato.

alter table public.cb_links add column if not exists ini date;
alter table public.cb_links add column if not exists fim date;
alter table public.cb_links add column if not exists permite_extrato boolean not null default false;

-- Conta "Pendências a Regularizar" (ou outra cujo nome comece por "Pendência") do plano de contas. Interna.
create or replace function public.cb_eh_pendencia(p_conta text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_conta <> '' and exists (select 1 from public.cb_plano_contas p where p.reduzido = p_conta and p.descricao ilike 'pend_ncia%');
$$;
revoke execute on function public.cb_eh_pendencia(text) from public, anon, authenticated;

-- Movimento que o cliente do link vê/responde: da empresa, não desconsiderado, dentro do período do link e pendente:
-- sem conta (ainda não exportado) ou lançado na conta de pendência (mesmo já exportado). Nenhuma outra conta aparece.
create or replace function public.cbl_visivel(p_link public.cb_links, m public.cb_movimentos)
returns boolean
language sql
stable
set search_path = ''
as $$
  select m.cliente_id = p_link.cliente_id and not m.desconsiderado
     and (p_link.ini is null or m.data >= p_link.ini) and (p_link.fim is null or m.data <= p_link.fim)
     and ((m.contrapartida = '' and m.exportado_em is null) or public.cb_eh_pendencia(m.contrapartida));
$$;
revoke execute on function public.cbl_visivel(public.cb_links, public.cb_movimentos) from public, anon, authenticated;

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
                                          'valor', m.valor, 'natureza', m.natureza, 'obs_cliente', m.obs_cliente) order by m.data, m.created_at)
        from (select * from public.cb_movimentos m
               where m.cliente_id = v_cliente and public.cbl_visivel(l, m)
               order by m.data desc limit 3000) m), '[]'::jsonb)
  ) into r;
  return r;
end;
$$;

-- Envio de extrato só quando o link permite (a função de importação confere antes de gravar)
create or replace function public.cbl_pode_enviar(p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.cbl_cliente(p_token);
  if not (select l.permite_extrato from public.cb_links l where l.token = p_token) then
    raise exception 'Este link é só para responder os movimentos: o extrato já está com o escritório.' using errcode = 'P0001';
  end if;
end;
$$;
revoke execute on function public.cbl_pode_enviar(text) from public, anon, authenticated;

-- Importação: recusa quando o link não permite envio de extrato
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
  perform public.cbl_pode_enviar(p_token);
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

create or replace function public.cbl_informar(p_token text, p_id uuid, p_texto text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cliente uuid := public.cbl_cliente(p_token);
  l public.cb_links;
  v_n integer;
begin
  select * into l from public.cb_links where token = p_token;
  update public.cb_movimentos m
     set obs_cliente = left(trim(coalesce(p_texto, '')), 1000),
         obs_cliente_em = case when trim(coalesce(p_texto, '')) = '' then null else now() end
   where m.id = p_id and m.cliente_id = v_cliente and public.cbl_visivel(l, m);
  get diagnostics v_n = row_count;
  return v_n > 0;
end;
$$;
