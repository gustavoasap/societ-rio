-- Solicitações de melhoria do portal (Administrativo, só administradores).
-- Os administradores registram ajustes, erros e ideias de módulos; o Claude lê a lista nas próximas sessões
-- e implementa o que estiver aprovado. Usuários comuns não veem nem enviam.

create table if not exists public.portal_melhorias (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  -- Nome do módulo (de portal_modulos) ou 'Portal (geral)' / 'Novo módulo'
  modulo text not null,
  tipo text not null default 'ajuste' check (tipo in ('ajuste', 'erro', 'nova_funcao', 'novo_modulo')),
  prioridade text not null default 'media' check (prioridade in ('baixa', 'media', 'alta', 'urgente')),
  descricao text not null,
  status text not null default 'nova' check (status in ('nova', 'aprovada', 'em_andamento', 'concluida', 'recusada')),
  -- Retorno de quem atendeu (o que foi feito, PR, motivo da recusa)
  resposta text,
  -- [{ caminho, nome }] no bucket 'melhorias'
  anexos jsonb not null default '[]'::jsonb,
  solicitante_id uuid default auth.uid() references auth.users (id) on delete set null,
  solicitante_email text default (auth.jwt() ->> 'email'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  concluida_em timestamptz
);
create index if not exists portal_melhorias_status_idx on public.portal_melhorias (status, created_at desc);

alter table public.portal_melhorias enable row level security;
drop policy if exists "administradores acessam" on public.portal_melhorias;
create policy "administradores acessam" on public.portal_melhorias for all to authenticated
  using ((select public.portal_is_admin())) with check ((select public.portal_is_admin()));

-- Prints e arquivos das solicitações (privado, só administradores)
insert into storage.buckets (id, name, public, file_size_limit)
values ('melhorias', 'melhorias', false, 10485760)
on conflict (id) do nothing;

drop policy if exists "administradores leem anexos de melhorias" on storage.objects;
create policy "administradores leem anexos de melhorias" on storage.objects
  for select to authenticated using (bucket_id = 'melhorias' and (select public.portal_is_admin()));
drop policy if exists "administradores enviam anexos de melhorias" on storage.objects;
create policy "administradores enviam anexos de melhorias" on storage.objects
  for insert to authenticated with check (bucket_id = 'melhorias' and (select public.portal_is_admin()));
drop policy if exists "administradores excluem anexos de melhorias" on storage.objects;
create policy "administradores excluem anexos de melhorias" on storage.objects
  for delete to authenticated using (bucket_id = 'melhorias' and (select public.portal_is_admin()));

insert into public.portal_modulos (departamento_id, nome, descricao, icone, link, status, ordem, somente_socios)
select d.id, 'Solicitações de melhoria',
       'Peça ajustes, correções e novos módulos do portal, com prints. Só administradores enviam e acompanham.',
       'Lightbulb', '/administrativo/solicitacoes', 'disponivel',
       coalesce((select max(m.ordem) + 1 from public.portal_modulos m where m.departamento_id = d.id), 1), true
from public.portal_departamentos d
where d.slug = 'administrativo'
  and not exists (select 1 from public.portal_modulos m where m.link = '/administrativo/solicitacoes');
