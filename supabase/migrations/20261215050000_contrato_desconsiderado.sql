alter table public.adm_clientes add column if not exists contrato_desconsiderado boolean not null default false;
comment on column public.adm_clientes.contrato_desconsiderado is 'Contrato Social desconsiderado: não entra nos avisos/filtros de "sem Contrato Social"';
