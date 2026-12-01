-- MAED pelo Integra Contador (Serpro): credenciais do contrato (criptografadas pelo servidor, como o certificado) e
-- os dados da notificação lidos do recibo de entrega da DCTFWeb de cada competência transmitida em atraso.

create table if not exists public.esoc_integra (
  id integer primary key default 1 check (id = 1),
  iv text not null,
  cifrado text not null,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid default auth.uid() references auth.users (id) on delete set null
);

alter table public.esoc_integra enable row level security;

-- Leitura pelo Departamento Pessoal (a consulta roda com o login de quem clicou; o conteúdo é cifrado e só o
-- servidor tem a chave). Gravar e remover: só administradores.
drop policy if exists "pessoal lê integra" on public.esoc_integra;
create policy "pessoal lê integra" on public.esoc_integra for select to authenticated
  using ((select public.portal_tem_acesso_slug('pessoal')));
drop policy if exists "admin grava integra" on public.esoc_integra;
create policy "admin grava integra" on public.esoc_integra for all to authenticated
  using ((select public.portal_is_admin()))
  with check ((select public.portal_is_admin()));

alter table public.esoc_eventos add column if not exists maed_vencimento date;
alter table public.esoc_eventos add column if not exists maed_notificacao text;
alter table public.esoc_eventos add column if not exists maed_consultado_em timestamptz;
-- Trecho do recibo onde a MAED aparece (para conferência)
alter table public.esoc_eventos add column if not exists maed_trecho text;
