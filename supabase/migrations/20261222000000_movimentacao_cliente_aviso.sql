-- Movimentação Bancária pelo cliente: aviso na página inicial do portal quando o cliente responde pelo link.
-- "Novo" = resposta/anexo depois da última vez que alguém do Contábil abriu a empresa na tela da Movimentação
-- Bancária (cliente). O visto é do escritório (não por usuário).

create table if not exists public.cb_links_vistos (
  cliente_id uuid primary key references public.adm_clientes(id) on delete cascade,
  visto_em timestamptz not null default now(),
  visto_por uuid default auth.uid()
);
alter table public.cb_links_vistos enable row level security;
drop policy if exists "contabil acessa vistos" on public.cb_links_vistos;
create policy "contabil acessa vistos" on public.cb_links_vistos for all to authenticated
  using (public.portal_tem_acesso_slug('contabil')) with check (public.portal_tem_acesso_slug('contabil'));

-- Respostas e anexos novos por empresa. Roda com as permissões de quem chama: quem não é do Contábil não vê nada.
create or replace function public.cb_respostas_novas()
returns table (cliente_id uuid, codigo integer, razao_social text, movimentos bigint, notas bigint, anexos bigint, ultima timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  with v as (select x.cliente_id, x.visto_em from public.cb_links_vistos x),
  ev as (
    select m.cliente_id, 'm'::text as tipo, m.obs_cliente_em as quando
      from public.cb_movimentos m
     where m.obs_cliente_em is not null and m.obs_cliente <> ''
    union all
    select n.cliente_id, 'n', n.resposta_em from public.cb_link_notas n where n.resposta_em is not null and n.resposta <> ''
    union all
    select a.cliente_id, 'a', a.created_at from public.cb_link_anexos a
  )
  select e.cliente_id, c.codigo, c.razao_social,
         count(*) filter (where e.tipo = 'm'), count(*) filter (where e.tipo = 'n'), count(*) filter (where e.tipo = 'a'), max(e.quando)
    from ev e
    join public.adm_clientes c on c.id = e.cliente_id
    left join v on v.cliente_id = e.cliente_id
   where e.quando > coalesce(v.visto_em, '-infinity'::timestamptz)
   group by e.cliente_id, c.codigo, c.razao_social
   order by max(e.quando) desc;
$$;
revoke execute on function public.cb_respostas_novas() from public, anon;
grant execute on function public.cb_respostas_novas() to authenticated;
