// Acompanhamento do limite do MEI — motor de cálculo (sem dependência de tela ou banco).
//
// Base legal (ver BASE_LEGAL abaixo):
// - Limite anual do MEI: LC 123/2006, art. 18-A, §1º — R$ 81.000,00 até 2026 (LC 155/2016); R$ 110.000,00 em 2027
//   e R$ 140.000,00 a partir de 2028 (LC 238/2026). Os valores podem ser alterados na tela (ex.: nova lei).
// - Início de atividade: limite proporcional = limite anual ÷ 12 × nº de meses entre o início e 31/12, contando a
//   fração de mês como mês inteiro (LC 123/2006, art. 18-A, §2º).
// - Receita bruta: vendas de bens e serviços, sem as vendas canceladas e os descontos incondicionais (art. 3º, §1º).
// - Excesso: até 20% → desenquadramento a partir de 1º de janeiro do ano seguinte e recolhimento sobre o excesso no
//   DAS de janeiro; acima de 20% → efeitos desde 1º de janeiro do ano do excesso (ou desde o início de atividade).
//   Comunicação até o último dia útil do mês seguinte ao do excesso (art. 18-A, §7º, III e IV, e §10).

export const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100

export const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']
export const MESES_LONGOS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

/** Tipo da nota: mercadoria (NF-e/NFC-e), serviço (NFS-e) ou devolução (abate a receita). */
export type TipoNota = 'NF-e' | 'NFC-e' | 'NFS-e' | 'DEV'

export interface NotaMei {
  /** Número da nota. */
  n: string
  /** Data (emissão ou competência da NFS-e), AAAA-MM-DD. */
  d: string
  /** Valor que entra na receita (ou que abate, se DEV). */
  v: number
  t: TipoNota
  /** Destinatário / tomador (nome), para o relatório. */
  c?: string
  /** CFOPs da nota (NF-e). */
  cfop?: string
}

export interface DadosMei {
  /** Notas importadas, pela chave de acesso (devoluções de compra recebem o sufixo "-D"). */
  notas: Record<string, NotaMei>
  /** Receita sem nota informada à mão, por competência 'AAAA-MM'. */
  semNota: Record<string, number>
  /** Observação livre por ano. */
  obs?: Record<string, string>
}

export const dadosVazios = (): DadosMei => ({ notas: {}, semNota: {} })

export function normalizarDados(d: Partial<DadosMei> | null | undefined): DadosMei {
  return { notas: { ...(d?.notas ?? {}) }, semNota: { ...(d?.semNota ?? {}) }, obs: { ...(d?.obs ?? {}) } }
}

/** Limite anual previsto em lei para o ano. */
export function limitePadrao(ano: number) {
  return ano <= 2026 ? 81000 : ano === 2027 ? 110000 : 140000
}
export function fonteLimite(ano: number) {
  return ano <= 2026 ? 'LC 123/2006, art. 18-A, §1º (redação da LC 155/2016)' : 'LC 123/2006, art. 18-A, §1º (redação da LC 238/2026)'
}
export function limiteAnual(ano: number, limites: Record<string, number> = {}) {
  const v = Number(limites[String(ano)])
  return v > 0 ? v : limitePadrao(ano)
}

/** Mês (1 a 12) em que a empresa começa a contar no ano; 13 = ainda não tinha aberto. */
export function mesInicio(inicio: string | null | undefined, ano: number) {
  const a = Number((inicio ?? '').slice(0, 4))
  const m = Number((inicio ?? '').slice(5, 7))
  if (!a || a < ano) return 1
  if (a > ano) return 13
  return m || 1
}

export interface LinhaMesMei {
  mes: number
  competencia: string
  ativo: boolean
  mercadorias: number
  servicos: number
  devolucoes: number
  semNota: number
  qtd: number
  total: number
  acumulado: number
  saldo: number
}

export interface Status {
  k: 0 | 1 | 2 | 3 | 4
  t: string
}

export interface ResultadoMei {
  ano: number
  inicioMes: number
  mesesAtivos: number
  proporcional: boolean
  anual: number
  mensal: number
  limite: number
  meses: LinhaMesMei[]
  total: number
  saldo: number
  /** Percentual usado (0 a 1+). */
  p: number
  status: Status
  /** Projeção do ano (só no ano em curso). */
  projecao: number | null
  /** Quanto pode faturar por mês até dezembro sem passar. */
  porMes: number | null
  /** Mês em que passou do limite e de 120% do limite (0 = não passou). */
  mesExcesso: number
  mesExcesso20: number
  excesso: number
}

/** A nota foi cancelada (chave própria ou, para devoluções "-D", a chave da nota original). */
export const cancelada = (chave: string, canceladas: Record<string, unknown>) => !!canceladas[chave] || !!canceladas[chave.replace(/-D$/, '')]

export function status(p: number, limite: number): Status {
  if (!limite) return { k: 0, t: 'Sem atividade no ano' }
  if (p > 1.2) return { k: 4, t: 'Excesso acima de 20%' }
  if (p > 1) return { k: 3, t: 'Excesso de até 20%' }
  if (p >= 0.9) return { k: 2, t: 'Perto do limite' }
  if (p >= 0.7) return { k: 1, t: 'Atenção' }
  return { k: 0, t: 'Dentro do limite' }
}

export interface OpcoesCalculo {
  limites?: Record<string, number>
  canceladas?: Record<string, unknown>
  /** Data de referência (hoje), AAAA-MM-DD — para a projeção. */
  hoje?: string
}

export function calcular(dados: DadosMei, inicio: string | null | undefined, ano: number, op: OpcoesCalculo = {}): ResultadoMei {
  const canceladas = op.canceladas ?? {}
  const hoje = op.hoje ?? new Date().toISOString().slice(0, 10)
  const anoHoje = Number(hoje.slice(0, 4))
  const mesHoje = Number(hoje.slice(5, 7))
  const inicioMes = mesInicio(inicio, ano)
  const mesesAtivos = Math.max(0, 13 - inicioMes)
  const anual = limiteAnual(ano, op.limites)
  const mensal = r2(anual / 12)
  const limite = mesesAtivos === 12 ? anual : r2(mensal * mesesAtivos)
  const meses: LinhaMesMei[] = MESES.map((_, i) => ({
    mes: i + 1,
    competencia: `${ano}-${String(i + 1).padStart(2, '0')}`,
    ativo: i + 1 >= inicioMes,
    mercadorias: 0,
    servicos: 0,
    devolucoes: 0,
    semNota: 0,
    qtd: 0,
    total: 0,
    acumulado: 0,
    saldo: 0,
  }))
  for (const [chave, n] of Object.entries(dados.notas)) {
    if (Number(n.d.slice(0, 4)) !== ano || cancelada(chave, canceladas)) continue
    const l = meses[Number(n.d.slice(5, 7)) - 1]
    if (!l) continue
    l.qtd++
    if (n.t === 'NFS-e') l.servicos += n.v
    else if (n.t === 'DEV') l.devolucoes += n.v
    else l.mercadorias += n.v
  }
  let acumulado = 0
  let mesExcesso = 0
  let mesExcesso20 = 0
  for (const l of meses) {
    l.mercadorias = r2(l.mercadorias)
    l.servicos = r2(l.servicos)
    l.devolucoes = r2(l.devolucoes)
    l.semNota = r2(Number(dados.semNota[l.competencia]) || 0)
    l.total = r2(l.mercadorias + l.servicos + l.semNota - l.devolucoes)
    acumulado = r2(acumulado + l.total)
    l.acumulado = acumulado
    l.saldo = r2(limite - acumulado)
    if (!mesExcesso && limite && acumulado > limite) mesExcesso = l.mes
    if (!mesExcesso20 && limite && acumulado > r2(limite * 1.2)) mesExcesso20 = l.mes
  }
  const total = acumulado
  const saldo = r2(limite - total)
  const p = limite ? total / limite : 0
  let projecao: number | null = null
  let porMes: number | null = null
  if (ano === anoHoje && mesesAtivos > 0 && mesHoje >= inicioMes) {
    const decorridos = mesHoje - inicioMes + 1
    const restantes = 12 - mesHoje
    const ateAgora = meses.filter((l) => l.mes <= mesHoje).reduce((t, l) => t + l.total, 0)
    projecao = r2(total + (ateAgora / decorridos) * restantes)
    porMes = r2(Math.max(0, saldo) / (restantes + 1))
  } else if ((ano > anoHoje || (ano === anoHoje && mesHoje < inicioMes)) && mesesAtivos > 0) {
    porMes = r2(Math.max(0, saldo) / mesesAtivos)
  }
  return {
    ano,
    inicioMes,
    mesesAtivos,
    proporcional: mesesAtivos > 0 && mesesAtivos < 12,
    anual,
    mensal,
    limite,
    meses,
    total,
    saldo,
    p,
    status: status(p, limite),
    projecao,
    porMes,
    mesExcesso,
    mesExcesso20,
    excesso: r2(Math.max(0, total - limite)),
  }
}

const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const pct = (v: number) => `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`

/** Prazo da comunicação de desenquadramento: último dia útil do mês seguinte ao do excesso. */
export function prazoComunicacao(mes: number, ano: number) {
  return mes >= 12 ? `janeiro de ${ano + 1}` : `${MESES_LONGOS[mes]} de ${ano}`
}

/** Orientação em texto simples para a situação (vazio quando está tudo tranquilo). */
export function orientacao(c: ResultadoMei, inicioNoAno: boolean): { titulo: string; texto: string; base: string } | null {
  const prop = inicioNoAno ? ' proporcional' : ''
  if (c.status.k === 4)
    return {
      titulo: `Excedeu o limite${prop} em mais de 20% (excesso de ${moeda(c.excesso)})`,
      texto: `Passou de 120% do limite em ${MESES_LONGOS[c.mesExcesso20 - 1]}. O desenquadramento do SIMEI é obrigatório e produz efeitos ${inicioNoAno ? 'retroativamente ao início da atividade' : `a partir de 1º de janeiro de ${c.ano}`}: a empresa passa a recolher como ME no Simples Nacional sobre todo o período, com acréscimos legais. Comunicar o desenquadramento até o último dia útil de ${prazoComunicacao(c.mesExcesso20, c.ano)}.`,
      base: `LC 123/2006, art. 18-A, §7º, III, "a"${inicioNoAno ? ' e IV, "a"' : ''}`,
    }
  if (c.status.k === 3)
    return {
      titulo: `Excedeu o limite${prop} em até 20% (excesso de ${moeda(c.excesso)})`,
      texto: `O MEI continua no SIMEI em ${c.ano} e fica desenquadrado a partir de 1º de janeiro de ${c.ano + 1}. Junto com o DAS de janeiro, recolhe os tributos sobre o excesso pelas alíquotas do Simples Nacional. Comunicar o desenquadramento até o último dia útil de ${prazoComunicacao(c.mesExcesso, c.ano)}.`,
      base: `LC 123/2006, art. 18-A, §7º, III, "b"${inicioNoAno ? ' e IV, "b"' : ''}, e §10`,
    }
  if (c.status.k === 2)
    return {
      titulo: `Faltam ${moeda(c.saldo)} para o limite`,
      texto: `Já usou ${pct(c.p)} do limite${prop}. Com esse ritmo, vale avaliar desde já a migração para ME no Simples Nacional.${c.porMes !== null ? ` Para não passar, a média até dezembro deve ficar em até ${moeda(c.porMes)} por mês.` : ''}`,
      base: 'LC 123/2006, art. 18-A, §§1º e 7º',
    }
  if (c.status.k === 1)
    return {
      titulo: `Já usou ${pct(c.p)} do limite${prop}`,
      texto: c.porMes !== null ? `Para não passar, a média até dezembro deve ficar em até ${moeda(c.porMes)} por mês.` : 'Acompanhe o faturamento dos próximos meses.',
      base: 'LC 123/2006, art. 18-A, §1º',
    }
  if (c.projecao !== null && c.limite && c.projecao > c.limite)
    return {
      titulo: 'A projeção passa do limite',
      texto: `Mantida a média atual, o ano fecha em ${moeda(c.projecao)}, acima do limite${prop} de ${moeda(c.limite)}.`,
      base: 'LC 123/2006, art. 18-A, §1º',
    }
  return null
}

const planalto = (p: string) => `https://www.planalto.gov.br/ccivil_03/${p}`

export const BASE_LEGAL = [
  {
    sigla: 'LC 123/2006, art. 18-A, §1º',
    texto: 'Limite de receita bruta anual do MEI optante pelo SIMEI.',
    url: planalto('leis/lcp/lcp123.htm'),
  },
  {
    sigla: 'LC 123/2006, art. 18-A, §2º',
    texto: 'No início de atividade, o limite é de 1/12 do limite anual por mês entre o início e o fim do ano, contando a fração de mês como mês inteiro.',
    url: planalto('leis/lcp/lcp123.htm'),
  },
  {
    sigla: 'LC 123/2006, art. 18-A, §7º, III e IV, e §10',
    texto: 'Desenquadramento por excesso de receita: até 20% (efeitos em 1º de janeiro do ano seguinte, com recolhimento sobre o excesso no DAS de janeiro) e acima de 20% (efeitos retroativos a 1º de janeiro ou ao início da atividade).',
    url: planalto('leis/lcp/lcp123.htm'),
  },
  {
    sigla: 'LC 123/2006, art. 3º, §1º',
    texto: 'Receita bruta: produto da venda de bens e serviços, excluídas as vendas canceladas e os descontos incondicionais concedidos.',
    url: planalto('leis/lcp/lcp123.htm'),
  },
  {
    sigla: 'LC 155/2016',
    texto: 'Fixou o limite do MEI em R$ 81.000,00 (vigente até 2026).',
    url: planalto('leis/lcp/lcp155.htm'),
  },
  {
    sigla: 'LC 238/2026',
    texto: 'Limite do MEI de R$ 110.000,00 em 2027 e R$ 140.000,00 a partir de 2028.',
    url: planalto('leis/lcp/lcp238.htm'),
  },
  {
    sigla: 'Resolução CGSN 140/2018, arts. 100 e seguintes',
    texto: 'Regulamenta o SIMEI: opção, limites, desenquadramento e comunicação.',
    url: 'http://normas.receita.fazenda.gov.br/sijut2consulta/link.action?idAto=92278',
  },
]

export const METODO = [
  'Receita bruta: venda de bens e serviços, sem as vendas canceladas e os descontos incondicionais (LC 123/2006, art. 3º, §1º).',
  'Entram os itens de NF-e/NFC-e de saída com CFOP de venda e o valor do serviço das NFS-e (pela competência). Remessas, transferências, bonificações, retornos, compras e notas canceladas não entram. Devoluções são abatidas.',
  'Valor de cada item: produto + frete + seguro + outras despesas − desconto. "Receita sem nota" é informada à mão (vendas a pessoa física sem emissão de nota).',
  'Início de atividade: limite = limite anual ÷ 12 × meses entre o início e 31/12, contando a fração de mês como mês inteiro (LC 123/2006, art. 18-A, §2º).',
  'Excesso de até 20%: desenquadramento a partir de 1º de janeiro do ano seguinte e recolhimento sobre o excesso no DAS de janeiro. Acima de 20%: efeitos desde 1º de janeiro do ano do excesso (ou do início da atividade). Comunicação até o último dia útil do mês seguinte ao do excesso (LC 123/2006, art. 18-A, §7º, III e IV, e §10).',
  'Projeção: média mensal do faturamento até o mês corrente repetida até dezembro (só no ano em curso).',
]
