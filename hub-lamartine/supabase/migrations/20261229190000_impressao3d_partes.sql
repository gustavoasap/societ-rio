-- Impressão 3D: projetos de montar, com partes impressas separadamente.
-- Cada parte tem arquivo, filamento por cor e tempo da mesa, quantas saem por mesa e quantas o produto leva.
-- A impressão de uma parte vai para o estoque de partes; quando há todas as partes de um produto, ele é montado
-- (o custo das partes passa para o produto pronto).

create table public.i3d_projeto_partes (
  id uuid primary key default gen_random_uuid(),
  projeto_id uuid not null references public.i3d_projetos (id) on delete cascade,
  nome text not null,
  ordem integer not null default 0,
  tempo_min integer,
  pecas_por_mesa integer not null default 1 check (pecas_por_mesa > 0),
  por_produto integer not null default 1 check (por_produto > 0),
  arquivo_nome text,
  criado_em timestamptz not null default now()
);
create index i3d_projeto_partes_projeto on public.i3d_projeto_partes (projeto_id);
alter table public.i3d_projeto_partes enable row level security;
create policy "somente o dono" on public.i3d_projeto_partes for all to authenticated using ((select public.pes_eh_dono())) with check ((select public.pes_eh_dono()));

alter table public.i3d_projeto_materiais add column parte_id uuid references public.i3d_projeto_partes (id) on delete cascade;
create index i3d_projeto_materiais_parte on public.i3d_projeto_materiais (parte_id);

-- parte com impressão registrada não pode ser excluída (o estoque dela depende disso)
alter table public.i3d_impressoes add column parte_id uuid references public.i3d_projeto_partes (id) on delete restrict;
create index i3d_impressoes_parte on public.i3d_impressoes (parte_id);
