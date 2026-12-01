-- eSocial sem movimento: último S-1299 já transmitido por outro sistema. O portal envia só as competências
-- seguintes (ex.: até 08/2026 → envia setembro, outubro e novembro).
alter table public.esoc_empresas add column if not exists s1299_enviados_ate date
  check (s1299_enviados_ate is null or extract(day from s1299_enviados_ate) = 1);
