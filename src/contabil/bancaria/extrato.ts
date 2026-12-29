// Leitura do extrato bancário: OFX, CSV, Excel (.xlsx) e PDF (melhor esforço: cada banco tem um layout).
// Identifica o banco (código FEBRABAN), agência e conta quando o arquivo traz, e devolve cada movimento
// com a natureza do extrato: 'C' entrada / 'D' saída.
import { lerCsvTexto, lerXlsx } from '../../lib/planilhaSimples'
import type { ExtratoLido, MovimentoLido } from './tipos'

// ------------------------------------------------------------------------------------------------
// Bancos
// ------------------------------------------------------------------------------------------------

// Ordem importa: os mais específicos primeiro (ex.: "Banco Inter" antes de "Caixa")
const BANCOS: { codigo: string; nome: string; re: RegExp }[] = [
  { codigo: '001', nome: 'Banco do Brasil', re: /banco do brasil|bb\.com\.br|\bbanco 001\b/i },
  { codigo: '341', nome: 'Itaú', re: /\bita[uú](?![a-zà-ü])|itau\.com\.br/i },
  { codigo: '237', nome: 'Bradesco', re: /bradesco/i },
  { codigo: '033', nome: 'Santander', re: /santander/i },
  { codigo: '077', nome: 'Banco Inter', re: /banco inter\b|bancointer|inter\.co\b|inter&co/i },
  { codigo: '260', nome: 'Nubank', re: /nubank|nu pagamentos/i },
  { codigo: '336', nome: 'C6 Bank', re: /\bc6\s?bank|banco c6/i },
  { codigo: '208', nome: 'BTG Pactual', re: /btg\s?pactual/i },
  { codigo: '756', nome: 'Sicoob', re: /sicoob|bancoob/i },
  { codigo: '748', nome: 'Sicredi', re: /sicredi/i },
  { codigo: '422', nome: 'Safra', re: /\bsafra\b/i },
  { codigo: '041', nome: 'Banrisul', re: /banrisul/i },
  { codigo: '004', nome: 'Banco do Nordeste', re: /banco do nordeste|\bbnb\b/i },
  { codigo: '070', nome: 'BRB', re: /\bbrb\b|banco de bras[ií]lia/i },
  { codigo: '021', nome: 'Banestes', re: /banestes/i },
  { codigo: '037', nome: 'Banpará', re: /banpar[aá]/i },
  { codigo: '047', nome: 'Banese', re: /banese/i },
  { codigo: '389', nome: 'Mercantil do Brasil', re: /mercantil do brasil/i },
  { codigo: '323', nome: 'Mercado Pago', re: /mercado\s?pago/i },
  { codigo: '290', nome: 'PagBank', re: /pagbank|pagseguro/i },
  { codigo: '197', nome: 'Stone', re: /\bstone\b/i },
  { codigo: '403', nome: 'Cora', re: /\bcora\b/i },
  { codigo: '461', nome: 'Asaas', re: /asaas/i },
  { codigo: '380', nome: 'PicPay', re: /picpay/i },
  { codigo: '212', nome: 'Banco Original', re: /banco original/i },
  { codigo: '655', nome: 'Banco BV', re: /banco bv|banco votorantim/i },
  { codigo: '085', nome: 'Ailos', re: /ailos|viacredi|cecred/i },
  { codigo: '136', nome: 'Unicred', re: /unicred/i },
  { codigo: '133', nome: 'Cresol', re: /cresol/i },
  { codigo: '218', nome: 'Banco BS2', re: /\bbs2\b/i },
  { codigo: '102', nome: 'XP', re: /\bxp investimentos|banco xp\b/i },
  { codigo: '364', nome: 'Efí (Gerencianet)', re: /gerencianet|\bef[ií] s\.?a/i },
  { codigo: '104', nome: 'Caixa Econômica Federal', re: /caixa econ[oô]mica|caixa\.gov|\bcef\b/i },
]

export const NOMES_BANCOS = BANCOS.map(({ codigo, nome }) => ({ codigo, nome }))

export function bancoPorCodigo(codigo: string) {
  const c = codigo.replace(/\D/g, '').padStart(3, '0').slice(-3)
  const b = BANCOS.find((x) => x.codigo === c)
  return b ? { codigo: b.codigo, nome: b.nome } : codigo.replace(/\D/g, '') ? { codigo: c, nome: `Banco ${c}` } : null
}

export function bancoPorTexto(texto: string) {
  const b = BANCOS.find((x) => x.re.test(texto))
  return b ? { codigo: b.codigo, nome: b.nome } : null
}

// linhas com o banco de quem pagou/recebeu (ex.: "ITAÚ UNIBANCO S.A. (0341) Agência: 1234"), não o do extrato
const RE_CONTRAPARTE = /\(\d{3,4}\)|\d{1,3}(?:\.\d{3})*,\d{2}|ag[eê]ncia:?\s*\d.*conta|\b(?:pix|ted|doc|transf)/i
// rodapé/cabeçalho do próprio banco (atendimento, ouvidoria, site)
const RE_INSTITUCIONAL = /ouvidoria|\bsac\b|atendimento|central de relacionamento|\.com\.br|www\.|\.gov\.br|extrato (?:gerado|emitido)/i

/**
 * Banco do extrato pelas linhas do arquivo. Os bancos citados nos movimentos (contrapartes de PIX/TED)
 * não contam: primeiro o rodapé/cabeçalho institucional (ouvidoria, site), depois o banco mais citado
 * fora dos movimentos (empate: o que aparece antes).
 */
export function bancoDoExtrato(linhas: string[]) {
  const fora = linhas.filter((l) => l && !RE_CONTRAPARTE.test(l))
  const maisCitado = (ls: string[]) => {
    let melhor: { b: (typeof BANCOS)[number]; n: number; i: number } | null = null
    for (const b of BANCOS) {
      let n = 0
      let i = -1
      ls.forEach((l, k) => {
        if (b.re.test(l)) {
          n++
          if (i < 0) i = k
        }
      })
      if (n && (!melhor || n > melhor.n || (n === melhor.n && i < melhor.i))) melhor = { b, n, i }
    }
    return melhor ? { codigo: melhor.b.codigo, nome: melhor.b.nome } : null
  }
  return maisCitado(linhas.filter((l) => l && RE_INSTITUCIONAL.test(l) && !/\(\d{3,4}\)/.test(l))) ?? maisCitado(fora) ?? bancoPorTexto(linhas.join(' '))
}

// ------------------------------------------------------------------------------------------------
// Utilidades
// ------------------------------------------------------------------------------------------------

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim()

const semAcentoMin = (s: string) => norm(s).toLowerCase()

/** "1.234,56", "-1.234,56", "1.234,56 D", "(1.234,56)", "1234.56", "R$ 10,00-" → número com sinal. */
export function numeroBR(v: string): number | null {
  let t = (v ?? '').toString().trim().replace(/R\$|\s/gi, '')
  if (!t) return null
  let neg = false
  if (/^\(.*\)$/.test(t)) {
    neg = true
    t = t.slice(1, -1)
  }
  const sufixo = t.match(/([CD])$/i)
  if (sufixo) {
    neg = sufixo[1].toUpperCase() === 'D'
    t = t.slice(0, -1)
  }
  if (/-$/.test(t)) {
    neg = true
    t = t.slice(0, -1)
  }
  if (/^[-+]/.test(t)) {
    if (t[0] === '-') neg = true
    t = t.slice(1)
  }
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '')
  if (!/^\d+(\.\d+)?$/.test(t)) return null
  const n = Number(t)
  return Number.isFinite(n) ? (neg ? -n : n) : null
}

const MESES: Record<string, string> = { jan: '01', fev: '02', mar: '03', abr: '04', mai: '05', jun: '06', jul: '07', ago: '08', set: '09', out: '10', nov: '11', dez: '12' }

/** dd/mm/aaaa, dd/mm/aa, dd-mm-aaaa, aaaa-mm-dd ou número de série do Excel → "AAAA-MM-DD". */
export function dataBR(v: string, serialPermitido = false): string | null {
  const t = (v ?? '').toString().trim()
  const br = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/)
  if (br) {
    const a = br[3].length === 2 ? `20${br[3]}` : br[3]
    return valida(`${a}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}`)
  }
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (iso) return valida(`${iso[1]}-${iso[2]}-${iso[3]}`)
  const ext = semAcentoMin(t).match(/^(\d{1,2})\s*(?:de\s+)?([a-z]{3})[a-z]*\.?\s*(?:de\s+)?(\d{4})$/)
  if (ext && MESES[ext[2]]) return valida(`${ext[3]}-${MESES[ext[2]]}-${ext[1].padStart(2, '0')}`)
  if (serialPermitido && /^\d{5}(\.\d+)?$/.test(t)) {
    const n = Math.floor(Number(t))
    if (n > 20000 && n < 80000) return new Date(Date.UTC(1899, 11, 30) + n * 86_400_000).toISOString().slice(0, 10)
  }
  return null
}

function valida(iso: string) {
  const [a, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(a, m - 1, d))
  return dt.getUTCFullYear() === a && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? iso : null
}

/** Chave para não duplicar ao importar o mesmo extrato de novo (repetições idênticas recebem um número). */
function comChaves(movs: Omit<MovimentoLido, 'chave'>[]): MovimentoLido[] {
  const cont = new Map<string, number>()
  return movs.map((m) => {
    const base = `${m.data}|${m.natureza}|${m.valor.toFixed(2)}|${norm(m.descricao).replace(/[^A-Z0-9]/g, '').slice(0, 60)}`
    const n = (cont.get(base) ?? 0) + 1
    cont.set(base, n)
    return { ...m, chave: n > 1 ? `${base}|${n}` : base }
  })
}

const IGNORAR = /\b(SALDO|S A L D O|TOTAL|SDO|LIMITE|BLOQUEADO|DISPON[IÍ]VEL)\b/i

// palavras de débito para extratos sem sinal (último recurso)
const PALAVRAS_DEBITO =
  /\b(PAGAMENTO|PAGTO|PGTO|PAG\b|ENVIAD[OA]|EMITID[OA]|TARIFA|TAR\b|D[ÉE]BITO|DEB\b|SAQUE|COMPRA|IOF|JUROS|CESTA|MANUTEN|TRANSF(ER[ÊE]NCIA)? (ENVIADA|P\/)|PIX ENV|TED ENV|DOC ENV|BOLETO PAGO|PAGO|IMPOSTO|DARF|DAS\b|GPS\b|FGTS|ESTORNO DE CR)\b/i
const PALAVRAS_CREDITO = /\b(RECEBID[OA]|RECEB|CR[ÉE]DITO|CRED\b|DEP[ÓO]SITO|DEP\b|RESGATE|RENDIMENTO|ESTORNO|DEVOLU|LIQUIDA[ÇC][ÃA]O DE COBRAN|COBRAN[ÇC]A RECEB)/i

function naturezaPorPalavras(desc: string): 'C' | 'D' | null {
  const d = PALAVRAS_DEBITO.test(desc)
  const c = PALAVRAS_CREDITO.test(desc)
  if (d && !c) return 'D'
  if (c && !d) return 'C'
  return null
}

function totais(movs: MovimentoLido[]) {
  let c = 0
  let d = 0
  for (const m of movs) if (m.natureza === 'C') c += m.valor
  else d += m.valor
  return { c: Math.round(c * 100) / 100, d: Math.round(d * 100) / 100 }
}

function conferirSaldo(r: ExtratoLido) {
  if (r.saldoInicial === null || r.saldoFinal === null || !r.movimentos.length) return
  const { c, d } = totais(r.movimentos)
  const calc = Math.round((r.saldoInicial + c - d) * 100) / 100
  if (Math.abs(calc - r.saldoFinal) > 0.01)
    r.avisos.push(
      `Saldo não confere: saldo inicial ${fmt(r.saldoInicial)} + entradas ${fmt(c)} − saídas ${fmt(d)} = ${fmt(calc)}, mas o extrato mostra saldo final ${fmt(r.saldoFinal)}. Confira os lançamentos marcados para revisão.`,
    )
}

const fmt = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

// ------------------------------------------------------------------------------------------------
// OFX
// ------------------------------------------------------------------------------------------------

const tag = (bloco: string, nome: string) => {
  const m = bloco.match(new RegExp(`<${nome}>([^<\\r\\n]*)`, 'i'))
  return m ? m[1].trim() : ''
}

export function lerOfx(texto: string): ExtratoLido {
  const bankid = tag(texto, 'BANKID')
  const org = tag(texto, 'ORG')
  const banco = (bankid ? bancoPorCodigo(bankid) : null) ?? (org ? bancoPorTexto(org) : null) ?? bancoPorTexto(texto.slice(0, 3000))
  const acct = tag(texto, 'ACCTID')
  const branch = tag(texto, 'BRANCHID')
  const cont = new Map<string, number>()
  const movimentos: MovimentoLido[] = []
  for (const b of texto.split(/<STMTTRN>/i).slice(1)) {
    const dt = tag(b, 'DTPOSTED').replace(/\D/g, '').slice(0, 8)
    const data = dt.length === 8 ? valida(`${dt.slice(0, 4)}-${dt.slice(4, 6)}-${dt.slice(6)}`) : null
    const bruto = numeroBR(tag(b, 'TRNAMT').replace(/\.(?=\d{2}$)/, ',')) ?? numeroBR(tag(b, 'TRNAMT'))
    if (!data || bruto === null || bruto === 0) continue
    const tipo = tag(b, 'TRNTYPE').toUpperCase()
    const nome = tag(b, 'NAME')
    const memo = tag(b, 'MEMO')
    const descricao = nome && memo && !memo.includes(nome) && !nome.includes(memo) ? `${memo} ${nome}` : memo.length >= nome.length ? memo : nome
    // o sinal do valor manda; alguns bancos mandam o valor sem sinal e TRNTYPE de débito
    const natureza: 'C' | 'D' = bruto < 0 || (/^(DEBIT|FEE|SRVCHG|PAYMENT|ATM|POS|CHECK)$/.test(tipo) && naturezaPorPalavras(descricao) !== 'C') ? 'D' : 'C'
    const fitid = tag(b, 'FITID')
    const documento = tag(b, 'CHECKNUM') || tag(b, 'REFNUM')
    let chave = fitid ? `ofx:${fitid}` : `ofx:${data}|${bruto}|${norm(descricao)}`
    const n = (cont.get(chave) ?? 0) + 1
    cont.set(chave, n)
    if (n > 1) chave = `${chave}|${n}`
    movimentos.push({ chave, data, descricao: descricao.replace(/\s+/g, ' ').trim(), documento: documento === fitid ? '' : documento, valor: Math.abs(bruto), natureza })
  }
  const ledger = texto.match(/<LEDGERBAL>[\s\S]*?<BALAMT>([^<\r\n]+)/i)?.[1]
  const r: ExtratoLido = {
    banco,
    agencia: branch,
    conta: acct,
    movimentos,
    saldoInicial: null,
    saldoFinal: ledger ? numeroBR(ledger.replace(/\.(?=\d{2}$)/, ',')) : null,
    avisos: [],
  }
  return r
}

// ------------------------------------------------------------------------------------------------
// Tabelas: CSV e Excel
// ------------------------------------------------------------------------------------------------

/** Extrato em tabela (CSV ou Excel): acha as colunas pelo cabeçalho ou, sem cabeçalho, pelo conteúdo. */
export function lerTabela(linhas: string[][]): ExtratoLido {
  const avisos: string[] = []
  const topo = linhas
    .slice(0, 25)
    .map((l) => l.join(' '))
    .join(' ')
  const banco = bancoDoExtrato(linhas.slice(0, 25).map((l) => l.join(' ')))
  const { agencia, conta } = agenciaConta(topo)
  const cab = linhas.slice(0, 40).findIndex((l) => {
    const c = l.map((x) => semAcentoMin(x ?? ''))
    return c.some((x) => /^data|^dt\b|^dia$/.test(x)) && c.some((x) => /valor|credito|debito|entrada|saida|montante/.test(x))
  })
  let iData = -1
  let iDesc: number[] = []
  let iDoc = -1
  let iValor = -1
  let iCred = -1
  let iDeb = -1
  let iTipo = -1
  let iSaldo = -1
  if (cab >= 0) {
    const c = linhas[cab].map((x) => semAcentoMin(x ?? ''))
    const achar = (re: RegExp, ex: number[] = []) => c.findIndex((x, i) => !ex.includes(i) && re.test(x))
    iData = achar(/^data|^dt\b|^dia$/)
    iSaldo = achar(/saldo/)
    iCred = achar(/credito|entrada/, [iSaldo])
    iDeb = achar(/debito|saida/, [iSaldo, iCred])
    iValor = achar(/^valor|montante|quantia|^vlr/, [iSaldo, iCred, iDeb])
    iTipo = achar(/^tipo$|^d\/c$|^c\/d$|^natureza|^dc$|^cd$|^sinal/, [iValor])
    iDoc = achar(/documento|^doc|^n[ºo°]|^numero|^nr\b|autentica/, [iData, iValor])
    iDesc = c
      .map((x, i) => (/descri|historico|lancamento|detalhe|memo|transac|complemento|favorecido|beneficiario|pagador|nome|identifica|observ/.test(x) && ![iData, iValor, iCred, iDeb, iSaldo, iDoc, iTipo].includes(i) ? i : -1))
      .filter((i) => i >= 0)
  } else {
    // sem cabeçalho (ex.: CSV do Itaú: data;lançamento;valor): data = 1ª coluna com datas, valor = última numérica
    const amostra = linhas.slice(0, 80)
    const ncol = Math.max(0, ...amostra.map((l) => l.length))
    const taxa = (i: number, f: (v: string) => boolean) => {
      const vs = amostra.map((l) => l[i] ?? '').filter((v) => v.trim())
      return vs.length ? vs.filter(f).length / vs.length : 0
    }
    const cols = Array.from({ length: ncol }, (_, i) => i)
    iData = cols.find((i) => taxa(i, (v) => !!dataBR(v)) > 0.6) ?? -1
    const numericas = cols.filter((i) => i !== iData && taxa(i, (v) => numeroBR(v) !== null && /\d[.,]\d{2}\b/.test(v)) > 0.6)
    iValor = numericas[0] ?? -1
    if (numericas.length > 1) iSaldo = numericas[numericas.length - 1]
    iDesc = cols.filter((i) => i !== iData && !numericas.includes(i) && taxa(i, (v) => /[a-zA-Z]{3}/.test(v)) > 0.5)
  }
  if (iData < 0 || (iValor < 0 && iCred < 0 && iDeb < 0))
    return { banco, agencia, conta, movimentos: [], saldoInicial: null, saldoFinal: null, avisos: ['Não encontrei as colunas de data e valor no arquivo.'] }

  const movs: Omit<MovimentoLido, 'chave'>[] = []
  let saldoInicial: number | null = null
  let saldoFinal: number | null = null
  let saldoAnt: number | null = null
  let semSinal = 0
  for (const l of linhas.slice(cab + 1)) {
    const data = dataBR(l[iData] ?? '', true)
    const descricao = iDesc
      .map((i) => (l[i] ?? '').trim())
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
    const saldo = iSaldo >= 0 ? numeroBR(l[iSaldo] ?? '') : null
    if (!data) continue
    if (IGNORAR.test(descricao) && /saldo|sdo/i.test(descricao)) {
      const v = saldo ?? numeroBR(l[iValor] ?? '')
      if (v !== null) {
        if (saldoInicial === null && !movs.length) saldoInicial = v
        saldoFinal = v
        saldoAnt = v
      }
      continue
    }
    let valor: number | null = null
    let natureza: 'C' | 'D' | null = null
    const cred = iCred >= 0 ? numeroBR(l[iCred] ?? '') : null
    const deb = iDeb >= 0 ? numeroBR(l[iDeb] ?? '') : null
    if (cred) {
      valor = Math.abs(cred)
      natureza = 'C'
    } else if (deb) {
      valor = Math.abs(deb)
      natureza = 'D'
    } else if (iValor >= 0) {
      const bruto = (l[iValor] ?? '').trim()
      const v = numeroBR(bruto)
      if (v !== null && v !== 0) {
        valor = Math.abs(v)
        const tipo = iTipo >= 0 ? semAcentoMin(l[iTipo] ?? '') : ''
        if (/^(d|debito|saida|-)/.test(tipo)) natureza = 'D'
        else if (/^(c|credito|entrada|\+)/.test(tipo)) natureza = 'C'
        else if (v < 0) natureza = 'D'
        else if (saldo !== null && saldoAnt !== null) natureza = Math.abs(saldoAnt - valor - saldo) < 0.011 ? 'D' : 'C'
        else {
          natureza = 'C'
          semSinal++
        }
      }
    }
    if (valor === null || natureza === null) continue
    if (saldo !== null) {
      saldoAnt = saldo
      saldoFinal = saldo
    }
    movs.push({ data, descricao, documento: iDoc >= 0 ? (l[iDoc] ?? '').trim() : '', valor: Math.round(valor * 100) / 100, natureza })
  }
  if (semSinal) avisos.push(`${semSinal} valor(es) sem sinal de entrada/saída foram lidos como entrada: confira.`)
  const r: ExtratoLido = { banco, agencia, conta, movimentos: comChaves(movs), saldoInicial, saldoFinal, avisos }
  conferirSaldo(r)
  return r
}

function agenciaConta(texto: string) {
  const t = texto.replace(/\s+/g, ' ')
  const ag = t.match(/ag[eê]ncia\s*[:.]?\s*(\d{3,5}(?:-\w)?)/i) ?? t.match(/\bag\.?\s*[:.]?\s*(\d{3,5}(?:-\w)?)/i)
  const cc =
    t.match(/conta(?:\s*corrente)?\s*[:.]?\s*(\d[\d.]{2,12}-?[\dxX]?)/i) ?? t.match(/\bc\/?c\.?\s*[:.]?\s*(\d[\d.]{2,12}-?[\dxX]?)/i) ?? t.match(/\bag\.?\s*\d{3,5}\s*[/|]\s*(\d[\d.]{2,12}-?[\dxX]?)/i)
  return { agencia: ag?.[1] ?? '', conta: cc?.[1] ?? '' }
}

// ------------------------------------------------------------------------------------------------
// PDF
// ------------------------------------------------------------------------------------------------

export interface ItemPdf {
  x: number
  t: string
  /** Largura do texto (pdf.js); sem ela, estimada pelo número de letras. */
  w?: number
}

const centro = (it: ItemPdf) => it.x + (it.w ?? it.t.length * 4.5) / 2
export type LinhaPdf = ItemPdf[]

const RE_DINHEIRO = /^\(?[-+]?\s?(?:R\$\s?)?\d{1,3}(?:\.\d{3})*,\d{2}\)?\s?(?:[CD]|-|\+)?$/i
const RE_DINHEIRO_G = /\(?[-+]?\s?(?:R\$\s?)?\d{1,3}(?:\.\d{3})*,\d{2}\)?(?:\s?[CD](?![A-Za-z])|-(?!\d))?/gi
const RE_DATA_INICIO = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?(?!\d)/
const RE_DATA_EXT = /^(\d{1,2})\s*(?:de\s+)?(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*\.?(?:\s*(?:de\s+)?(\d{4}))?\b/i
/** Depois da data, "a 31/07/2026" ou "a 31 DE JULHO DE 2026": é o período do extrato (cabeçalho da página), não um dia. */
const RE_ATE_DATA = /^\s*(?:a|at[eé]|à|-|–)\s*\d{1,2}(?:[/.-]\d{1,2}|\s*(?:de\s+)?(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez))/i

/**
 * Converte as linhas de texto do PDF (itens com posição x) em movimentos. Natureza, nesta ordem: sinal
 * explícito (-, D/C, parênteses) → coluna Crédito/Débito do cabeçalho → variação do saldo → palavras
 * (PIX ENVIADO, TARIFA...). Os que dependem só das palavras ficam marcados para revisão.
 */
export function lerLinhasPdf(linhas: LinhaPdf[], anoPadrao = new Date().getFullYear()): ExtratoLido & { revisar: Set<string> } {
  const textos = linhas.map((l) => l.map((i) => i.t).join(' ').replace(/\s+/g, ' ').trim())
  const tudo = textos.join('\n')
  const banco = bancoDoExtrato(textos)
  const { agencia, conta } = agenciaConta(textos.slice(0, 40).join(' '))
  const anoTexto = tudo.match(/\b\d{1,2}\/\d{1,2}\/(20\d{2})\b/)?.[1] ?? tudo.match(/\b(20\d{2})\b/)?.[1]
  let ano = anoTexto ? Number(anoTexto) : anoPadrao

  // colunas do cabeçalho: centro do texto "Crédito", "Débito", "Saldo" e "Documento"
  let xCred: number | null = null
  let xDeb: number | null = null
  let xSaldo: number | null = null
  let xDoc: number | null = null

  const movs: (Omit<MovimentoLido, 'chave'> & { revisar?: boolean })[] = []
  let saldoInicial: number | null = null
  let saldoFinal: number | null = null
  let saldoAnt: number | null = null
  let dataAtual: string | null = null
  let mesAnt = 0
  let ultimo: (typeof movs)[number] | null = null
  const avisos: string[] = []

  const montarData = (d: string, m: string, a?: string) => {
    const mes = Number(m)
    let aa = a ? (a.length === 2 ? 2000 + Number(a) : Number(a)) : ano
    if (!a && mesAnt && mes < mesAnt && mesAnt - mes > 6) aa = ++ano
    if (a) ano = aa
    mesAnt = mes
    return valida(`${aa}-${String(mes).padStart(2, '0')}-${d.padStart(2, '0')}`)
  }

  for (let li = 0; li < linhas.length; li++) {
    const itens = linhas[li]
    const texto = textos[li]
    if (!texto) continue
    const tNorm = semAcentoMin(texto)

    // cabeçalho da tabela
    const ehCab = /\b(data|dt\.?)\b/.test(tNorm) && /(credito|debito|entrada|saida|valor)/.test(tNorm) && !RE_DINHEIRO_G.test(texto)
    RE_DINHEIRO_G.lastIndex = 0
    if (ehCab) {
      for (const it of itens) {
        const n = semAcentoMin(it.t)
        const c = centro(it)
        if (/credito|entrada/.test(n) && !/debito|saida/.test(n)) xCred = c
        else if (/debito|saida/.test(n) && !/credito|entrada/.test(n)) xDeb = c
        else if (/saldo/.test(n)) xSaldo = c
        else if (/^(dcto|docto|doc\b|documento|n[ºo°] doc)/.test(n)) xDoc = c
      }
      continue
    }

    // data no início (dd/mm, dd/mm/aaaa ou "01 fev 2024")
    let resto = texto
    const d1 = texto.match(RE_DATA_INICIO)
    const d2 = !d1 ? texto.match(RE_DATA_EXT) : null
    // período repetido no topo de cada página (ex.: Nubank "01 DE JULHO DE 2026 a 31 DE JULHO DE 2026"): mantém o dia atual
    const dIni = d1 ?? d2
    if (dIni && RE_ATE_DATA.test(texto.slice(dIni[0].length))) {
      ultimo = null
      continue
    }
    let dataLinha: string | null = null
    if (d1 && Number(d1[2]) >= 1 && Number(d1[2]) <= 12) {
      dataLinha = montarData(d1[1], d1[2], d1[3])
      resto = texto.slice(d1[0].length)
    } else if (d2) {
      dataLinha = montarData(d2[1], MESES[d2[2].toLowerCase().slice(0, 3)], d2[3])
      resto = texto.slice(d2[0].length)
    }

    // valores: pelos itens (com posição) e, se não houver, pelo texto
    let valores: { v: number; bruto: string; x: number | null }[] = itens
      .filter((it) => RE_DINHEIRO.test(it.t.trim()))
      .map((it) => ({ v: numeroBR(it.t) ?? 0, bruto: it.t.trim(), x: centro(it) }))
    if (!valores.length) valores = [...resto.matchAll(RE_DINHEIRO_G)].map((m) => ({ v: numeroBR(m[0]) ?? 0, bruto: m[0].trim(), x: null }))

    if (dataLinha && !valores.length && resto.replace(/[^a-zA-Z]/g, '').length < 3) {
      // linha só com a data (agrupador do dia)
      dataAtual = dataLinha
      ultimo = null
      continue
    }
    if (dataLinha) dataAtual = dataLinha

    if (/saldo|s a l d o|\bsdo\b/i.test(tNorm)) {
      const v = valores.length ? valores[valores.length - 1].v : null
      if (v !== null) {
        // "Saldo inicial/anterior" antes dos movimentos vale mesmo que um resumo no topo ("Saldo final do período") tenha vindo antes
        if (/anterior|inicial/.test(tNorm)) saldoInicial = !movs.length ? v : (saldoInicial ?? v)
        else if (saldoInicial === null && !movs.length && !/final/.test(tNorm)) saldoInicial = v
        saldoFinal = v
        saldoAnt = v
      }
      ultimo = null
      continue
    }
    if (!valores.length) {
      // continuação da descrição do movimento anterior (ex.: nome do favorecido na linha de baixo)
      if (ultimo && !dataLinha && texto.length < 90 && !IGNORAR.test(texto) && /[a-zA-Z]{3}/.test(texto) && !/p[aá]gina|\bpag\.?\s*\d|ouvidoria|sac\b|central de/i.test(texto))
        ultimo.descricao = `${ultimo.descricao} ${texto}`.trim()
      else ultimo = null
      continue
    }
    if (!dataAtual || IGNORAR.test(texto)) {
      ultimo = null
      continue
    }

    // escolhe valor e saldo: com colunas no cabeçalho, cada valor vai para a coluna de centro mais próximo
    let alvo = valores[0]
    let saldo: number | null = null
    let natureza: 'C' | 'D' | null = null
    let revisar = false
    if (xCred !== null || xDeb !== null) {
      const cols = ([['C', xCred], ['D', xDeb], ['S', xSaldo]] as const).filter((c): c is readonly ['C' | 'D' | 'S', number] => c[1] !== null)
      const colunaDe = (x: number | null) => (x === null ? null : [...cols].sort((p, q) => Math.abs(p[1] - x) - Math.abs(q[1] - x))[0][0])
      const comColuna = valores.map((v) => ({ ...v, col: colunaDe(v.x) }))
      const sal = comColuna.filter((v) => v.col === 'S')
      const mov = comColuna.filter((v) => v.col === 'C' || v.col === 'D')
      if (sal.length) saldo = sal[sal.length - 1].v
      if (!mov.length) {
        // só saldo na linha (ex.: saldo do dia)
        if (saldo !== null) saldoFinal = saldoAnt = saldo
        ultimo = null
        continue
      }
      alvo = mov[0]
      if (xCred !== null && xDeb !== null) natureza = mov[0].col as 'C' | 'D'
    } else if (xSaldo !== null && valores.length >= 2 && valores.every((v) => v.x !== null)) {
      const s = [...valores].sort((p, q) => Math.abs(p.x! - xSaldo!) - Math.abs(q.x! - xSaldo!))[0]
      saldo = s.v
      alvo = valores.find((v) => v !== s) ?? valores[0]
    } else if (valores.length >= 2) {
      saldo = valores[valores.length - 1].v
    }
    const explicito = /[-(]|[CD]$|-$/i.test(alvo.bruto)
    if (explicito) natureza = alvo.v < 0 ? 'D' : 'C'
    const valor = Math.abs(alvo.v)
    if (!natureza && saldo !== null && saldoAnt !== null) {
      if (Math.abs(saldoAnt + valor - saldo) < 0.011) natureza = 'C'
      else if (Math.abs(saldoAnt - valor - saldo) < 0.011) natureza = 'D'
    }
    // documento pela coluna do cabeçalho
    let documento = ''
    if (xDoc !== null) {
      const d = itens.find((it) => /^\d{2,}$/.test(it.t.trim()) && Math.abs(centro(it) - xDoc!) < 30)
      if (d) {
        documento = d.t.trim()
        resto = resto.replace(d.t.trim(), ' ')
      }
    }
    // descrição: o que sobra sem a data e os valores
    let descricao = resto
    for (const v of valores) descricao = descricao.replace(v.bruto, ' ')
    descricao = descricao.replace(/\s+/g, ' ').replace(/^[-–|\s]+|[-–|\s]+$/g, '').trim()
    if (!natureza) {
      natureza = naturezaPorPalavras(descricao) ?? 'C'
      revisar = true
    }
    if (!valor) continue
    if (saldo !== null) saldoAnt = saldo
    else if (saldoAnt !== null) saldoAnt = Math.round((saldoAnt + (natureza === 'C' ? valor : -valor)) * 100) / 100
    if (saldo !== null) saldoFinal = saldo
    // documento: número solto no começo da descrição (ex.: "123456 PIX RECEBIDO")
    const doc = !documento ? descricao.match(/^(\d{4,})\s+(?=\D)/) : null
    if (doc) descricao = descricao.slice(doc[0].length)
    ultimo = { data: dataAtual, descricao, documento: documento || doc?.[1] || '', valor: Math.round(valor * 100) / 100, natureza, revisar }
    movs.push(ultimo)
  }

  const movimentos = comChaves(movs.map(({ revisar: _r, ...m }) => m))
  const revisar = new Set(movimentos.filter((_, i) => movs[i].revisar).map((m) => m.chave))
  if (revisar.size) avisos.push(`${revisar.size} movimento(s) sem indicação clara de entrada ou saída no PDF: confira a coluna E/S (marcados em amarelo).`)
  if (!movimentos.length) avisos.push('Nenhum movimento encontrado no PDF. Se for um extrato escaneado (imagem), exporte o extrato em OFX ou Excel pelo banco.')
  const r: ExtratoLido & { revisar: Set<string> } = { banco, agencia, conta, movimentos, saldoInicial, saldoFinal, avisos, revisar }
  conferirSaldo(r)
  return r
}

/** Lê o PDF no navegador (pdf.js) e agrupa o texto em linhas pela posição na página. */
export async function linhasDoPdf(buf: ArrayBuffer): Promise<LinhaPdf[]> {
  const { importarModulo } = await import('../../lib/importar')
  const pdfjs = await importarModulo(() => import('pdfjs-dist'))
  const worker = await importarModulo(() => import('pdfjs-dist/build/pdf.worker.min.mjs?url'))
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise
  const linhas: LinhaPdf[] = []
  for (let p = 1; p <= doc.numPages; p++) {
    const pag = await doc.getPage(p)
    const conteudo = await pag.getTextContent()
    const itens: { x: number; y: number; t: string; w: number }[] = []
    for (const item of conteudo.items) {
      if (!('str' in item) || !item.str.trim()) continue
      itens.push({ x: item.transform[4], y: item.transform[5], t: item.str, w: item.width })
    }
    // agrupa por y com tolerância de 3 pontos
    itens.sort((a, b) => b.y - a.y || a.x - b.x)
    let atual: { y: number; itens: ItemPdf[] } | null = null
    for (const it of itens) {
      if (!atual || Math.abs(atual.y - it.y) > 3) {
        if (atual) linhas.push(atual.itens.sort((a, b) => a.x - b.x))
        atual = { y: it.y, itens: [] }
      }
      atual.itens.push({ x: it.x, t: it.t, w: it.w })
    }
    if (atual) linhas.push(atual.itens.sort((a, b) => a.x - b.x))
  }
  return linhas
}

// ------------------------------------------------------------------------------------------------
// Entrada única
// ------------------------------------------------------------------------------------------------

export function decodificar(buf: ArrayBuffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    return new TextDecoder('windows-1252').decode(buf)
  }
}

/** Lê o arquivo do extrato (OFX, CSV/TXT, XLSX ou PDF). */
export async function lerArquivoExtrato(f: File): Promise<ExtratoLido & { revisar?: Set<string> }> {
  const buf = await f.arrayBuffer()
  const ini = new Uint8Array(buf.slice(0, 5))
  const ehPdf = ini[0] === 0x25 && ini[1] === 0x50 && ini[2] === 0x44 && ini[3] === 0x46
  if (ehPdf || /\.pdf$/i.test(f.name)) return lerLinhasPdf(await linhasDoPdf(buf))
  if (ini[0] === 0x50 && ini[1] === 0x4b) {
    return lerTabela(lerXlsx(buf))
  }
  const texto = decodificar(buf)
  if (/\.ofx$/i.test(f.name) || /<OFX>|<STMTTRN>/i.test(texto)) return lerOfx(texto)
  if (/<table/i.test(texto)) return lerTabela(tabelaHtml(texto))
  return lerTabela(lerCsvTexto(texto))
}

/** .xls salvo como HTML (comum em "exportar para Excel" de internet banking). */
function tabelaHtml(html: string): string[][] {
  const tirar = (s: string) =>
    s
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim()
  return [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => tirar(c[1])))
}

const digitos = (s: string) => s.replace(/\D/g, '').replace(/^0+/, '')

/** A conta bancária cadastrada é a do extrato? (mesmo banco, quando os dois têm; conta com ou sem dígito) */
export function contaCombina(c: { banco_codigo: string; conta: string }, lido: Pick<ExtratoLido, 'banco' | 'conta'>) {
  if (lido.banco && c.banco_codigo && c.banco_codigo !== lido.banco.codigo) return false
  const a = digitos(c.conta)
  const b = digitos(lido.conta)
  if (!a || !b) return false
  // com ou sem dígito verificador
  return a === b || a.startsWith(b) || b.startsWith(a) || a.slice(0, -1) === b || b.slice(0, -1) === a
}
