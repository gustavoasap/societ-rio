// Meses anteriores no Controle de Honorários: o que foi faturado e recebido em cada mês, informado pelo
// Razão contábil, pelos XMLs das NFS-e emitidas ou à mão. Só entra o que o cliente devia naquele mês:
// mês pago pelo parceiro (ex.: Way Group), mês antes do 1º devido (regra do dia 20), mês suspenso ou
// sem honorário ficam de fora, com o motivo.
import type { Celula } from '../../tributario/importacao/xlsx'
import { dataDe, type RazaoLido } from '../../contabil/fornecedores/razao'
import type { ItemXml } from '../../fiscal/mei/xml'
import { identificarCliente, nomeNaDescricao, type ClienteRef } from './extrato'
import {
  ativoNoMes,
  linhaDoMes,
  mesDe,
  parceiroDoMes,
  primeiroMesDevido,
  somarMes,
  suspensoNoMes,
  type ClienteHon,
  type CondicaoResolvida,
  type ConfigHon,
  type HonorarioBase,
  type Mensal,
  type PeriodoParceiro,
} from './calculo'

const r2 = (v: number) => Math.round(v * 100) / 100

/** Situação do cliente num mês, calculada pelas regras do controle (Honorarios.tsx monta com linhaDoMes). */
export interface EstadoMes {
  /** Motivo de o mês não ser devido pelo cliente (null = devido) */
  motivo: string | null
  /** Honorário da Base no mês */
  base: number | null
  /** Valor do mês hoje (ajustado ou o da base) */
  valor: number
  /** Já recebido no mês (inclusive pelo caução) */
  recebido: number
  /** Data de recebimento já gravada */
  recebidoEm: string | null
}

export type EstadoDoMes = (clienteId: string, mes: string) => EstadoMes

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const mesTexto = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`

/**
 * Situação de cada cliente em cada mês pelas regras do controle: suspensão, parceiro responsável pela
 * mensalidade, 1º mês devido (condição de início ou, sem ela, a regra do dia 20 sobre a data de abertura)
 * e o honorário da Base / valor ajustado / recebimento já gravados.
 */
export function montarEstado({
  clientes,
  hons,
  mensais,
  periodos,
  condicoes,
  nomesParceiros,
  cfg,
  hoje,
}: {
  clientes: Map<string, ClienteHon>
  hons: Map<string, HonorarioBase[]>
  mensais: Map<string, Mensal>
  periodos: Map<string, PeriodoParceiro[]>
  condicoes: Map<string, CondicaoResolvida>
  nomesParceiros: Map<string, string>
  cfg: ConfigHon
  hoje: string
}): EstadoDoMes {
  const mesAtual = mesDe(hoje)
  return (clienteId, mes) => {
    const fora = (motivo: string): EstadoMes => ({ motivo, base: null, valor: 0, recebido: 0, recebidoEm: null })
    const c = clientes.get(clienteId)
    if (!c) return fora('Cliente não encontrado')
    if (!ativoNoMes(c, mes))
      return fora(c.data_encerramento ? `Cliente inativo: baixa em ${c.data_encerramento.split('-').reverse().join('/')}` : 'Cliente inativo')
    if (mes > mesAtual) return fora('Mês futuro')
    if (c.sem_honorario) return fora('Cliente sem honorário')
    if (suspensoNoMes(c, mes)) return fora('Cliente suspenso neste mês')
    const par = parceiroDoMes(periodos.get(clienteId) ?? [], mes, nomesParceiros)
    if (par) return fora(`Mensalidade do parceiro ${par.nome} (parcela ${par.parcela} de ${par.total})`)
    if (c.data_inicio_servicos && mes < mesDe(c.data_inicio_servicos))
      return fora(`Antes do início dos serviços (${mesTexto(mesDe(c.data_inicio_servicos))})`)
    const cond = condicoes.get(clienteId) ?? null
    const primeiro = cond?.primeiroMes ?? (c.data_abertura ? primeiroMesDevido(c.data_abertura) : null)
    if (primeiro && mes < primeiro) {
      const dia20 = !!c.data_abertura && mesDe(c.data_abertura) < primeiro && mes === mesDe(c.data_abertura)
      return fora(dia20 ? `Aberta do dia 20 em diante: 1º mês devido é ${mesTexto(primeiro)}` : `Antes do 1º mês devido (${mesTexto(primeiro)})`)
    }
    const mensal = mensais.get(`${clienteId}|${mes}`) ?? null
    if (mensal?.valor_ajustado !== null && mensal?.valor_ajustado !== undefined && Number(mensal.valor_ajustado) === 0 && !mensal.recebido_em)
      return fora('Mês sem mensalidade')
    const l = linhaDoMes(c, hons.get(clienteId) ?? [], mensal, mes, cfg, hoje, null, cond)
    if (!l) return { motivo: null, base: null, valor: 0, recebido: 0, recebidoEm: null }
    return { motivo: null, base: l.base, valor: l.valor, recebido: l.recebido, recebidoEm: mensal?.recebido_em ?? null }
  }
}

/** Valor faturado de um cliente num mês (débito no razão de clientes ou NFS-e emitida). */
export interface Faturado {
  clienteId: string
  mes: string
  valor: number
  ref: string
}

/** Valor recebido de um cliente (crédito no razão de clientes, NFS-e emitida no recebimento). */
export interface Recebido {
  clienteId: string
  data: string
  valor: number
  ref: string
  /** Mês certo que o recebimento paga (NFS-e emitida no recebimento); sem ele, paga o mais antigo em aberto */
  mes?: string
}

export interface ItemPlano {
  clienteId: string
  mes: string
  base: number | null
  /** Faturado informado (null = não veio) */
  faturado: number | null
  /** Novo valor_ajustado: undefined = não mexe; null = volta ao valor da base */
  valorAjustado?: number | null
  /** Valor do mês depois da importação */
  valor: number
  /** Recebido acrescentado por esta importação */
  recebido: number
  /** Total recebido no mês depois da importação (null = não mexe no recebimento) */
  valorRecebido: number | null
  recebidoEm: string | null
  refs: string[]
}

export interface Ignorado {
  clienteId: string | null
  nome: string
  mes: string | null
  valor: number
  ref: string
  motivo: string
}

export interface Plano {
  itens: ItemPlano[]
  ignorados: Ignorado[]
}

/**
 * Junta o faturado e o recebido informados com a situação de cada mês.
 * - Faturado: vira o valor do mês (valor ajustado quando difere da Base).
 * - Recebido: paga o mês indicado ou, sem mês, o mais antigo em aberto de `deMes` até o mês do recebimento
 *   (o que sobra vai para o mês seguinte, como adiantamento; sem mês devido, fica de fora).
 * - Diferença até `tolerancia` (tarifa do boleto) conta como recebido integral.
 */
export function planejar({
  faturados,
  recebidos,
  estado,
  deMes,
  ateMes,
  nomeCliente,
  tolerancia = 0.01,
}: {
  faturados: Faturado[]
  recebidos: Recebido[]
  estado: EstadoDoMes
  deMes: string
  ateMes: string
  nomeCliente: (id: string) => string
  tolerancia?: number
}): Plano {
  const itens = new Map<string, ItemPlano>()
  const ignorados: Ignorado[] = []
  const chave = (c: string, m: string) => `${c}|${m}`
  const item = (clienteId: string, mes: string) => {
    const k = chave(clienteId, mes)
    let it = itens.get(k)
    if (!it) {
      const e = estado(clienteId, mes)
      it = { clienteId, mes, base: e.base, faturado: null, valor: e.valor, recebido: 0, valorRecebido: null, recebidoEm: null, refs: [] }
      itens.set(k, it)
    }
    return it
  }
  const ignorar = (clienteId: string, mes: string | null, valor: number, ref: string, motivo: string) =>
    ignorados.push({ clienteId, nome: nomeCliente(clienteId), mes, valor: r2(valor), ref, motivo })

  // Faturado: soma por cliente e mês
  const somaFat = new Map<string, { clienteId: string; mes: string; valor: number; refs: string[] }>()
  for (const f of faturados) {
    const k = chave(f.clienteId, f.mes)
    const s = somaFat.get(k) ?? { clienteId: f.clienteId, mes: f.mes, valor: 0, refs: [] }
    s.valor += f.valor
    s.refs.push(f.ref)
    somaFat.set(k, s)
  }
  for (const s of somaFat.values()) {
    const e = estado(s.clienteId, s.mes)
    if (e.motivo) {
      ignorar(s.clienteId, s.mes, s.valor, s.refs.join(', '), e.motivo)
      continue
    }
    if (s.valor <= 0) continue
    const it = item(s.clienteId, s.mes)
    it.faturado = r2(s.valor)
    it.valor = it.faturado
    it.valorAjustado = e.base !== null && Math.abs(e.base - it.faturado) < 0.01 ? null : it.faturado
    it.refs.push(...s.refs)
  }

  /** Em aberto no mês, já com o faturado e os recebimentos desta importação. */
  const abertoDe = (clienteId: string, mes: string) => {
    const e = estado(clienteId, mes)
    if (e.motivo) return 0
    const it = itens.get(chave(clienteId, mes))
    const valor = it ? it.valor : e.valor
    return r2(Math.max(0, valor - e.recebido - (it?.recebido ?? 0)))
  }
  const pagar = (r: Recebido, mes: string, v: number) => {
    const e = estado(r.clienteId, mes)
    const it = item(r.clienteId, mes)
    it.recebido = r2(it.recebido + v)
    const total = r2(e.recebido + it.recebido)
    // Diferença pequena (tarifa do boleto): dá o mês como recebido integral
    it.valorRecebido = it.valor - total <= tolerancia ? it.valor : total
    it.recebidoEm = !it.recebidoEm || r.data > it.recebidoEm ? r.data : it.recebidoEm
    if (!it.refs.includes(r.ref)) it.refs.push(r.ref)
  }

  for (const r of [...recebidos].sort((a, b) => a.data.localeCompare(b.data))) {
    let resta = r2(r.valor)
    if (resta <= 0) continue
    if (r.mes) {
      const e = estado(r.clienteId, r.mes)
      if (e.motivo) {
        ignorar(r.clienteId, r.mes, resta, r.ref, e.motivo)
        continue
      }
      const ab = abertoDe(r.clienteId, r.mes)
      if (ab <= 0) {
        ignorar(r.clienteId, r.mes, resta, r.ref, 'Mês já recebido')
        continue
      }
      pagar(r, r.mes, resta - ab <= tolerancia ? resta : ab)
      if (resta - ab > tolerancia) ignorar(r.clienteId, r.mes, resta - ab, r.ref, 'Recebido a mais que o valor do mês')
      continue
    }
    // Paga o mais antigo em aberto até o mês do recebimento; o que sobra vai para o mês seguinte (adiantamento)
    const limite = somarMes(mesDe(r.data), 1)
    for (let m = deMes; m <= limite && m <= somarMes(ateMes, 1) && resta > tolerancia; m = somarMes(m, 1)) {
      const ab = abertoDe(r.clienteId, m)
      if (ab <= 0) continue
      const v = resta - ab <= tolerancia ? resta : Math.min(resta, ab)
      pagar(r, m, v)
      resta = r2(resta - v)
    }
    if (resta > tolerancia) ignorar(r.clienteId, mesDe(r.data), resta, r.ref, 'Recebimento sem honorário em aberto (devido) até o mês seguinte')
  }

  return {
    itens: [...itens.values()].filter((i) => i.faturado !== null || i.recebido > 0).sort((a, b) => a.mes.localeCompare(b.mes) || nomeCliente(a.clienteId).localeCompare(nomeCliente(b.clienteId))),
    ignorados,
  }
}

// ---------------------------------------------------------------------------
// Razão contábil
// ---------------------------------------------------------------------------

/** Conta do razão: clientes a receber (D = faturado, C = recebido) ou receita de honorários (C = faturado). */
export type TipoConta = 'clientes' | 'receita'

export interface LidoFontes {
  faturados: Faturado[]
  recebidos: Recebido[]
  ignorados: Ignorado[]
  /** Primeiro e último mês com lançamento */
  meses: string[]
}

const textoCelula = (v: Celula | undefined) => (v === null || v === undefined ? '' : String(v))

/** Lançamentos do razão viram faturado/recebido por cliente (identificado pelo nome da subconta ou pelo histórico). */
export function lerRazaoHonorarios(r: RazaoLido, tipo: TipoConta, clientes: ClienteRef[]): LidoFontes {
  const faturados: Faturado[] = []
  const recebidos: Recebido[] = []
  const ignorados: Ignorado[] = []
  const meses = new Set<string>()
  const porConta = new Map<string, ClienteRef | null>()
  for (const l of r.lancs) {
    const mes = mesDe(l.data)
    meses.add(mes)
    const desc = `${l.forn} ${l.hist}`
    let cli = l.conta ? porConta.get(l.conta) : undefined
    if (cli === undefined) {
      cli = l.conta ? identificarCliente(l.conta, clientes) : null
      if (l.conta) porConta.set(l.conta, cli)
    }
    cli = cli ?? identificarCliente(desc, clientes)
    const ref = `Razão ${l.data.split('-').reverse().join('/')}${l.hist ? ` · ${l.hist.slice(0, 80)}` : ''}`
    const valorFat = tipo === 'clientes' ? l.d : l.c - l.d
    const valorRec = tipo === 'clientes' ? l.c : 0
    if (!cli) {
      const v = valorFat || valorRec
      if (v) ignorados.push({ clienteId: null, nome: textoCelula(l.conta || l.forn || l.hist).slice(0, 80), mes, valor: r2(v), ref, motivo: 'Cliente não encontrado na Base (ou inativo)' })
      continue
    }
    if (valorFat > 0) faturados.push({ clienteId: cli.id, mes, valor: r2(valorFat), ref })
    else if (valorFat < 0) faturados.push({ clienteId: cli.id, mes, valor: r2(valorFat), ref: `${ref} (estorno)` })
    if (valorRec > 0) recebidos.push({ clienteId: cli.id, data: l.data, valor: r2(valorRec), ref })
  }
  return { faturados, recebidos, ignorados, meses: [...meses].sort() }
}

// ---------------------------------------------------------------------------
// XMLs das NFS-e emitidas pelo escritório
// ---------------------------------------------------------------------------

/** Mês a que a nota se refere: o da competência/emissão da nota ou o anterior (nota emitida no mês seguinte). */
export type MesDaNota = 'mesmo' | 'anterior'

export function lerNfseHonorarios(
  itensXml: ItemXml[],
  clientes: ClienteRef[],
  { mesDaNota, recebidaNaEmissao }: { mesDaNota: MesDaNota; recebidaNaEmissao: boolean },
): LidoFontes {
  const faturados: Faturado[] = []
  const recebidos: Recebido[] = []
  const ignorados: Ignorado[] = []
  const meses = new Set<string>()
  const canceladas = new Set(itensXml.filter((i) => i.k === 'cancel').map((i) => (i as { chave: string }).chave))
  const vistas = new Set<string>()
  const porDoc = new Map(clientes.filter((c) => c.cnpj).map((c) => [c.cnpj!.replace(/\D/g, ''), c]))
  for (const i of itensXml) {
    if (i.k === 'ign') {
      ignorados.push({ clienteId: null, nome: i.arquivo, mes: null, valor: 0, ref: i.arquivo, motivo: i.motivo })
      continue
    }
    if (i.k === 'nfe') {
      ignorados.push({ clienteId: null, nome: i.arquivo, mes: null, valor: i.venda, ref: `${i.t} ${i.n}`, motivo: 'Não é NFS-e' })
      continue
    }
    if (i.k !== 'nfse') continue
    if (vistas.has(i.chave)) continue
    vistas.add(i.chave)
    const ref = `NFS-e ${i.n}`
    const mesNota = mesDe(i.d)
    const mes = mesDaNota === 'anterior' ? somarMes(mesNota, -1) : mesNota
    if (i.cancelada || canceladas.has(i.chave)) {
      ignorados.push({ clienteId: null, nome: i.tomador, mes, valor: i.v, ref, motivo: 'Nota cancelada' })
      continue
    }
    const cli = (i.tomadorDoc && porDoc.get(i.tomadorDoc)) || identificarCliente(i.tomador, clientes)
    if (!cli) {
      ignorados.push({ clienteId: null, nome: i.tomador || i.arquivo, mes, valor: i.v, ref, motivo: 'Tomador não é cliente ativo da Base' })
      continue
    }
    meses.add(mes)
    faturados.push({ clienteId: cli.id, mes, valor: i.v, ref })
    if (recebidaNaEmissao) recebidos.push({ clienteId: cli.id, data: i.d, valor: i.v, ref, mes })
  }
  return { faturados, recebidos, ignorados, meses: [...meses].sort() }
}

// ---------------------------------------------------------------------------
// Relatório do sistema de cobrança (Relação Analítica: razão social, histórico, vencimento, data pagto, valor)
// ---------------------------------------------------------------------------

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
/** Nome para comparar: sem acento, pontuação, CNPJ/CPF no começo (MEI) e sufixo LTDA/ME/EPP/EIRELI. */
export function nomeComparavel(s: string) {
  return semAcento(s)
    .toUpperCase()
    .replace(/^\s*\d{2}\.\d{3}\.\d{3}\s+/, '')
    .replace(/[^A-Z0-9&]+/g, ' ')
    .replace(/\b(LTDA|LTYDA|ME|EPP|EIRELI|SLU|S A|SA)\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Clientes da Base com esse nome (igual, sem sufixo); sem nenhum igual, o único cujas palavras casam nos dois sentidos. */
export function clientesPeloNome(nome: string, clientes: ClienteRef[]): ClienteRef[] {
  const alvo = nomeComparavel(nome)
  if (!alvo) return []
  const iguais = clientes.filter((c) => nomeComparavel(c.razao_social) === alvo || (c.nome_fantasia && nomeComparavel(c.nome_fantasia) === alvo))
  if (iguais.length) {
    const ativos = iguais.filter((c) => c.status !== 'encerrado')
    return ativos.length ? ativos : iguais.slice(0, 1)
  }
  const parecidos = clientes.filter((c) => nomeNaDescricao(c.razao_social, nome) && nomeNaDescricao(nome, c.razao_social))
  return parecidos.length === 1 ? parecidos : []
}

/** Meses do histórico "Honorários ref: 08/2026" ou "ref: 07 e 08/2026" (vazio se não houver referência). */
export function mesesDoHistorico(hist: string): string[] {
  const m = hist.match(/ref\.?:?\s*(.+)$/i)
  if (!m) return []
  const ano = m[1].match(/(20\d{2})/)
  if (!ano) return []
  const antes = m[1].slice(0, ano.index)
  const ms = [...antes.matchAll(/\b(\d{1,2})\b/g)].map((x) => Number(x[1])).filter((n) => n >= 1 && n <= 12)
  return [...new Set(ms)].map((n) => `${ano[1]}-${String(n).padStart(2, '0')}`).sort()
}

export interface LinhaRelatorio {
  nome: string
  hist: string
  venc: string | null
  pago: string | null
  valor: number
}

/** Linhas da Relação Analítica do sistema de cobrança (Razão Social, Histórico, Vencimento, Data Pagto, valor). */
export function lerLinhasRelatorio(celulas: Celula[][]): LinhaRelatorio[] {
  const norm = (v: Celula | undefined) => semAcento(textoCelula(v)).toLowerCase().trim()
  const iCab = celulas.findIndex((r) => r.some((v) => norm(v) === 'razao social') && r.some((v) => /pagto|pagamento/.test(norm(v))))
  if (iCab < 0) throw new Error('Não encontrei o cabeçalho do relatório (Razão Social, Vencimento, Data Pagto).')
  const cab = celulas[iCab].map(norm)
  const col = (re: RegExp) => cab.findIndex((v) => re.test(v))
  const cNome = col(/^razao social$/)
  const cHist = col(/historico/)
  const cVenc = col(/vencimento/)
  const cPag = col(/pagto|pagamento/)
  const cValor = col(/rendimento|^valor/)
  if (cValor < 0 || cVenc < 0) throw new Error('Não encontrei as colunas de valor e vencimento do relatório.')
  const linhas: LinhaRelatorio[] = []
  for (const r of celulas.slice(iCab + 1)) {
    const nome = textoCelula(r[cNome]).trim()
    const bruto = r[cValor]
    const valor = typeof bruto === 'number' ? bruto : Number(String(bruto ?? '').replace(/\./g, '').replace(',', '.'))
    if (!nome || !(valor > 0) || /registro\(s\)|^totais/i.test(nome)) continue
    const hist = cHist >= 0 ? textoCelula(r[cHist]).trim() : ''
    const venc = dataDe(r[cVenc])
    if (!hist && !venc) continue
    linhas.push({ nome, hist, venc, pago: cPag >= 0 ? dataDe(r[cPag]) : null, valor: r2(valor) })
  }
  return linhas
}

export interface LidoRelatorio extends LidoFontes {
  /** Nomes do relatório sem cliente na Base (ou com mais de um), para vincular à mão */
  semVinculo: { nome: string; opcoes: ClienteRef[]; vinculado: boolean }[]
}

/**
 * Relatório do sistema de cobrança: o mês vem do "ref: MM/AAAA" do histórico (sem ele, o mês mais comum do
 * relatório; sem nenhum, o do vencimento). Com data de pagamento, a linha é recebida nessa data e paga
 * aquele mês (referência a mais de um mês: paga o mais antigo em aberto). Com `usarValor`, o valor da
 * linha também vira o honorário do mês (valor ajustado se diferente da Base).
 */
export function lerRelatorioSistema(
  linhas: LinhaRelatorio[],
  clientes: ClienteRef[],
  { usarValor = false, vinculos = {} }: { usarValor?: boolean; vinculos?: Record<string, string> } = {},
): LidoRelatorio {
  const faturados: Faturado[] = []
  const recebidos: Recebido[] = []
  const ignorados: Ignorado[] = []
  const meses = new Set<string>()
  const semVinculo = new Map<string, { opcoes: ClienteRef[]; vinculado: boolean }>()
  const porId = new Map(clientes.map((c) => [c.id, c]))
  // Mês mais comum das referências: o relatório costuma ser de um mês só
  const conta = new Map<string, number>()
  for (const l of linhas) for (const m of mesesDoHistorico(l.hist)) conta.set(m, (conta.get(m) ?? 0) + 1)
  const mesComum = [...conta.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
  for (const l of linhas) {
    const ref = `Relatório do sistema · ${l.hist || 'Honorários'}${l.pago ? ` · pago ${l.pago.split('-').reverse().join('/')}` : ''}`
    const doHist = mesesDoHistorico(l.hist)
    const ms = doHist.length ? doHist : mesComum ? [mesComum] : l.venc ? [mesDe(l.venc)] : []
    if (!ms.length) {
      ignorados.push({ clienteId: null, nome: l.nome, mes: null, valor: l.valor, ref, motivo: 'Sem mês de referência nem vencimento' })
      continue
    }
    if (!usarValor && !l.pago) continue
    const chave = nomeComparavel(l.nome)
    const vinculado = vinculos[chave] ? porId.get(vinculos[chave]) : undefined
    const pelos = clientesPeloNome(l.nome, clientes)
    const achados = vinculado ? [vinculado] : pelos
    // Vinculado à mão: continua na lista, para poder trocar
    if (vinculado) semVinculo.set(l.nome, { opcoes: pelos.length > 1 ? pelos : [], vinculado: true })
    if (achados.length !== 1) {
      ignorados.push({
        clienteId: null,
        nome: l.nome,
        mes: ms[0],
        valor: l.valor,
        ref,
        motivo: achados.length ? 'Mais de um cliente com esse nome na Base: vincule acima' : 'Cliente não encontrado na Base pelo nome: vincule acima',
      })
      semVinculo.set(l.nome, { opcoes: achados, vinculado: false })
      continue
    }
    const cli = achados[0]
    for (const m of ms) meses.add(m)
    if (ms.length === 1) {
      if (usarValor) faturados.push({ clienteId: cli.id, mes: ms[0], valor: l.valor, ref })
      if (l.pago) recebidos.push({ clienteId: cli.id, data: l.pago, valor: l.valor, ref, mes: ms[0] })
    } else if (l.pago) recebidos.push({ clienteId: cli.id, data: l.pago, valor: l.valor, ref })
  }
  return {
    faturados,
    recebidos,
    ignorados,
    meses: [...meses].sort(),
    semVinculo: [...semVinculo.entries()].map(([nome, v]) => ({ nome, ...v })).sort((a, b) => a.nome.localeCompare(b.nome)),
  }
}

/** Novo início do controle (e da inadimplência automática) quando foram informados meses anteriores a ele. */
export function novoInicio(meses: string[], inicio: string, inadDesde: string) {
  const menor = [...meses].sort()[0]
  if (!menor) return null
  const r: { inicio?: string; inadimplencia_desde?: string } = {}
  if (menor < mesDe(inicio)) r.inicio = `${menor}-01`
  if (menor < mesDe(inadDesde)) r.inadimplencia_desde = `${menor}-01`
  return Object.keys(r).length ? r : null
}
