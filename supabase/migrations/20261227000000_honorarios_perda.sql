-- Honorário não recebido lançado como perda: sai do "em aberto" e da inadimplência, mas fica registrado
-- (data e motivo). Desfazer a perda volta o mês para em aberto.
alter table public.adm_hon_mensal add column if not exists perda_em date;
alter table public.adm_hon_mensal add column if not exists perda_motivo text;
