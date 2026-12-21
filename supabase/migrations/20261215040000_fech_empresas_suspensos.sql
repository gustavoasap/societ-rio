-- Controles mensais: clientes suspensos continuam, mas em aba separada (a função passa a devolver a suspensão)
drop function if exists public.fech_empresas(text);
create function public.fech_empresas(p_departamento text)
returns table (id uuid, codigo integer, razao_social text, cnpj text, status text, data_abertura date,
               data_encerramento date, motivo_encerramento text, regime_tributario text, empresa text,
               parceiro text, link_drive text, responsavel text, suspenso_em date, suspenso_motivo text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.codigo, c.razao_social, c.cnpj, c.status, c.data_abertura, c.data_encerramento,
         c.motivo_encerramento, c.regime_tributario, c.empresa, p.nome, c.link_drive, c.responsavel,
         c.suspenso_em, c.suspenso_motivo
  from public.adm_clientes c
  left join public.soc_parceiros p on p.id = c.parceiro_id
  -- 'cadastros' não é um departamento: portal_tem_acesso_slug só libera para os sócios (administradores)
  where p_departamento in ('contabil', 'fiscal', 'pessoal', 'societario', 'cadastros')
    and public.portal_tem_acesso_slug(p_departamento)
  order by c.codigo;
$$;
revoke execute on function public.fech_empresas(text) from public, anon;
grant execute on function public.fech_empresas(text) to authenticated;
