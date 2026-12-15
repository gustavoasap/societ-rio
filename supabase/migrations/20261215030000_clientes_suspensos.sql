alter table public.adm_clientes
  add column if not exists suspenso_em date,
  add column if not exists suspenso_motivo text;
comment on column public.adm_clientes.suspenso_em is 'Data da suspensão (cliente com contrato ativo, atendimento suspenso: ex. falta de pagamento). Nulo = não suspenso.';
