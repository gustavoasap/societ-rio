// Leitura dos arquivos do Relatório Gerencial: balancete, DRE e razão (Excel .xlsx, .csv/.txt ou .xls salvo como HTML).
// O tipo e o período são reconhecidos pelo título do relatório; o usuário confere e corrige na tela.
import type { Celula } from '../../tributario/importacao/xlsx'
import { dataDe, lerRazao, normalizar, numeroDe } from '../fornecedores/razao'

export type TipoBase = 'balancete' | 'dre' | 'razao'

/** Conta do balancete. Valores com sinal devedor positivo (D = +, C = −). */
export interface ContaBal {
  cls: string
  cod: string
  nome: string
  ant: number
  d: number
  c: number
  atual: number
  /** S = sintética, A = analítica, quando o relatório informa. */
  sint?: boolean
}

export interface LinhaDreLida {
  desc: string
  valor: number
}

/** Razão resumido por conta: movimento por mês e os maiores lançamentos. */
export interface ContaRazao {
  conta: string
  /** Classificação da conta (quando o razão traz o código), usada para achar a conta no balancete. */
  cls?: string
  meses: Record<string, { d: number; c: number }>
  top: { data: string; hist: string; d: number; c: number }[]
}

export interface ArquivoLido {
  tipo: TipoBase
  ini: string
  fim: string
  balancete?: ContaBal[]
  dre?: LinhaDreLida[]
  razao?: ContaRazao[]
  avisos: string[]
}

const textoDe = (v: Celula | undefined) => (v === null || v === undefined ? '' : String(v).trim())
const r2 = (v: number) => Math.round(v * 100) / 100
const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

const ultimoDiaMes = (ym: string) => {
  const [a, m] = ym.split('-').map(Number)
  return `${ym}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, '0')}`
}

/** Período escrito no cabeçalho: "01/01/2026 a 31/03/2026", "Período: 01/2026 a 03/2026", "Janeiro/2026 a Março/2026". */
export function periodoDoCabecalho(texto: string): { ini: string; fim: string } | null {
  const t = semAcento(texto)
  let m = t.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\s*(?:a|ate|-|–|à)\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (m) return { ini: `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`, fim: `${m[6]}-${m[5].padStart(2, '0')}-${m[4].padStart(2, '0')}` }
  m = t.match(/(?<!\d\/)(\d{1,2})\/(\d{4})\s*(?:a|ate|-|–)\s*(\d{1,2})\/(\d{4})/)
  if (m) return { ini: `${m[2]}-${m[1].padStart(2, '0')}-01`, fim: ultimoDiaMes(`${m[4]}-${m[3].padStart(2, '0')}`) }
  const MES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
  const re = new RegExp(`(${MES.join('|')})\\s*(?:/|de)?\\s*(\\d{4})\\s*(?:a|ate|-|–)\\s*(${MES.join('|')})\\s*(?:/|de)?\\s*(\\d{4})`)
  m = t.match(re)
  if (m) return { ini: `${m[2]}-${String(MES.indexOf(m[1]) + 1).padStart(2, '0')}-01`, fim: ultimoDiaMes(`${m[4]}-${String(MES.indexOf(m[3]) + 1).padStart(2, '0')}`) }
  // um mês só: "Competência: 03/2026" ou "Março/2026"
  m = t.match(/(?:competencia|periodo|mes)[:\s]*(\d{1,2})\/(\d{4})/)
  if (m) return { ini: `${m[2]}-${m[1].padStart(2, '0')}-01`, fim: ultimoDiaMes(`${m[2]}-${m[1].padStart(2, '0')}`) }
  return null
}

/** Tipo pelo título do relatório. */
export function tipoDoTexto(texto: string): TipoBase | null {
  const topo = semAcento(texto)
  if (/balancete/.test(topo)) return 'balancete'
  if (/demonstra\w*\s+d[oe]\s+resultado|\bdre\b|demonstrativo de resultado/.test(topo)) return 'dre'
  if (/\braz[aã]o\b|razao analitico|razao contabil/.test(topo)) return 'razao'
  return null
}

/** Classificação sem os grupos zerados do fim (1.1.2.04.000 → 1.1.2.04), para achar a conta mãe. */
export const limparCls = (cls: string) => {
  const ps = cls.replace(/-/g, '.').split('.')
  while (ps.length > 1 && /^0+$/.test(ps[ps.length - 1])) ps.pop()
  return ps.join('.')
}

/** Junta títulos com letras espaçadas ("R E C E I T A S" → "RECEITAS"). */
export function juntarLetras(nome: string) {
  if (!/(?:^|\s)(?:\p{Lu}\s){3,}/u.test(nome)) return nome
  return nome
    .split(' ')
    .reduce<string[]>((acc, t) => {
      const ant = acc[acc.length - 1]
      if (/^\p{Lu}$/u.test(t) && ant !== undefined && /^\p{Lu}+$/u.test(ant)) acc[acc.length - 1] = ant + t
      else acc.push(t)
      return acc
    }, [])
    .join(' ')
}

export const limparContas = (contas: ContaBal[]): ContaBal[] => contas.map((k) => ({ ...k, cls: limparCls(k.cls), nome: juntarLetras(k.nome) }))

/** Reconhece o tipo pelo título; sem título, pelas colunas. */
export function tipoDoArquivo(celulas: Celula[][]): TipoBase | null {
  const pelo = tipoDoTexto(
    celulas
      .slice(0, 12)
      .map((l) => l.map(textoDe).join(' '))
      .join(' '),
  )
  if (pelo) return pelo
  for (const l of celulas.slice(0, 60)) {
    const ns = l.map(normalizar)
    const tem = (re: RegExp) => ns.some((n) => re.test(n))
    if (tem(/^saldo(anterior|inicial)/) && tem(/^(debito|debitos)$/)) return 'balancete'
    if (tem(/^(data|dt)/) && tem(/^historico/)) return 'razao'
  }
  return null
}

// ---------------------------------------------------------------- balancete

const RE_CLS = /^\d+([.-]\d+)*$/

function ladoDe(v: Celula | undefined): 'D' | 'C' | null {
  const s = textoDe(v).toUpperCase()
  if (/(^|[\d\s])D$/.test(s)) return 'D'
  if (/(^|[\d\s])C$/.test(s)) return 'C'
  return null
}

/** Saldo com sinal devedor positivo; D/C pode vir no número ou na coluna seguinte. */
function saldo(v: Celula | undefined, lado: Celula | undefined): number | null {
  const n = numeroDe(v)
  if (n === null) return null
  const l = ladoDe(v) ?? (lado !== undefined && /^[DC]$/i.test(textoDe(lado)) ? (textoDe(lado).toUpperCase() as 'D' | 'C') : null)
  if (l === 'D') return Math.abs(n)
  if (l === 'C') return -Math.abs(n)
  return n
}

export function lerBalancete(celulas: Celula[][]): { contas: ContaBal[]; avisos: string[] } {
  const avisos: string[] = []
  let iCab = -1
  let ix: Record<string, number> = {}
  for (let i = 0; i < Math.min(celulas.length, 60); i++) {
    const ns = (celulas[i] ?? []).map(normalizar)
    const achar = (re: RegExp, usados: number[] = []) => ns.findIndex((n, j) => !!n && !usados.includes(j) && re.test(n))
    const deb = achar(/^(debito|debitos|movdebito|vrdebito)$/)
    const cred = achar(/^(credito|creditos|movcredito|vrcredito)$/)
    if (deb < 0 || cred < 0) continue
    const ant = achar(/^saldo(anterior|inicial)/)
    const atual = achar(/^(saldo(atual|final)?|saldoate.*)$/, [ant])
    const cls = achar(/^(classificacao|class|estrutura|mascara|classificacaoconta)$/)
    const cod = achar(/^(codigo|cod|reduzido|codreduzido|contareduzida|conta)$/, [cls])
    const desc = achar(/^(descricao|nome|nomedaconta|titulo|descricaodaconta|conta)$/, [cls, cod])
    iCab = i
    ix = { deb, cred, ant, atual, cls, cod, desc }
    break
  }
  if (iCab < 0) throw new Error('Não encontrei o cabeçalho do balancete (colunas Débito e Crédito).')

  const contas: ContaBal[] = []
  for (let i = iCab + 1; i < celulas.length; i++) {
    const l = celulas[i] ?? []
    const txt = l.map(textoDe)
    if (!txt.some(Boolean)) continue
    // classificação: coluna própria, ou o primeiro texto com cara de código (1.1.1.01), ou o começo da descrição
    let cls = ix.cls >= 0 ? txt[ix.cls] : ''
    let nome = ix.desc >= 0 ? txt[ix.desc] : ''
    let cod = ix.cod >= 0 ? txt[ix.cod] : ''
    if (!RE_CLS.test(cls)) {
      const cand = txt.find((t, j) => RE_CLS.test(t) && t.includes('.') && j !== ix.deb && j !== ix.cred && j !== ix.ant && j !== ix.atual)
      if (cand) cls = cand
      else {
        const m = (nome || txt.find((t) => /^\d[\d.]*\s+\S/.test(t)) || '').match(/^(\d+(?:\.\d+)+)\s*[-–]?\s*(.+)$/)
        if (m) {
          cls = m[1]
          nome = m[2]
        } else if (RE_CLS.test(cod)) cls = cod
      }
    }
    if (!cls || !RE_CLS.test(cls)) continue
    if (!nome) nome = txt.filter((t, j) => t && !RE_CLS.test(t) && numeroDe(t) === null && j !== ix.cls).sort((a, b) => b.length - a.length)[0] ?? ''
    if (/^total/i.test(nome)) continue
    if (cod === cls) cod = ''
    const d = Math.abs(numeroDe(l[ix.deb]) ?? 0)
    const c = Math.abs(numeroDe(l[ix.cred]) ?? 0)
    const ant = ix.ant >= 0 ? (saldo(l[ix.ant], l[ix.ant + 1]) ?? 0) : 0
    let atual = ix.atual >= 0 ? saldo(l[ix.atual], l[ix.atual + 1]) : null
    if (atual === null) atual = ant + d - c
    contas.push({ cls: cls.replace(/-/g, '.'), cod, nome: nome.replace(/\s+/g, ' ').trim(), ant: r2(ant), d: r2(d), c: r2(c), atual: r2(atual) })
  }
  if (!contas.length) throw new Error('Nenhuma conta encontrada no balancete. Confira se o arquivo tem a classificação das contas (ex.: 1.1.1.01).')
  // saldo atual sem D/C: confere pela movimentação e corrige o sinal
  let corrigidos = 0
  for (const k of contas) {
    if (Math.abs(k.ant + k.d - k.c - k.atual) > 0.05 && Math.abs(k.ant + k.d - k.c + k.atual) < 0.05) {
      k.atual = r2(-k.atual)
      corrigidos++
    }
  }
  if (corrigidos) avisos.push(`${corrigidos} saldo(s) sem indicação D/C tiveram o sinal deduzido pela movimentação.`)
  return { contas: limparContas(contas), avisos }
}

// ---------------------------------------------------------------- DRE

export function lerDre(celulas: Celula[][]): { linhas: LinhaDreLida[]; avisos: string[] } {
  const linhas: LinhaDreLida[] = []
  // coluna do valor: "Saldo"/"Valor"/"Acumulado"/"Total"/"Período" quando houver cabeçalho; senão, o último número da linha
  let colValor = -1
  for (let i = 0; i < Math.min(celulas.length, 40); i++) {
    const ns = (celulas[i] ?? []).map(normalizar)
    const j = ns.findIndex((n) => /^(saldo|valor|acumulado|total|periodo|saldoatual|valoratual|exercicioatual|atual)$/.test(n))
    if (j >= 0) {
      colValor = j
      break
    }
  }
  for (const l of celulas) {
    const txt = l.map(textoDe)
    const desc = txt.filter((t) => t && numeroDe(t) === null && !dataDe(t) && /[a-zA-Z]/.test(t)).sort((a, b) => b.length - a.length)[0]
    if (!desc || desc.length < 3) continue
    let v: number | null = colValor >= 0 ? numeroDe(l[colValor]) : null
    if (v === null) {
      const nums = l.map((x) => numeroDe(x)).filter((x): x is number => x !== null)
      v = nums.length ? nums[nums.length - 1] : null
    }
    if (v === null) continue
    linhas.push({ desc: desc.replace(/^[\s(=+\-–)]+/, '').replace(/\s+/g, ' ').trim(), valor: r2(v) })
  }
  if (!linhas.length) throw new Error('Nenhuma linha com valor encontrada na DRE.')
  return { linhas, avisos: [] }
}

// ---------------------------------------------------------------- razão (resumido por conta)

export function lerRazaoGeral(celulas: Celula[][]): { contas: ContaRazao[]; ini: string; fim: string; avisos: string[] } {
  const r = lerRazao(celulas)
  const por = new Map<string, ContaRazao>()
  for (const l of r.lancs) {
    const nome = l.conta || 'Conta não identificada'
    const k = por.get(nome) ?? { conta: nome, meses: {}, top: [] }
    const ym = l.data.slice(0, 7)
    const m = k.meses[ym] ?? { d: 0, c: 0 }
    m.d = r2(m.d + l.d)
    m.c = r2(m.c + l.c)
    k.meses[ym] = m
    k.top.push({ data: l.data, hist: l.hist, d: l.d, c: l.c })
    por.set(nome, k)
  }
  // guarda só os 15 maiores lançamentos de cada conta
  for (const k of por.values()) k.top = k.top.sort((a, b) => Math.max(b.d, b.c) - Math.max(a.d, a.c)).slice(0, 15)
  const datas = r.lancs.map((l) => l.data).sort()
  const avisos = [...r.avisos]
  if (r.contas.length <= 1) avisos.push('O razão parece ter uma conta só. Para o relatório gerencial, exporte o razão de todas as contas (ou ao menos das contas de resultado).')
  return { contas: [...por.values()], ini: datas[0] ?? '', fim: datas[datas.length - 1] ?? '', avisos }
}

const RE_CLS_RAZAO = /^\d+(?:\.\d+){2,}$/

/**
 * Razão com uma conta por aba (ex.: "Razão Analítico Conta Completa"): cada aba tem o próprio cabeçalho
 * (as colunas mudam de posição) e a conta vem pelo código na coluna "Conta Completa".
 */
export function lerRazaoAbas(abas: { nome: string; celulas: Celula[][] }[]): { contas: ContaRazao[]; ini: string; fim: string; avisos: string[] } {
  const por = new Map<string, ContaRazao>()
  const avisos: string[] = []
  let semConta = 0
  const datas: string[] = []
  for (const aba of abas) {
    if (!aba.celulas.some((l) => l.some((v) => dataDe(v)))) continue
    let r: ReturnType<typeof lerRazao>
    try {
      r = lerRazao(aba.celulas)
    } catch {
      continue
    }
    // código da conta: coluna "Conta Completa"/"Conta"/"Classificação"; senão, o primeiro código que aparecer
    let cls = ''
    for (const l of aba.celulas) {
      const c = l.map(textoDe).find((t) => RE_CLS_RAZAO.test(t))
      if (c) {
        cls = limparCls(c)
        break
      }
    }
    const generico = /^(sheet|planilha|plan)\s*\d+$/i.test(aba.nome.trim())
    const nome = cls || (generico ? '' : aba.nome.trim()) || r.contas[0] || ''
    if (!nome) {
      semConta++
      continue
    }
    const k = por.get(nome) ?? { conta: generico || !aba.nome.trim() ? nome : aba.nome.trim(), cls: cls || undefined, meses: {}, top: [] }
    for (const l of r.lancs) {
      const ym = l.data.slice(0, 7)
      const m = k.meses[ym] ?? { d: 0, c: 0 }
      m.d = r2(m.d + l.d)
      m.c = r2(m.c + l.c)
      k.meses[ym] = m
      k.top.push({ data: l.data, hist: l.hist, d: l.d, c: l.c })
      datas.push(l.data)
    }
    k.top = k.top.sort((a, b) => Math.max(b.d, b.c) - Math.max(a.d, a.c)).slice(0, 15)
    por.set(nome, k)
  }
  if (semConta) avisos.push(`${semConta} aba(s) sem código de conta identificado foram ignoradas.`)
  datas.sort()
  return { contas: [...por.values()], ini: datas[0] ?? '', fim: datas[datas.length - 1] ?? '', avisos }
}

/** Planilha com várias abas: razão com uma conta por aba; nos demais casos, vale a primeira aba. */
export function lerPlanilhasGerencial(abas: { nome: string; celulas: Celula[][] }[]): ArquivoLido {
  const comDados = abas.filter((a) => a.celulas.some((l) => l.some((v) => textoDe(v))))
  if (comDados.length <= 1) return lerArquivoGerencial(comDados[0]?.celulas ?? abas[0]?.celulas ?? [])
  const tipo = tipoDoArquivo(comDados[0].celulas)
  const pareceRazao = comDados.filter((a) => {
    const ns = a.celulas.slice(0, 15).flatMap((l) => l.map(normalizar))
    return ns.some((n) => /^(data|dt)/.test(n)) && ns.some((n) => /^historico/.test(n))
  }).length
  if (tipo === 'razao' || (tipo === null && pareceRazao >= comDados.length / 2)) {
    const topo = comDados
      .slice(0, 2)
      .flatMap((a) => a.celulas.slice(0, 15))
      .map((l) => l.map(textoDe).join(' '))
      .join(' ')
    const per = periodoDoCabecalho(topo)
    const z = lerRazaoAbas(comDados)
    if (!z.contas.length) throw new Error('Nenhuma conta com lançamentos encontrada nas abas do razão.')
    const ini = per?.ini ?? (z.ini ? `${z.ini.slice(0, 7)}-01` : '')
    const fim = per?.fim ?? (z.fim ? ultimoDiaMes(z.fim.slice(0, 7)) : '')
    return { tipo: 'razao', ini, fim, razao: z.contas, avisos: [`Razão com ${z.contas.length} conta(s), uma por aba.`, ...z.avisos] }
  }
  return lerArquivoGerencial(comDados[0].celulas)
}

/** Lê o arquivo e devolve tipo, período e conteúdo. */
export function lerArquivoGerencial(celulas: Celula[][], tipoForcado?: TipoBase): ArquivoLido {
  const tipo = tipoForcado ?? tipoDoArquivo(celulas)
  if (!tipo) throw new Error('Não reconheci o relatório. Envie o Balancete, a DRE ou o Razão exportados do sistema contábil.')
  const topo = celulas
    .slice(0, 15)
    .map((l) => l.map(textoDe).join(' '))
    .join(' ')
  const per = periodoDoCabecalho(topo)
  if (tipo === 'balancete') {
    const b = lerBalancete(celulas)
    return { tipo, ini: per?.ini ?? '', fim: per?.fim ?? '', balancete: b.contas, avisos: [...b.avisos, ...(per ? [] : ['Período não encontrado no cabeçalho: informe as datas.'])] }
  }
  if (tipo === 'dre') {
    const d = lerDre(celulas)
    return { tipo, ini: per?.ini ?? '', fim: per?.fim ?? '', dre: d.linhas, avisos: per ? [] : ['Período não encontrado no cabeçalho: informe as datas.'] }
  }
  const z = lerRazaoGeral(celulas)
  const ini = per?.ini ?? (z.ini ? `${z.ini.slice(0, 7)}-01` : '')
  const fim = per?.fim ?? (z.fim ? ultimoDiaMes(z.fim.slice(0, 7)) : '')
  return { tipo, ini, fim, razao: z.contas, avisos: z.avisos }
}
