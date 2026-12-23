// Calculadora de Antecipação de ICMS (Departamento Fiscal) — mesmo cálculo da planilha do escritório
// "CÁLCULO DIFAL ICMS/RECOMPOSIÇÃO ALÍQUOTA ICMS":
//
//   Valor total            = valor unitário × quantidade
//   ICMS interestadual     = valor × alíquota interestadual (4%, 7% ou 12%)
//   ICMS interno (destino) = valor × alíquota interna da UF de destino
//   Sem ST (diferencial de alíquota / recomposição da alíquota):
//     Antecipação = valor × (alíquota interna − alíquota interestadual)
//   Com ST (antecipação com MVA):
//     MVA ajustada = [(1 + MVA-ST original) × (1 − alíq. interestadual) ÷ (1 − alíq. interna)] − 1
//     Antecipação  = valor × (1 + MVA ajustada) × alíquota interna − valor × alíquota interestadual
//   % de antecipação = antecipação unitária ÷ valor unitário
//
// Os valores são calculados sem arredondar (como no Excel) e o total do mês é arredondado no fim.
// Base legal em BASE_LEGAL.

export const UFS = [
  'AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO',
] as const

/** Alíquotas interestaduais possíveis (Res. SF 22/1989 e Res. SF 13/2012). */
export const ALIQ_INTER = [0.04, 0.07, 0.12] as const

export interface Item {
  id: string
  nf: string
  ufOrigem: string
  ufDestino: string
  ncm: string
  produto: string
  valorUnit: number | null
  quantidade: number | null
  /** Incide ST? */
  st: boolean
  /** MVA-ST original (fração: 0,7215 = 72,15%). Só quando incide ST. */
  mva: number | null
  /** Alíquota interestadual (fração). */
  aliqInter: number | null
  /** Alíquota interna da UF de destino (fração). */
  aliqInterna: number | null
}

export interface ItemCalculado {
  item: Item
  /** Todos os dados preenchidos: entra no total. */
  completo: boolean
  /** Alíquotas (e MVA, com ST) preenchidas: o % de antecipação já sai, mesmo sem valor ou quantidade. */
  temPercentual: boolean
  pendencias: string[]
  /** Valor unitário e alíquotas preenchidos: a antecipação por unidade já sai. */
  temUnitario: boolean
  valorTotal: number
  mvaAjustada: number | null
  icmsInterUnit: number
  icmsInterTotal: number
  icmsInternoUnit: number
  icmsInternoTotal: number
  /** Base de cálculo da ST (valor × (1 + MVA ajustada)), só com ST. */
  baseStUnit: number | null
  baseStTotal: number | null
  /** % de antecipação sobre o valor do produto. */
  percentual: number
  antecipacaoUnit: number
  antecipacaoTotal: number
}

export const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100

export const soDigitos = (s: string) => (s ?? '').replace(/\D/g, '')

/** NCM com 8 dígitos no formato 0000.00.00. */
export const fmtNcm = (s: string) => {
  const d = soDigitos(s)
  return d.length === 8 ? `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6)}` : s
}

export function itemVazio(base?: Partial<Item>): Item {
  return {
    id: crypto.randomUUID(),
    nf: '',
    ufOrigem: '',
    ufDestino: 'SP',
    ncm: '',
    produto: '',
    valorUnit: null,
    quantidade: null,
    st: false,
    mva: null,
    aliqInter: null,
    aliqInterna: null,
    ...base,
  }
}

/** Corrige um item lido do banco (campos que faltam viram o padrão). */
export function normalizarItem(i: Partial<Item>): Item {
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  return {
    id: typeof i.id === 'string' && i.id ? i.id : crypto.randomUUID(),
    nf: String(i.nf ?? ''),
    ufOrigem: String(i.ufOrigem ?? ''),
    ufDestino: String(i.ufDestino ?? ''),
    ncm: soDigitos(String(i.ncm ?? '')),
    produto: String(i.produto ?? ''),
    valorUnit: num(i.valorUnit),
    quantidade: num(i.quantidade),
    st: !!i.st,
    mva: num(i.mva),
    aliqInter: num(i.aliqInter),
    aliqInterna: num(i.aliqInterna),
  }
}

/** MVA ajustada (Convênio ICMS 142/2018). */
export function mvaAjustada(mvaOriginal: number, aliqInter: number, aliqInterna: number) {
  if (aliqInterna >= 1) return mvaOriginal
  return ((1 + mvaOriginal) * (1 - aliqInter)) / (1 - aliqInterna) - 1
}

/** Valor da antecipação para um valor de mercadoria (unitário ou total). */
export function antecipacao(valor: number, aliqInter: number, aliqInterna: number, mvaAj: number | null) {
  if (mvaAj === null) return (aliqInterna - aliqInter) * valor
  return valor * (1 + mvaAj) * aliqInterna - valor * aliqInter
}

const SUL_SUDESTE_SEM_ES = new Set(['MG', 'PR', 'RJ', 'RS', 'SC', 'SP'])

/**
 * Alíquota interestadual sugerida pela origem e destino (Res. SF 22/1989): saindo do Sul/Sudeste (exceto ES)
 * para o Norte, Nordeste, Centro-Oeste ou ES = 7%; nas demais = 12%. Importados (Res. SF 13/2012) = 4%: o
 * sistema não sabe se o produto é importado — confira na NF (CST de origem 1, 2, 3 ou 8).
 */
export function sugerirAliqInter(ufOrigem: string, ufDestino: string): number | null {
  if (!ufOrigem || !ufDestino || ufOrigem === ufDestino) return null
  return SUL_SUDESTE_SEM_ES.has(ufOrigem) && !SUL_SUDESTE_SEM_ES.has(ufDestino) ? 0.07 : 0.12
}

export function calcularItem(item: Item): ItemCalculado {
  // O % de antecipação só depende das alíquotas (e da MVA, com ST): sai mesmo sem valor e quantidade
  const pendPct: string[] = []
  if (item.aliqInter === null) pendPct.push('alíquota interestadual')
  if (item.aliqInterna === null) pendPct.push('alíquota interna')
  if (item.st && item.mva === null) pendPct.push('MVA-ST original')
  const pend: string[] = []
  if (item.valorUnit === null) pend.push('valor unitário')
  if (item.quantidade === null) pend.push('quantidade')
  pend.push(...pendPct)
  const unit = item.valorUnit ?? 0
  const qtd = item.quantidade ?? 0
  const inter = item.aliqInter ?? 0
  const interna = item.aliqInterna ?? 0
  const total = unit * qtd
  const mvaAj = item.st && item.mva !== null && item.aliqInterna !== null ? mvaAjustada(item.mva, inter, interna) : null
  const temPercentual = pendPct.length === 0
  const completo = pend.length === 0
  // com o valor unitário, a antecipação por unidade já sai (a total precisa da quantidade)
  const antUnit = temPercentual && item.valorUnit !== null ? antecipacao(unit, inter, interna, mvaAj) : 0
  const antTotal = completo ? antecipacao(total, inter, interna, mvaAj) : 0
  return {
    item,
    completo,
    temPercentual,
    temUnitario: temPercentual && item.valorUnit !== null,
    pendencias: pend,
    valorTotal: total,
    mvaAjustada: mvaAj,
    icmsInterUnit: unit * inter,
    icmsInterTotal: total * inter,
    icmsInternoUnit: unit * interna,
    icmsInternoTotal: total * interna,
    baseStUnit: mvaAj === null ? null : unit * (1 + mvaAj),
    baseStTotal: mvaAj === null ? null : total * (1 + mvaAj),
    // antecipação de R$ 1,00 de mercadoria = (1 + MVA ajustada) × interna − inter (sem ST: interna − inter)
    percentual: temPercentual ? antecipacao(1, inter, interna, mvaAj) : 0,
    antecipacaoUnit: antUnit,
    antecipacaoTotal: antTotal,
  }
}

export interface Totais {
  itens: number
  completos: number
  notas: number
  valorTotal: number
  icmsInter: number
  icmsInterno: number
  antecipacao: number
  /** Antecipação ÷ valor das compras. */
  percentualMedio: number
  comSt: number
}

export function totalizar(calc: ItemCalculado[]): Totais {
  const ok = calc.filter((c) => c.completo)
  const soma = (f: (c: ItemCalculado) => number) => ok.reduce((t, c) => t + f(c), 0)
  const valorTotal = soma((c) => c.valorTotal)
  const ant = soma((c) => c.antecipacaoTotal)
  return {
    itens: calc.length,
    completos: ok.length,
    notas: new Set(calc.map((c) => c.item.nf.trim()).filter(Boolean)).size,
    valorTotal: r2(valorTotal),
    icmsInter: r2(soma((c) => c.icmsInterTotal)),
    icmsInterno: r2(soma((c) => c.icmsInternoTotal)),
    antecipacao: r2(ant),
    percentualMedio: valorTotal ? ant / valorTotal : 0,
    comSt: ok.filter((c) => c.item.st).length,
  }
}

/** Agrupa por NF (na ordem em que aparecem), com o subtotal de cada uma. */
export function porNota(calc: ItemCalculado[]) {
  const grupos = new Map<string, ItemCalculado[]>()
  for (const c of calc) {
    const k = c.item.nf.trim() || 'Sem NF'
    grupos.set(k, [...(grupos.get(k) ?? []), c])
  }
  return [...grupos.entries()].map(([nf, itens]) => ({ nf, itens, totais: totalizar(itens) }))
}

const pctTxt = (v: number, d = 2) => `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })}%`
const rs = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

/** Explicação do cálculo de um item em linguagem simples (relatórios e Excel). */
export function memoria(c: ItemCalculado, unitario = false): string {
  const inter = c.item.aliqInter ?? 0
  const interna = c.item.aliqInterna ?? 0
  const mvaTxt = () =>
    `MVA ajustada = [(1 + ${pctTxt(c.item.mva ?? 0)}) × (1 − ${pctTxt(inter)}) ÷ (1 − ${pctTxt(interna)})] − 1 = ${pctTxt(c.mvaAjustada ?? 0)}`
  if (!c.completo) {
    if (!c.temPercentual) return `Falta informar: ${c.pendencias.join(', ')}.`
    const pctConta =
      c.mvaAjustada === null
        ? `% de antecipação = ${pctTxt(interna)} interna − ${pctTxt(inter)} interestadual = ${pctTxt(c.percentual)}`
        : `${mvaTxt()}; % de antecipação = (1 + ${pctTxt(c.mvaAjustada)}) × ${pctTxt(interna)} − ${pctTxt(inter)} = ${pctTxt(c.percentual)}`
    return `${pctConta} (informe ${c.pendencias.join(' e ')} para ter o valor em R$).`
  }
  const v = unitario ? (c.item.valorUnit ?? 0) : c.valorTotal
  const ant = unitario ? c.antecipacaoUnit : c.antecipacaoTotal
  if (c.mvaAjustada === null)
    return `${rs(v)} × (${pctTxt(interna)} interna − ${pctTxt(inter)} interestadual) = ${rs(ant)}`
  const base = v * (1 + c.mvaAjustada)
  return `${mvaTxt()}; base ST = ${rs(v)} × (1 + ${pctTxt(c.mvaAjustada)}) = ${rs(base)}; ${rs(base)} × ${pctTxt(interna)} − ${rs(v)} × ${pctTxt(inter)} = ${rs(ant)}`
}

/** Lê um percentual digitado ("18", "18%", "72,15") como fração (0,18). */
export function lerPercentual(texto: string): number | null {
  let s = (texto ?? '').replace('%', '').replace(/\s/g, '')
  if (!s) return null
  s = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s
  const n = Number(s)
  return Number.isFinite(n) ? n / 100 : null
}

/**
 * Interpreta linhas coladas do Excel na ordem da planilha do escritório:
 * NF | UF origem | UF destino | NCM | Produto | Valor unitário | Quantidade | [Valor total] | Incide ST? | MVA original | [MVA ajustada] | Alíq. inter | ... | Alíq. interna
 * Aceita a planilha inteira (com as colunas calculadas) ou só as colunas de entrada (11 colunas, sem as calculadas).
 */
export function lerColagem(texto: string, lerNumero: (s: string) => number | null): Item[] {
  const linhas = texto.split(/\r?\n/).map((l) => l.split('\t').map((c) => c.trim()))
  const itens: Item[] = []
  const pct = (s: string | undefined) => {
    if (!s) return null
    const t = s.trim()
    if (t.endsWith('%')) return lerPercentual(t)
    const n = lerNumero(t)
    if (n === null) return null
    return n <= 1 ? n : n / 100
  }
  for (const c of linhas) {
    if (c.length < 7 || !c.some(Boolean)) continue
    const ufO = (c[1] ?? '').toUpperCase()
    const ufD = (c[2] ?? '').toUpperCase()
    if (!UFS.includes(ufO as (typeof UFS)[number]) && !UFS.includes(ufD as (typeof UFS)[number])) continue // cabeçalho
    const completa = c.length >= 15 // planilha com as colunas calculadas
    const st = /^s/i.test(c[completa ? 8 : 7] ?? '')
    const mva = pct(c[completa ? 9 : 8])
    const inter = pct(c[completa ? 11 : 9])
    const interna = pct(c[completa ? 14 : 10])
    itens.push(
      itemVazio({
        nf: c[0] ?? '',
        ufOrigem: ufO,
        ufDestino: ufD,
        ncm: soDigitos(c[3] ?? ''),
        produto: c[4] ?? '',
        valorUnit: lerNumero(c[5] ?? ''),
        quantidade: lerNumero(c[6] ?? ''),
        st,
        mva: st ? mva : null,
        aliqInter: inter,
        aliqInterna: interna,
      }),
    )
  }
  return itens
}

const planalto = (c: string) => `https://www.planalto.gov.br/ccivil_03/${c}`

export const BASE_LEGAL = [
  {
    sigla: 'Constituição Federal, art. 155, §2º, VII e VIII (EC 87/2015)',
    texto: 'Nas operações interestaduais cabe ao Estado de destino o imposto correspondente à diferença entre a sua alíquota interna e a alíquota interestadual.',
    url: planalto('constituicao/constituicao.htm'),
  },
  {
    sigla: 'LC 87/1996 (Lei Kandir), arts. 6º e 8º',
    texto: 'Substituição tributária e antecipação do imposto; base de cálculo da ST = valor da operação + encargos + margem de valor agregado (MVA); o imposto devido é a diferença entre o ICMS sobre a base da ST e o ICMS próprio do remetente.',
    url: planalto('leis/lcp/lcp87.htm'),
  },
  {
    sigla: 'LC 123/2006, art. 13, §1º, XIII, "a" e "g", e §5º',
    texto: 'A empresa do Simples Nacional recolhe fora do DAS o ICMS da substituição tributária e da antecipação nas aquisições em outros Estados, sem encerramento da tributação, calculado pela diferença entre a alíquota interna e a interestadual.',
    url: planalto('leis/lcp/lcp123.htm'),
  },
  {
    sigla: 'STF — RE 970.821 (Tema 517 da repercussão geral)',
    texto: 'É constitucional a cobrança do diferencial de alíquota (antecipação) de empresas do Simples Nacional nas aquisições interestaduais, desde que prevista em lei estadual.',
    url: 'https://portal.stf.jus.br/jurisprudenciaRepercussao/tema.asp?num=517',
  },
  {
    sigla: 'Convênio ICMS 142/2018 (CONFAZ)',
    texto: 'Regras gerais da substituição tributária entre os Estados, inclusive a MVA ajustada: [(1 + MVA-ST original) × (1 − alíq. interestadual) ÷ (1 − alíq. interna)] − 1.',
    url: 'https://www.confaz.fazenda.gov.br/legislacao/convenios/2018/CV142_18',
  },
  {
    sigla: 'Resolução do Senado Federal 22/1989',
    texto: 'Alíquotas interestaduais: 12% em geral; 7% nas saídas do Sul e Sudeste (exceto ES) para o Norte, Nordeste, Centro-Oeste e ES.',
    url: 'https://legis.senado.leg.br/norma/590123',
  },
  {
    sigla: 'Resolução do Senado Federal 13/2012',
    texto: 'Alíquota interestadual de 4% para bens e mercadorias importados (ou com conteúdo de importação acima de 40%).',
    url: 'https://legis.senado.leg.br/norma/586053',
  },
  {
    sigla: 'Legislação do Estado de destino (RICMS)',
    texto: 'Alíquota interna, MVA-ST de cada NCM/CEST, prazo e forma de recolhimento da antecipação são definidos pelo Estado de destino. Em SP: RICMS/SP (Decreto 45.490/2000), art. 426-C (antecipação para o Simples Nacional) e arts. 313-A e seguintes (ST).',
    url: 'https://legislacao.fazenda.sp.gov.br/Paginas/RICMS.aspx',
  },
]

/** Menor e maior % de antecipação entre os itens que já têm as alíquotas (para itens ainda sem valor). */
export function faixaPercentual(calc: ItemCalculado[]) {
  const ps = calc.filter((c) => c.temPercentual).map((c) => c.percentual)
  return ps.length ? { min: Math.min(...ps), max: Math.max(...ps) } : null
}

/** Frase para o cliente sobre um produto da projeção (só o que já dá para calcular). */
export function frasePara(c: ItemCalculado): string {
  const nome = c.item.produto || (c.item.ncm ? `NCM ${fmtNcm(c.item.ncm)}` : 'Produto')
  const rota = c.item.ufOrigem && c.item.ufDestino ? ` (${c.item.ufOrigem} → ${c.item.ufDestino}${c.item.st ? ', com ST' : ''})` : c.item.st ? ' (com ST)' : ''
  const p = `antecipação de ${pctTxt(c.percentual)} sobre o valor da mercadoria (R$ ${(c.percentual * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} a cada R$ 100,00)`
  if (!c.temUnitario) return `${nome}${rota}: ${p}.`
  const unit = `${rs(c.antecipacaoUnit)} por unidade; custo unitário com a antecipação ${rs((c.item.valorUnit ?? 0) + c.antecipacaoUnit)}`
  if (!c.completo) return `${nome}${rota}: ${p} — ${unit}.`
  return `${nome}${rota}: ${p} — ${unit}; ${rs(c.antecipacaoTotal)} no total.`
}
