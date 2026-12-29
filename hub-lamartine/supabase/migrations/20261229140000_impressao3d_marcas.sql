-- Impressão 3D: cadastro de marcas (para escolher a marca do filamento/material numa lista).
-- O material continua guardando o nome da marca em i3d_materiais.marca; ao renomear uma marca o app
-- atualiza os materiais. A lista começa com as marcas que já estavam nos materiais.

create table public.i3d_marcas (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
alter table public.i3d_marcas enable row level security;
create policy "somente o dono" on public.i3d_marcas for all to authenticated using ((select public.pes_eh_dono())) with check ((select public.pes_eh_dono()));

insert into public.i3d_marcas (nome)
select distinct trim(marca) from public.i3d_materiais where coalesce(trim(marca), '') <> ''
on conflict (nome) do nothing;
