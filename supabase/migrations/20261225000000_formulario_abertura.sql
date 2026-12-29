-- Formulário de Abertura de Empresa (departamento Societário)
-- O escritório monta formulários (seções e perguntas) e envia UM link por formulário para todos os clientes novos.
-- Isolamento: a página pública (anon) não lê nenhuma tabela. Ela só chama soc_form_abrir (perguntas), soc_form_iniciar
-- (cria um envio com id aleatório, que é a pasta dos anexos) e soc_form_enviar (grava uma única vez). Nenhuma função
-- devolve respostas, então um cliente não consegue ver as de outro.
-- As respostas só são lidas por quem está em soc_form_leitores (nem os demais administradores leem).

create table if not exists public.soc_formularios (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(trim(nome)) > 0),
  descricao text not null default '',
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  ativo boolean not null default true,
  estrutura jsonb not null check (jsonb_typeof(estrutura -> 'secoes') = 'array'),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.soc_form_respostas (
  id uuid primary key default gen_random_uuid(),
  formulario_id uuid not null references public.soc_formularios (id) on delete restrict,
  nome_cliente text not null default '',
  -- Cópia das perguntas no momento do envio: a resposta continua legível se o formulário mudar
  estrutura jsonb,
  respostas jsonb,
  created_at timestamptz not null default now(),
  -- Vazio = envio iniciado e não concluído
  enviado_em timestamptz,
  visto_em timestamptz
);
create index if not exists soc_form_respostas_form_idx on public.soc_form_respostas (formulario_id, enviado_em desc);

-- Quem pode ver as respostas
create table if not exists public.soc_form_leitores (
  user_id uuid primary key references public.portal_perfis (user_id) on delete cascade,
  created_at timestamptz not null default now()
);

drop trigger if exists soc_formularios_updated_at on public.soc_formularios;
create trigger soc_formularios_updated_at
  before update on public.soc_formularios
  for each row execute function public.soc_set_updated_at();

create or replace function public.soc_form_pode_ler()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.soc_form_leitores l
    join public.portal_perfis p on p.user_id = l.user_id and p.ativo
    where l.user_id = auth.uid()
  );
$$;
revoke execute on function public.soc_form_pode_ler() from public, anon;
grant execute on function public.soc_form_pode_ler() to authenticated;

alter table public.soc_formularios enable row level security;
alter table public.soc_form_respostas enable row level security;
alter table public.soc_form_leitores enable row level security;

revoke all on public.soc_formularios, public.soc_form_respostas, public.soc_form_leitores from anon;
revoke all on public.soc_form_respostas, public.soc_form_leitores from authenticated;
grant select, delete on public.soc_form_respostas to authenticated;
grant update (visto_em) on public.soc_form_respostas to authenticated;
grant select, insert, delete on public.soc_form_leitores to authenticated;

drop policy if exists "societário acessa formulários" on public.soc_formularios;
create policy "societário acessa formulários" on public.soc_formularios
  for all to authenticated
  using ((select public.portal_tem_acesso_slug('societario')))
  with check ((select public.portal_tem_acesso_slug('societario')));

drop policy if exists "leitores veem respostas" on public.soc_form_respostas;
create policy "leitores veem respostas" on public.soc_form_respostas
  for select to authenticated using ((select public.soc_form_pode_ler()));
drop policy if exists "leitores marcam respostas" on public.soc_form_respostas;
create policy "leitores marcam respostas" on public.soc_form_respostas
  for update to authenticated using ((select public.soc_form_pode_ler())) with check ((select public.soc_form_pode_ler()));
drop policy if exists "leitores excluem respostas" on public.soc_form_respostas;
create policy "leitores excluem respostas" on public.soc_form_respostas
  for delete to authenticated using ((select public.soc_form_pode_ler()));

-- Só um leitor que também é administrador libera ou retira outras pessoas (e não retira a si mesmo)
drop policy if exists "leitores veem a lista" on public.soc_form_leitores;
create policy "leitores veem a lista" on public.soc_form_leitores
  for select to authenticated using ((select public.soc_form_pode_ler()));
drop policy if exists "leitor administrador libera" on public.soc_form_leitores;
create policy "leitor administrador libera" on public.soc_form_leitores
  for insert to authenticated with check ((select public.soc_form_pode_ler()) and (select public.portal_is_admin()));
drop policy if exists "leitor administrador retira" on public.soc_form_leitores;
create policy "leitor administrador retira" on public.soc_form_leitores
  for delete to authenticated using ((select public.soc_form_pode_ler()) and (select public.portal_is_admin()) and user_id <> (select auth.uid()));

-- ---------- página pública ----------

-- Perguntas do formulário e as atividades atuais dos blocos do Gerador de Objeto Social usados nele
create or replace function public.soc_form_abrir(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  f public.soc_formularios;
begin
  select * into f from public.soc_formularios x where x.token = p_token and x.ativo;
  if f.id is null then
    raise exception 'Este formulário não está disponível. Peça um novo link à ASAP.' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'nome', f.nome,
    'descricao', f.descricao,
    'estrutura', f.estrutura,
    'blocos', coalesce((
      select jsonb_object_agg(b.id, jsonb_build_object('nome', b.nome, 'cnae_principal', b.cnae_principal, 'cnaes_secundarios', b.cnaes_secundarios, 'objeto', o.texto))
        from public.soc_blocos_cnae b
        left join public.soc_objetos_sociais o on o.id = b.objeto_social_id
       where b.id::text in (select v #>> '{}' from jsonb_path_query(f.estrutura, '$.secoes[*].perguntas[*].blocoId') v)
    ), '{}'::jsonb)
  );
end;
$$;

-- Abre um envio. O id devolvido só é conhecido por este cliente e serve de pasta para os anexos dele.
create or replace function public.soc_form_iniciar(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_form uuid;
  v_id uuid;
begin
  select x.id into v_form from public.soc_formularios x where x.token = p_token and x.ativo;
  if v_form is null then
    raise exception 'Este formulário não está disponível. Peça um novo link à ASAP.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.soc_form_respostas r where r.formulario_id = v_form and r.created_at > now() - interval '1 hour') >= 200 then
    raise exception 'Muitos envios neste momento. Tente de novo em alguns minutos.' using errcode = 'P0001';
  end if;
  insert into public.soc_form_respostas (formulario_id) values (v_form) returning id into v_id;
  return v_id;
end;
$$;

-- Grava as respostas uma única vez; depois disso o envio não pode mais ser alterado pelo link
create or replace function public.soc_form_enviar(p_token text, p_id uuid, p_nome text, p_estrutura jsonb, p_respostas jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if length(trim(coalesce(p_nome, ''))) < 3 then
    raise exception 'Informe o nome completo.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_respostas) is distinct from 'object' or jsonb_typeof(p_estrutura -> 'secoes') is distinct from 'array'
     or length(p_respostas::text) > 500000 or length(p_estrutura::text) > 500000 then
    raise exception 'Não foi possível ler as respostas. Tente de novo.' using errcode = 'P0001';
  end if;
  -- Repetir o mesmo envio (ex.: a internet caiu na resposta) não é erro nem grava de novo
  if exists (select 1 from public.soc_form_respostas r join public.soc_formularios f on f.id = r.formulario_id
              where r.id = p_id and f.token = p_token and r.enviado_em is not null) then
    return true;
  end if;
  update public.soc_form_respostas r
     set nome_cliente = left(trim(p_nome), 200), estrutura = p_estrutura, respostas = p_respostas, enviado_em = now()
    from public.soc_formularios f
   where r.id = p_id and f.id = r.formulario_id and f.token = p_token and f.ativo
     and r.enviado_em is null and r.created_at > now() - interval '1 day';
  if not found then
    raise exception 'O envio expirou. Atualize a página e envie de novo.' using errcode = 'P0001';
  end if;
  return true;
end;
$$;

-- A pasta aceita anexos só enquanto o envio está aberto, com limite de arquivos
create or replace function public.soc_form_pasta_aberta(p_pasta text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.soc_form_respostas r
                  where r.id::text = p_pasta and r.enviado_em is null and r.created_at > now() - interval '1 day')
     and (select count(*) from storage.objects o where o.bucket_id = 'abertura-empresa' and o.name like p_pasta || '/%') < 200;
$$;

revoke execute on function public.soc_form_abrir(text), public.soc_form_iniciar(text), public.soc_form_enviar(text, uuid, text, jsonb, jsonb), public.soc_form_pasta_aberta(text) from public;
grant execute on function public.soc_form_abrir(text), public.soc_form_iniciar(text), public.soc_form_enviar(text, uuid, text, jsonb, jsonb), public.soc_form_pasta_aberta(text) to anon, authenticated;

-- ---------- anexos (RG, CNH, comprovantes): bucket privado, uma pasta por envio ----------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('abertura-empresa', 'abertura-empresa', false, 15728640, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "cliente envia anexo do formulário" on storage.objects;
create policy "cliente envia anexo do formulário" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'abertura-empresa' and public.soc_form_pasta_aberta((storage.foldername(name))[1]));
drop policy if exists "leitores veem anexos do formulário" on storage.objects;
create policy "leitores veem anexos do formulário" on storage.objects for select to authenticated
  using (bucket_id = 'abertura-empresa' and (select public.soc_form_pode_ler()));
drop policy if exists "leitores excluem anexos do formulário" on storage.objects;
create policy "leitores excluem anexos do formulário" on storage.objects for delete to authenticated
  using (bucket_id = 'abertura-empresa' and (select public.soc_form_pode_ler()));

-- ---------- atalho no portal e formulários iniciais ----------

insert into public.portal_modulos (departamento_id, nome, descricao, icone, link, status, ordem)
select d.id, 'Formulário - Abertura de Empresa', 'Monte formulários para clientes novos, envie um link único e veja as respostas e os documentos separados por cliente.', 'ClipboardList', '/societario/formulario-abertura', 'disponivel', 2
from public.portal_departamentos d
where d.slug = 'societario'
  and not exists (select 1 from public.portal_modulos m where m.link = '/societario/formulario-abertura');

insert into public.soc_formularios (nome, descricao, estrutura)
select 'Formulário ASAP - Abertura de Empresa', 'Preencha os dados abaixo para iniciarmos a abertura da sua empresa.', $json${
 "identificacao": {
  "titulo": "Identificação",
  "rotulo": "Nome Completo - Cliente",
  "ajuda": "Informe o seu nome, mesmo que a empresa seja aberta em nome de outra pessoa."
 },
 "secoes": [
  {
   "id": "empresa",
   "titulo": "Informações da Empresa",
   "perguntas": [
    {
     "id": "natureza",
     "tipo": "selecionar",
     "rotulo": "Natureza Jurídica",
     "obrigatoria": true,
     "papel": "natureza",
     "opcoes": [
      "Empresário Individual",
      "Sociedade Empresária Limitada"
     ],
     "ajuda": "A Sociedade Empresária Limitada (LTDA) pode ter um ou mais sócios. O Empresário Individual tem um único titular."
    },
    {
     "id": "razao_social",
     "tipo": "razao_social",
     "rotulo": "Razão Social (Nome da Empresa)",
     "obrigatoria": true
    },
    {
     "id": "nome_fantasia",
     "tipo": "texto",
     "rotulo": "Nome Fantasia (Nome Comum da Empresa)",
     "obrigatoria": true
    },
    {
     "id": "capital_social",
     "tipo": "moeda",
     "rotulo": "Capital Social",
     "obrigatoria": true,
     "ajuda": "Valor que será aportado inicialmente na empresa."
    },
    {
     "id": "porte",
     "tipo": "selecionar",
     "rotulo": "Porte da Empresa",
     "obrigatoria": true,
     "opcoes": [
      "Microempresa (ME)",
      "Empresa de Pequeno Porte (EPP)",
      "Demais",
      "Não sei, preciso de orientação"
     ]
    },
    {
     "id": "endereco_empresa",
     "tipo": "endereco",
     "rotulo": "Endereço da empresa",
     "obrigatoria": true,
     "iptu": true
    },
    {
     "id": "atividades",
     "tipo": "atividades",
     "rotulo": "Atividades da empresa",
     "obrigatoria": true,
     "ajuda": "Escreva com as suas palavras o que a empresa vai fazer. Os CNAEs são sugeridos automaticamente e a nossa equipe confere."
    },
    {
     "id": "telefone_empresa",
     "tipo": "telefone",
     "rotulo": "Telefone da Empresa",
     "obrigatoria": true
    },
    {
     "id": "email_empresa",
     "tipo": "email",
     "rotulo": "E-mail da Empresa",
     "obrigatoria": true,
     "ajuda": "Sugestão: crie um e-mail diferente do seu e-mail pessoal."
    },
    {
     "id": "num_socios",
     "tipo": "numero",
     "rotulo": "Número de Sócios",
     "obrigatoria": true,
     "papel": "num_socios",
     "min": 1,
     "max": 20,
     "ajuda": "Para cada sócio será aberta uma seção de informações pessoais."
    }
   ]
  },
  {
   "id": "pessoal",
   "titulo": "Informações Pessoais",
   "repetirPor": "num_socios",
   "rotuloItem": "Sócio",
   "avisoVarias": "O primeiro sócio a ser preenchido será o Responsável Legal perante o CNPJ.",
   "perguntas": [
    {
     "id": "qualificacao",
     "tipo": "selecionar",
     "rotulo": "Qualificação",
     "obrigatoria": true,
     "opcoes": [
      "Sócio-Administrador",
      "Sócio",
      "Administrador"
     ]
    },
    {
     "id": "nome_socio",
     "tipo": "texto",
     "rotulo": "Nome Completo (conforme documento)",
     "obrigatoria": true,
     "papel": "nome_socio"
    },
    {
     "id": "cpf",
     "tipo": "cpf",
     "rotulo": "CPF",
     "obrigatoria": true
    },
    {
     "id": "naturalidade",
     "tipo": "texto",
     "rotulo": "Naturalidade",
     "obrigatoria": true,
     "ajuda": "Cidade e estado onde nasceu. Ex.: São Paulo/SP"
    },
    {
     "id": "sexo",
     "tipo": "escolha",
     "rotulo": "Sexo",
     "obrigatoria": true,
     "opcoes": [
      "Feminino",
      "Masculino"
     ]
    },
    {
     "id": "cor_raca",
     "tipo": "selecionar",
     "rotulo": "Cor ou Raça",
     "obrigatoria": true,
     "opcoes": [
      "Branca",
      "Preta",
      "Parda",
      "Amarela",
      "Indígena",
      "Prefiro não informar"
     ]
    },
    {
     "id": "nascimento",
     "tipo": "data",
     "rotulo": "Data de Nascimento",
     "obrigatoria": true
    },
    {
     "id": "profissao",
     "tipo": "texto",
     "rotulo": "Profissão",
     "obrigatoria": true
    },
    {
     "id": "escolaridade",
     "tipo": "selecionar",
     "rotulo": "Grau de Escolaridade",
     "obrigatoria": true,
     "opcoes": [
      "Sem instrução",
      "Fundamental incompleto",
      "Fundamental completo",
      "Médio incompleto",
      "Médio completo",
      "Superior incompleto",
      "Superior completo",
      "Pós-graduação",
      "Mestrado",
      "Doutorado"
     ]
    },
    {
     "id": "nome_mae",
     "tipo": "texto",
     "rotulo": "Nome Completo da Mãe",
     "obrigatoria": true
    },
    {
     "id": "nome_pai",
     "tipo": "texto",
     "rotulo": "Nome Completo do Pai",
     "obrigatoria": false,
     "ajuda": "Deixe em branco se não constar no documento."
    },
    {
     "id": "rg",
     "tipo": "arquivo",
     "rotulo": "RG",
     "obrigatoria": true,
     "ajuda": "Anexe frente e verso."
    },
    {
     "id": "cnh",
     "tipo": "arquivo",
     "rotulo": "CNH",
     "obrigatoria": false,
     "ajuda": "Anexe se tiver."
    },
    {
     "id": "estado_civil",
     "tipo": "selecionar",
     "rotulo": "Estado Civil",
     "obrigatoria": true,
     "opcoes": [
      "Solteiro(a)",
      "Casado(a)",
      "União estável",
      "Separado(a)",
      "Divorciado(a)",
      "Viúvo(a)"
     ]
    },
    {
     "id": "regime_bens",
     "tipo": "selecionar",
     "rotulo": "Regime de Bens",
     "obrigatoria": true,
     "condicao": {
      "perguntaId": "estado_civil",
      "operador": "igual",
      "valores": [
       "Casado(a)"
      ]
     },
     "opcoes": [
      "Comunhão parcial de bens",
      "Comunhão universal de bens",
      "Separação total de bens",
      "Separação obrigatória de bens",
      "Participação final nos aquestos"
     ]
    },
    {
     "id": "cpf_conjuge",
     "tipo": "cpf",
     "rotulo": "CPF do Cônjuge",
     "obrigatoria": true,
     "condicao": {
      "perguntaId": "estado_civil",
      "operador": "igual",
      "valores": [
       "Casado(a)"
      ]
     }
    },
    {
     "id": "nome_conjuge",
     "tipo": "texto",
     "rotulo": "Nome Completo do Cônjuge",
     "obrigatoria": true,
     "condicao": {
      "perguntaId": "estado_civil",
      "operador": "igual",
      "valores": [
       "Casado(a)"
      ]
     }
    },
    {
     "id": "endereco_pessoal",
     "tipo": "endereco",
     "rotulo": "Endereço pessoal",
     "obrigatoria": true
    },
    {
     "id": "comprovante",
     "tipo": "arquivo",
     "rotulo": "Comprovante de Endereço",
     "obrigatoria": true
    }
   ]
  }
 ]
}$json$::jsonb
where not exists (select 1 from public.soc_formularios where nome = 'Formulário ASAP - Abertura de Empresa');

-- As atividades vêm do bloco "CNAEs WAY" do Gerador de Objeto Social (sem o bloco, a pergunta fica aberta)
insert into public.soc_formularios (nome, descricao, estrutura)
select 'Formulário Way|ASAP - Abertura de Empresa', 'Preencha os dados abaixo para iniciarmos a abertura da sua empresa.',
  replace($json${
 "identificacao": {
  "titulo": "Identificação",
  "rotulo": "Nome Completo",
  "ajuda": "Informe o seu nome, mesmo que a empresa seja aberta em nome de outra pessoa."
 },
 "secoes": [
  {
   "id": "empresa",
   "titulo": "Informações da Empresa",
   "perguntas": [
    {
     "id": "natureza",
     "tipo": "selecionar",
     "rotulo": "Natureza Jurídica",
     "obrigatoria": true,
     "papel": "natureza",
     "opcoes": [
      "Empresário Individual",
      "Sociedade Empresária Limitada"
     ],
     "ajuda": "A Sociedade Empresária Limitada (LTDA) pode ter um ou mais sócios. O Empresário Individual tem um único titular."
    },
    {
     "id": "razao_social",
     "tipo": "razao_social",
     "rotulo": "Razão Social (Nome da Empresa)",
     "obrigatoria": true
    },
    {
     "id": "nome_fantasia",
     "tipo": "texto",
     "rotulo": "Nome Fantasia (Nome Comum da Empresa)",
     "obrigatoria": true
    },
    {
     "id": "capital_social",
     "tipo": "moeda",
     "rotulo": "Capital Social",
     "obrigatoria": true,
     "ajuda": "Valor que será aportado inicialmente na empresa."
    },
    {
     "id": "porte",
     "tipo": "selecionar",
     "rotulo": "Porte da Empresa",
     "obrigatoria": true,
     "opcoes": [
      "Microempresa (ME)",
      "Empresa de Pequeno Porte (EPP)",
      "Demais",
      "Não sei, preciso de orientação"
     ]
    },
    {
     "id": "endereco_empresa",
     "tipo": "endereco",
     "rotulo": "Endereço da empresa",
     "obrigatoria": true,
     "iptu": true,
     "enderecoFixo": {
      "rotulo": "Endereço WAY",
      "rotuloComplemento": "Box",
      "cep": "05095-000",
      "logradouro": "Rua Camacam",
      "numero": "249",
      "bairro": "Vila Anastácio",
      "cidade": "São Paulo",
      "uf": "SP"
     },
     "ajuda": "Escolha o endereço WAY e informe o seu Box, ou preencha outro endereço."
    },
    {
     "id": "atividades",
     "tipo": "atividades",
     "rotulo": "Atividades da empresa",
     "obrigatoria": true,
     "ajuda": "Estas são as atividades padrão WAY. Se precisar de mais alguma, escolha \"Sim\" e escreva com as suas palavras.",
     "blocoId": "__BLOCO_WAY__"
    },
    {
     "id": "telefone_empresa",
     "tipo": "telefone",
     "rotulo": "Telefone da Empresa",
     "obrigatoria": true
    },
    {
     "id": "email_empresa",
     "tipo": "email",
     "rotulo": "E-mail da Empresa",
     "obrigatoria": true,
     "ajuda": "Sugestão: crie um e-mail diferente do seu e-mail pessoal."
    },
    {
     "id": "num_socios",
     "tipo": "numero",
     "rotulo": "Número de Sócios",
     "obrigatoria": true,
     "papel": "num_socios",
     "min": 1,
     "max": 20,
     "ajuda": "Para cada sócio será aberta uma seção de informações pessoais."
    }
   ]
  },
  {
   "id": "pessoal",
   "titulo": "Informações Pessoais",
   "repetirPor": "num_socios",
   "rotuloItem": "Sócio",
   "avisoVarias": "O primeiro sócio a ser preenchido será o Responsável Legal perante o CNPJ.",
   "perguntas": [
    {
     "id": "qualificacao",
     "tipo": "selecionar",
     "rotulo": "Qualificação",
     "obrigatoria": true,
     "opcoes": [
      "Sócio-Administrador",
      "Sócio",
      "Administrador"
     ]
    },
    {
     "id": "nome_socio",
     "tipo": "texto",
     "rotulo": "Nome Completo (conforme documento)",
     "obrigatoria": true,
     "papel": "nome_socio"
    },
    {
     "id": "cpf",
     "tipo": "cpf",
     "rotulo": "CPF",
     "obrigatoria": true
    },
    {
     "id": "naturalidade",
     "tipo": "texto",
     "rotulo": "Naturalidade",
     "obrigatoria": true,
     "ajuda": "Cidade e estado onde nasceu. Ex.: São Paulo/SP"
    },
    {
     "id": "sexo",
     "tipo": "escolha",
     "rotulo": "Sexo",
     "obrigatoria": true,
     "opcoes": [
      "Feminino",
      "Masculino"
     ]
    },
    {
     "id": "cor_raca",
     "tipo": "selecionar",
     "rotulo": "Cor ou Raça",
     "obrigatoria": true,
     "opcoes": [
      "Branca",
      "Preta",
      "Parda",
      "Amarela",
      "Indígena",
      "Prefiro não informar"
     ]
    },
    {
     "id": "nascimento",
     "tipo": "data",
     "rotulo": "Data de Nascimento",
     "obrigatoria": true
    },
    {
     "id": "profissao",
     "tipo": "texto",
     "rotulo": "Profissão",
     "obrigatoria": true
    },
    {
     "id": "escolaridade",
     "tipo": "selecionar",
     "rotulo": "Grau de Escolaridade",
     "obrigatoria": true,
     "opcoes": [
      "Sem instrução",
      "Fundamental incompleto",
      "Fundamental completo",
      "Médio incompleto",
      "Médio completo",
      "Superior incompleto",
      "Superior completo",
      "Pós-graduação",
      "Mestrado",
      "Doutorado"
     ]
    },
    {
     "id": "nome_mae",
     "tipo": "texto",
     "rotulo": "Nome Completo da Mãe",
     "obrigatoria": true
    },
    {
     "id": "nome_pai",
     "tipo": "texto",
     "rotulo": "Nome Completo do Pai",
     "obrigatoria": false,
     "ajuda": "Deixe em branco se não constar no documento."
    },
    {
     "id": "rg",
     "tipo": "arquivo",
     "rotulo": "RG",
     "obrigatoria": true,
     "ajuda": "Anexe frente e verso."
    },
    {
     "id": "cnh",
     "tipo": "arquivo",
     "rotulo": "CNH",
     "obrigatoria": false,
     "ajuda": "Anexe se tiver."
    },
    {
     "id": "estado_civil",
     "tipo": "selecionar",
     "rotulo": "Estado Civil",
     "obrigatoria": true,
     "opcoes": [
      "Solteiro(a)",
      "Casado(a)",
      "União estável",
      "Separado(a)",
      "Divorciado(a)",
      "Viúvo(a)"
     ]
    },
    {
     "id": "regime_bens",
     "tipo": "selecionar",
     "rotulo": "Regime de Bens",
     "obrigatoria": true,
     "condicao": {
      "perguntaId": "estado_civil",
      "operador": "igual",
      "valores": [
       "Casado(a)"
      ]
     },
     "opcoes": [
      "Comunhão parcial de bens",
      "Comunhão universal de bens",
      "Separação total de bens",
      "Separação obrigatória de bens",
      "Participação final nos aquestos"
     ]
    },
    {
     "id": "cpf_conjuge",
     "tipo": "cpf",
     "rotulo": "CPF do Cônjuge",
     "obrigatoria": true,
     "condicao": {
      "perguntaId": "estado_civil",
      "operador": "igual",
      "valores": [
       "Casado(a)"
      ]
     }
    },
    {
     "id": "nome_conjuge",
     "tipo": "texto",
     "rotulo": "Nome Completo do Cônjuge",
     "obrigatoria": true,
     "condicao": {
      "perguntaId": "estado_civil",
      "operador": "igual",
      "valores": [
       "Casado(a)"
      ]
     }
    },
    {
     "id": "endereco_pessoal",
     "tipo": "endereco",
     "rotulo": "Endereço pessoal",
     "obrigatoria": true
    },
    {
     "id": "comprovante",
     "tipo": "arquivo",
     "rotulo": "Comprovante de Endereço",
     "obrigatoria": true
    }
   ]
  }
 ]
}$json$, '__BLOCO_WAY__', coalesce((select b.id::text from public.soc_blocos_cnae b where b.nome = 'CNAEs WAY' order by b.created_at limit 1), ''))::jsonb
where not exists (select 1 from public.soc_formularios where nome = 'Formulário Way|ASAP - Abertura de Empresa');

-- Depois de rodar, libere quem pode ver as respostas (só na primeira vez), trocando o e-mail:
--   insert into public.soc_form_leitores (user_id) select user_id from public.portal_perfis where email = 'seu-email@asapcont.com';
