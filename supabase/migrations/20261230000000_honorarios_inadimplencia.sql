-- Aba Inadimplentes: "desconsiderar inadimplência" de um mês (continua em aberto no mês, mas sai da lista,
-- dos totais de atraso e da contagem para suspensão) e histórico dos comunicados de suspensão por e-mail.
alter table public.adm_hon_mensal add column if not exists inad_desconsiderada_em date;
alter table public.adm_hon_mensal add column if not exists inad_desconsiderada_motivo text;

create table if not exists public.adm_hon_comunicados (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.adm_clientes (id) on delete cascade,
  enviado_em timestamptz not null default now(),
  enviado_por uuid default auth.uid() references auth.users (id) on delete set null,
  remetente text,
  para text[] not null,
  assunto text not null,
  corpo_html text not null,
  gmail_id text
);
create index if not exists adm_hon_comunicados_cliente_idx on public.adm_hon_comunicados (cliente_id, enviado_em desc);

alter table public.adm_hon_comunicados enable row level security;

drop policy if exists "administrativo lê comunicados de honorários" on public.adm_hon_comunicados;
create policy "administrativo lê comunicados de honorários" on public.adm_hon_comunicados
  for select to authenticated using ((select public.portal_tem_acesso_slug('administrativo')));

-- O e-mail sai do Gmail do sócio: só sócio envia e registra
drop policy if exists "sócios registram comunicados de honorários" on public.adm_hon_comunicados;
create policy "sócios registram comunicados de honorários" on public.adm_hon_comunicados
  for insert to authenticated with check ((select public.portal_is_admin()));
