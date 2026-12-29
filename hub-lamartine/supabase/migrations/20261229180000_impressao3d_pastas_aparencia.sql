-- Impressão 3D: aparência das pastas (cor, foto ou ícone) e ícones guardados para reutilizar.
alter table public.i3d_pastas add column cor text, add column foto text, add column icone text;

create table public.i3d_icones (
  id uuid primary key default gen_random_uuid(),
  icone text not null unique,
  criado_em timestamptz not null default now()
);
alter table public.i3d_icones enable row level security;
create policy "somente o dono" on public.i3d_icones for all to authenticated using ((select public.pes_eh_dono())) with check ((select public.pes_eh_dono()));
