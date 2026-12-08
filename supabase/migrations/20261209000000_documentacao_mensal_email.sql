-- E-mail da Documentação Mensal: todo dia 1º o escritório pede aos clientes (menos os encerrados) a documentação do mês
-- encerrado. Um único e-mail, enviado pelo Gmail do sócio (Apps Script "App da Web"), para contabil@ com os
-- clientes em cópia oculta. O modelo (assunto, texto, prazo) e a URL do script ficam em adm_config.

-- Histórico dos envios (um por competência; reenviar exige confirmação na tela)
create table if not exists public.adm_doc_mensal_envios (
  id uuid primary key default gen_random_uuid(),
  -- Primeiro dia do mês de referência (ex.: 2026-10-01 = documentação de Outubro/2026)
  competencia date not null,
  enviado_em timestamptz not null default now(),
  enviado_por uuid references auth.users (id) on delete set null,
  enviado_por_email text,
  -- Conta do Gmail que enviou (devolvida pelo script)
  remetente text,
  para text not null,
  cco text[] not null default '{}',
  assunto text not null,
  corpo_html text,
  anexo_nome text,
  data_limite date,
  -- Identificador da mensagem no Gmail (para achar em "Enviados")
  gmail_id text
);

create index if not exists adm_doc_mensal_envios_competencia_idx on public.adm_doc_mensal_envios (competencia desc);

alter table public.adm_doc_mensal_envios enable row level security;

drop policy if exists "sócios leem envios da documentação mensal" on public.adm_doc_mensal_envios;
create policy "sócios leem envios da documentação mensal" on public.adm_doc_mensal_envios
  for select to authenticated using ((select public.portal_is_admin()));

drop policy if exists "sócios registram envios da documentação mensal" on public.adm_doc_mensal_envios;
create policy "sócios registram envios da documentação mensal" on public.adm_doc_mensal_envios
  for insert to authenticated with check ((select public.portal_is_admin()));

-- Anexo padrão (Relação de Documentos Mensais em PDF)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documentacao-mensal', 'documentacao-mensal', false, 15728640, array['application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "sócios leem o anexo da documentação mensal" on storage.objects;
create policy "sócios leem o anexo da documentação mensal" on storage.objects
  for select to authenticated using (bucket_id = 'documentacao-mensal' and (select public.portal_is_admin()));

drop policy if exists "sócios enviam o anexo da documentação mensal" on storage.objects;
create policy "sócios enviam o anexo da documentação mensal" on storage.objects
  for insert to authenticated with check (bucket_id = 'documentacao-mensal' and (select public.portal_is_admin()));

drop policy if exists "sócios trocam o anexo da documentação mensal" on storage.objects;
create policy "sócios trocam o anexo da documentação mensal" on storage.objects
  for update to authenticated using (bucket_id = 'documentacao-mensal' and (select public.portal_is_admin()));

drop policy if exists "sócios excluem o anexo da documentação mensal" on storage.objects;
create policy "sócios excluem o anexo da documentação mensal" on storage.objects
  for delete to authenticated using (bucket_id = 'documentacao-mensal' and (select public.portal_is_admin()));

-- Ferramenta no Administrativo (só sócios: o e-mail sai do Gmail do sócio)
insert into public.portal_modulos (departamento_id, nome, descricao, icone, link, status, ordem, somente_socios)
select d.id, 'E-mail da Documentação Mensal',
       'Todo dia 1º: pede a todos os clientes, menos os encerrados (em cópia oculta), a documentação do mês encerrado, pelo seu Gmail. Confira remetente, destinatários, texto e anexo antes de enviar.',
       'Send', '/administrativo/documentacao-mensal', 'disponivel',
       coalesce((select max(m.ordem) + 1 from public.portal_modulos m where m.departamento_id = d.id), 1), true
from public.portal_departamentos d
where d.slug = 'administrativo'
  and not exists (select 1 from public.portal_modulos m where m.link = '/administrativo/documentacao-mensal');
