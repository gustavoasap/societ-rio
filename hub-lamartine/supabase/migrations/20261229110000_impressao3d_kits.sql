-- Impressão 3D: kits (produto formado por um ou mais projetos, vendido junto).
-- Cada projeto continua podendo ser vendido sozinho. Vender um kit baixa as peças
-- de cada componente do estoque de peças prontas.

create table public.i3d_kits (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  descricao text,
  foto text,
  preco_venda numeric(14, 2) check (preco_venda >= 0),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create table public.i3d_kit_itens (
  id uuid primary key default gen_random_uuid(),
  kit_id uuid not null references public.i3d_kits (id) on delete cascade,
  projeto_id uuid not null references public.i3d_projetos (id) on delete restrict,
  quantidade int not null default 1 check (quantidade > 0),
  ordem int not null default 0
);
create index i3d_kit_itens_kit on public.i3d_kit_itens (kit_id);
create index i3d_kit_itens_projeto on public.i3d_kit_itens (projeto_id);

-- item de venda: um projeto OU um kit
alter table public.i3d_venda_itens alter column projeto_id drop not null;
alter table public.i3d_venda_itens add column kit_id uuid references public.i3d_kits (id) on delete restrict;
alter table public.i3d_venda_itens add constraint i3d_venda_itens_projeto_ou_kit check ((projeto_id is null) <> (kit_id is null));
create index i3d_venda_itens_kit on public.i3d_venda_itens (kit_id);

alter table public.i3d_kits enable row level security;
alter table public.i3d_kit_itens enable row level security;
create policy "somente o dono" on public.i3d_kits for all to authenticated using ((select public.pes_eh_dono())) with check ((select public.pes_eh_dono()));
create policy "somente o dono" on public.i3d_kit_itens for all to authenticated using ((select public.pes_eh_dono())) with check ((select public.pes_eh_dono()));
