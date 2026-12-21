// Leitura do Razão contábil da conta de Fornecedores (Excel .xlsx, .csv/.txt ou .xls salvo como HTML).
// Aceita o razão de uma conta só ou o razão analítico com uma subconta por fornecedor (o nome da conta vira o fornecedor).
// Colunas reconhecidas pelo cabeçalho: Data, Histórico, Débito, Crédito, Saldo, Documento/NF, Fornecedor, Lote.
// Sem colunas de débito/crédito separadas, usa Valor + D/C ou a variação do saldo para saber o lado.
import type { Celula } from '../../tributario/importacao/xlsx'

export interface LancLido {
  data: string
  hist: string
  d: number
  c: number
  nf: string
  forn: string
  parc: string
  lote: string
  conta: string
}

export interface RazaoLido {
  lancs: LancLido[]
  /** Saldo anterior da conta (natureza credora: positivo = a pagar). Soma das subcontas. */
  saldoAnterior: number | null
  /** Saldo final informado no arquivo, para conferência. */
  saldoFinal: number | null
  contas: string[]
  avisos: string[]
  /** Período escrito no cabeçalho do razão ("01/07/2026 a 31/07/2026"), quando houver. */
  periodo: { ini: string; fim: string } | null
}

/** Período do cabeçalho: as duas primeiras datas dd/mm/aaaa ligadas por "a", "até" ou "-". */
export function periodoDoRazao(celulas: Celula[][]): { ini: string; fim: string } | null {
  const topo = celulas
    .slice(0, 15)
    .map((l) => l.map((v) => (v === null || v === undefined ? '' : String(v))).join(' '))
    .join(' ')
  const m = topo.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\s*(?:a|até|ate|-|–)\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/i)
  if (!m) return null
  const iso = (d: string, mm: string, a: string) => `${a}-${mm.padStart(2, '0')}-${d.padStart(2, '0')}`
  const ini = iso(m[1], m[2], m[3])
  const fim = iso(m[4], m[5], m[6])
  return ini <= fim ? { ini, fim } : null
}

export const normalizar = (s: unknown) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '')

const textoDe = (v: Celula | undefined) => (v === null || v === undefined ? '' : String(v).trim())

const r2 = (v: number) => Math.round(v * 100) / 100

/** Número de uma célula: aceita número do Excel, "1.234,56", "1234.56", "(1.234,56)", "1.234,56 D". */
export function numeroDe(v: Celula | undefined): number | null {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  let s = v.trim().replace(/R\$|\s/g, '')
  let neg = false
  if (/^\(.*\)$/.test(s)) {
    neg = true
    s = s.slice(1, -1)
  }
  s = s.replace(/[DCdc]$/, '')
  if (s.endsWith('-')) {
    neg = !neg
    s = s.slice(0, -1)
  }
  if (!/^-?[\d.,]+$/.test(s) || !/\d/.test(s)) return null
  if (s.startsWith('-')) {
    neg = !neg
    s = s.slice(1)
  }
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  else if ((s.match(/\./g) ?? []).length > 1 || /\.\d{3}$/.test(s)) s = s.replace(/\./g, '')
  const n = Number(s)
  if (!Number.isFinite(n)) return null
  return neg ? -n : n
}

/** Lado (D/C) escrito junto do valor ou em coluna própria. */
function ladoDe(v: Celula | undefined): 'D' | 'C' | null {
  const s = textoDe(v).toUpperCase()
  if (/(^|[\d\s])D$/.test(s) || s === 'D' || s.startsWith('DEB')) return 'D'
  if (/(^|[\d\s])C$/.test(s) || s === 'C' || s.startsWith('CRED')) return 'C'
  return null
}

/** Saldo com sinal na natureza credora (C = positivo, D = negativo). Sem D/C, mantém o sinal do número. */
function saldoDe(v: Celula | undefined, lado?: Celula): number | null {
  const n = numeroDe(v)
  if (n === null) return null
  const l = ladoDe(lado) ?? ladoDe(v)
  if (l === 'D') return -Math.abs(n)
  if (l === 'C') return Math.abs(n)
  return n
}

export function dataDe(v: Celula | undefined): string | null {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'number') {
    if (v < 20_000 || v > 80_000) return null
    return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86_400_000).toISOString().slice(0, 10)
  }
  const s = String(v).trim()
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?:\s|$|T)/) ?? s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/)
  if (m) {
    const ano = m[3].length === 2 ? `20${m[3]}` : m[3]
    const dia = Number(m[1])
    const mes = Number(m[2])
    if (dia < 1 || dia > 31 || mes < 1 || mes > 12) return null
    return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
  }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  return null
}

// ---------------------------------------------------------------- histórico: NF, parcela e fornecedor

const RE_NF =
  /\b(?:NF-?S?-?E?|N\.\s?F\.?|NFS|NOTAS?\s+FISCA(?:L|IS)|NOTA|DANFE|CT-?E|DOC(?:UMENTO)?|DUPL?(?:ICATA)?|DP|FAT(?:URA)?|T[IÍ]TULO|TIT|BOLETO)\.?\s*(?:N[º°o]\.?\s*|NR\.?\s*|NUM(?:ERO)?\.?\s*|N\.\s*|:\s*|-\s*)?(\d[\d.]*)(?:\s*[/-]\s*(\d{1,3})(?!\d))?/i

const RE_PARC = /\bPARC(?:ELA)?S?\.?\s*(\d{1,3})(?:\s*(?:\/|DE)\s*(\d{1,3}))?/i

/** Número da NF citado no histórico (sem pontos e zeros à esquerda). */
export function nfDoHistorico(hist: string): { nf: string; parc: string } {
  const m = hist.match(RE_NF)
  const p = hist.match(RE_PARC)
  const nf = m ? m[1].replace(/\D/g, '').replace(/^0+(?=\d)/, '') : ''
  let parc = ''
  if (p) parc = p[2] ? `${Number(p[1])}/${Number(p[2])}` : String(Number(p[1]))
  else if (m?.[2]) parc = String(Number(m[2]))
  return { nf: nf.length > 9 ? '' : nf, parc }
}

const PALAVRAS_INICIO = new Set(
  [
    'vlr', 'valor', 'vl', 'ref', 'referente', 'refer', 'pagto', 'pagamento', 'pgto', 'pg', 'pago', 'paga', 'pagt', 'pagamentos', 'compra', 'compras',
    'conf', 'conforme', 'cf', 'a', 'ao', 'aos', 'as', 'de', 'da', 'do', 'das', 'dos', 'em', 'para', 'p', 'fornecedor', 'fornec', 'forn', 'nf', 'nfe',
    'nfs', 'nfse', 'nota', 'notas', 'fiscal', 'fiscais', 'dupl', 'duplicata', 'dp', 'fatura', 'fat', 'titulo', 'tit', 'boleto', 'baixa', 'liquidacao',
    'liq', 'n', 'no', 'nr', 'num', 'numero', 'parc', 'parcela', 'parcelas', 'aquisicao', 'mercadoria', 'mercadorias', 'servico', 'servicos',
    'prestacao', 'material', 'materiais', 'conta', 'apropriacao', 'provisao', 'transf', 'transferencia', 'ted', 'pix', 'doc', 'banco', 'cheque',
    'ch', 'debito', 'credito', 'recebimento', 'despesa', 'despesas', 'lancamento', 'vencimento', 'venc', 'e', 'cfe', 'cfme', 'sobre', 'pela', 'pelo',
  ].map((p) => p),
)

/** Fornecedor citado no histórico (texto depois do número da NF ou o que sobra sem as palavras de praxe). */
export function fornecedorDoHistorico(hist: string): string {
  const limpar = (s: string) =>
    s
      .replace(RE_PARC, ' ')
      .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ')
      .replace(/\b\d+\/\d+\b/g, ' ')
      .replace(/\b(?:CNPJ|CPF)[:\s]*[\d./-]+/gi, ' ')
      .replace(/\bR\$\s*[\d.,]+/gi, ' ')
      .replace(/(?:^|\s)[\d.,/-]+(?=\s|$)/g, ' ')
      .replace(/[;|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  const tirarInicio = (s: string) => {
    const ps = s.split(/\s+/)
    while (ps.length && (PALAVRAS_INICIO.has(normalizar(ps[0])) || /^[-:–.,]+$/.test(ps[0]))) ps.shift()
    return ps.join(' ').replace(/^[-:–.,\s]+|[-:–.,\s]+$/g, '')
  }
  const m = hist.match(RE_NF)
  let cand = ''
  if (m && m.index !== undefined) cand = tirarInicio(limpar(hist.slice(m.index + m[0].length)))
  if (!cand || cand.replace(/[^A-Za-zÀ-ú]/g, '').length < 3) {
    const sem = m && m.index !== undefined ? hist.slice(0, m.index) + ' ' + hist.slice(m.index + m[0].length) : hist
    cand = tirarInicio(limpar(sem))
  }
  // corta o que vem depois de " REF " (ex.: "XYZ LTDA REF COMPRA")
  cand = cand.replace(/\s+(?:REF(?:ERENTE)?|CONF(?:ORME)?|CFE|VENC(?:IMENTO)?)\b.*$/i, '').trim()
  return cand.replace(/[^A-Za-zÀ-ú]/g, '').length >= 3 ? cand.toUpperCase().slice(0, 80) : ''
}

// ---------------------------------------------------------------- cabeçalho

interface Colunas {
  data: number
  hist: number
  deb: number
  cred: number
  valor: number
  dc: number
  saldo: number
  saldoDc: number
  doc: number
  forn: number
  lote: number
  contra: number
}

function acharColunas(linha: Celula[]): Colunas | null {
  const ns = linha.map(normalizar)
  const achar = (pred: (n: string) => boolean, excluir: number[] = []) => ns.findIndex((n, i) => n && !excluir.includes(i) && pred(n))
  const data = achar((n) => n === 'data' || n === 'dt' || /^(data|dt)(lanc|lancamento|mov|movimento|contabil|escrituracao)?$/.test(n))
  const deb = achar((n) => /^(valor)?(debito|deb|debitos)$/.test(n) || n === 'vlrdebito' || n === 'vrdebito')
  const cred = achar((n) => /^(valor)?(credito|cred|creditos)$/.test(n) || n === 'vlrcredito' || n === 'vrcredito')
  const valor = achar((n) => /^(valor|vlr|vr|valorlancamento|vlrlancamento|montante)$/.test(n))
  const dc = achar((n) => /^(dc|cd|natureza|nat|tipo|debcred|debitocredito)$/.test(n))
  if (data < 0 || ((deb < 0 || cred < 0) && valor < 0)) return null
  const saldo = achar((n) => /^saldo(atual|acumulado)?$/.test(n))
  const usados = [data, deb, cred, valor, dc, saldo].filter((i) => i >= 0)
  const hist = achar((n) => /^(historico|hist|historicocomplemento|complemento|descricao|historicopadrao)/.test(n), usados)
  return {
    data,
    hist,
    deb,
    cred,
    valor: deb >= 0 && cred >= 0 ? -1 : valor,
    dc,
    saldo,
    saldoDc: saldo >= 0 && ns[saldo + 1] && /^(dc|cd)$/.test(ns[saldo + 1]) ? saldo + 1 : -1,
    doc: achar((n) => /^(documento|doc|nota|nf|notafiscal|numdoc|ndoc|nrodoc|numerodoc|titulo|arquivamento|numero|nro)$/.test(n), usados),
    forn: achar((n) => /^(fornecedor|participante|nome|favorecido|razaosocial|nomefornecedor|terceiro|parceiro)$/.test(n), usados),
    lote: achar((n) => /^(lote|lanc|lancamento|nlanc|numlanc|nrolanc|ordem|seq)$/.test(n), usados),
    contra: achar((n) => /^(contrapartida|cpartida|contrap|ctpartida|contacontrapartida)$/.test(n), usados),
  }
}

/** Linha de identificação de conta (razão analítico): "Conta: 2.1.1.01.0005 - FORNECEDOR X" ou "21101005 FORNECEDOR X". */
function contaDaLinha(linha: Celula[]): string | null {
  const textos = linha.map(textoDe).filter(Boolean)
  if (!textos.length) return null
  const junto = textos.join(' ').replace(/\s+/g, ' ').trim()
  const m = junto.match(/^(?:conta(?:\s+cont[aá]bil)?|c[oó]d(?:igo)?\.?(?:\s+da\s+conta)?|cta)\s*:?\s*(.+)$/i)
  if (!m) return null
  const resto = m[1]
    .replace(/^[\d.\-/]+\s*[-–:]?\s*/, '')
    .replace(/^\d+\s*[-–:]?\s*/, '')
    .replace(/\s*(?:descri[cç][aã]o|nome)\s*:\s*/i, '')
    .replace(/\s+(?:saldo|per[ií]odo|natureza)\b.*$/i, '')
    .trim()
  return resto || m[1].trim()
}

const ehTotal = (t: string) => /^(total|totais|soma|transporte|a transportar|saldo (atual|final|em)|saldo da conta|saldo do per)/.test(t)
const ehSaldoAnterior = (t: string) => /saldo\s+(anterior|inicial|de abertura)/.test(t)

// ---------------------------------------------------------------- leitura

export function lerRazao(celulas: Celula[][]): RazaoLido {
  const avisos: string[] = []
  let iCab = -1
  let col: Colunas | null = null
  for (let i = 0; i < Math.min(celulas.length, 80); i++) {
    const c = acharColunas(celulas[i] ?? [])
    if (c) {
      iCab = i
      col = c
      break
    }
  }
  if (!col) return lerSemCabecalho(celulas)

  const lancs: LancLido[] = []
  let conta = ''
  const contas: string[] = []
  // contas identificadas antes do cabeçalho (razão de uma conta só)
  for (let i = 0; i < iCab; i++) {
    const ct = contaDaLinha(celulas[i] ?? [])
    if (ct) conta = ct
  }
  if (conta) contas.push(conta)
  const saPorConta = new Map<string, number>()
  let saldoFinal: number | null = null
  let ultimoSaldo: number | null = null
  let saldoAntesDaLinha: number | null = null

  for (let i = iCab + 1; i < celulas.length; i++) {
    const l = celulas[i] ?? []
    if (!l.some((v) => textoDe(v))) continue
    const data = dataDe(l[col.data])
    const textoLinha = semAcento(l.map(textoDe).filter(Boolean).join(' ')).toLowerCase()
    // repetição do cabeçalho (quebra de página)
    if (acharColunas(l)) continue
    const ct = !data ? contaDaLinha(l) : null
    if (ct) {
      conta = ct
      if (!contas.includes(ct)) contas.push(ct)
      saldoAntesDaLinha = null
      continue
    }
    if (!data && ehSaldoAnterior(textoLinha)) {
      const s =
        (col.saldo >= 0 ? saldoDe(l[col.saldo], col.saldoDc >= 0 ? l[col.saldoDc] : undefined) : null) ??
        l.map((v) => saldoDe(v)).find((v) => v !== null) ??
        null
      if (s !== null) {
        saPorConta.set(conta, s)
        saldoAntesDaLinha = s
      }
      continue
    }
    if (!data && ehTotal(textoLinha.replace(/^[^a-z]+/, ''))) {
      if (/saldo/.test(textoLinha) && col.saldo >= 0) {
        const s = saldoDe(l[col.saldo], col.saldoDc >= 0 ? l[col.saldoDc] : undefined)
        if (s !== null) saldoFinal = (saldoFinal ?? 0) + s
      }
      continue
    }
    if (!data) {
      // continuação do histórico da linha anterior
      const t = col.hist >= 0 ? textoDe(l[col.hist]) : ''
      const temValor = [col.deb, col.cred, col.valor].some((k) => k >= 0 && numeroDe(l[k]))
      if (t && !temValor && lancs.length) lancs[lancs.length - 1].hist = `${lancs[lancs.length - 1].hist} ${t}`.trim()
      continue
    }
    if (data && ehSaldoAnterior(textoLinha) && !(col.deb >= 0 && numeroDe(l[col.deb])) && !(col.cred >= 0 && numeroDe(l[col.cred]))) {
      const s = col.saldo >= 0 ? saldoDe(l[col.saldo], col.saldoDc >= 0 ? l[col.saldoDc] : undefined) : null
      if (s !== null) {
        saPorConta.set(conta, s)
        saldoAntesDaLinha = s
      }
      continue
    }
    let d = 0
    let c = 0
    if (col.deb >= 0 && col.cred >= 0) {
      d = Math.abs(numeroDe(l[col.deb]) ?? 0)
      c = Math.abs(numeroDe(l[col.cred]) ?? 0)
    } else {
      const v = numeroDe(l[col.valor]) ?? 0
      const lado = (col.dc >= 0 ? ladoDe(l[col.dc]) : null) ?? ladoDe(l[col.valor])
      const saldo = col.saldo >= 0 ? saldoDe(l[col.saldo], col.saldoDc >= 0 ? l[col.saldoDc] : undefined) : null
      if (lado === 'D') d = Math.abs(v)
      else if (lado === 'C') c = Math.abs(v)
      else if (saldo !== null && saldoAntesDaLinha !== null) {
        if (r2(saldoAntesDaLinha + Math.abs(v)) === r2(saldo)) c = Math.abs(v)
        else d = Math.abs(v)
      } else if (v < 0) d = -v
      else c = v
    }
    if (col.saldo >= 0) {
      const s = saldoDe(l[col.saldo], col.saldoDc >= 0 ? l[col.saldoDc] : undefined)
      if (s !== null) {
        ultimoSaldo = s
        saldoAntesDaLinha = s
      }
    }
    if (!d && !c) continue
    const hist = col.hist >= 0 ? textoDe(l[col.hist]) : l.map(textoDe).filter((t) => t && !numeroDe(t) && !dataDe(t)).sort((a, b) => b.length - a.length)[0] ?? ''
    const doc = col.doc >= 0 ? textoDe(l[col.doc]).replace(/\D/g, '').replace(/^0+(?=\d)/, '') : ''
    const doHist = nfDoHistorico(hist)
    const fornCol = col.forn >= 0 ? textoDe(l[col.forn]).toUpperCase() : ''
    lancs.push({
      data,
      hist: hist.replace(/\s+/g, ' '),
      d: r2(d),
      c: r2(c),
      nf: doc && doc.length <= 9 ? doc : doHist.nf,
      parc: doHist.parc,
      forn: fornCol || (contas.length > 1 ? conta.toUpperCase() : '') || fornecedorDoHistorico(hist),
      lote: col.lote >= 0 ? textoDe(l[col.lote]) : '',
      conta,
    })
  }

  // razão analítico: o fornecedor vem do nome da subconta (inclusive para as linhas lidas antes da 2ª conta)
  if (contas.length > 1) for (const x of lancs) if (x.conta && col.forn < 0) x.forn = x.conta.toUpperCase()

  const saldoAnterior = saPorConta.size ? r2([...saPorConta.values()].reduce((s, v) => s + v, 0)) : null
  if (saldoFinal === null && ultimoSaldo !== null && contas.length <= 1) saldoFinal = ultimoSaldo
  const r = { lancs, saldoAnterior, saldoFinal: saldoFinal === null ? null : r2(saldoFinal), contas, avisos, periodo: periodoDoRazao(celulas) }
  conferirSaldo(r)
  return r
}

/** Sem cabeçalho reconhecível: linhas que começam com data, com histórico e valores; o lado vem do D/C ou da variação do saldo. */
function lerSemCabecalho(celulas: Celula[][]): RazaoLido {
  const lancs: LancLido[] = []
  const avisos: string[] = []
  let saldoAnterior: number | null = null
  let ant: number | null = null
  for (const l of celulas) {
    const iData = l.findIndex((v) => dataDe(v))
    const txt = semAcento(l.map(textoDe).join(' ')).toLowerCase()
    if (iData < 0) {
      if (ehSaldoAnterior(txt)) {
        const nums = l.map((v) => saldoDe(v)).filter((v): v is number => v !== null)
        if (nums.length) saldoAnterior = ant = nums[nums.length - 1]
      }
      continue
    }
    const data = dataDe(l[iData])!
    const resto = l.slice(iData + 1)
    const nums = resto.map((v, k) => ({ v: numeroDe(v), k, lado: ladoDe(v) })).filter((x) => x.v !== null && !(typeof resto[x.k] === 'string' && /^\d{1,6}$/.test(String(resto[x.k])) && x.k < 2))
    const hist = resto.map(textoDe).filter((t) => t && numeroDe(t) === null && !dataDe(t)).sort((a, b) => b.length - a.length)[0] ?? ''
    if (!nums.length) continue
    let d = 0
    let c = 0
    const saldo = nums.length >= 2 ? saldoDe(resto[nums[nums.length - 1].k]) : null
    const valor = Math.abs(nums.length >= 2 ? nums[nums.length - 2].v! : nums[0].v!)
    const lado = nums.length >= 2 ? nums[nums.length - 2].lado : nums[0].lado
    if (lado === 'D') d = valor
    else if (lado === 'C') c = valor
    else if (saldo !== null && ant !== null) {
      if (r2(ant + valor) === r2(saldo)) c = valor
      else d = valor
    } else c = valor
    if (saldo !== null) ant = saldo
    const doHist = nfDoHistorico(hist)
    lancs.push({ data, hist, d: r2(d), c: r2(c), nf: doHist.nf, parc: doHist.parc, forn: fornecedorDoHistorico(hist), lote: '', conta: '' })
  }
  if (!lancs.length) throw new Error('Não encontrei lançamentos no arquivo. Envie o razão da conta de fornecedores com as colunas Data, Histórico, Débito, Crédito e Saldo.')
  avisos.push('Cabeçalho não reconhecido: o lado (débito/crédito) foi deduzido do D/C ou da variação do saldo. Confira alguns lançamentos.')
  const r = { lancs, saldoAnterior, saldoFinal: ant, contas: [], avisos, periodo: periodoDoRazao(celulas) }
  conferirSaldo(r)
  return r
}

function conferirSaldo(r: RazaoLido) {
  if (r.saldoFinal === null) return
  const calc = r2((r.saldoAnterior ?? 0) + r.lancs.reduce((s, l) => s + l.c - l.d, 0))
  if (Math.abs(calc - r.saldoFinal) > 0.05 && Math.abs(calc + r.saldoFinal) > 0.05)
    r.avisos.push(
      `O saldo final do arquivo (${r.saldoFinal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}) não bate com o calculado pelos lançamentos (${calc.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}). Confira se o arquivo está completo.`,
    )
}

/** Lê o arquivo enviado (xlsx, csv/txt, ou .xls que na verdade é HTML) como matriz de células. */
export async function lerArquivoRazao(f: File): Promise<Celula[][]> {
  const buf = new Uint8Array(await f.arrayBuffer())
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    const { lerXlsx } = await import('../../tributario/importacao/xlsx')
    return lerXlsx(buf)
  }
  if (buf[0] === 0xd0 && buf[1] === 0xcf) throw new Error('Arquivo .xls antigo (Excel 97-2003). Abra no Excel e salve como .xlsx, ou exporte o razão em .xlsx/.csv.')
  if (buf[0] === 0x25 && buf[1] === 0x50) throw new Error('PDF ainda não é lido aqui. Exporte o razão em Excel (.xlsx) ou .csv no sistema contábil.')
  let texto: string
  try {
    texto = new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    texto = new TextDecoder('windows-1252').decode(buf)
  }
  if (/^\s*</.test(texto) && /<table/i.test(texto)) {
    const doc = new DOMParser().parseFromString(texto, 'text/html')
    return [...doc.querySelectorAll('tr')].map((tr) => [...tr.querySelectorAll('td,th')].map((td) => (td.textContent ?? '').trim()))
  }
  const linhas = texto.split(/\r?\n/)
  const sep = [';', '\t', ','].find((s) => linhas.slice(0, 30).filter((l) => l.split(s).length >= 3).length >= 3) ?? ';'
  return linhas.map((l) => {
    const r: string[] = []
    let cur = ''
    let aspas = false
    for (const ch of l) {
      if (ch === '"') aspas = !aspas
      else if (ch === sep && !aspas) {
        r.push(cur.trim())
        cur = ''
      } else cur += ch
    }
    r.push(cur.trim())
    return r
  })
}
