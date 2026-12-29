-- Impressão 3D: tipos de impressão cadastráveis (para vender, falhou, teste, uso próprio, presente...).
-- Cada tipo diz se as peças vão para venda (entram no estoque de peças prontas) e, se não forem
-- vendidas, se o filamento entra como custo na DRE (linha com o nome do tipo) ou fica fora do resultado.

create table public.i3d_tipos_impressao (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  vende boolean not null default false,
  conta_custo boolean not null default true,
  -- tipos que vêm prontos (não podem ser excluídos): ok, falha, teste, uso_proprio
  chave text unique,
  ordem int not null default 100,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
alter table public.i3d_tipos_impressao enable row level security;
create policy "somente o dono" on public.i3d_tipos_impressao for all to authenticated using ((select public.pes_eh_dono())) with check ((select public.pes_eh_dono()));

insert into public.i3d_tipos_impressao (nome, vende, conta_custo, chave, ordem) values
  ('Para vender', true, true, 'ok', 0),
  ('Falhou', false, true, 'falha', 1),
  ('Teste / descarte', false, true, 'teste', 2),
  ('Uso próprio', false, true, 'uso_proprio', 3),
  ('Presente', false, true, null, 4);

-- a impressão passa a apontar para o tipo; "resultado" fica só por compatibilidade
alter table public.i3d_impressoes add column tipo_id uuid references public.i3d_tipos_impressao (id) on delete restrict;
update public.i3d_impressoes i set tipo_id = t.id from public.i3d_tipos_impressao t where t.chave = i.resultado;
create index i3d_impressoes_tipo on public.i3d_impressoes (tipo_id);
alter table public.i3d_impressoes drop constraint if exists i3d_impressoes_resultado_check;
alter table public.i3d_impressoes drop constraint if exists i3d_impressoes_projeto_obrigatorio;
alter table public.i3d_impressoes alter column resultado drop not null;
