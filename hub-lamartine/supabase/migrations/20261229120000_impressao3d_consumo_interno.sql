-- Impressão 3D: impressões de teste/descarte e de uso próprio (ferramentas que não serão vendidas).
-- O filamento sai do estoque e vira custo na DRE, sem gerar peça pronta para vender.
-- Nesses casos o projeto é opcional (ex.: cubo de calibração).

alter table public.i3d_impressoes drop constraint if exists i3d_impressoes_resultado_check;
alter table public.i3d_impressoes add constraint i3d_impressoes_resultado_check check (resultado in ('ok', 'falha', 'teste', 'uso_proprio'));
alter table public.i3d_impressoes alter column projeto_id drop not null;
alter table public.i3d_impressoes add constraint i3d_impressoes_projeto_obrigatorio check (projeto_id is not null or resultado in ('teste', 'uso_proprio'));
