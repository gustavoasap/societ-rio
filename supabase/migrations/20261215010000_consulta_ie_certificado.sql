-- Consulta de IE na SEFAZ (api/consulta-ie.ts): o servidor usa o certificado A1 do escritório (esoc_certificado)
-- com o login de quem consulta. O registro é criptografado com uma chave que só existe no servidor.
create policy "administrativo lê certificado do escritório"
  on public.esoc_certificado for select
  using ((select portal_tem_acesso_slug('administrativo'::text)));
