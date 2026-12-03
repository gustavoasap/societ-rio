// Notas em aberto que um pagamento ou recebimento do extrato pode baixar.
// Origens: relatório de notas importado na conciliação (entradas, saídas, serviços tomados e prestados) e as notas em
// aberto da Conciliação de Fornecedores (títulos do razão). Saída no extrato procura entradas e serviços tomados;
// entrada no extrato procura serviços prestados e saídas (vendas a prazo).
import { diasEntre, nfNum, normalizarDados, r2, SALDO_ANTERIOR, situacoes, tokensForn, zero, type Dados } from '../fornecedores/conciliacao'
import { dataBR, numeroBR } from './extrato'
import { cnpjDaDescricao, limparDescricao } from './lancamentos'
import { semAcento } from './plano'
import type { ContaNota, ContaPlano, Excecao, Movimento, Nota, TipoNota, Vinculo } from './tipos'

export const NOMES_TIPO_NOTA: Record<TipoNota, string> = {
  entrada: 'Notas de entrada (compras)',
  servico_tomado: 'Serviços tomados',
  servico_prestado: 'Serviços prestados',
  saida: 'Notas de saída (vendas)',
}
export const CURTO_TIPO_NOTA: Record<TipoNota, string> = { entrada: 'Entrada', servico_tomado: 'Serv. tomado', servico_prestado: 'Serv. prestado', saida: 'Saída' }
export const TIPOS_NOTA: TipoNota[] = ['entrada', 'servico_tomado', 'servico_prestado', 'saida']

/** Saída no extrato (pagamento) procura entradas e serviços tomados; entrada (recebimento), serviços prestados e vendas. */
export const tiposDoMovimento = (natureza: 'C' | 'D'): TipoNota[] => (natureza === 'D' ? ['entrada', 'servico_tomado'] : ['servico_prestado', 'saida'])

export interface Documento {
  /** `${origem}:${id}` */
  chave: string
  origem: 'nota' | 'forn'
  id: string
  conc?: string
  tipo: TipoNota
  numero: string
  /** Número da NF sem pontos nem zeros à esquerda. */
  nf: string
  data: string
  vencimento: string | null
  cnpj: string
  nome: string
  /** Valor da nota. */
  valor: number
  /** O que deve passar no banco (líquido das retenções / valor da parcela). */
  devido: number
  aberto: number
  /** Parcela prevista (Conciliação de Fornecedores, parcelado). */
  parcela: number | null
  tokens: string[]
  fonte: string
}

const digitos = (s: string) => (s ?? '').replace(/\D/g, '')

export function docsDeNotas(notas: Nota[]): Documento[] {
  return notas.map((n) => ({
    chave: `nota:${n.id}`,
    origem: 'nota',
    id: n.id,
    tipo: n.tipo,
    numero: n.numero,
    nf: nfNum(n.numero),
    data: n.data,
    vencimento: n.vencimento,
    cnpj: digitos(n.cnpj),
    nome: n.nome,
    valor: n.valor,
    devido: n.valor_liquido,
    aberto: r2(n.aberto ?? n.valor_liquido - n.pago),
    parcela: null,
    tokens: tokensForn(n.nome),
    fonte: 'Relatório de notas',
  }))
}

export interface FonteFornecedores {
  id: string
  conta: string
  dados: Dados
}

/** Movimento já vinculado (só o que importa para descontar o que foi pago no banco). */
export interface MovVinculado {
  id: string
  data: string
  descricao: string
  vinculos: Vinculo[]
}

/**
 * Notas em aberto da Conciliação de Fornecedores. Um pagamento do extrato vinculado a uma nota só deixa de ser descontado
 * quando o razão já trouxer esse pagamento (mesmo valor, até 7 dias de diferença) vinculado à mesma nota.
 */
export function docsDeFornecedores(fontes: FonteFornecedores[], vinculados: MovVinculado[]): Documento[] {
  const r: Documento[] = []
  for (const f of fontes) {
    const dados = normalizarDados(f.dados)
    const doBanco = new Map<string, { data: string; valor: number }[]>()
    for (const m of vinculados)
      for (const v of m.vinculos)
        if (v.origem === 'forn' && v.conc === f.id) doBanco.set(v.id, [...(doBanco.get(v.id) ?? []), { data: m.data, valor: v.valor }])
    for (const s of situacoes(dados)) {
      if (!s.existe || s.t.id === SALDO_ANTERIOR) continue
      const usados = new Set<number>()
      let pendente = 0
      for (const b of doBanco.get(s.t.id) ?? []) {
        const i = s.pagamentos.findIndex((p, k) => !usados.has(k) && zero(p.d - b.valor) && Math.abs(diasEntre(p.data, b.data)) <= 7)
        if (i >= 0) usados.add(i)
        else pendente += b.valor
      }
      const aberto = r2(s.aberto - pendente)
      if (aberto <= 0.005) continue
      const cnpj = s.creditos.map((l) => cnpjDaDescricao(l.hist)).find((c) => c.length === 14) ?? ''
      r.push({
        chave: `forn:${f.id}:${s.t.id}`,
        origem: 'forn',
        id: s.t.id,
        conc: f.id,
        tipo: 'entrada',
        numero: s.t.nf,
        nf: nfNum(s.t.nf),
        data: s.t.data,
        vencimento: null,
        cnpj,
        nome: s.t.forn,
        valor: s.valor,
        devido: s.valor,
        aberto,
        parcela: s.parcelaPrevista,
        tokens: tokensForn(s.t.forn),
        fonte: `Conciliação de Fornecedores (${f.conta})`,
      })
    }
  }
  return r
}

/** CNPJ aprendido: o extrato de um pagamento já vinculado traz o CNPJ do fornecedor da nota. */
export function completarCnpjs(docs: Documento[], vinculados: MovVinculado[]) {
  const porNome = new Map<string, string>()
  for (const m of vinculados) {
    const c = cnpjDaDescricao(m.descricao)
    if (c.length !== 14) continue
    const nomes = new Set(m.vinculos.map((v) => tokensForn(v.nome).join(' ')).filter(Boolean))
    if (nomes.size === 1) porNome.set([...nomes][0], c)
  }
  if (!porNome.size) return docs
  return docs.map((d) => (d.cnpj ? d : { ...d, cnpj: porNome.get(d.tokens.join(' ')) ?? '' }))
}

// ---------------------------------------------------------------- exceções

export const ehExcecao = (descricao: string, excecoes: Pick<Excecao, 'texto'>[]) => {
  const d = semAcento(descricao)
  return excecoes.some((e) => e.texto.trim() && d.includes(semAcento(e.texto)))
}

// ---------------------------------------------------------------- sugestão

export interface Parte {
  doc: Documento
  valor: number
}

export interface SugestaoNota {
  partes: Parte[]
  pontos: number
  motivo: string
  /** Identificação (CNPJ, nome ou NF) + valor batendo: pode baixar em lote. */
  forte: boolean
}

interface Analise {
  desc: Set<string>
  nums: Set<string>
  cnpj: string
}

function analisar(descricao: string, documento: string): Analise {
  const texto = `${descricao} ${documento}`
  return {
    desc: new Set(tokensForn(texto)),
    nums: new Set((texto.match(/\d{3,}/g) ?? []).map((n) => n.replace(/^0+(?=\d)/, ''))),
    cnpj: cnpjDaDescricao(texto),
  }
}

function identificar(a: Analise, d: Documento) {
  const cnpjOk = !!a.cnpj && !!d.cnpj && a.cnpj === d.cnpj
  const raizOk = !cnpjOk && a.cnpj.length === 14 && d.cnpj.length === 14 && a.cnpj.slice(0, 8) === d.cnpj.slice(0, 8)
  const nfOk = d.nf.length >= 3 && a.nums.has(d.nf)
  const comuns = d.tokens.filter((t) => a.desc.has(t)).length
  // a 1ª palavra do nome é a mais característica (ENERGISA MATO GROSSO ↔ PAG BOLETO ENERGISA)
  const nomeOk = comuns > 0 && (comuns >= 2 || comuns / d.tokens.length >= 0.5 || (d.tokens[0].length >= 4 && a.desc.has(d.tokens[0])))
  return { cnpjOk, raizOk, nfOk, nomeOk }
}

/** Reparte o valor do movimento entre as notas, na ordem (o que passar do aberto fica na última: juros/multa). */
export function distribuir(valor: number, docs: Documento[]): Parte[] {
  let resto = r2(valor)
  const partes = docs.map((doc) => {
    const v = r2(Math.min(doc.aberto, resto))
    resto = r2(resto - v)
    return { doc, valor: v }
  })
  if (resto > 0.005 && partes.length) partes[partes.length - 1].valor = r2(partes[partes.length - 1].valor + resto)
  return partes.filter((p) => p.valor > 0.005)
}

/**
 * Nota mais provável para um movimento (sem conta) do extrato. Pontos: CNPJ igual 60, NF citada 50, nome 30, raiz do CNPJ 25;
 * valor igual ao aberto 35, à parcela 30, ao valor da nota 25. Só o valor (sem identificação) precisa ser o único candidato.
 * Sem nota de valor igual, tenta várias notas do mesmo fornecedor (as mais antigas) que somem o valor.
 */
export function sugerirNota(m: Pick<Movimento, 'descricao' | 'documento' | 'natureza' | 'valor' | 'data'>, docs: Documento[], excecoes: Pick<Excecao, 'texto'>[], aberto?: Map<string, number>): SugestaoNota | null {
  if (ehExcecao(m.descricao, excecoes)) return null
  const tipos = tiposDoMovimento(m.natureza)
  const a = analisar(m.descricao, m.documento)
  const v = r2(m.valor)
  const ab = (d: Documento) => aberto?.get(d.chave) ?? d.aberto
  const cands: (SugestaoNota & { id: boolean })[] = []
  const identificados: Documento[] = []
  for (const d0 of docs) {
    if (!tipos.includes(d0.tipo)) continue
    const abd = ab(d0)
    if (abd <= 0.005 || diasEntre(m.data, d0.data) > 5) continue
    const d = abd === d0.aberto ? d0 : { ...d0, aberto: abd }
    const { cnpjOk, raizOk, nfOk, nomeOk } = identificar(a, d)
    const id = cnpjOk || nfOk || nomeOk || raizOk
    if (id) identificados.push(d)
    const eqAberto = zero(v - abd)
    const eqParcela = d.parcela !== null && zero(v - d.parcela)
    const eqValor = zero(v - d.devido) || zero(v - d.valor)
    // sem valor batendo, só sugere com CNPJ ou NF (só o nome com pagamento parcial é fraco demais: fica para a busca)
    if (!eqAberto && !eqParcela && !eqValor && !(cnpjOk || nfOk)) continue
    let pontos = 0
    const mot: string[] = []
    if (cnpjOk) { pontos += 60; mot.push('mesmo CNPJ') }
    else if (raizOk) { pontos += 25; mot.push('mesma raiz de CNPJ') }
    if (nfOk) { pontos += 50; mot.push('NF citada no extrato') }
    if (nomeOk) { pontos += 30; mot.push('mesmo nome') }
    if (eqAberto) { pontos += 35; mot.push('valor igual ao aberto') }
    else if (eqParcela) { pontos += 30; mot.push('valor da parcela') }
    else if (eqValor) { pontos += 25; mot.push('valor igual à nota') }
    else if (v < abd) { pontos += 5; mot.push('pagamento parcial') }
    const dias = diasEntre(d.data, m.data)
    if (!id && (dias > 120 || dias < -5)) continue
    pontos -= Math.min(10, Math.max(0, dias) / 30)
    const valorOk = eqAberto || eqParcela || eqValor
    cands.push({ partes: [{ doc: d, valor: v }], pontos, motivo: mot.join(', '), forte: (cnpjOk || nfOk || nomeOk) && valorOk, id })
  }
  // várias notas do mesmo fornecedor somando o valor
  if (!cands.some((c) => c.forte) && identificados.length > 1) {
    const grupos = new Map<string, Documento[]>()
    for (const d of identificados) {
      const k = d.cnpj || d.tokens.join(' ')
      grupos.set(k, [...(grupos.get(k) ?? []), d])
    }
    for (const g of grupos.values()) {
      if (g.length < 2) continue
      g.sort((x, y) => (x.vencimento ?? x.data).localeCompare(y.vencimento ?? y.data))
      let soma = 0
      for (let i = 0; i < g.length; i++) {
        soma = r2(soma + g[i].aberto)
        if (soma > v + 0.005) break
        if (i > 0 && zero(soma - v)) {
          cands.push({ partes: g.slice(0, i + 1).map((doc) => ({ doc, valor: doc.aberto })), pontos: 70, motivo: `${i + 1} notas do mesmo fornecedor somam o valor`, forte: true, id: true })
          break
        }
      }
    }
  }
  if (!cands.length) return null
  cands.sort((x, y) => y.pontos - x.pontos)
  const melhor = cands[0]
  if (!melhor.id && cands.filter((c) => c.pontos >= melhor.pontos - 5).length > 1) return null
  if (cands[1] && Math.abs(cands[1].pontos - melhor.pontos) < 0.5) melhor.forte = false
  if (melhor.partes.length === 1) melhor.partes = distribuir(v, [melhor.partes[0].doc])
  return { partes: melhor.partes, pontos: melhor.pontos, motivo: melhor.motivo, forte: melhor.forte }
}

/** Sugestões para vários movimentos, sem usar a mesma nota duas vezes além do que ela tem em aberto. */
export function sugerirTodas(movs: Movimento[], docs: Documento[], excecoes: Pick<Excecao, 'texto'>[]) {
  const r = new Map<string, SugestaoNota>()
  if (!docs.length) return r
  const aberto = new Map(docs.map((d) => [d.chave, d.aberto]))
  const lista = movs.filter((m) => !m.contrapartida && !m.vinculos.length && !m.exportado_em).sort((a, b) => a.data.localeCompare(b.data))
  for (const m of lista) {
    const s = sugerirNota(m, docs, excecoes, aberto)
    if (!s) continue
    r.set(m.id, s)
    for (const p of s.partes) aberto.set(p.doc.chave, r2((aberto.get(p.doc.chave) ?? 0) - p.valor))
  }
  return r
}

/** Busca por razão social, CNPJ/CPF, número da NF ou valor. */
export function buscarDocs(docs: Documento[], termo: string, tipos?: TipoNota[]) {
  const t = termo.trim()
  const base = tipos ? docs.filter((d) => tipos.includes(d.tipo)) : docs
  if (!t) return [...base].sort((a, b) => a.data.localeCompare(b.data))
  const valor = /\d,\d{1,2}$|^\d[\d.]*,\d*$/.test(t) || /^R\$/i.test(t) ? numeroBR(t) : null
  const dig = digitos(t)
  const soNumero = /^[\d./\-\s]+$/.test(t)
  const palavras = semAcento(t).split(/\s+/).filter(Boolean)
  return base
    .filter((d) => {
      if (valor !== null) return zero(d.aberto - valor) || zero(d.devido - valor) || zero(d.valor - valor) || (d.parcela !== null && zero(d.parcela - valor))
      if (soNumero && dig) {
        const n = dig.replace(/^0+(?=\d)/, '')
        return (dig.length >= 3 && d.cnpj.includes(dig)) || d.nf === n || (n.length >= 3 && d.nf.includes(n)) || zero(d.aberto - Number(dig)) || zero(d.valor - Number(dig))
      }
      const nome = semAcento(`${d.nome} ${d.numero}`)
      return palavras.every((p) => nome.includes(p))
    })
    .sort((a, b) => a.data.localeCompare(b.data))
}

// ---------------------------------------------------------------- lançamento

export interface Baixa {
  id: string
  contrapartida: string
  historico: string
  complemento: string
  tem_nf: boolean
  nf_numero: string
  vinculos: Vinculo[]
}

const unicos = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))]

export function montarBaixa(m: Pick<Movimento, 'id' | 'natureza' | 'historico'>, partes: Parte[], conta: string, historico: string): Baixa {
  const nomes = unicos(partes.map((p) => p.doc.nome))
  const nfs = unicos(partes.map((p) => p.doc.nf || p.doc.numero))
  const prefixo = m.natureza === 'D' ? 'PAGTO' : 'RECEBTO'
  return {
    id: m.id,
    contrapartida: conta,
    historico: historico || m.historico,
    complemento: `${prefixo} ${nomes.join(' / ')}`.slice(0, 120).trim(),
    tem_nf: nfs.length > 0,
    nf_numero: nfs.join(', '),
    vinculos: partes.map((p) => ({ origem: p.doc.origem, id: p.doc.id, ...(p.doc.conc ? { conc: p.doc.conc } : {}), tipo: p.doc.tipo, valor: r2(p.valor), nf: p.doc.numero, nome: p.doc.nome })),
  }
}

export function desfazerBaixa(m: Pick<Movimento, 'id' | 'descricao' | 'historico'>): Baixa {
  return { id: m.id, contrapartida: '', historico: m.historico, complemento: limparDescricao(m.descricao), tem_nf: false, nf_numero: '', vinculos: [] }
}

// ---------------------------------------------------------------- contas de cada tipo de nota

/** Conta do plano para o tipo de nota quando ninguém configurou: fornecedores a pagar / clientes a receber. */
export function contaPadraoNota(tipo: TipoNota, plano: ContaPlano[]): ContaPlano | null {
  const pagar = tipo === 'entrada' || tipo === 'servico_tomado'
  const pontos = (c: ContaPlano) => {
    const d = semAcento(c.descricao)
    if (pagar) return (/fornecedor/.test(d) ? 2 : 0) + (/pagar/.test(d) ? 1 : 0) + (/adiant/.test(d) ? -5 : 0) + (/^2/.test(c.classificacao) ? 1 : -5)
    return (/client/.test(d) ? 2 : 0) + (/receber/.test(d) ? 1 : 0) + (/adiant/.test(d) ? -5 : 0) + (/^1/.test(c.classificacao) ? 1 : -5)
  }
  let melhor: ContaPlano | null = null
  let mp = 2
  for (const c of plano) {
    if (c.tipo !== 'A') continue
    const p = pontos(c)
    if (p > mp) {
      melhor = c
      mp = p
    }
  }
  return melhor
}

/** Conta e histórico de um tipo de nota: o da empresa, senão o padrão de todas, senão o sugerido do plano. */
export function contaDoTipo(tipo: TipoNota, configs: ContaNota[], clienteId: string, plano: ContaPlano[]) {
  const da = configs.find((c) => c.tipo === tipo && c.cliente_id === clienteId && c.conta)
  const geral = configs.find((c) => c.tipo === tipo && c.cliente_id === null && c.conta)
  const cfg = da ?? geral
  if (cfg) return { conta: cfg.conta, historico: cfg.historico, origem: da ? ('empresa' as const) : ('todas' as const) }
  return { conta: contaPadraoNota(tipo, plano)?.reduzido ?? '', historico: '', origem: 'sugerida' as const }
}

// ---------------------------------------------------------------- relatório de notas

export interface MapaNotas {
  cabecalho: number
  numero: number
  data: number
  vencimento: number
  cnpj: number
  nome: number
  valor: number
  liquido: number
}

export function detectarMapaNotas(linhas: string[][]): MapaNotas {
  const m: MapaNotas = { cabecalho: -1, numero: -1, data: -1, vencimento: -1, cnpj: -1, nome: -1, valor: -1, liquido: -1 }
  const cab = linhas.slice(0, 40).findIndex((l) => {
    const c = l.map((x) => semAcento(x ?? ''))
    return c.some((x) => /valor|total|vlr/.test(x)) && c.some((x) => /nota|numero|^n[o°º.]|^nf|document|razao|nome|fornecedor|prestador|tomador|cliente/.test(x))
  })
  if (cab < 0) return m
  m.cabecalho = cab
  const c = linhas[cab].map((x) => semAcento(x ?? '').replace(/\s+/g, ' '))
  const usados = () => Object.entries(m).filter(([k]) => k !== 'cabecalho').map(([, v]) => v)
  const achar = (...res: RegExp[]) => {
    for (const re of res) {
      const i = c.findIndex((x, k) => x && !usados().includes(k) && re.test(x))
      if (i >= 0) return i
    }
    return -1
  }
  m.cnpj = achar(/cnpj|cpf/, /inscri/)
  m.liquido = achar(/liquid/)
  m.vencimento = achar(/venc/)
  m.data = achar(/emiss/, /^data|^dt\b|^dt\.|entrada/)
  m.numero = achar(/^(n[o°º]?\.? ?(da )?(nota|nf|documento|doc)|numero( da)? (nota|nf|nfs|nfse|documento)|nota fiscal|nf-?e|nfs-?e)$/, /^(numero|nota|nf|n[o°º]\.?|num\.?|documento|doc\.?|nro\.?)$/, /nota|numero/)
  m.nome = achar(/razao social|^nome|fornecedor|prestador|tomador|emitente|destinat|cliente|participante|favorecido/)
  m.valor = achar(/valor (total|bruto|da nota|do documento|dos servicos|do servico|contabil)|^valor$|^vl\.? ?total|^vlr\.? ?total|^total( da nota)?$/, /valor|vlr|^vl\b|total/)
  return m
}

export interface NotaLida {
  tipo: TipoNota
  numero: string
  data: string
  vencimento: string | null
  cnpj: string
  nome: string
  valor: number
  valor_liquido: number
  chave: string
}

export const chaveNota = (n: Omit<NotaLida, 'chave'>) =>
  [n.tipo, nfNum(n.numero) || n.numero.trim(), digitos(n.cnpj) || semAcento(n.nome), n.valor_liquido.toFixed(2), n.vencimento ?? ''].join('|')

export function lerNotas(linhas: string[][], mapa: MapaNotas, tipo: TipoNota) {
  const avisos: string[] = []
  const notas: NotaLida[] = []
  if (mapa.valor < 0 || mapa.data < 0 || (mapa.nome < 0 && mapa.cnpj < 0)) {
    return { notas, avisos: ['Não encontrei as colunas de data, valor e fornecedor/cliente (nome ou CNPJ). Ajuste as colunas abaixo.'] }
  }
  const vistos = new Set<string>()
  let ignoradas = 0
  for (const l of linhas.slice(mapa.cabecalho + 1)) {
    const pega = (i: number) => (i >= 0 ? (l[i] ?? '').toString().trim() : '')
    const valor = numeroBR(pega(mapa.valor))
    const data = dataBR(pega(mapa.data), true)
    if (!valor || valor <= 0 || !data) {
      if (l.some((x) => (x ?? '').toString().trim())) ignoradas++
      continue
    }
    const liq = mapa.liquido >= 0 ? numeroBR(pega(mapa.liquido)) : null
    const n: Omit<NotaLida, 'chave'> = {
      tipo,
      numero: pega(mapa.numero),
      data,
      vencimento: mapa.vencimento >= 0 ? dataBR(pega(mapa.vencimento), true) : null,
      cnpj: digitos(pega(mapa.cnpj)),
      nome: pega(mapa.nome).toUpperCase().slice(0, 150),
      valor: r2(valor),
      valor_liquido: r2(liq && liq > 0 ? liq : valor),
    }
    if (!n.nome && !n.cnpj) {
      ignoradas++
      continue
    }
    let chave = chaveNota(n)
    // mesma nota e mesmo valor repetidos no arquivo (ex.: duas parcelas iguais sem vencimento)
    for (let k = 2; vistos.has(chave); k++) chave = `${chaveNota(n)}|${k}`
    vistos.add(chave)
    notas.push({ ...n, chave })
  }
  if (ignoradas) avisos.push(`${ignoradas} linha(s) sem data, valor ou fornecedor/cliente foram ignoradas (totais, subtítulos...).`)
  if (mapa.liquido < 0 && (tipo === 'servico_tomado' || tipo === 'servico_prestado'))
    avisos.push('Sem coluna de valor líquido: vou procurar no extrato o valor total da nota. Se houver retenções (IRRF, ISS, PIS/COFINS/CSLL, INSS), informe a coluna do valor líquido.')
  return { notas, avisos }
}
