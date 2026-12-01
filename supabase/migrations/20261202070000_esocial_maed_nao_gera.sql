-- Enviados em atraso: competência marcada como "Não gera multa" (ex.: DCTFWeb sem movimento não obrigatória —
-- em geral só a primeira competência sem movimento é exigida). Fica fora da lista, dos totais e da contagem de MAED.
alter table public.esoc_eventos add column if not exists maed_nao_gera boolean not null default false;
