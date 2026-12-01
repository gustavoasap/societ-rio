-- Certificado A1 do escritório para o eSocial, cadastrado pelo portal (inclusive pelo celular), sem precisar
-- mexer nas variáveis da Vercel. O .pfx e a senha chegam ao servidor, que confere e guarda criptografados
-- (AES-256-GCM) com a chave ESOCIAL_CHAVE_CERT, que só existe no servidor: o banco nunca vê a senha aberta.

create table if not exists public.esoc_certificado (
  id integer primary key default 1 check (id = 1),
  iv text not null,
  cifrado text not null,
  cnpj text,
  titular text,
  validade date,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid default auth.uid() references auth.users (id) on delete set null
);

alter table public.esoc_certificado enable row level security;

-- Leitura pelo Departamento Pessoal: o envio roda com o login de quem clicou (o conteúdo é cifrado e só o
-- servidor tem a chave). Gravar, trocar e remover: só administradores.
drop policy if exists "pessoal lê certificado esocial" on public.esoc_certificado;
create policy "pessoal lê certificado esocial" on public.esoc_certificado for select to authenticated
  using ((select public.portal_tem_acesso_slug('pessoal')));
drop policy if exists "admin grava certificado esocial" on public.esoc_certificado;
create policy "admin grava certificado esocial" on public.esoc_certificado for all to authenticated
  using ((select public.portal_is_admin()))
  with check ((select public.portal_is_admin()));
