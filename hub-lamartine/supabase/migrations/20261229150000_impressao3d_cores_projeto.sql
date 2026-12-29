-- Impressão 3D: o projeto guarda as cores (Cor 1, Cor 2...) com os gramas de cada uma, sem precisar
-- fixar o filamento. O filamento de cada cor é escolhido ao registrar a impressão (é ele que baixa o estoque).
alter table public.i3d_projeto_materiais alter column material_id drop not null;
