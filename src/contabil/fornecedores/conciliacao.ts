// Conciliação da conta de Fornecedores a pagar (passivo, natureza credora).
// Crédito no razão = registro da obrigação (NF de compra/serviço). Débito = pagamento/baixa.
// Cada NF vira um "título"; os pagamentos (débitos) são vinculados ao título — à vista (1 pagamento) ou parcelado
// (cada pagamento é uma parcela). Baixas sem pagamento pela conta (ex.: despesa paga no cartão PF do sócio, desconto,
// devolução, duplicidade) e acréscimos (juros, adiantamento sem nota) viram AJUSTES, com o lançamento sugerido.
//
// Saldo que deve ficar na conta (em uma data) = soma do que está em aberto nos títulos até a data.
// Ponte: saldo contábil + ajustes a lançar = saldo que deve ficar − pagamentos ainda não identificados.

export interface Lanc {
  id: string
  data: string
  hist: string
  d: number
  c: number
  nf: string
  forn: string
  parc?: string
  lote?: string
  conta?: string
  arq?: string
  /** Título ao qual o lançamento pertence (crédito = registro da NF; débito = pagamento/parcela). */
  tit?: string
  /** Pagamento único que quitou várias notas: valor de cada nota (substitui `tit`). */
  rateio?: { tit: string; valor: number }[]
  /** Só nas partes de um rateio: valor total do pagamento. */
  parteDe?: number
  /** Pagamento lançado à mão (não está no razão): entra nos ajustes a lançar. */
  manual?: boolean
  /** Conta da contrapartida do pagamento manual (ex.: "Banco do Brasil"). */
  contra?: string
  /** Débito sem nota classificado (adiantamento, juros, reclassificação...). */
  ajuste?: Ajuste
  obs?: string
}

export type TipoAjuste =
  | 'socio_pf'
  | 'outra_conta'
  | 'desconto'
  | 'devolucao'
  | 'duplicidade'
  | 'baixa_saldo'
  | 'reclass_baixa'
  | 'outro_baixa'
  | 'juros'
  | 'adiantamento'
  | 'reclass_acrescimo'
  | 'outro_acrescimo'

export interface Ajuste {
  id: string
  tipo: TipoAjuste
  valor: number
  data: string
  /** Conta da contrapartida do lançamento de ajuste (ex.: "Conta corrente sócio - João"). */
  contra: string
  obs: string
}

export interface Titulo {
  id: string
  forn: string
  nf: string
  /** Data do registro (1º crédito) — nos títulos manuais, informada. */
  data: string
  forma: 'avista' | 'parcelado'
  /** Quantidade de parcelas prevista (parcelado). As pagas são os pagamentos vinculados, em ordem de data. */
  qtdParcelas?: number
  /** Título lançado à mão: nota que faltou no razão (inclusão) ou detalhe do saldo anterior. */
  manual?: { valor: number; anterior: boolean }
  ajustes: Ajuste[]
  obs: string
}

export interface ArquivoRazao {
  id: string
  nome: string
  importado: string
  inicio: string
  fim: string
  lancs: number
  novos: number
}

export interface Dados {
  lancs: Lanc[]
  titulos: Titulo[]
  saldoInicial: { data: string; valor: number } | null
  arquivos: ArquivoRazao[]
  /** Conta padrão da contrapartida de cada tipo de ajuste (editável por empresa). */
  contas: Partial<Record<TipoAjuste, string>>
  /** Pares débito → título que o usuário recusou (não sugerir de novo). */
  recusados?: string[]
}

export const SALDO_ANTERIOR = 'saldo-anterior'

export const dadosVazios = (): Dados => ({ lancs: [], titulos: [], saldoInicial: null, arquivos: [], contas: {} })

export function normalizarDados(d: Partial<Dados> | null | undefined): Dados {
  return {
    lancs: d?.lancs ?? [],
    titulos: (d?.titulos ?? []).map((t) => ({ ...t, ajustes: t.ajustes ?? [], obs: t.obs ?? '' })),
    saldoInicial: d?.saldoInicial ?? null,
    arquivos: d?.arquivos ?? [],
    contas: d?.contas ?? {},
    recusados: d?.recusados ?? [],
  }
}

// ---------------------------------------------------------------- ajustes

/** efeito: −1 = baixa a obrigação (D Fornecedores / C contrapartida); +1 = aumenta (D contrapartida / C Fornecedores). */
export const TIPOS_AJUSTE: Record<TipoAjuste, { nome: string; efeito: 1 | -1; contra: string; ajuda: string }> = {
  socio_pf: {
    nome: 'Pago pelo sócio (cartão/conta PF)',
    efeito: -1,
    contra: 'Conta corrente de sócios (passivo)',
    ajuda: 'A nota foi paga com cartão ou conta pessoal do sócio: baixa o fornecedor contra a conta corrente/empréstimo do sócio.',
  },
  outra_conta: {
    nome: 'Pago por caixa/outro banco não lançado',
    efeito: -1,
    contra: 'Caixa / Bancos',
    ajuda: 'O pagamento saiu de uma conta que não foi lançada contra fornecedores.',
  },
  desconto: { nome: 'Desconto obtido', efeito: -1, contra: 'Descontos obtidos (receita financeira)', ajuda: 'Pago a menor por desconto concedido pelo fornecedor.' },
  devolucao: { nome: 'Devolução / abatimento', efeito: -1, contra: 'Devolução de compras / Estoque', ajuda: 'Mercadoria devolvida ou abatimento na nota.' },
  duplicidade: { nome: 'Nota lançada em duplicidade', efeito: -1, contra: 'Contrapartida do lançamento original (estorno)', ajuda: 'A mesma nota foi creditada duas vezes.' },
  baixa_saldo: { nome: 'Baixa de saldo antigo (não será pago)', efeito: -1, contra: 'Outras receitas operacionais', ajuda: 'Saldo sem perspectiva de pagamento (prescrito, acordo, perdão de dívida).' },
  reclass_baixa: { nome: 'Não é fornecedor (reclassificar)', efeito: -1, contra: 'Conta correta do passivo', ajuda: 'O crédito foi feito na conta errada (ex.: empréstimo, imposto, salário).' },
  outro_baixa: { nome: 'Outra baixa', efeito: -1, contra: '', ajuda: 'Baixa por outro motivo: descreva na observação.' },
  juros: { nome: 'Juros / multa por atraso', efeito: 1, contra: 'Juros e multas passivos (despesa financeira)', ajuda: 'Pagamento maior que a nota por juros ou multa.' },
  adiantamento: { nome: 'Adiantamento a fornecedor (sem nota)', efeito: 1, contra: 'Adiantamento a fornecedores (ativo)', ajuda: 'Pagamento antes da nota: vai para o ativo até a nota chegar.' },
  reclass_acrescimo: { nome: 'Pagamento de outra natureza (reclassificar)', efeito: 1, contra: 'Conta correta (despesa/passivo)', ajuda: 'O débito não é pagamento de fornecedor.' },
  outro_acrescimo: { nome: 'Outro acréscimo', efeito: 1, contra: '', ajuda: 'Acréscimo por outro motivo: descreva na observação.' },
}

export const TIPOS_BAIXA = (Object.keys(TIPOS_AJUSTE) as TipoAjuste[]).filter((t) => TIPOS_AJUSTE[t].efeito === -1)
export const TIPOS_ACRESCIMO = (Object.keys(TIPOS_AJUSTE) as TipoAjuste[]).filter((t) => TIPOS_AJUSTE[t].efeito === 1)

export const contraDe = (dados: Dados, tipo: TipoAjuste) => dados.contas[tipo] || TIPOS_AJUSTE[tipo].contra

// ---------------------------------------------------------------- utilidades

export const r2 = (v: number) => Math.round(v * 100) / 100
export const zero = (v: number) => Math.abs(v) < 0.005

const GENERICAS = new Set(['ltda', 'me', 'epp', 'eireli', 'sa', 's', 'a', 'slu', 'mei', 'ss', 'cia', 'de', 'da', 'do', 'das', 'dos', 'e', 'comercio', 'industria', 'servicos', 'com', 'ind', 'distribuidora', 'importacao', 'exportacao'])

export const tokensForn = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !GENERICAS.has(w))

/** Mesmo fornecedor? Compara as palavras do nome sem LTDA/ME/COMÉRCIO... */
export function mesmoFornecedor(a: string, b: string) {
  const ta = tokensForn(a)
  const tb = tokensForn(b)
  if (!ta.length || !tb.length) return false
  const comuns = ta.filter((w) => tb.includes(w)).length
  return comuns / Math.min(ta.length, tb.length) >= 0.6
}

export const nfNum = (nf: string) => nf.replace(/\D/g, '').replace(/^0+(?=\d)/, '')

const somaDias = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
export const diasEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

export const novoId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`)

// ---------------------------------------------------------------- períodos

export type TipoPeriodo = 'mes' | 'bimestre' | 'trimestre' | 'semestre' | 'ano'

export const MESES_POR: Record<TipoPeriodo, number> = { mes: 1, bimestre: 2, trimestre: 3, semestre: 6, ano: 12 }
export const NOME_TIPO: Record<TipoPeriodo, string> = { mes: 'Mês', bimestre: 'Bimestre', trimestre: 'Trimestre', semestre: 'Semestre', ano: 'Ano' }
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const ABREV = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

export interface Periodo {
  tipo: TipoPeriodo
  ano: number
  /** 1 a 12 (mês), 1 a 6 (bimestre), 1 a 4 (trimestre), 1 a 2 (semestre), 1 (ano). */
  n: number
  ini: string
  fim: string
  rotulo: string
  curto: string
}

const ultimoDia = (ano: number, mes: number) => new Date(Date.UTC(ano, mes, 0)).getUTCDate()

export function periodo(tipo: TipoPeriodo, ano: number, n: number): Periodo {
  const k = MESES_POR[tipo]
  const m1 = (n - 1) * k + 1
  const m2 = m1 + k - 1
  const ini = `${ano}-${String(m1).padStart(2, '0')}-01`
  const fim = `${ano}-${String(m2).padStart(2, '0')}-${String(ultimoDia(ano, m2)).padStart(2, '0')}`
  const rotulo =
    tipo === 'mes' ? `${MESES[m1 - 1]} de ${ano}` : tipo === 'ano' ? `Ano de ${ano}` : `${n}º ${NOME_TIPO[tipo].toLowerCase()} de ${ano} (${ABREV[m1 - 1]}–${ABREV[m2 - 1]})`
  const curto = tipo === 'mes' ? `${ABREV[m1 - 1]}/${ano}` : tipo === 'ano' ? String(ano) : `${n}º ${tipo === 'bimestre' ? 'bim' : tipo === 'trimestre' ? 'tri' : 'sem'}/${ano}`
  return { tipo, ano, n, ini, fim, rotulo, curto }
}

/** Meses (como períodos) entre duas datas, inclusive. */
export function mesesEntre(ini: string, fim: string): Periodo[] {
  const r: Periodo[] = []
  let a = Number(ini.slice(0, 4))
  let m = Number(ini.slice(5, 7))
  const fa = Number(fim.slice(0, 4))
  const fm = Number(fim.slice(5, 7))
  while ((a < fa || (a === fa && m <= fm)) && r.length < 240) {
    r.push(periodo('mes', a, m))
    m++
    if (m > 12) {
      m = 1
      a++
    }
  }
  return r
}

/** Período livre (datas informadas pelo usuário), no mesmo formato dos períodos fixos. */
export function periodoLivre(ini: string, fim: string): Periodo {
  const b = (d: string) => d.split('-').reverse().join('/')
  return { tipo: 'mes', ano: Number(fim.slice(0, 4)), n: Number(fim.slice(5, 7)), ini, fim, rotulo: `${b(ini)} a ${b(fim)}`, curto: `${b(ini)}-${b(fim)}`.replace(/\//g, '.') }
}

export const periodosDoAno = (tipo: TipoPeriodo, ano: number) => Array.from({ length: 12 / MESES_POR[tipo] }, (_, i) => periodo(tipo, ano, i + 1))

/** Período que contém a data. */
export function periodoDaData(tipo: TipoPeriodo, iso: string) {
  const ano = Number(iso.slice(0, 4))
  const mes = Number(iso.slice(5, 7))
  return periodo(tipo, ano, Math.floor((mes - 1) / MESES_POR[tipo]) + 1)
}

/** Chave do período no endereço: M03, B2, T1, S1, A (ex.: "2026-T1"). */
export const chavePeriodo = (p: Periodo) => `${p.ano}-${{ mes: 'M', bimestre: 'B', trimestre: 'T', semestre: 'S', ano: 'A' }[p.tipo]}${p.tipo === 'ano' ? '' : p.tipo === 'mes' ? String(p.n).padStart(2, '0') : p.n}`

export function lerChavePeriodo(ch: string | null): Periodo | null {
  const m = (ch ?? '').match(/^(\d{4})-(M|B|T|S|A)(\d{0,2})$/)
  if (!m) return null
  const tipos: Record<string, TipoPeriodo> = { M: 'mes', B: 'bimestre', T: 'trimestre', S: 'semestre', A: 'ano' }
  const tipo = tipos[m[2]]
  const n = tipo === 'ano' ? 1 : Number(m[3])
  if (!n || n > 12 / MESES_POR[tipo]) return null
  return periodo(tipo, Number(m[1]), n)
}

// ---------------------------------------------------------------- situação dos títulos

export interface SituacaoTitulo {
  t: Titulo
  /** Valor da obrigação até a data (créditos vinculados ou valor manual). */
  valor: number
  /** Pagamentos (débitos vinculados) até a data, em ordem. */
  pagamentos: Lanc[]
  pago: number
  /** Soma dos ajustes com sinal (baixas negativas, acréscimos positivos). */
  ajustes: number
  aberto: number
  creditos: Lanc[]
  /** Valor previsto de cada parcela em aberto (parcelado). */
  parcelaPrevista: number | null
  status: 'aberto' | 'parcial' | 'quitado' | 'pago_maior'
  existe: boolean
}

/** Situação de cada título na data `ate` (inclusive). Inclui o título do saldo anterior não detalhado. */
/** Pagamento ainda sem nota e sem classificação. */
export const alocado = (l: Lanc) => (l.tit ? l.d : r2((l.rateio ?? []).reduce((t, r) => t + r.valor, 0)))
/** Quanto do pagamento ainda não foi para nenhuma nota. */
export const restante = (l: Lanc) => (l.d > 0 ? r2(l.d - alocado(l)) : 0)
export const livre = (l: Lanc) => l.d > 0 && !l.ajuste && restante(l) > 0.005
export const CONTRA_MANUAL = 'Bancos / Caixa'

/** Lançamentos de cada título; um pagamento rateado entra em cada nota com a sua parte. */
export function partesPorTitulo(dados: Dados, ate = '9999-12-31') {
  const porTit = new Map<string, Lanc[]>()
  const por = (tit: string, l: Lanc) => {
    const a = porTit.get(tit) ?? []
    a.push(l)
    porTit.set(tit, a)
  }
  for (const l of dados.lancs) {
    if (l.data > ate) continue
    if (l.rateio?.length) for (const r of l.rateio) por(r.tit, { ...l, d: r.valor, parteDe: l.d, rateio: undefined, tit: r.tit })
    else if (l.tit) por(l.tit, l)
  }
  for (const a of porTit.values()) a.sort((x, y) => x.data.localeCompare(y.data))
  return porTit
}

export function situacoes(dados: Dados, ate = '9999-12-31'): SituacaoTitulo[] {
  const porTit = partesPorTitulo(dados, ate)
  const lista = dados.titulos.filter((t) => t.id !== SALDO_ANTERIOR)
  const sa = tituloSaldoAnterior(dados)
  if (sa) lista.unshift(sa)
  return lista.map((t) => {
    const ls = (porTit.get(t.id) ?? []).sort((a, b) => a.data.localeCompare(b.data))
    const creditos = ls.filter((l) => l.c > 0)
    const pagamentos = ls.filter((l) => l.d > 0)
    const existe = t.manual ? t.data <= ate : creditos.length > 0
    const valor = r2(t.manual ? (t.data <= ate ? t.manual.valor : 0) : creditos.reduce((s, l) => s + l.c, 0))
    const pago = r2(pagamentos.reduce((s, l) => s + l.d, 0))
    const ajustes = r2(t.ajustes.filter((a) => a.data <= ate).reduce((s, a) => s + TIPOS_AJUSTE[a.tipo].efeito * a.valor, 0))
    const aberto = r2(valor - pago + ajustes)
    const restantes = t.forma === 'parcelado' && t.qtdParcelas ? t.qtdParcelas - pagamentos.length : 0
    const status = zero(aberto) ? 'quitado' : aberto < 0 ? 'pago_maior' : pago > 0 || ajustes !== 0 ? 'parcial' : 'aberto'
    return { t, valor, pagamentos, pago, ajustes, aberto, creditos, parcelaPrevista: restantes > 0 && aberto > 0 ? r2(aberto / restantes) : null, status, existe }
  })
}

/** Saldo anterior não detalhado em títulos manuais vira um título próprio, que também pode receber pagamentos. */
export function tituloSaldoAnterior(dados: Dados): Titulo | null {
  if (!dados.saldoInicial) return null
  const detalhado = dados.titulos.filter((t) => t.manual?.anterior).reduce((s, t) => s + (t.manual?.valor ?? 0), 0)
  const resto = r2(dados.saldoInicial.valor - detalhado)
  const existente = dados.titulos.find((t) => t.id === SALDO_ANTERIOR)
  if (zero(resto) && !dados.lancs.some((l) => l.tit === SALDO_ANTERIOR || l.rateio?.some((r) => r.tit === SALDO_ANTERIOR)) && !existente?.ajustes.length) return null
  return {
    id: SALDO_ANTERIOR,
    forn: 'SALDO ANTERIOR (não detalhado)',
    nf: '',
    data: dados.saldoInicial.data,
    forma: 'parcelado',
    manual: { valor: resto, anterior: true },
    ajustes: existente?.ajustes ?? [],
    obs: existente?.obs ?? '',
  }
}

// ---------------------------------------------------------------- resumo do período

export interface LinhaAjuste {
  id: string
  data: string
  tipo: TipoAjuste | 'inclusao' | 'pagamento_manual'
  descricao: string
  debito: string
  credito: string
  valor: number
  /** +1 aumenta o saldo da conta de fornecedores; −1 diminui. */
  efeito: 1 | -1
  obs: string
  titulo?: string
  lanc?: string
}

export interface Resumo {
  saldoAnterior: number
  creditos: number
  debitos: number
  saldoContabil: number
  /** Ajustes a lançar acumulados até o fim do período (com sinal). */
  ajustesAcum: number
  ajustesPeriodo: LinhaAjuste[]
  ajustesAte: LinhaAjuste[]
  saldoAjustado: number
  /** Valor que deve ficar na conta contábil no fim do período. */
  deveFicar: number
  /** Pagamentos sem nota e sem classificação até o fim do período. */
  pendentes: Lanc[]
  pendenteValor: number
  diferenca: number
  qtdLancs: number
}

export const CONTA_FORNECEDORES = 'Fornecedores a pagar'

export function linhasDeAjuste(dados: Dados, ate: string, conta = CONTA_FORNECEDORES): LinhaAjuste[] {
  const linhas: LinhaAjuste[] = []
  const sa = tituloSaldoAnterior(dados)
  for (const t of sa ? [sa, ...dados.titulos.filter((x) => x.id !== SALDO_ANTERIOR)] : dados.titulos) {
    const ref = `${t.nf ? `NF ${t.nf} ` : ''}${t.forn}`.trim()
    if (t.manual && !t.manual.anterior && t.data <= ate)
      linhas.push({
        id: `inc-${t.id}`,
        data: t.data,
        tipo: 'inclusao',
        descricao: `Inclusão de nota não lançada — ${ref}`,
        debito: 'Estoque / Despesa (conforme a nota)',
        credito: conta,
        valor: t.manual.valor,
        efeito: 1,
        obs: t.obs,
        titulo: t.id,
      })
    for (const a of t.ajustes) {
      if (a.data > ate) continue
      const tp = TIPOS_AJUSTE[a.tipo]
      const contra = a.contra || contraDe(dados, a.tipo)
      linhas.push({
        id: a.id,
        data: a.data,
        tipo: a.tipo,
        descricao: `${tp.nome} — ${ref}`,
        debito: tp.efeito === -1 ? conta : contra,
        credito: tp.efeito === -1 ? contra : conta,
        valor: a.valor,
        efeito: tp.efeito,
        obs: a.obs,
        titulo: t.id,
      })
    }
  }
  for (const l of dados.lancs) {
    if (!l.manual || l.data > ate || l.d <= 0) continue
    linhas.push({
      id: `man-${l.id}`,
      data: l.data,
      tipo: 'pagamento_manual',
      descricao: `Pagamento não lançado no razão — ${l.hist}`,
      debito: conta,
      credito: l.contra || CONTRA_MANUAL,
      valor: l.d,
      efeito: -1,
      obs: l.obs ?? '',
      lanc: l.id,
    })
  }
  for (const l of dados.lancs) {
    if (!l.ajuste || l.manual || l.tit || l.rateio?.length || l.data > ate) continue
    const a = l.ajuste
    const tp = TIPOS_AJUSTE[a.tipo]
    const contra = a.contra || contraDe(dados, a.tipo)
    linhas.push({
      id: a.id,
      data: a.data || l.data,
      tipo: a.tipo,
      descricao: `${tp.nome} — ${l.hist}`,
      debito: tp.efeito === -1 ? conta : contra,
      credito: tp.efeito === -1 ? contra : conta,
      valor: a.valor,
      efeito: tp.efeito,
      obs: a.obs,
      lanc: l.id,
    })
  }
  return linhas.sort((a, b) => a.data.localeCompare(b.data))
}

export function saldoContabilEm(dados: Dados, ate: string) {
  const si = dados.saldoInicial && dados.saldoInicial.data <= ate ? dados.saldoInicial.valor : 0
  return r2(si + dados.lancs.reduce((s, l) => (l.data <= ate && !l.manual ? s + l.c - l.d : s), 0))
}

export function resumir(dados: Dados, ini: string, fim: string, conta?: string): Resumo {
  const antes = somaDias(ini, -1)
  const saldoAnterior = saldoContabilEm(dados, antes)
  let creditos = 0
  let debitos = 0
  let qtd = 0
  for (const l of dados.lancs)
    if (l.data >= ini && l.data <= fim && !l.manual) {
      creditos += l.c
      debitos += l.d
      qtd++
    }
  const saldoContabil = saldoContabilEm(dados, fim)
  const ajustesAte = linhasDeAjuste(dados, fim, conta)
  const ajustesAcum = r2(ajustesAte.reduce((s, a) => s + a.efeito * a.valor, 0))
  const deveFicar = r2(
    situacoes(dados, fim)
      .filter((s) => s.existe || s.pago || s.ajustes)
      .reduce((s, x) => s + x.aberto, 0),
  )
  const pendentes = dados.lancs.filter((l) => livre(l) && l.data <= fim)
  const pendenteValor = r2(pendentes.reduce((s, l) => s + restante(l), 0))
  const saldoAjustado = r2(saldoContabil + ajustesAcum)
  return {
    saldoAnterior,
    creditos: r2(creditos),
    debitos: r2(debitos),
    saldoContabil,
    ajustesAcum,
    ajustesPeriodo: ajustesAte.filter((a) => a.data >= ini),
    ajustesAte,
    saldoAjustado,
    deveFicar,
    pendentes,
    pendenteValor,
    diferenca: r2(saldoAjustado - deveFicar),
    qtdLancs: qtd,
  }
}

/** Composição do saldo que deve ficar, por fornecedor, na data. */
export function composicao(dados: Dados, ate: string) {
  const m = new Map<string, { forn: string; titulos: SituacaoTitulo[]; aberto: number }>()
  for (const s of situacoes(dados, ate)) {
    if (zero(s.aberto)) continue
    const chave = tokensForn(s.t.forn).join(' ') || s.t.forn || '(sem fornecedor)'
    const g = m.get(chave) ?? { forn: s.t.forn || '(sem fornecedor)', titulos: [], aberto: 0 }
    g.titulos.push(s)
    g.aberto = r2(g.aberto + s.aberto)
    m.set(chave, g)
  }
  return [...m.values()].sort((a, b) => b.aberto - a.aberto)
}

// ---------------------------------------------------------------- importação

export interface ResultadoImportacao {
  dados: Dados
  novos: number
  repetidos: number
  titulosNovos: number
  /** Lançamentos já salvos, no período do arquivo, que não estão mais no razão (o usuário decide se exclui). */
  ausentes: string[]
  /** Datas que o arquivo cobre (período do cabeçalho ou meses inteiros dos lançamentos). */
  faixa: { ini: string; fim: string } | null
  avisos: string[]
}

const chaveLanc = (l: Pick<Lanc, 'data' | 'd' | 'c' | 'hist'>) => `${l.data}|${r2(l.d)}|${r2(l.c)}|${l.hist.replace(/\s+/g, ' ').trim().toUpperCase()}`

/** Junta os lançamentos de um razão aos já salvos (sem duplicar) e cria um título para cada NF nova. */
export function importar(
  dados: Dados,
  lidos: Omit<Lanc, 'id' | 'tit'>[],
  arquivo: { nome: string; saldoAnterior: number | null; periodo?: { ini: string; fim: string } | null },
  hoje = new Date().toISOString(),
): ResultadoImportacao {
  const avisos: string[] = []
  const contagem = new Map<string, number>()
  const importados = dados.lancs.filter((l) => !l.manual)
  for (const l of importados) contagem.set(chaveLanc(l), (contagem.get(chaveLanc(l)) ?? 0) + 1)
  const vistos = new Map<string, number>()
  const arqId = novoId()
  const novos: Lanc[] = []
  let repetidos = 0
  for (const x of lidos) {
    const k = chaveLanc(x)
    const n = (vistos.get(k) ?? 0) + 1
    vistos.set(k, n)
    if (n <= (contagem.get(k) ?? 0)) {
      repetidos++
      continue
    }
    novos.push({ ...x, id: novoId(), arq: arqId })
  }
  const datas = lidos.map((l) => l.data).sort()
  const inicio = datas[0] ?? ''
  const fim = datas[datas.length - 1] ?? ''
  // período que o arquivo cobre: o do cabeçalho do razão ou, sem ele, os meses inteiros dos lançamentos
  // (o 1º lançamento pode ser do dia 3, mas o razão é do mês todo)
  const faixa = arquivo.periodo ?? (inicio ? { ini: `${inicio.slice(0, 7)}-01`, fim: periodo('mes', Number(fim.slice(0, 4)), Number(fim.slice(5, 7))).fim } : null)
  // já salvos no período do arquivo que o arquivo não tem mais (excluídos/alterados na contabilidade)
  const noArquivo = new Map(vistos)
  const ausentes: string[] = []
  for (const l of importados) {
    if (!faixa || l.data < faixa.ini || l.data > faixa.fim) continue
    const k = chaveLanc(l)
    const n = noArquivo.get(k) ?? 0
    if (n > 0) noArquivo.set(k, n - 1)
    else ausentes.push(l.id)
  }

  let saldoInicial = dados.saldoInicial
  if (arquivo.saldoAnterior !== null && inicio) {
    const temAntes = dados.lancs.some((l) => l.data < inicio)
    // o razão começa no 1º dia do mês do primeiro lançamento
    const dataSI = somaDias(`${inicio.slice(0, 7)}-01`, -1)
    if (!temAntes && (!saldoInicial || saldoInicial.data >= dataSI)) saldoInicial = { data: dataSI, valor: r2(arquivo.saldoAnterior) }
    else {
      const calc = saldoContabilEm({ ...dados, saldoInicial }, dataSI)
      if (Math.abs(calc - arquivo.saldoAnterior) > 0.05 && Math.abs(calc + arquivo.saldoAnterior) > 0.05)
        avisos.push(
          `O saldo anterior do arquivo (${arquivo.saldoAnterior.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}) é diferente do saldo já conciliado em ${dataSI.split('-').reverse().join('/')} (${calc.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}). Verifique se houve lançamento retroativo no período anterior.`,
        )
    }
  }

  // um título por NF (mesmo fornecedor + mesmo número); sem número, um título por crédito
  const titulos = [...dados.titulos]
  const porChave = new Map<string, Titulo>()
  const chaveTit = (forn: string, nf: string) => (nfNum(nf) ? `${tokensForn(forn).join(' ')}|${nfNum(nf)}` : '')
  for (const t of titulos) if (!t.manual && chaveTit(t.forn, t.nf)) porChave.set(chaveTit(t.forn, t.nf), t)
  let titulosNovos = 0
  for (const l of novos) {
    if (l.c <= 0) continue
    const k = chaveTit(l.forn, l.nf)
    let t = k ? porChave.get(k) : undefined
    if (!t) {
      t = { id: novoId(), forn: l.forn, nf: l.nf, data: l.data, forma: 'avista', ajustes: [], obs: '' }
      titulos.push(t)
      titulosNovos++
      if (k) porChave.set(k, t)
    } else if (t.forma === 'avista') {
      // a mesma NF creditada mais de uma vez: provavelmente parcelas registradas separadamente
      t.forma = 'parcelado'
    }
    l.tit = t.id
  }

  const arquivos = [...dados.arquivos, { id: arqId, nome: arquivo.nome, importado: hoje, inicio, fim, lancs: lidos.length, novos: novos.length }]
  return {
    dados: { ...dados, lancs: [...dados.lancs, ...novos].sort((a, b) => a.data.localeCompare(b.data)), titulos, saldoInicial, arquivos },
    novos: novos.length,
    repetidos,
    titulosNovos,
    ausentes,
    faixa,
    avisos,
  }
}

/** Exclui lançamentos (ex.: os que saíram do razão); notas que ficarem sem lançamento saem também. */
export function removerLancamentos(dados: Dados, ids: string[]): Dados {
  const fora = new Set(ids)
  const lancs = dados.lancs.filter((l) => !fora.has(l.id))
  const usados = new Set(lancs.flatMap((l) => [l.tit, ...(l.rateio ?? []).map((r) => r.tit)]).filter(Boolean))
  const titulos = dados.titulos.filter((t) => t.manual || t.id === SALDO_ANTERIOR || usados.has(t.id) || t.ajustes.length > 0 || !!t.obs)
  const vivos = new Set(titulos.map((t) => t.id).concat(SALDO_ANTERIOR))
  // pagamentos que apontavam para notas excluídas perdem só essa parte
  return {
    ...dados,
    titulos,
    lancs: lancs.map((l) => (l.tit && !vivos.has(l.tit) ? { ...l, tit: undefined } : l.rateio?.some((r) => !vivos.has(r.tit)) ? comPartes(l, l.rateio.filter((r) => vivos.has(r.tit))) : l)),
  }
}

/** Remove um arquivo importado e os lançamentos que vieram dele (títulos que ficarem vazios saem também). */
export function removerArquivo(dados: Dados, arqId: string): Dados {
  const lancs = dados.lancs.filter((l) => l.arq !== arqId)
  const usados = new Set(lancs.flatMap((l) => [l.tit, ...(l.rateio ?? []).map((r) => r.tit)]).filter(Boolean))
  return {
    ...dados,
    lancs,
    titulos: dados.titulos.filter((t) => t.manual || t.id === SALDO_ANTERIOR || usados.has(t.id) || t.ajustes.length > 0 || !!t.obs),
    arquivos: dados.arquivos.filter((a) => a.id !== arqId),
  }
}

// ---------------------------------------------------------------- sugestões de vínculo

export interface Sugestao {
  lanc: string
  tit: string
  pontos: number
  motivo: string
  forte: boolean
}

/**
 * Para cada pagamento sem nota, procura o título mais provável:
 * NF igual + valor (do saldo, da nota ou da parcela) → forte; fornecedor + valor → forte;
 * NF ou fornecedor com valor menor (parcela) → média; só o valor, único em 120 dias → fraca.
 */
export function sugerirVinculos(dados: Dados): Sugestao[] {
  const recusados = new Set(dados.recusados ?? [])
  const sits = situacoes(dados).filter((s) => s.existe)
  const aberto = new Map(sits.map((s) => [s.t.id, s.aberto]))
  const pend = dados.lancs.filter(livre).sort((a, b) => a.data.localeCompare(b.data))
  const res: Sugestao[] = []
  for (const l of pend) {
    const cands: Sugestao[] = []
    for (const s of sits) {
      const ab = aberto.get(s.t.id) ?? 0
      if (ab <= 0.005 || recusados.has(`${l.id}>${s.t.id}`)) continue
      if (s.t.data > somaDias(l.data, 5)) continue
      const nfOk = !!nfNum(l.nf) && nfNum(l.nf) === nfNum(s.t.nf)
      const fornOk = !!l.forn && !!s.t.forn && mesmoFornecedor(l.forn, s.t.forn)
      const v = restante(l)
      const valorSaldo = zero(v - ab)
      const valorNota = zero(v - s.valor)
      const valorParcela = s.parcelaPrevista !== null && zero(v - s.parcelaPrevista)
      const menor = v < ab - 0.005
      let pontos = 0
      const motivos: string[] = []
      if (nfOk) {
        pontos += 50
        motivos.push('mesma NF')
      }
      if (fornOk) {
        pontos += 30
        motivos.push('mesmo fornecedor')
      }
      if (valorSaldo) {
        pontos += 35
        motivos.push('valor igual ao saldo')
      } else if (valorParcela) {
        pontos += 30
        motivos.push('valor da parcela')
      } else if (valorNota) {
        pontos += 25
        motivos.push('valor igual à nota')
      } else if (menor && (nfOk || fornOk)) {
        pontos += 10
        motivos.push('pagamento parcial')
      } else if (!nfOk && !fornOk) continue
      const dias = diasEntre(s.t.data, l.data)
      if (!nfOk && !fornOk && (dias > 120 || dias < -5)) continue
      pontos -= Math.min(10, Math.max(0, dias) / 30)
      cands.push({ lanc: l.id, tit: s.t.id, pontos, motivo: motivos.join(', '), forte: (nfOk && (valorSaldo || valorParcela || valorNota || menor)) || (fornOk && (valorSaldo || valorParcela)) })
    }
    if (!cands.length) continue
    cands.sort((a, b) => b.pontos - a.pontos)
    const melhor = cands[0]
    // só o valor: precisa ser o único candidato
    if (melhor.pontos < 40 && cands.filter((c) => c.pontos >= melhor.pontos - 5).length > 1) continue
    if (cands[1] && cands[1].pontos === melhor.pontos) melhor.forte = false
    res.push(melhor)
    aberto.set(melhor.tit, r2((aberto.get(melhor.tit) ?? 0) - restante(l)))
  }
  return res
}

/** Partes de um pagamento (nota → valor). */
export const partesDe = (l: Lanc) => (l.tit ? [{ tit: l.tit, valor: l.d }] : (l.rateio ?? []).map((r) => ({ ...r })))

/** Grava as partes de um pagamento: uma nota com o valor inteiro vira vínculo simples; senão, rateio (o que sobrar fica sem nota). */
function comPartes(l: Lanc, partes: { tit: string; valor: number }[]): Lanc {
  const ps = partes.filter((p) => p.valor > 0.005).map((p) => ({ tit: p.tit, valor: r2(p.valor) }))
  if (!ps.length) return { ...l, tit: undefined, rateio: undefined }
  if (ps.length === 1 && zero(ps[0].valor - l.d)) return { ...l, tit: ps[0].tit, rateio: undefined, ajuste: undefined }
  return { ...l, tit: undefined, rateio: ps, ajuste: undefined }
}

function marcarParcelado(dados: Dados, titId: string): Dados {
  const pagamentos = dados.lancs.filter((l) => l.d > 0 && partesDe(l).some((p) => p.tit === titId)).length
  if (pagamentos < 2) return dados
  return { ...dados, titulos: dados.titulos.map((t) => (t.id === titId && t.forma === 'avista' ? { ...t, forma: 'parcelado' as const } : t)) }
}

/**
 * Vincula um pagamento (débito) a um título. Sem valor, vai o que ainda está livre do pagamento;
 * com valor, só essa parte (o resto continua sem nota). Com 2+ pagamentos, a nota vira parcelada.
 */
export function vincular(dados: Dados, lancId: string, titId: string, valor?: number): Dados {
  const l = dados.lancs.find((x) => x.id === lancId)
  if (!l || l.d <= 0) return dados
  const v = r2(Math.min(valor ?? restante(l), restante(l) || l.d))
  if (v <= 0) return dados
  const partes = l.ajuste ? [] : partesDe(l)
  const ja = partes.find((p) => p.tit === titId)
  if (ja) ja.valor = r2(ja.valor + v)
  else partes.push({ tit: titId, valor: v })
  const novo = comPartes({ ...l, ajuste: undefined }, partes)
  return marcarParcelado({ ...dados, lancs: dados.lancs.map((x) => (x.id === lancId ? novo : x)) }, titId)
}

export interface ParteGrupo {
  lanc: string
  tit: string
  valor: number
}

/**
 * Vários pagamentos para várias notas: distribui o que está livre em cada pagamento (do mais antigo para o mais novo)
 * sobre o saldo em aberto das notas (da mais antiga para a mais nova). O que sobrar dos pagamentos continua sem nota;
 * o que faltar nas notas continua em aberto. `alvos` limita quanto abater de cada nota (ex.: só a parcela do mês).
 */
export function planoGrupo(dados: Dados, lancIds: string[], titIds: string[], alvos: Record<string, number> = {}) {
  const pags = dados.lancs
    .filter((l) => lancIds.includes(l.id) && livre(l))
    .sort((a, b) => a.data.localeCompare(b.data))
    .map((l) => ({ id: l.id, livre: restante(l) }))
  const notas = situacoes(dados)
    .filter((s) => titIds.includes(s.t.id) && s.aberto > 0.005)
    .sort((a, b) => a.t.data.localeCompare(b.t.data) || titIds.indexOf(a.t.id) - titIds.indexOf(b.t.id))
    // quanto abater de cada nota: o valor informado (ex.: a parcela), limitado ao saldo; sem valor, o saldo todo
    .map((s) => ({ id: s.t.id, aberto: r2(Math.max(0, Math.min(alvos[s.t.id] ?? s.aberto, s.aberto))) }))
    .filter((n) => n.aberto > 0.005)
  const totalPagamentos = r2(pags.reduce((t, p) => t + p.livre, 0))
  const totalNotas = r2(notas.reduce((t, n) => t + n.aberto, 0))
  const partes: ParteGrupo[] = []
  let i = 0
  for (const n of notas) {
    let falta = n.aberto
    while (falta > 0.005 && i < pags.length) {
      const p = pags[i]
      const v = r2(Math.min(falta, p.livre))
      if (v > 0) partes.push({ lanc: p.id, tit: n.id, valor: v })
      falta = r2(falta - v)
      p.livre = r2(p.livre - v)
      if (p.livre <= 0.005) i++
    }
  }
  const usado = r2(partes.reduce((t, p) => t + p.valor, 0))
  return { partes, totalPagamentos, totalNotas, usado, sobraPagamentos: r2(totalPagamentos - usado), faltaNotas: r2(totalNotas - usado) }
}

export function conciliarEmGrupo(dados: Dados, partes: ParteGrupo[]): Dados {
  return partes.reduce((acc, p) => vincular(acc, p.lanc, p.tit, p.valor), dados)
}

/** Altera quanto de um pagamento vai para uma nota (0 tira a nota). Não passa do valor do pagamento. */
export function definirParte(dados: Dados, lancId: string, titId: string, valor: number): Dados {
  const l = dados.lancs.find((x) => x.id === lancId)
  if (!l) return dados
  const outras = partesDe(l).filter((p) => p.tit !== titId)
  const max = r2(l.d - outras.reduce((t, p) => t + p.valor, 0))
  const v = r2(Math.max(0, Math.min(valor, max)))
  const partes = partesDe(l).some((p) => p.tit === titId) ? partesDe(l).map((p) => (p.tit === titId ? { ...p, valor: v } : p)) : [...outras, { tit: titId, valor: v }]
  return { ...dados, lancs: dados.lancs.map((x) => (x.id === lancId ? comPartes(l, partes) : x)) }
}

/** Pagamento lançado à mão (não veio do razão), já vinculado à nota quando informada. */
export function adicionarPagamentoManual(dados: Dados, p: { data: string; valor: number; hist: string; contra: string; obs: string; tit?: string }): Dados {
  const t = p.tit ? dados.titulos.find((x) => x.id === p.tit) : undefined
  const l: Lanc = { id: novoId(), data: p.data, hist: p.hist, d: r2(p.valor), c: 0, nf: t?.nf ?? '', forn: t?.forn ?? '', manual: true, contra: p.contra, obs: p.obs, tit: p.tit }
  const d = { ...dados, lancs: [...dados.lancs, l].sort((a, b) => a.data.localeCompare(b.data)) }
  return p.tit ? marcarParcelado(d, p.tit) : d
}

/** Edita um pagamento manual (data, valor, histórico, conta); as partes rateadas são ajustadas ao novo valor. */
export function editarPagamentoManual(dados: Dados, id: string, p: { data: string; valor: number; hist: string; contra: string; obs: string }): Dados {
  return {
    ...dados,
    lancs: dados.lancs
      .map((l) => {
        if (l.id !== id || !l.manual) return l
        const novo = { ...l, data: p.data, d: r2(p.valor), hist: p.hist, contra: p.contra, obs: p.obs }
        if (l.tit) return novo
        // rateio: corta as partes que passarem do novo valor
        let sobra = novo.d
        return comPartes(novo, partesDe(l).map((x) => {
          const v = Math.min(x.valor, sobra)
          sobra = r2(sobra - v)
          return { ...x, valor: v }
        }))
      })
      .sort((a, b) => a.data.localeCompare(b.data)),
  }
}

export function desvincular(dados: Dados, lancId: string): Dados {
  const l = dados.lancs.find((x) => x.id === lancId)
  if (!l) return dados
  if (l.c > 0) {
    // crédito: sai da NF e vira um título próprio
    const t: Titulo = { id: novoId(), forn: l.forn, nf: l.nf, data: l.data, forma: 'avista', ajustes: [], obs: '' }
    return { ...dados, lancs: dados.lancs.map((x) => (x.id === lancId ? { ...x, tit: t.id } : x)), titulos: [...dados.titulos, t] }
  }
  // pagamento manual sem nota não tem razão de existir
  if (l.manual) return { ...dados, lancs: dados.lancs.filter((x) => x.id !== lancId) }
  return { ...dados, lancs: dados.lancs.map((x) => (x.id === lancId ? { ...x, tit: undefined, rateio: undefined } : x)) }
}

/** Um pagamento para várias notas: cada nota recebe a sua parte (a soma deve ser o valor do pagamento). */
export function ratear(dados: Dados, lancId: string, partes: { tit: string; valor: number }[]): Dados {
  const ps = partes.filter((p) => p.valor > 0.005).map((p) => ({ tit: p.tit, valor: r2(p.valor) }))
  if (ps.length <= 1) return ps.length ? vincular(dados, lancId, ps[0].tit) : desvincular(dados, lancId)
  return { ...dados, lancs: dados.lancs.map((l) => (l.id === lancId ? { ...l, tit: undefined, ajuste: undefined, rateio: ps } : l)) }
}

/** Tira uma nota de um pagamento: a parte dela volta a ficar sem nota (pagamento manual sem nota é excluído). */
export function tirarDoRateio(dados: Dados, lancId: string, titId: string): Dados {
  const l = dados.lancs.find((x) => x.id === lancId)
  if (!l) return dados
  const resto = partesDe(l).filter((p) => p.tit !== titId)
  if (!resto.length) return desvincular(dados, lancId)
  return { ...dados, lancs: dados.lancs.map((x) => (x.id === lancId ? comPartes(l, resto) : x)) }
}

/** Junta dois títulos (ex.: a mesma NF lida com fornecedor escrito de dois jeitos). */
export function juntarTitulos(dados: Dados, destino: string, origem: string): Dados {
  const o = dados.titulos.find((t) => t.id === origem)
  return {
    ...dados,
    lancs: dados.lancs.map((l) =>
      l.tit === origem ? { ...l, tit: destino } : l.rateio?.some((r) => r.tit === origem) ? { ...l, rateio: l.rateio.map((r) => (r.tit === origem ? { ...r, tit: destino } : r)) } : l,
    ),
    titulos: dados.titulos
      .filter((t) => t.id !== origem)
      .map((t) => (t.id === destino ? { ...t, forma: 'parcelado' as const, ajustes: [...t.ajustes, ...(o?.ajustes ?? [])], obs: [t.obs, o?.obs].filter(Boolean).join(' | ') } : t)),
  }
}

// ---------------------------------------------------------------- assistente

export interface Dica {
  id: string
  nivel: 'alerta' | 'atencao' | 'info' | 'ok'
  texto: string
  acao?: 'auto' | 'pagamentos' | 'antigos' | 'pago_maior' | 'duplicidade' | 'sem_forn' | 'ajustes'
}

export function dicas(dados: Dados, fim: string, sugestoes: Sugestao[], resumo: Resumo): Dica[] {
  const ds: Dica[] = []
  if (!dados.lancs.length) return ds
  const fortes = sugestoes.filter((s) => s.forte).length
  if (fortes) ds.push({ id: 'auto', nivel: 'info', texto: `${fortes} pagamento(s) com nota identificada (mesma NF/fornecedor e valor). Clique para conciliar automaticamente.`, acao: 'auto' })
  if (sugestoes.length > fortes) ds.push({ id: 'sug', nivel: 'info', texto: `${sugestoes.length - fortes} pagamento(s) com sugestão para conferir (aba Pagamentos).`, acao: 'pagamentos' })
  if (resumo.pendentes.length)
    ds.push({
      id: 'pend',
      nivel: 'alerta',
      texto: `${resumo.pendentes.length} pagamento(s) sem nota até o fim do período (${resumo.pendenteValor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}). Vincule a uma nota ou classifique (adiantamento, juros, outra natureza).`,
      acao: 'pagamentos',
    })
  const sits = situacoes(dados, fim).filter((s) => s.existe)
  const antigos = sits.filter((s) => s.aberto > 0.005 && s.t.id !== SALDO_ANTERIOR && diasEntre(s.t.data, fim) > 90)
  if (antigos.length)
    ds.push({
      id: 'antigos',
      nivel: 'atencao',
      texto: `${antigos.length} nota(s) em aberto há mais de 90 dias (${r2(antigos.reduce((s, x) => s + x.aberto, 0)).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}). Confira se foram pagas pelo sócio (PF), por outra conta, ou se devem ser baixadas.`,
      acao: 'antigos',
    })
  const maior = sits.filter((s) => s.status === 'pago_maior')
  if (maior.length) ds.push({ id: 'maior', nivel: 'atencao', texto: `${maior.length} nota(s) com pagamento maior que o valor (saldo devedor). Pode ser juros/multa, adiantamento ou pagamento vinculado à nota errada.`, acao: 'pago_maior' })
  const dup = sits.filter((s) => s.creditos.length >= 2 && new Set(s.creditos.map((c) => c.c)).size < s.creditos.length && s.t.forma === 'parcelado' && !s.t.qtdParcelas)
  if (dup.length) ds.push({ id: 'dup', nivel: 'atencao', texto: `${dup.length} nota(s) creditada(s) mais de uma vez com o mesmo valor: parcelas registradas separadamente ou duplicidade?`, acao: 'duplicidade' })
  const semForn = sits.filter((s) => !s.t.forn && s.t.id !== SALDO_ANTERIOR)
  if (semForn.length) ds.push({ id: 'semforn', nivel: 'info', texto: `${semForn.length} nota(s) sem fornecedor identificado no histórico. Preencha para melhorar as sugestões.`, acao: 'sem_forn' })
  if (resumo.ajustesPeriodo.length) ds.push({ id: 'aj', nivel: 'info', texto: `${resumo.ajustesPeriodo.length} ajuste(s) a lançar no período — veja os lançamentos sugeridos.`, acao: 'ajustes' })
  if (!ds.some((d) => d.nivel === 'alerta' || d.nivel === 'atencao') && zero(resumo.diferenca)) ds.push({ id: 'ok', nivel: 'ok', texto: 'Conta conciliada no período: o saldo ajustado confere com a composição das notas em aberto.' })
  return ds
}

// ---------------------------------------------------------------- resumo do período (conciliadas × não conciliadas)

export interface ResumoConciliacao {
  /** Notas quitadas no fim do período que tiveram registro, pagamento ou ajuste no período. */
  conciliadas: SituacaoTitulo[]
  /** Notas com saldo (a pagar ou pago a maior) no fim do período. */
  naoConciliadas: SituacaoTitulo[]
  notasPeriodo: { total: number; conciliadas: number; valor: number; valorConciliado: number }
  pagamentosPeriodo: { total: number; valor: number; vinculados: number; valorVinculado: number; classificados: number; valorClassificado: number; semNota: Lanc[]; valorSemNota: number }
}

export function resumoConciliacao(dados: Dados, ini: string, fim: string): ResumoConciliacao {
  const sits = situacoes(dados, fim).filter((s) => s.existe || s.pago || s.ajustes)
  const noPer = (d: string) => d >= ini && d <= fim
  const mexeu = (s: SituacaoTitulo) => noPer(s.t.data) || s.pagamentos.some((p) => noPer(p.data)) || s.t.ajustes.some((a) => noPer(a.data))
  const conciliadas = sits.filter((s) => s.status === 'quitado' && mexeu(s))
  const naoConciliadas = sits.filter((s) => !zero(s.aberto))
  const doPer = sits.filter((s) => noPer(s.t.data) && s.t.id !== SALDO_ANTERIOR)
  const pags = dados.lancs.filter((l) => l.d > 0 && noPer(l.data) && !l.manual)
  const vinc = pags.filter((l) => !livre(l) && !l.ajuste)
  const clas = pags.filter((l) => l.ajuste && !l.tit && !l.rateio?.length)
  const sem = pags.filter(livre)
  const soma = (ls: Lanc[]) => r2(ls.reduce((t, l) => t + l.d, 0))
  return {
    conciliadas: conciliadas.sort((a, b) => a.t.data.localeCompare(b.t.data)),
    naoConciliadas: naoConciliadas.sort((a, b) => (a.t.id === SALDO_ANTERIOR ? -1 : b.t.id === SALDO_ANTERIOR ? 1 : a.t.data.localeCompare(b.t.data))),
    notasPeriodo: {
      total: doPer.length,
      conciliadas: doPer.filter((s) => s.status === 'quitado').length,
      valor: r2(doPer.reduce((t, s) => t + s.valor, 0)),
      valorConciliado: r2(doPer.filter((s) => s.status === 'quitado').reduce((t, s) => t + s.valor, 0)),
    },
    pagamentosPeriodo: { total: pags.length, valor: soma(pags), vinculados: vinc.length, valorVinculado: soma(vinc), classificados: clas.length, valorClassificado: soma(clas), semNota: sem, valorSemNota: r2(sem.reduce((t, l) => t + restante(l), 0)) },
  }
}
