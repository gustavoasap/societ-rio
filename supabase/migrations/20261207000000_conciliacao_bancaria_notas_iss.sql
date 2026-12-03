-- ISSQN de cada nota importada: o pagamento/recebimento pode vir líquido também do ISS (quando retido).
alter table public.cb_notas add column if not exists iss numeric(15, 2) not null default 0;
