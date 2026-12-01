-- Empresa que saiu do MEI para o Simples: data do desenquadramento. O eSocial começa nesse mês, como Simples
-- Nacional (classTrib 01), e a empresa não é ocultada pela opção "Desconsiderar MEI".
alter table public.esoc_empresas add column if not exists desenquadramento_mei date
  check (desenquadramento_mei is null or extract(day from desenquadramento_mei) = 1);
