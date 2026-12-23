-- Só o dono do portal troca o nome e a posição das ferramentas. Os outros administradores
-- continuam editando o resto (descrição, ícone, situação, link).

-- O e-mail vem do login (auth.users), e não de portal_perfis, que qualquer administrador consegue editar.
create or replace function public.portal_pode_organizar()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.portal_is_admin()
    and exists (select 1 from auth.users u where u.id = auth.uid() and lower(u.email) = 'gustavo.lamartine@asapcont.com');
$$;

revoke execute on function public.portal_pode_organizar() from public, anon;
grant execute on function public.portal_pode_organizar() to authenticated;

create or replace function public.portal_travar_organizacao()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Sem usuário logado = migração ou painel do Supabase
  if auth.uid() is not null and not public.portal_pode_organizar() then
    raise exception 'Só o Gustavo pode mudar o nome e a posição das ferramentas.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.portal_travar_organizacao() from public, anon, authenticated;

drop trigger if exists portal_modulos_travar_organizacao on public.portal_modulos;
create trigger portal_modulos_travar_organizacao
  before update on public.portal_modulos
  for each row when (old.nome is distinct from new.nome or old.ordem is distinct from new.ordem)
  execute function public.portal_travar_organizacao();

-- Grava a posição de todas as ferramentas do departamento de uma vez (ou nenhuma).
-- Roda com as permissões de quem chama: valem as regras de acesso e a trava acima.
create or replace function public.portal_reordenar_modulos(dep uuid, ids uuid[])
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not public.portal_pode_organizar() then
    raise exception 'Só o Gustavo pode mudar o nome e a posição das ferramentas.' using errcode = '42501';
  end if;
  if (select array_agg(m.id order by m.id) from public.portal_modulos m where m.departamento_id = dep)
     is distinct from (select array_agg(i order by i) from unnest(ids) i) then
    raise exception 'As ferramentas deste departamento mudaram. Atualize a página e tente de novo.';
  end if;
  update public.portal_modulos m set ordem = v.pos
  from unnest(ids) with ordinality as v(id, pos)
  where m.id = v.id and m.ordem is distinct from v.pos;
end;
$$;

revoke execute on function public.portal_reordenar_modulos(uuid, uuid[]) from public, anon;
grant execute on function public.portal_reordenar_modulos(uuid, uuid[]) to authenticated;
