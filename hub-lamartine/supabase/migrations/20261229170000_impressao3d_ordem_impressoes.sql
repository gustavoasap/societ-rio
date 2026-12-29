-- Impressão 3D: ordem manual das impressões do mesmo dia (1 = a primeira do dia).
-- Vazio = na ordem em que foi registrada (depois das já ordenadas).
alter table public.i3d_impressoes add column sequencia integer;
