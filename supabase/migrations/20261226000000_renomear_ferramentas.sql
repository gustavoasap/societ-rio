-- Só o dono do portal troca o nome das ferramentas. Os outros administradores continuam
-- editando o resto (descrição, ícone, ordem, situação, link).

-- O e-mail vem do login (auth.users), e não de portal_perfis, que qualquer administrador consegue editar.
create or replace function public.portal_pode_renomear()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.portal_is_admin()
    and exists (select 1 from auth.users u where u.id = auth.uid() and lower(u.email) = 'gustavo.lamartine@asapcont.com');
$$;

revoke execute on function public.portal_pode_renomear() from public, anon;
grant execute on function public.portal_pode_renomear() to authenticated;

create or replace function public.portal_travar_nome_modulo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Sem usuário logado = migração ou painel do Supabase
  if auth.uid() is not null and not public.portal_pode_renomear() then
    raise exception 'Só o Gustavo pode mudar o nome das ferramentas.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.portal_travar_nome_modulo() from public, anon, authenticated;

drop trigger if exists portal_modulos_travar_nome on public.portal_modulos;
create trigger portal_modulos_travar_nome
  before update on public.portal_modulos
  for each row when (old.nome is distinct from new.nome)
  execute function public.portal_travar_nome_modulo();
