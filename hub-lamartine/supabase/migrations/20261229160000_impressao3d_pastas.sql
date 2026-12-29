-- Impressão 3D: pastas para organizar os projetos (com pastas dentro de pastas).
-- Excluir uma pasta só é permitido vazia (o app move o conteúdo para a pasta de cima antes, se o usuário pedir).

create table public.i3d_pastas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  pai_id uuid references public.i3d_pastas (id) on delete restrict,
  criado_em timestamptz not null default now(),
  check (pai_id is null or pai_id <> id)
);
create index i3d_pastas_pai on public.i3d_pastas (pai_id);
alter table public.i3d_pastas enable row level security;
create policy "somente o dono" on public.i3d_pastas for all to authenticated using ((select public.pes_eh_dono())) with check ((select public.pes_eh_dono()));

alter table public.i3d_projetos add column pasta_id uuid references public.i3d_pastas (id) on delete set null;
create index i3d_projetos_pasta on public.i3d_projetos (pasta_id);
