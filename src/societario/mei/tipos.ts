// Alteração de MEI: tipos, opções, etapas e regras (sem dependência de tela, para testar)

export type StatusAlteracaoMei = 'pendente' | 'andamento' | 'concluido' | 'desistiu'

export type ItemAlteracao = 'razao_social' | 'nome_fantasia' | 'cnaes' | 'objeto' | 'endereco' | 'forma_atuacao' | 'contato' | 'outros'

export type CampoEtapaMei = 'status_documentos' | 'status_viabilidade' | 'status_portal' | 'status_ccmei' | 'status_inscricoes' | 'status_cliente'

/** Dados do Cartão CNPJ no momento do pedido (antes da alteração). */
export interface DadosAtuaisMei {
  razao_social: string | null
  nome_fantasia: string | null
  cnae_principal: string | null
  cnaes_secundarios: string[]
  endereco: string | null
  email: string | null
  telefone: string | null
  mei: boolean | null
  situacao: string | null
  consultado_em: string
  fonte: string
}

export interface AlteracaoMei {
  id: string
  cliente_id: string
  status: StatusAlteracaoMei
  data_inicio: string
  data_conclusao: string | null
  itens: ItemAlteracao[]
  atual: DadosAtuaisMei | null
  nova_razao_social: string | null
  novo_nome_fantasia: string | null
  cnae_principal: string | null
  cnaes_secundarios: string[]
  objeto_social: string | null
  cep: string | null
  logradouro: string | null
  numero: string | null
  complemento: string | null
  bairro: string | null
  municipio: string | null
  uf: string | null
  formas_atuacao: string[]
  email: string | null
  telefone: string | null
  outros_descricao: string | null
  status_documentos: string
  status_viabilidade: string
  status_portal: string
  status_ccmei: string
  status_inscricoes: string
  status_cliente: string
  observacoes: string | null
  created_at?: string
  updated_at?: string
}

export interface ClienteMei {
  id: string
  codigo: number
  cnpj: string | null
  razao_social: string
  nome_fantasia: string | null
  status: 'pendente' | 'assinado' | 'encerrado'
  regime_tributario: string | null
  endereco: string | null
  email: string | null
  telefone: string | null
}

type Opcao = { value: string; label: string }

export const STATUS_ALTERACAO: Opcao[] = [
  { value: 'pendente', label: 'Pendente de Início' },
  { value: 'andamento', label: 'Em andamento' },
  { value: 'concluido', label: 'Concluído' },
  { value: 'desistiu', label: 'Desistiu' },
]

export const ITENS_ALTERACAO: { value: ItemAlteracao; label: string; dica: string }[] = [
  { value: 'razao_social', label: 'Nome empresarial (razão social)', dica: 'Novo nome empresarial do MEI' },
  { value: 'nome_fantasia', label: 'Nome fantasia', dica: 'Nome de fachada / título do estabelecimento' },
  { value: 'cnaes', label: 'CNAEs / ocupações', dica: 'Atividade principal e secundárias' },
  { value: 'objeto', label: 'Objeto (descrição das atividades)', dica: 'Texto que descreve o que a empresa faz' },
  { value: 'endereco', label: 'Endereço', dica: 'Mudança de endereço comercial' },
  { value: 'forma_atuacao', label: 'Forma de atuação', dica: 'Estabelecimento fixo, internet, porta a porta...' },
  { value: 'contato', label: 'E-mail / telefone', dica: 'Dados de contato do cadastro' },
  { value: 'outros', label: 'Outros', dica: 'Qualquer outra alteração (descreva)' },
]

/** Formas de atuação aceitas no cadastro do CNPJ (Portal do Empreendedor). */
export const FORMAS_ATUACAO = [
  'Estabelecimento fixo',
  'Internet',
  'Em local fixo fora de loja',
  'Correio',
  'Porta a porta, postos móveis ou por ambulantes',
  'Televenda',
  'Máquinas automáticas',
]

/** O Portal do Empreendedor aceita 1 ocupação principal e até 15 secundárias. */
export const MAX_CNAES_SECUNDARIOS = 15

export type EtapaMei = {
  campo: CampoEtapaMei
  label: string
  opcoes: Opcao[]
  /** Valores que contam como etapa concluída */
  concluido: string[]
  /** Itens que tornam a etapa necessária; sem eles a etapa fica "Não se aplica" */
  exigidaPor?: ItemAlteracao[]
}

const NAO_SE_APLICA = { value: 'nao_se_aplica', label: 'Não se aplica' }

export const ETAPAS_MEI: EtapaMei[] = [
  {
    campo: 'status_documentos',
    label: 'Documentos / dados do cliente',
    opcoes: [
      { value: 'pendente', label: 'Pendente' },
      { value: 'solicitado', label: 'Solicitado ao cliente' },
      { value: 'ok', label: 'OK' },
    ],
    concluido: ['ok'],
  },
  {
    campo: 'status_viabilidade',
    label: 'Consulta de viabilidade (Prefeitura)',
    opcoes: [
      { value: 'pendente', label: 'Pendente' },
      { value: 'em_analise', label: 'Em análise' },
      { value: 'indeferido', label: 'Indeferida' },
      { value: 'ok', label: 'Deferida' },
      NAO_SE_APLICA,
    ],
    concluido: ['ok', 'nao_se_aplica'],
    exigidaPor: ['endereco', 'cnaes'],
  },
  {
    campo: 'status_portal',
    label: 'Alteração no Portal do Empreendedor',
    opcoes: [
      { value: 'pendente', label: 'Pendente' },
      { value: 'enviado', label: 'Enviada / aguardando' },
      { value: 'pendencia', label: 'Com pendência' },
      { value: 'ok', label: 'Concluída' },
    ],
    concluido: ['ok'],
  },
  {
    campo: 'status_ccmei',
    label: 'CCMEI atualizado',
    opcoes: [
      { value: 'pendente', label: 'Pendente' },
      { value: 'emitido', label: 'Emitido' },
    ],
    concluido: ['emitido'],
  },
  {
    campo: 'status_inscricoes',
    label: 'Inscrições e licenças (IM / IE / alvará)',
    opcoes: [
      { value: 'pendente', label: 'Pendente' },
      { value: 'andamento', label: 'Em andamento' },
      { value: 'ok', label: 'Atualizadas' },
      NAO_SE_APLICA,
    ],
    concluido: ['ok', 'nao_se_aplica'],
    exigidaPor: ['endereco', 'cnaes', 'razao_social', 'nome_fantasia', 'objeto'],
  },
  {
    campo: 'status_cliente',
    label: 'Comunicado ao cliente',
    opcoes: [
      { value: 'pendente', label: 'Pendente' },
      { value: 'enviado', label: 'CCMEI enviado ao cliente' },
    ],
    concluido: ['enviado'],
  },
]

export function labelDe(opcoes: Opcao[], v: string | null | undefined) {
  return opcoes.find((o) => o.value === v)?.label ?? v ?? '—'
}

export const etapaConcluida = (e: EtapaMei, a: Pick<AlteracaoMei, CampoEtapaMei>) => e.concluido.includes(a[e.campo])

/** Etapa que é exigida pelos itens marcados (sem itens exigidos, pode ficar "Não se aplica"). */
export function etapaExigida(e: EtapaMei, itens: ItemAlteracao[]) {
  return !e.exigidaPor || e.exigidaPor.some((i) => itens.includes(i))
}

/** Fase atual: a primeira etapa ainda não concluída. */
export function faseAtual(a: Pick<AlteracaoMei, CampoEtapaMei>) {
  return ETAPAS_MEI.find((e) => !etapaConcluida(e, a)) ?? null
}

export function progresso(a: Pick<AlteracaoMei, CampoEtapaMei>) {
  return ETAPAS_MEI.filter((e) => etapaConcluida(e, a)).length
}

/**
 * Ajusta as etapas opcionais conforme os itens marcados: sem item que exija, vira "Não se aplica";
 * voltou a ser exigida e estava "Não se aplica", volta para "Pendente".
 */
export function ajustarEtapas<T extends Pick<AlteracaoMei, CampoEtapaMei | 'itens'>>(a: T): T {
  const r = { ...a }
  for (const e of ETAPAS_MEI) {
    if (!e.exigidaPor) continue
    const exigida = etapaExigida(e, a.itens)
    if (!exigida && r[e.campo] === 'pendente') r[e.campo] = 'nao_se_aplica'
    if (exigida && r[e.campo] === 'nao_se_aplica') r[e.campo] = 'pendente'
  }
  return r
}

/**
 * Status calculado pelas etapas (igual aos Processos Societários):
 * todas concluídas → Concluído; alguma iniciada → Em andamento; nada iniciado → Pendente de Início.
 * "Desistiu" só muda à mão.
 */
export function statusAutomatico(a: Pick<AlteracaoMei, CampoEtapaMei | 'status' | 'itens'>): StatusAlteracaoMei {
  if (a.status === 'desistiu') return 'desistiu'
  if (ETAPAS_MEI.every((e) => etapaConcluida(e, a))) return 'concluido'
  const iniciou = ETAPAS_MEI.some((e) => a[e.campo] !== 'pendente' && !(a[e.campo] === 'nao_se_aplica' && !etapaExigida(e, a.itens)))
  if (iniciou) return 'andamento'
  return a.status === 'concluido' ? 'pendente' : a.status
}

/** "4713002 - Descrição" ou "4713-0-02" → "4713-0-02". */
export function codigoCnae(texto: string | null | undefined) {
  const d = (texto ?? '').replace(/\D/g, '').slice(0, 7)
  return d.length === 7 ? `${d.slice(0, 4)}-${d.slice(4, 5)}-${d.slice(5)}` : null
}

/** CNAEs secundários incluídos e excluídos em relação ao cadastro atual. */
export function diferencaCnaes(atuais: string[], novos: string[]) {
  const a = atuais.map(codigoCnae).filter((c): c is string => !!c)
  const n = novos.map(codigoCnae).filter((c): c is string => !!c)
  return { incluidos: n.filter((c) => !a.includes(c)), excluidos: a.filter((c) => !n.includes(c)) }
}

/** Avisos de conferência antes de enviar no Portal do Empreendedor. */
export function avisos(a: AlteracaoMei, ocupacoesMei?: Set<string>): string[] {
  const r: string[] = []
  const tem = (i: ItemAlteracao) => a.itens.includes(i)
  if (!a.itens.length) r.push('Marque o que será alterado.')
  if (tem('razao_social') && !a.nova_razao_social?.trim()) r.push('Informe o novo nome empresarial.')
  if (tem('nome_fantasia') && !a.novo_nome_fantasia?.trim()) r.push('Informe o novo nome fantasia.')
  if (tem('cnaes')) {
    if (!codigoCnae(a.cnae_principal)) r.push('Informe o CNAE principal (7 dígitos).')
    if (a.cnaes_secundarios.length > MAX_CNAES_SECUNDARIOS)
      r.push(`O MEI aceita no máximo ${MAX_CNAES_SECUNDARIOS} atividades secundárias (há ${a.cnaes_secundarios.length}).`)
    const principal = codigoCnae(a.cnae_principal)
    if (principal && a.cnaes_secundarios.includes(principal)) r.push('O CNAE principal também está na lista de secundários.')
    if (ocupacoesMei?.size) {
      const fora = [principal, ...a.cnaes_secundarios].filter((c): c is string => !!c && !ocupacoesMei.has(c.replace(/\D/g, '')))
      if (fora.length) r.push(`CNAE(s) fora da tabela de ocupações permitidas ao MEI: ${fora.join(', ')}.`)
    }
  }
  if (tem('objeto') && !a.objeto_social?.trim()) r.push('Descreva o objeto (atividades).')
  if (tem('endereco') && (!a.cep || !a.logradouro?.trim() || !a.numero?.trim() || !a.municipio?.trim() || !a.uf))
    r.push('Endereço incompleto: CEP, logradouro, número, município e UF.')
  if (tem('forma_atuacao') && !a.formas_atuacao.length) r.push('Escolha ao menos uma forma de atuação.')
  if (tem('contato') && !a.email?.trim() && !a.telefone?.trim()) r.push('Informe o novo e-mail ou telefone.')
  if (tem('outros') && !a.outros_descricao?.trim()) r.push('Descreva a outra alteração.')
  if (a.atual?.mei === false) r.push('Pela consulta à Receita, esta empresa NÃO está enquadrada no SIMEI. Confira antes de seguir.')
  return r
}

export function enderecoNovo(a: Pick<AlteracaoMei, 'logradouro' | 'numero' | 'complemento' | 'bairro' | 'municipio' | 'uf' | 'cep'>) {
  const cep = (a.cep ?? '').replace(/\D/g, '')
  return [
    [a.logradouro, a.numero].filter(Boolean).join(', '),
    a.complemento,
    a.bairro,
    [a.municipio, a.uf].filter(Boolean).join('/'),
    cep.length === 8 ? `CEP ${cep.slice(0, 5)}-${cep.slice(5)}` : null,
  ]
    .filter(Boolean)
    .join(' - ')
}

/** Resumo em texto (para copiar no WhatsApp/e-mail ou conferir antes de enviar no Portal). */
export function resumoTexto(a: AlteracaoMei, cliente: Pick<ClienteMei, 'razao_social' | 'cnpj'>, descricaoCnae?: (c: string) => string | undefined) {
  const cnpj = (cliente.cnpj ?? '').replace(/\D/g, '')
  const cnpjFmt = cnpj.length === 14 ? cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : 'não informado'
  const desc = (c: string) => {
    const d = descricaoCnae?.(c)
    return d ? `${c} - ${d}` : c
  }
  const at = a.atual
  const linhas = [`ALTERAÇÃO DE MEI`, `Empresa: ${cliente.razao_social}`, `CNPJ: ${cnpjFmt}`, '']
  const tem = (i: ItemAlteracao) => a.itens.includes(i)
  if (tem('razao_social')) linhas.push(`• Nome empresarial: ${at?.razao_social ?? '—'} → ${a.nova_razao_social ?? '—'}`)
  if (tem('nome_fantasia')) linhas.push(`• Nome fantasia: ${at?.nome_fantasia || '(sem)'} → ${a.novo_nome_fantasia ?? '—'}`)
  if (tem('cnaes')) {
    const p = codigoCnae(a.cnae_principal)
    const pAtual = codigoCnae(at?.cnae_principal)
    linhas.push(`• CNAE principal: ${p ? desc(p) : '—'}${pAtual && pAtual !== p ? ` (antes: ${pAtual})` : ''}`)
    linhas.push(`• CNAEs secundários (${a.cnaes_secundarios.length}):`)
    a.cnaes_secundarios.forEach((c) => linhas.push(`   - ${desc(c)}`))
    if (at) {
      const { incluidos, excluidos } = diferencaCnaes(at.cnaes_secundarios, a.cnaes_secundarios)
      if (incluidos.length) linhas.push(`   Incluídos: ${incluidos.join(', ')}`)
      if (excluidos.length) linhas.push(`   Excluídos: ${excluidos.join(', ')}`)
    }
  }
  if (tem('objeto')) linhas.push(`• Objeto: ${a.objeto_social ?? '—'}`)
  if (tem('endereco')) linhas.push(`• Endereço: ${at?.endereco ?? '—'} → ${enderecoNovo(a) || '—'}`)
  if (tem('forma_atuacao')) linhas.push(`• Forma de atuação: ${a.formas_atuacao.join('; ') || '—'}`)
  if (tem('contato')) {
    if (a.email) linhas.push(`• E-mail: ${at?.email ?? '—'} → ${a.email}`)
    if (a.telefone) linhas.push(`• Telefone: ${at?.telefone ?? '—'} → ${a.telefone}`)
  }
  if (tem('outros')) linhas.push(`• Outros: ${a.outros_descricao ?? '—'}`)
  return linhas.join('\n')
}

export const alteracaoVazia = (cliente_id = ''): Omit<AlteracaoMei, 'id'> => ({
  cliente_id,
  status: 'pendente',
  data_inicio: new Date().toISOString().slice(0, 10),
  data_conclusao: null,
  itens: [],
  atual: null,
  nova_razao_social: null,
  novo_nome_fantasia: null,
  cnae_principal: null,
  cnaes_secundarios: [],
  objeto_social: null,
  cep: null,
  logradouro: null,
  numero: null,
  complemento: null,
  bairro: null,
  municipio: null,
  uf: null,
  formas_atuacao: [],
  email: null,
  telefone: null,
  outros_descricao: null,
  status_documentos: 'pendente',
  status_viabilidade: 'nao_se_aplica',
  status_portal: 'pendente',
  status_ccmei: 'pendente',
  status_inscricoes: 'nao_se_aplica',
  status_cliente: 'pendente',
  observacoes: null,
})

/** Base legal exibida no módulo (para consulta). */
export const BASE_LEGAL: { titulo: string; trecho: string; url: string }[] = [
  {
    titulo: 'Lei Complementar nº 123/2006, art. 18-A a 18-E',
    trecho: 'Define o MEI, o limite de receita e o recolhimento pelo SIMEI.',
    url: 'https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm',
  },
  {
    titulo: 'Resolução CGSN nº 140/2018, arts. 100 a 116 e Anexo XI',
    trecho: 'Regras do SIMEI e tabela de ocupações (CNAEs) permitidas ao MEI.',
    url: 'http://normas.receita.fazenda.gov.br/sijut2consulta/link.action?idAto=92278',
  },
  {
    titulo: 'Resolução CGSIM nº 48/2018',
    trecho: 'Procedimento especial de inscrição, alteração e baixa do MEI pelo Portal do Empreendedor.',
    url: 'https://www.gov.br/empresas-e-negocios/pt-br/redesim/legislacao',
  },
  {
    titulo: 'Instrução Normativa DREI nº 81/2020',
    trecho: 'Formação e proteção do nome empresarial do empresário individual.',
    url: 'https://www.gov.br/empresas-e-negocios/pt-br/drei/legislacao',
  },
  {
    titulo: 'Portal do Empreendedor — Atualização cadastral do MEI',
    trecho: 'Onde a alteração é feita (com conta gov.br do titular).',
    url: 'https://www.gov.br/empresas-e-negocios/pt-br/empreendedor/servicos-para-mei/atualizacao-cadastral-de-mei',
  },
]
