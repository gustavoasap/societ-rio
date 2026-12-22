// Regras do formulário: o que aparece, quantas vezes cada seção se repete, o que falta preencher
// e como as respostas são mostradas (tela, revisão e PDF).
import { formatarData, formatarMoeda, lerNumeroBR } from '../../lib/format'
import { formatarCnae } from '../gerador'
import {
  MAX_REPETICOES,
  temOpcoes,
  type Arquivo,
  type Atividades,
  type Condicao,
  type Endereco,
  type Estrutura,
  type Papel,
  type Pergunta,
  type Respostas,
  type Secao,
  type Valor,
} from './tipos'

export interface Passo {
  secao: Secao
  indice: number
  total: number
}

function localizar(e: Estrutura, perguntaId: string) {
  for (const secao of e.secoes) {
    const pergunta = secao.perguntas.find((p) => p.id === perguntaId)
    if (pergunta) return { secao, pergunta }
  }
  return null
}

/** Valor de uma pergunta vista de uma repetição: na mesma seção usa a própria repetição; em outra, a primeira. */
function valorDe(e: Estrutura, r: Respostas, perguntaId: string, secaoId: string, indice: number): Valor {
  const alvo = localizar(e, perguntaId)
  if (!alvo) return undefined
  return r[alvo.secao.id]?.[alvo.secao.id === secaoId ? indice : 0]?.[perguntaId]
}

function porPapel(e: Estrutura, papel: Papel) {
  for (const secao of e.secoes) {
    const pergunta = secao.perguntas.find((p) => p.papel === papel)
    if (pergunta) return { secao, pergunta }
  }
  return null
}

function textoPorPapel(e: Estrutura, r: Respostas, papel: Papel) {
  const a = porPapel(e, papel)
  const v = a && r[a.secao.id]?.[0]?.[a.pergunta.id]
  return typeof v === 'string' ? v.trim() : ''
}

export const ehEmpresarioIndividual = (e: Estrutura, r: Respostas) => /empres[áa]rio\s+individual/i.test(textoPorPapel(e, r, 'natureza'))
export const ehLimitada = (e: Estrutura, r: Respostas) => /limitada|\bltda\b/i.test(textoPorPapel(e, r, 'natureza'))
/** No Empresário Individual a razão social é o nome do titular, informado mais adiante. */
export const razaoAutomatica = (e: Estrutura, r: Respostas) => ehEmpresarioIndividual(e, r) && !!porPapel(e, 'nome_socio')

export function comLtda(nome: string) {
  const n = nome.trim().replace(/\s+/g, ' ')
  if (!n) return ''
  return `${n.replace(/[\s,.-]*\bltda\b\.?$/i, '')} LTDA`.trim()
}

/** Qualquer jeito de escrever ("10000", "10.000", "R$ 10000,5") vira "R$ 10.000,00". */
export function moedaBR(v: string) {
  const n = lerNumeroBR(v)
  return n === null ? '' : formatarMoeda(Math.abs(n)).replace(/\u00a0/g, ' ')
}

/** Formata o que é ajustado ao sair do campo (no iPhone, tocar em "Próximo" pode não tirar o foco do campo). */
export function normalizarPasso(e: Estrutura, r: Respostas, passo: Passo): Respostas {
  const dados = { ...(r[passo.secao.id]?.[passo.indice] ?? {}) }
  for (const p of passo.secao.perguntas) {
    const v = dados[p.id]
    if (typeof v !== 'string' || !v.trim()) continue
    if (p.tipo === 'moeda') dados[p.id] = moedaBR(v)
    if (p.tipo === 'razao_social' && ehLimitada(e, r)) dados[p.id] = comLtda(v)
  }
  const lista = Array.from(r[passo.secao.id] ?? [], (x) => x ?? {})
  while (lista.length <= passo.indice) lista.push({})
  lista[passo.indice] = dados
  return { ...r, [passo.secao.id]: lista }
}

function atende(c: Condicao, v: Valor) {
  const lista = Array.isArray(v) ? (v as unknown[]).filter((x): x is string => typeof x === 'string') : typeof v === 'string' && v.trim() ? [v.trim()] : []
  if (c.operador === 'preenchida') return lista.length > 0
  if (!lista.length) return false
  if (c.operador === 'maior_igual' || c.operador === 'menor_igual') {
    const a = lerNumeroBR(lista[0])
    const b = lerNumeroBR(c.valores[0])
    if (a === null || b === null) return false
    return c.operador === 'maior_igual' ? a >= b : a <= b
  }
  const igual = lista.some((x) => c.valores.some((y) => y.trim().toLowerCase() === x.toLowerCase()))
  return c.operador === 'igual' ? igual : !igual
}

function condicaoOk(e: Estrutura, r: Respostas, c: Condicao | null | undefined, secaoId: string, indice: number, vistos: Set<string>): boolean {
  if (!c?.perguntaId) return true
  if (vistos.has(c.perguntaId)) return false
  const alvo = localizar(e, c.perguntaId)
  if (!alvo) return true
  const seguintes = new Set(vistos).add(c.perguntaId)
  const i = alvo.secao.id === secaoId ? indice : 0
  // Pergunta escondida não libera outras (evita usar uma resposta que já não vale)
  if (!condicaoOk(e, r, alvo.pergunta.condicao, alvo.secao.id, i, seguintes)) return false
  if (alvo.secao.id !== secaoId && !condicaoOk(e, r, alvo.secao.condicao, alvo.secao.id, 0, seguintes)) return false
  return atende(c, valorDe(e, r, c.perguntaId, secaoId, indice))
}

export const perguntaVisivel = (e: Estrutura, r: Respostas, s: Secao, p: Pergunta, indice: number) => condicaoOk(e, r, p.condicao, s.id, indice, new Set([p.id]))

export const perguntasVisiveis = (e: Estrutura, r: Respostas, passo: Passo) => passo.secao.perguntas.filter((p) => perguntaVisivel(e, r, passo.secao, p, passo.indice))

export function repeticoes(e: Estrutura, r: Respostas, s: Secao) {
  if (!s.repetirPor) return 1
  const n = lerNumeroBR(String(valorDe(e, r, s.repetirPor, '', 0) ?? ''))
  return Math.min(MAX_REPETICOES, Math.max(1, Math.floor(n ?? 1)))
}

export function montarPassos(e: Estrutura, r: Respostas): Passo[] {
  const passos: Passo[] = []
  for (const secao of e.secoes) {
    if (!condicaoOk(e, r, secao.condicao, secao.id, 0, new Set())) continue
    const total = repeticoes(e, r, secao)
    for (let indice = 0; indice < total; indice++) {
      const passo = { secao, indice, total }
      if (perguntasVisiveis(e, r, passo).length) passos.push(passo)
    }
  }
  return passos
}

export function tituloPasso(p: Passo) {
  if (!p.secao.repetirPor || p.total < 2) return p.secao.titulo
  return `${p.secao.titulo} - ${p.secao.rotuloItem || 'Parte'} ${p.indice + 1} de ${p.total}`
}

export function cpfValido(v: string) {
  const d = v.replace(/\D/g, '')
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false
  const dv = (n: number) => {
    let s = 0
    for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i)
    return ((s * 10) % 11) % 10
  }
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10])
}

const FALTA = 'Preenchimento obrigatório.'

function vazio(p: Pergunta, v: Valor) {
  if (v === undefined || v === null) return true
  if (typeof v === 'string') return !v.trim()
  if (Array.isArray(v)) return v.length === 0
  if (p.tipo === 'endereco') {
    const x = v as Endereco
    return x.fixo ? false : ![x.cep, x.logradouro, x.numero, x.complemento, x.bairro, x.cidade, x.uf, x.iptu].some((c) => c?.trim())
  }
  const a = v as Atividades
  return !a.predefinidas.length && !a.acrescentar && !a.texto.trim() && !a.cnaes.length
}

/** Mensagem do que está errado na resposta, ou null quando está certa. */
export function erroDaPergunta(e: Estrutura, r: Respostas, p: Pergunta, v: Valor, hoje = new Date()): string | null {
  if (p.tipo === 'razao_social' && razaoAutomatica(e, r)) return null
  if (p.tipo === 'endereco' && p.enderecoFixo && p.obrigatoria && (v as Endereco | undefined)?.fixo == null) return 'Escolha qual será o endereço.'
  if (vazio(p, v)) return p.obrigatoria ? FALTA : null

  if (p.tipo === 'endereco') {
    const x = v as Endereco
    if (x.fixo) return x.complemento.trim() ? null : `Informe: ${p.enderecoFixo?.rotuloComplemento || 'Complemento'}.`
    const faltam = [
      x.cep.replace(/\D/g, '').length !== 8 && 'CEP',
      !x.logradouro.trim() && 'logradouro',
      !x.numero.trim() && 'número',
      !x.bairro.trim() && 'bairro',
      !x.cidade.trim() && 'cidade',
      !x.uf && 'estado',
      p.iptu && !x.iptu?.trim() && 'número do IPTU',
    ].filter(Boolean)
    return faltam.length ? `Complete o endereço: ${faltam.join(', ')}.` : null
  }
  if (p.tipo === 'atividades') {
    const a = v as Atividades
    if (a.predefinidas.length) {
      if (!a.acrescentar) return p.obrigatoria ? 'Informe se deseja acrescentar mais atividades.' : null
      if (a.acrescentar === 'Sim' && !a.texto.trim()) return 'Descreva as atividades que deseja acrescentar.'
      return null
    }
    return p.obrigatoria && !a.texto.trim() ? 'Descreva o que a empresa vai fazer.' : null
  }
  if (typeof v !== 'string') return null

  switch (p.tipo) {
    case 'cpf':
      return cpfValido(v) ? null : 'CPF inválido. Confira os números.'
    case 'email':
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? null : 'E-mail inválido.'
    case 'telefone': {
      const n = v.replace(/\D/g, '').length
      return n === 10 || n === 11 ? null : 'Informe o telefone com DDD.'
    }
    case 'moeda':
      return lerNumeroBR(v) === null ? 'Informe um valor.' : null
    case 'data':
      return v > new Date(hoje.getTime() - hoje.getTimezoneOffset() * 60000).toISOString().slice(0, 10) && /nascimento/i.test(p.rotulo) ? 'A data não pode ser no futuro.' : null
    case 'numero': {
      const n = lerNumeroBR(v)
      if (n === null) return 'Informe um número.'
      if (p.papel === 'num_socios') {
        if (!Number.isInteger(n) || n < 1) return 'Informe um número inteiro, a partir de 1.'
        if (n > MAX_REPETICOES) return `O máximo é ${MAX_REPETICOES}.`
        if (n > 1 && ehEmpresarioIndividual(e, r)) return 'Empresário Individual tem um único titular. Informe 1 ou mude a natureza jurídica.'
      }
      if (p.min != null && n < p.min) return `O mínimo é ${p.min}.`
      if (p.max != null && n > p.max) return `O máximo é ${p.max}.`
      return null
    }
    case 'razao_social':
      return ehLimitada(e, r) && !/\S\s+LTDA$/i.test(v.trim()) ? 'O nome da empresa deve terminar com "LTDA".' : null
    default:
      return null
  }
}

export function errosDoPasso(e: Estrutura, r: Respostas, passo: Passo) {
  const erros: Record<string, string> = {}
  const dados = r[passo.secao.id]?.[passo.indice] ?? {}
  for (const p of perguntasVisiveis(e, r, passo)) {
    const erro = erroDaPergunta(e, r, p, dados[p.id])
    if (erro) erros[p.id] = erro
  }
  return erros
}

/** Só o que vale: tira perguntas escondidas e repetições que sobraram, e completa a razão social. */
export function respostasFinais(e: Estrutura, r: Respostas): Respostas {
  const saida: Respostas = {}
  for (const passo of montarPassos(e, r)) {
    const dados = r[passo.secao.id]?.[passo.indice] ?? {}
    const limpo: Record<string, Valor> = {}
    for (const p of perguntasVisiveis(e, r, passo)) {
      let v = dados[p.id]
      if (p.tipo === 'razao_social') {
        if (razaoAutomatica(e, r)) v = textoPorPapel(e, r, 'nome_socio')
        else if (typeof v === 'string' && ehLimitada(e, r)) v = comLtda(v)
      }
      if (p.tipo === 'atividades' && v && (v as Atividades).acrescentar === 'Não') v = { ...(v as Atividades), texto: '', cnaes: [] }
      if (p.tipo === 'endereco' && v && (v as Endereco).fixo && p.enderecoFixo) {
        const { cep, logradouro, numero, bairro, cidade, uf } = p.enderecoFixo
        v = { fixo: true, cep, logradouro, numero, bairro, cidade, uf, complemento: (v as Endereco).complemento }
      }
      if (v !== undefined && !(typeof v === 'string' && !v.trim())) limpo[p.id] = typeof v === 'string' ? v.trim() : v
    }
    ;(saida[passo.secao.id] ??= [])[passo.indice] = limpo
  }
  // Uma repetição sem pergunta visível deixaria um buraco na lista
  for (const id of Object.keys(saida)) saida[id] = Array.from(saida[id], (x) => x ?? {})
  return saida
}

// ---------- apresentação ----------

export interface Linha {
  rotulo: string
  valor: string
  /** Linha de título de um grupo (ex.: "Endereço da empresa"). */
  grupo?: boolean
  arquivos?: Arquivo[]
}
export interface Bloco {
  titulo: string
  aviso?: string
  linhas: Linha[]
}

function linhasDe(p: Pergunta, v: Valor): Linha[] {
  if (p.tipo === 'arquivo') {
    const arquivos = (Array.isArray(v) ? v : []) as Arquivo[]
    return [{ rotulo: p.rotulo, valor: arquivos.map((a) => a.nome).join(', '), arquivos }]
  }
  if (p.tipo === 'endereco') {
    const x = v as Endereco | undefined
    if (!x || vazio(p, x)) return [{ rotulo: p.rotulo, valor: '' }]
    return [
      { rotulo: p.rotulo, valor: x.fixo ? (p.enderecoFixo?.rotulo ?? 'Endereço pré-definido') : '', grupo: true },
      { rotulo: 'CEP', valor: x.cep },
      { rotulo: 'Logradouro', valor: x.logradouro },
      { rotulo: 'Número', valor: x.numero },
      { rotulo: 'Complemento', valor: x.complemento },
      { rotulo: 'Bairro', valor: x.bairro },
      { rotulo: 'Cidade', valor: x.cidade },
      { rotulo: 'Estado', valor: x.uf },
      ...(p.iptu && !x.fixo ? [{ rotulo: 'Número do IPTU', valor: x.iptu ?? '' }] : []),
    ]
  }
  if (p.tipo === 'atividades') {
    const a = v as Atividades | undefined
    if (!a) return [{ rotulo: p.rotulo, valor: '' }]
    const lista = (l: Atividades['cnaes']) => l.map((c) => `${formatarCnae(c.codigo)} - ${c.descricao}`).join('\n')
    return [
      { rotulo: p.rotulo, valor: '', grupo: true },
      ...(a.predefinidas.length
        ? [
            { rotulo: 'Atividades pré-definidas', valor: lista(a.predefinidas) },
            ...(a.objeto ? [{ rotulo: 'Objeto social', valor: a.objeto }] : []),
            { rotulo: 'Deseja acrescentar mais atividades?', valor: a.acrescentar },
          ]
        : []),
      ...(a.predefinidas.length && a.acrescentar !== 'Sim'
        ? []
        : [
            { rotulo: 'Descrição do cliente', valor: a.texto },
            { rotulo: 'CNAEs sugeridos (a conferir)', valor: lista(a.cnaes) },
          ]),
    ]
  }
  if (Array.isArray(v)) return [{ rotulo: p.rotulo, valor: (v as string[]).join(', ') }]
  const t = typeof v === 'string' ? v : ''
  return [{ rotulo: p.rotulo, valor: p.tipo === 'data' && t ? formatarData(t) : t }]
}

/** Uma entrada por seção (e por repetição): vira um cartão na tela e uma página no PDF. */
export function montarBlocos(e: Estrutura, r: Respostas): Bloco[] {
  return montarPassos(e, r).map((passo) => ({
    titulo: tituloPasso(passo),
    aviso: passo.total > 1 && passo.indice === 0 && passo.secao.avisoVarias ? passo.secao.avisoVarias : undefined,
    linhas: perguntasVisiveis(e, r, passo).flatMap((p) => linhasDe(p, r[passo.secao.id]?.[passo.indice]?.[p.id])),
  }))
}

// ---------- conferência do cadastro ----------

/** Problemas que impedem salvar o formulário (vazio = tudo certo). */
export function conferirEstrutura(nome: string, e: Estrutura): string[] {
  const erros: string[] = []
  if (!nome.trim()) erros.push('Dê um nome ao formulário.')
  if (!e.identificacao.rotulo.trim()) erros.push('A primeira pergunta (nome do cliente) precisa de um texto.')
  if (!e.secoes.length) erros.push('Cadastre pelo menos uma seção.')
  const anteriores = new Map<string, Pergunta>()

  const conferirCondicao = (c: Condicao | null | undefined, onde: string) => {
    if (!c) return
    const p = anteriores.get(c.perguntaId)
    if (!p) return void erros.push(`${onde}: a condição precisa usar uma pergunta que venha antes.`)
    if (c.operador === 'preenchida') return
    if (!c.valores.some((v) => v.trim())) return void erros.push(`${onde}: informe a resposta que ativa a condição.`)
    if (temOpcoes(p.tipo)) {
      const sumiu = c.valores.find((v) => !p.opcoes?.includes(v))
      if (sumiu) erros.push(`${onde}: a opção "${sumiu}" não existe mais em "${p.rotulo}".`)
    }
  }

  e.secoes.forEach((s, i) => {
    const nomeSecao = s.titulo.trim() || `Seção ${i + 1}`
    if (!s.titulo.trim()) erros.push(`Seção ${i + 1}: informe o título.`)
    if (!s.perguntas.length) erros.push(`${nomeSecao}: cadastre pelo menos uma pergunta.`)
    conferirCondicao(s.condicao, nomeSecao)
    if (s.repetirPor && anteriores.get(s.repetirPor)?.tipo !== 'numero') erros.push(`${nomeSecao}: a repetição precisa usar uma pergunta do tipo Número de uma seção anterior.`)
    s.perguntas.forEach((p, j) => {
      const onde = `${nomeSecao} › ${p.rotulo.trim() || `pergunta ${j + 1}`}`
      if (!p.rotulo.trim()) erros.push(`${onde}: escreva a pergunta.`)
      if (temOpcoes(p.tipo) && (p.opcoes?.filter((o) => o.trim()).length ?? 0) < 2) erros.push(`${onde}: cadastre pelo menos duas opções.`)
      conferirCondicao(p.condicao, onde)
      anteriores.set(p.id, p)
    })
  })
  return erros
}
