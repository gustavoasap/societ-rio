-- Alteração de MEI: etapas no mesmo fluxo dos Processos Societários
-- (Viabilidade → DBE → Registro → CCMEI → Comunicado ao cliente), com o número de protocolo de cada uma.

alter table public.soc_alteracoes_mei
  add column if not exists status_dbe text not null default 'pendente',
  add column if not exists status_registro text not null default 'pendente_envio',
  add column if not exists numero_viabilidade text,
  add column if not exists numero_dbe text,
  add column if not exists numero_registro text;

alter table public.soc_alteracoes_mei
  drop column if exists status_documentos,
  drop column if exists status_portal,
  drop column if exists status_inscricoes;
