// Motor do Relatório Gerencial: a partir dos balancetes, DREs e razões importados, monta para qualquer período
// (mês, bimestre, trimestre, semestre, ano ou datas livres) a DRE gerencial, o balanço resumido, indicadores com leitura
// em linguagem simples, fluxo de caixa simplificado, prazos, ponto de equilíbrio, comparativos e alertas.
import { diasEntre, mesesEntre, periodo, type Periodo } from '../fornecedores/conciliacao'
import type { ContaBal, ContaRazao, LinhaDreLida, TipoBase } from './leitura'
import { GRUPOS, GRUPOS_BALANCO, ehResultado, montarPlano, type ContaPlano, type Grupo } from './plano'

export interface Base {
  id: string
  tipo: TipoBase
  nome: string
  ini: string
  fim: string
  importado: string
  balancete?: ContaBal[]
  dre?: LinhaDreLida[]
  razao?: ContaRazao[]
  avisos?: string[]
}

export interface DadosGer {
  bases: Base[]
  /** Grupo escolhido pelo usuário para cada conta (classificação). */
  mapa: Record<string, Grupo>
  /** Observações do contador por período (chave do período). */
  obs: Record<string, string>
}

export const dadosGerVazios = (): DadosGer => ({ bases: [], mapa: {}, obs: {} })
export const normalizarDadosGer = (d: Partial<DadosGer> | null | undefined): DadosGer => ({ bases: d?.bases ?? [], mapa: d?.mapa ?? {}, obs: d?.obs ?? {} })

const r2 = (v: number) => Math.round(v * 100) / 100
const zero = (v: number) => Math.abs(v) < 0.005
const somaDias = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/^[\d.\s\-–]+/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

export function planoDe(dados: DadosGer): ContaPlano[] {
  const bals = dados.bases.filter((b) => b.tipo === 'balancete' && b.balancete).map((b) => b.balancete!)
  // contas que só aparecem no razão (com código): entram no plano e são classificadas pela conta mãe do balancete
  const conhecidas = new Set(bals.flatMap((b) => b.map((k) => k.cls)))
  const extras = new Map<string, ContaBal>()
  for (const b of dados.bases)
    if (b.tipo === 'razao')
      for (const k of b.razao ?? []) {
        if (!k.cls || conhecidas.has(k.cls)) continue
        const mov = Object.values(k.meses).reduce((t, m) => t + m.d - m.c, 0)
        const e = extras.get(k.cls) ?? { cls: k.cls, cod: '', nome: `Conta ${k.cls} (só no razão)`, ant: 0, d: 0, c: 0, atual: 0, sint: false }
        e.atual = r2(e.atual + mov)
        extras.set(k.cls, e)
      }
  return montarPlano(extras.size ? [...bals, [...extras.values()]] : bals, dados.mapa)
}

/** Contas analíticas (as sintéticas somam as filhas e ficariam em dobro). */
const folhas = (plano: ContaPlano[]) => plano.filter((c) => !c.sintetica)

// ---------------------------------------------------------------- movimento do período (resultado)

export interface Movimento {
  porConta: Map<string, number>
  fonte: string
  partes: string[]
  avisos: string[]
}

/**
 * Movimento das contas de resultado no período (devedor positivo). Usa, nesta ordem: um balancete com exatamente o
 * período; uma sequência de balancetes que cubra o período; meses do razão para completar o que faltar.
 */
export function movimentoDoPeriodo(dados: DadosGer, plano: ContaPlano[], ini: string, fim: string): Movimento | null {
  const fol = folhas(plano)
  const doResultado = new Set(fol.filter((c) => ehResultado(c.grupo)).map((c) => c.cls))
  const bals = dados.bases.filter((b) => b.tipo === 'balancete' && b.balancete && b.ini && b.fim)
  const razoes = dados.bases.filter((b) => b.tipo === 'razao' && b.razao && b.ini && b.fim)
  // nome da conta do razão → classificação (pelo nome igual ao do balancete)
  const porNome = new Map<string, string | null>()
  for (const c of fol) {
    const k = norm(c.nome)
    porNome.set(k, porNome.has(k) ? null : c.cls)
  }
  const porConta = new Map<string, number>()
  const add = (cls: string, v: number) => porConta.set(cls, r2((porConta.get(cls) ?? 0) + v))
  const partes: string[] = []
  const avisos: string[] = []
  let cursor = ini
  let guard = 0
  while (cursor <= fim && guard++ < 400) {
    const b = bals.filter((x) => x.ini === cursor && x.fim <= fim).sort((x, y) => y.fim.localeCompare(x.fim))[0]
    if (b) {
      for (const k of b.balancete!) if (doResultado.has(k.cls)) add(k.cls, k.d - k.c)
      partes.push(`balancete ${br(b.ini)} a ${br(b.fim)}`)
      cursor = somaDias(b.fim, 1)
      continue
    }
    // um mês do razão
    if (cursor.slice(8) !== '01') return null
    const ym = cursor.slice(0, 7)
    const fimMes = periodo('mes', Number(ym.slice(0, 4)), Number(ym.slice(5))).fim
    if (fimMes > fim) return null
    const z = razoes.find((x) => x.ini <= cursor && x.fim >= fimMes)
    if (!z) return null
    let semConta = 0
    for (const k of z.razao!) {
      const m = k.meses[ym]
      if (!m) continue
      // pelo código da conta (razão com uma conta por aba) ou, sem código, pelo nome igual ao do balancete
      const cls = k.cls && fol.some((c) => c.cls === k.cls) ? k.cls : porNome.get(norm(k.conta))
      if (!cls) {
        semConta++
        continue
      }
      if (doResultado.has(cls)) add(cls, m.d - m.c)
    }
    if (semConta) avisos.push(`${semConta} conta(s) do razão de ${ym.slice(5)}/${ym.slice(0, 4)} sem conta igual no balancete (não entraram).`)
    partes.push(`razão ${ym.slice(5)}/${ym.slice(0, 4)}`)
    cursor = somaDias(fimMes, 1)
  }
  if (!partes.length) return null
  return { porConta, fonte: partes.length === 1 ? partes[0] : `${partes.length} bases (${partes.join(', ')})`, partes, avisos }
}

/** Saldos das contas em uma data: balancete que termina nela (saldo atual) ou que começa no dia seguinte (saldo anterior). */
export function saldosEm(dados: DadosGer, data: string): { saldos: Map<string, number>; fonte: string } | null {
  const bals = dados.bases.filter((b) => b.tipo === 'balancete' && b.balancete)
  const f = bals.find((b) => b.fim === data)
  if (f) return { saldos: new Map(f.balancete!.map((k) => [k.cls, k.atual])), fonte: `balancete até ${br(f.fim)}` }
  const i = bals.find((b) => b.ini === somaDias(data, 1))
  if (i) return { saldos: new Map(i.balancete!.map((k) => [k.cls, k.ant])), fonte: `saldo anterior do balancete de ${br(i.ini)}` }
  return null
}

// ---------------------------------------------------------------- DRE gerencial

export interface ContaValor {
  cls: string
  nome: string
  grupo: Grupo
  valor: number
}

export interface Dre {
  receitaBruta: number
  deducoes: number
  receitaLiquida: number
  custos: number
  lucroBruto: number
  pessoal: number
  administrativas: number
  vendas: number
  tributos: number
  depreciacao: number
  despesasOperacionais: number
  outrasReceitas: number
  outrasDespesas: number
  resultadoOperacional: number
  recFinanceiras: number
  despFinanceiras: number
  resultadoFinanceiro: number
  lair: number
  irCsll: number
  lucroLiquido: number
  ebitda: number
  contas: ContaValor[]
  fonte: string
  detalhada: boolean
}

function montarDre(v: (g: Grupo) => number, contas: ContaValor[], fonte: string, detalhada: boolean): Dre {
  const receitaBruta = v('receita')
  const deducoes = v('deducoes')
  const receitaLiquida = r2(receitaBruta - deducoes)
  const custos = v('custos')
  const lucroBruto = r2(receitaLiquida - custos)
  const pessoal = v('pessoal')
  const administrativas = v('administrativas')
  const vendas = v('vendas')
  const tributos = v('tributos')
  const depreciacao = v('depreciacao')
  const despesasOperacionais = r2(pessoal + administrativas + vendas + tributos + depreciacao)
  const outrasReceitas = v('outras_receitas')
  const outrasDespesas = v('outras_despesas')
  const resultadoOperacional = r2(lucroBruto - despesasOperacionais + outrasReceitas - outrasDespesas)
  const recFinanceiras = v('rec_financeiras')
  const despFinanceiras = v('desp_financeiras')
  const resultadoFinanceiro = r2(recFinanceiras - despFinanceiras)
  const lair = r2(resultadoOperacional + resultadoFinanceiro)
  const irCsll = v('ir_csll')
  const lucroLiquido = r2(lair - irCsll)
  return {
    receitaBruta,
    deducoes,
    receitaLiquida,
    custos,
    lucroBruto,
    pessoal,
    administrativas,
    vendas,
    tributos,
    depreciacao,
    despesasOperacionais,
    outrasReceitas,
    outrasDespesas,
    resultadoOperacional,
    recFinanceiras,
    despFinanceiras,
    resultadoFinanceiro,
    lair,
    irCsll,
    lucroLiquido,
    ebitda: r2(resultadoOperacional + depreciacao),
    contas,
    fonte,
    detalhada,
  }
}

/** DRE a partir do movimento das contas (receitas viram positivas; custos e despesas também). */
export function dreDoMovimento(mov: Movimento, plano: ContaPlano[]): Dre {
  const porCls = new Map(plano.map((c) => [c.cls, c]))
  const contas: ContaValor[] = []
  const tot = new Map<Grupo, number>()
  for (const [cls, m] of mov.porConta) {
    const c = porCls.get(cls)
    if (!c || !ehResultado(c.grupo)) continue
    const valor = r2(GRUPOS[c.grupo].natureza === 'receita' ? -m : m)
    if (zero(valor)) continue
    contas.push({ cls, nome: c.nome, grupo: c.grupo, valor })
    tot.set(c.grupo, r2((tot.get(c.grupo) ?? 0) + valor))
  }
  contas.sort((a, b) => b.valor - a.valor)
  return montarDre((g) => tot.get(g) ?? 0, contas, mov.fonte, true)
}

/** DRE a partir do arquivo de DRE (linhas principais e, quando houver, os grupos de despesa). */
export function dreDoArquivo(linhas: LinhaDreLida[], fonte: string): Dre {
  // compara sem espaços: os relatórios trazem "R E S U L T A D O" e "RESULT ADO"
  const t = (s: string) => norm(s).replace(/ /g, '')
  const achar = (re: RegExp, excluir?: RegExp) => linhas.find((l) => re.test(t(l.desc)) && !(excluir && excluir.test(t(l.desc))))
  const val = (re: RegExp, excluir?: RegExp) => {
    const l = achar(re, excluir)
    return l ? Math.abs(l.valor) : null
  }
  const rbArq = val(/^(receita(operacional)?bruta|faturamentobruto|receitabrutadevendas)/)
  const ded = val(/^deduc/) ?? 0
  const rlArq = val(/^receita(operacional)?liquida/)
  // a receita bruta do relatório às vezes inclui receitas financeiras; receita líquida + deduções é mais segura
  const rb = rlArq !== null ? r2(rlArq + ded) : (rbArq ?? 0)
  const custos = val(/^(custos?$|custos?d[aeo]s?(mercadorias|produtos|servicos)|custodasvendas|cmv|cpv|csp)/) ?? 0
  const despOp = val(/^(despesas$|despesasoperacionais)/) ?? 0
  const sub = {
    vendas: val(/^despesas(comerciais|comvendas|devendas)/),
    tributos: val(/^despesastributarias/),
    administrativas: val(/^despesasadministrativas/),
    pessoal: val(/^despesas(compessoal|depessoal)/),
    depreciacao: val(/^(depreciacao|despesasdedepreciacao)/),
  }
  const recFin = val(/^receitasfinanceiras/) ?? 0
  const despFin = val(/^despesasfinanceiras/) ?? 0
  const ir = val(/^(provis[aã]o(para|p)?(o)?(ir|imposto)|irpj|csll|impostoderenda|contribuicaosocial)/, /antes/) ?? 0
  const outrasRec = val(/^outrasreceitas/) ?? 0
  const outrasDesp = val(/^outrasdespesas/) ?? 0
  // despesas operacionais por grupo quando o relatório traz os subtotais; o que sobrar fica em administrativas
  const somaSub = Object.values(sub).reduce<number>((acc, x) => acc + (x ?? 0), 0)
  const usaSub = somaSub > 0 && (despOp === 0 || somaSub <= despOp + 0.05)
  const v: Partial<Record<Grupo, number>> = {
    receita: rb,
    deducoes: ded,
    custos,
    rec_financeiras: recFin,
    desp_financeiras: despFin,
    ir_csll: ir,
    outras_receitas: outrasRec,
    outras_despesas: outrasDesp,
    ...(usaSub
      ? {
          vendas: sub.vendas ?? 0,
          tributos: sub.tributos ?? 0,
          pessoal: sub.pessoal ?? 0,
          depreciacao: sub.depreciacao ?? 0,
          administrativas: r2((sub.administrativas ?? 0) + Math.max(0, despOp - somaSub)),
        }
      : { administrativas: despOp }),
  }
  const d = montarDre((g) => v[g] ?? 0, [], fonte, false)
  // lucro final: a última linha de resultado do relatório
  const llLinha = [...linhas].reverse().find((l) => /(lucro|resultado|prejuizo)liquidodoexercicio|resultadodoexercicio|lucrodoexercicio|prejuizodoexercicio|lucrooprejuizo|lucroliquido|resultadoliquido/.test(t(l.desc)))
  if (llLinha) {
    let ll = llLinha.valor
    if (/prejuizo/.test(t(llLinha.desc)) && !/lucro/.test(t(llLinha.desc)) && ll > 0) ll = -ll
    // diferença não explicada pelas linhas lidas fica em "outras", para a DRE fechar com o lucro do relatório
    const dif = r2(ll - d.lucroLiquido)
    if (!zero(dif)) return montarDre((g) => (g === 'outras_receitas' ? (v[g] ?? 0) + Math.max(0, dif) : g === 'outras_despesas' ? (v[g] ?? 0) + Math.max(0, -dif) : (v[g] ?? 0)), [], fonte, false)
  }
  return d
}

// ---------------------------------------------------------------- balanço

export interface Balanco {
  data: string
  grupos: Record<Grupo, number>
  contas: ContaValor[]
  ativoCirculante: number
  ativoNaoCirculante: number
  ativoTotal: number
  passivoCirculante: number
  passivoNaoCirculante: number
  plContas: number
  /** Resultado do exercício ainda não encerrado (contas de resultado com saldo). */
  resultadoAberto: number
  patrimonioLiquido: number
  passivoTotal: number
  diferenca: number
  fonte: string
}

export function balancoEm(dados: DadosGer, plano: ContaPlano[], data: string): Balanco | null {
  const s = saldosEm(dados, data)
  if (!s) return null
  const grupos = Object.fromEntries(Object.keys(GRUPOS).map((g) => [g, 0])) as Record<Grupo, number>
  const contas: ContaValor[] = []
  let resultadoAberto = 0
  for (const c of folhas(plano)) {
    const v = s.saldos.get(c.cls)
    if (v === undefined || zero(v)) continue
    if (ehResultado(c.grupo)) {
      resultadoAberto -= v
      continue
    }
    if (!GRUPOS_BALANCO.includes(c.grupo)) continue
    const nat = GRUPOS[c.grupo].natureza
    const valor = r2(nat === 'ativo' ? v : -v)
    grupos[c.grupo] = r2(grupos[c.grupo] + valor)
    contas.push({ cls: c.cls, nome: c.nome, grupo: c.grupo, valor })
  }
  const g = grupos
  const ativoCirculante = r2(g.disponivel + g.clientes + g.estoques + g.tributos_recuperar + g.outros_ac)
  const ativoNaoCirculante = r2(g.rlp + g.investimentos + g.imobilizado + g.intangivel)
  const passivoCirculante = r2(g.fornecedores + g.emprestimos_cp + g.trabalhistas + g.tributarias + g.outros_pc)
  const passivoNaoCirculante = r2(g.emprestimos_lp + g.outros_pnc)
  resultadoAberto = r2(resultadoAberto)
  const patrimonioLiquido = r2(g.pl + resultadoAberto)
  const ativoTotal = r2(ativoCirculante + ativoNaoCirculante)
  const passivoTotal = r2(passivoCirculante + passivoNaoCirculante + patrimonioLiquido)
  return {
    data,
    grupos,
    contas: contas.sort((a, b) => b.valor - a.valor),
    ativoCirculante,
    ativoNaoCirculante,
    ativoTotal,
    passivoCirculante,
    passivoNaoCirculante,
    plContas: g.pl,
    resultadoAberto,
    patrimonioLiquido,
    passivoTotal,
    diferenca: r2(ativoTotal - passivoTotal),
    fonte: s.fonte,
  }
}

// ---------------------------------------------------------------- indicadores

export type Situacao = 'bom' | 'atencao' | 'ruim' | 'neutro'
export type Formato = 'x' | '%' | 'R$' | 'dias'

export interface Indicador {
  id: string
  grupo: 'Liquidez' | 'Endividamento' | 'Rentabilidade' | 'Prazos' | 'Estrutura de custos'
  nome: string
  valor: number | null
  formato: Formato
  situacao: Situacao
  formula: string
  oQueE: string
  leitura: string
}

export const fmtR = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
export const fmtP = (v: number, casas = 1) => `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`
export const fmtX = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const fmtValor = (v: number | null, f: Formato) => (v === null ? '—' : f === '%' ? fmtP(v) : f === 'R$' ? fmtR(v) : f === 'dias' ? `${Math.round(v)} dias` : fmtX(v))
const div = (a: number, b: number) => (Math.abs(b) < 0.005 ? null : a / b)

export function indicadores(dre: Dre | null, bal: Balanco | null, balIni: Balanco | null, dias: number): Indicador[] {
  const r: Indicador[] = []
  const ind = (i: Omit<Indicador, 'situacao'> & { situacao?: Situacao }) => r.push({ situacao: 'neutro', ...i })
  const faixa = (v: number | null, bom: (x: number) => boolean, atencao: (x: number) => boolean): Situacao => (v === null ? 'neutro' : bom(v) ? 'bom' : atencao(v) ? 'atencao' : 'ruim')

  if (bal) {
    const lc = div(bal.ativoCirculante, bal.passivoCirculante)
    ind({
      id: 'lc',
      grupo: 'Liquidez',
      nome: 'Liquidez corrente',
      valor: lc,
      formato: 'x',
      situacao: faixa(lc, (x) => x >= 1.2, (x) => x >= 1),
      formula: 'Ativo circulante ÷ Passivo circulante',
      oQueE: 'Mostra se o que a empresa tem para receber e o dinheiro disponível no curto prazo cobrem as contas a pagar nos próximos 12 meses.',
      leitura:
        lc === null
          ? 'Sem contas a pagar de curto prazo no balancete.'
          : `Para cada R$ 1,00 que a empresa deve pagar em até 12 meses, ela tem R$ ${fmtX(lc)} em dinheiro, valores a receber e estoques. ${lc >= 1.2 ? 'Situação confortável.' : lc >= 1 ? 'Cobre as contas, mas com pouca folga.' : 'Não cobre todas as contas: atenção ao caixa.'}`,
    })
    const ls = div(bal.ativoCirculante - bal.grupos.estoques, bal.passivoCirculante)
    ind({
      id: 'ls',
      grupo: 'Liquidez',
      nome: 'Liquidez seca',
      valor: ls,
      formato: 'x',
      situacao: faixa(ls, (x) => x >= 1, (x) => x >= 0.7),
      formula: '(Ativo circulante − Estoques) ÷ Passivo circulante',
      oQueE: 'Igual à liquidez corrente, mas sem contar o estoque (que ainda precisa ser vendido para virar dinheiro).',
      leitura: ls === null ? '—' : `Sem vender o estoque, a empresa tem R$ ${fmtX(ls)} para cada R$ 1,00 de contas de curto prazo.`,
    })
    const li = div(bal.grupos.disponivel, bal.passivoCirculante)
    ind({
      id: 'li',
      grupo: 'Liquidez',
      nome: 'Liquidez imediata',
      valor: li,
      formato: 'x',
      situacao: faixa(li, (x) => x >= 0.3, (x) => x >= 0.1),
      formula: 'Disponível ÷ Passivo circulante',
      oQueE: 'Quanto das contas de curto prazo poderia ser pago hoje, só com o dinheiro em caixa e no banco.',
      leitura: li === null ? '—' : `O dinheiro em caixa e bancos paga ${fmtP(Math.min(li, 99), 0)} das contas de curto prazo.`,
    })
    const lg = div(bal.ativoCirculante + bal.grupos.rlp, bal.passivoCirculante + bal.passivoNaoCirculante)
    ind({
      id: 'lg',
      grupo: 'Liquidez',
      nome: 'Liquidez geral',
      valor: lg,
      formato: 'x',
      situacao: faixa(lg, (x) => x >= 1, (x) => x >= 0.8),
      formula: '(Ativo circulante + Realizável a longo prazo) ÷ (Passivo circulante + Passivo não circulante)',
      oQueE: 'Compara tudo o que a empresa tem a receber (curto e longo prazo) com todas as dívidas.',
      leitura: lg === null ? '—' : `Para cada R$ 1,00 de dívidas (curto e longo prazo), a empresa tem R$ ${fmtX(lg)} a receber ou disponível.`,
    })
    const cgl = r2(bal.ativoCirculante - bal.passivoCirculante)
    ind({
      id: 'cgl',
      grupo: 'Liquidez',
      nome: 'Capital de giro líquido',
      valor: cgl,
      formato: 'R$',
      situacao: cgl >= 0 ? 'bom' : 'ruim',
      formula: 'Ativo circulante − Passivo circulante',
      oQueE: 'A “sobra” de recursos de curto prazo depois de pagar as contas de curto prazo. É o fôlego para tocar o dia a dia.',
      leitura: cgl >= 0 ? `Sobram ${fmtR(cgl)} de recursos de curto prazo depois de pagar as contas do mesmo prazo.` : `Faltam ${fmtR(-cgl)} para cobrir as contas de curto prazo com os recursos de curto prazo.`,
    })
    const dividas = r2(bal.passivoCirculante + bal.passivoNaoCirculante)
    const eg = div(dividas, bal.ativoTotal)
    ind({
      id: 'eg',
      grupo: 'Endividamento',
      nome: 'Endividamento geral',
      valor: eg,
      formato: '%',
      situacao: faixa(eg, (x) => x <= 0.5, (x) => x <= 0.7),
      formula: '(Passivo circulante + Passivo não circulante) ÷ Ativo total',
      oQueE: 'Quanto de tudo o que a empresa tem foi financiado com dinheiro de terceiros (bancos, fornecedores, governo).',
      leitura: eg === null ? '—' : `${fmtP(eg, 0)} dos bens e direitos da empresa estão comprometidos com dívidas; o restante pertence aos sócios.`,
    })
    const ce = div(bal.passivoCirculante, dividas)
    ind({
      id: 'ce',
      grupo: 'Endividamento',
      nome: 'Dívidas de curto prazo',
      valor: ce,
      formato: '%',
      // ter só dívidas de curto prazo é comum em pequenas empresas; só preocupa se o circulante não cobre
      situacao: ce === null ? 'neutro' : lc !== null && lc < 1 && ce > 0.8 ? 'ruim' : lc !== null && lc < 1.2 && ce > 0.8 ? 'atencao' : 'neutro',
      formula: 'Passivo circulante ÷ (Passivo circulante + Passivo não circulante)',
      oQueE: 'Quanto das dívidas vence nos próximos 12 meses. Quanto maior, mais pressão sobre o caixa.',
      leitura: ce === null ? '—' : `${fmtP(ce, 0)} das dívidas vencem em até 12 meses.`,
    })
    const ft = div(bal.grupos.emprestimos_cp + bal.grupos.emprestimos_lp, bal.patrimonioLiquido)
    if (bal.grupos.emprestimos_cp + bal.grupos.emprestimos_lp > 0)
      ind({
        id: 'emp',
        grupo: 'Endividamento',
        nome: 'Empréstimos sobre o patrimônio',
        valor: ft,
        formato: '%',
        situacao: bal.patrimonioLiquido <= 0 ? 'ruim' : faixa(ft, (x) => x <= 0.5, (x) => x <= 1),
        formula: 'Empréstimos e financiamentos ÷ Patrimônio líquido',
        oQueE: 'Compara o que a empresa deve a bancos com o patrimônio dos sócios.',
        leitura: ft === null || bal.patrimonioLiquido <= 0 ? 'O patrimônio dos sócios está negativo: os empréstimos superam o que a empresa tem de próprio.' : `As dívidas com bancos equivalem a ${fmtP(ft, 0)} do patrimônio dos sócios.`,
      })
  }

  if (dre) {
    const base = dre.receitaLiquida || dre.receitaBruta
    const mb = div(dre.lucroBruto, base)
    ind({
      id: 'mb',
      grupo: 'Rentabilidade',
      nome: 'Margem bruta',
      valor: mb,
      formato: '%',
      situacao: mb === null ? 'neutro' : mb > 0.25 ? 'bom' : mb > 0.1 ? 'atencao' : 'ruim',
      formula: 'Lucro bruto ÷ Receita líquida',
      oQueE: 'Quanto sobra das vendas depois de pagar o custo do que foi vendido (mercadorias, produção ou serviço), antes das despesas.',
      leitura: mb === null ? '—' : `De cada R$ 100 vendidos (já sem os impostos sobre vendas), R$ ${fmtX(mb * 100)} sobram depois do custo das mercadorias/serviços.`,
    })
    const mo = div(dre.resultadoOperacional, base)
    ind({
      id: 'mo',
      grupo: 'Rentabilidade',
      nome: 'Margem operacional',
      valor: mo,
      formato: '%',
      situacao: mo === null ? 'neutro' : mo > 0.1 ? 'bom' : mo > 0 ? 'atencao' : 'ruim',
      formula: 'Resultado operacional ÷ Receita líquida',
      oQueE: 'O lucro da atividade principal, depois de custos e despesas do dia a dia, sem juros nem imposto de renda.',
      leitura: mo === null ? '—' : mo >= 0 ? `A operação gera R$ ${fmtX(mo * 100)} de lucro a cada R$ 100 vendidos.` : `A operação perde R$ ${fmtX(-mo * 100)} a cada R$ 100 vendidos.`,
    })
    const ml = div(dre.lucroLiquido, base)
    ind({
      id: 'ml',
      grupo: 'Rentabilidade',
      nome: 'Margem líquida',
      valor: ml,
      formato: '%',
      situacao: ml === null ? 'neutro' : ml > 0.08 ? 'bom' : ml > 0 ? 'atencao' : 'ruim',
      formula: 'Lucro líquido ÷ Receita líquida',
      oQueE: 'O que realmente sobra de lucro no fim, depois de tudo: custos, despesas, juros e impostos.',
      leitura: ml === null ? '—' : ml >= 0 ? `No fim, sobram R$ ${fmtX(ml * 100)} de lucro a cada R$ 100 vendidos.` : `No fim, a empresa perde R$ ${fmtX(-ml * 100)} a cada R$ 100 vendidos.`,
    })
    const me = div(dre.ebitda, base)
    ind({
      id: 'ebitda',
      grupo: 'Rentabilidade',
      nome: 'EBITDA (geração de caixa operacional)',
      valor: dre.ebitda,
      formato: 'R$',
      situacao: dre.ebitda > 0 ? 'bom' : 'ruim',
      formula: 'Resultado operacional + Depreciação e amortização',
      oQueE: 'Uma aproximação de quanto a operação gera de dinheiro, sem considerar juros, impostos sobre o lucro e o desgaste dos bens.',
      leitura: `A operação gerou aproximadamente ${fmtR(dre.ebitda)} no período${me !== null ? ` (${fmtP(me)} das vendas)` : ''}.`,
    })
    if (bal) {
      const plMedio = balIni ? (bal.patrimonioLiquido + balIni.patrimonioLiquido) / 2 : bal.patrimonioLiquido
      const roe = plMedio > 0 ? dre.lucroLiquido / plMedio : null
      ind({
        id: 'roe',
        grupo: 'Rentabilidade',
        nome: 'Retorno sobre o patrimônio (ROE)',
        valor: roe,
        formato: '%',
        situacao: roe === null ? (plMedio <= 0 ? 'ruim' : 'neutro') : roe > 0.15 * (dias / 365) ? 'bom' : roe > 0 ? 'atencao' : 'ruim',
        formula: 'Lucro líquido ÷ Patrimônio líquido (médio)',
        oQueE: 'Quanto o dinheiro investido pelos sócios rendeu no período. Bom para comparar com outras aplicações.',
        leitura:
          roe === null
            ? 'Não calculado: patrimônio dos sócios negativo ou zerado.'
            : `O patrimônio dos sócios rendeu ${fmtP(roe)} no período${dias < 360 ? ` (cerca de ${fmtP(Math.pow(1 + roe, 365 / dias) - 1)} ao ano, se mantido o ritmo)` : ''}.`,
      })
      const roa = div(dre.lucroLiquido, bal.ativoTotal)
      ind({
        id: 'roa',
        grupo: 'Rentabilidade',
        nome: 'Retorno sobre os ativos (ROA)',
        valor: roa,
        formato: '%',
        situacao: roa === null ? 'neutro' : roa > 0.05 * (dias / 365) ? 'bom' : roa > 0 ? 'atencao' : 'ruim',
        formula: 'Lucro líquido ÷ Ativo total',
        oQueE: 'Quanto lucro a empresa gera com tudo o que possui (dinheiro, estoques, máquinas...).',
        leitura: roa === null ? '—' : `Cada R$ 100 em bens e direitos geraram R$ ${fmtX(roa * 100)} de lucro no período.`,
      })
      const giro = div(dre.receitaLiquida, bal.ativoTotal)
      ind({
        id: 'giro',
        grupo: 'Rentabilidade',
        nome: 'Giro do ativo',
        valor: giro,
        formato: 'x',
        formula: 'Receita líquida ÷ Ativo total',
        oQueE: 'Quantas vezes a empresa “vendeu” o valor de tudo o que possui no período. Mostra o quanto a estrutura é bem aproveitada.',
        leitura: giro === null ? '—' : `As vendas do período equivalem a ${fmtX(giro)} vezes o total de bens e direitos.`,
      })
      // prazos médios
      const pmr = dre.receitaBruta > 0 && bal.grupos.clientes > 0 ? (bal.grupos.clientes / dre.receitaBruta) * dias : null
      ind({
        id: 'pmr',
        grupo: 'Prazos',
        nome: 'Prazo médio de recebimento',
        valor: pmr,
        formato: 'dias',
        situacao: faixa(pmr, (x) => x <= 45, (x) => x <= 75),
        formula: '(Clientes a receber ÷ Receita bruta) × dias do período',
        oQueE: 'Em média, quantos dias a empresa leva para receber dos clientes depois da venda.',
        leitura: pmr === null ? 'Sem saldo de clientes a receber no balancete.' : `A empresa leva, em média, ${Math.round(pmr)} dias para receber as vendas.`,
      })
      const compras = balIni ? dre.custos + (bal.grupos.estoques - balIni.grupos.estoques) : dre.custos
      const pmp = compras > 0 && bal.grupos.fornecedores > 0 ? (bal.grupos.fornecedores / compras) * dias : null
      ind({
        id: 'pmp',
        grupo: 'Prazos',
        nome: 'Prazo médio de pagamento',
        valor: pmp,
        formato: 'dias',
        formula: '(Fornecedores a pagar ÷ Compras) × dias do período',
        oQueE: 'Em média, quantos dias a empresa leva para pagar os fornecedores. Prazo maior ajuda o caixa.',
        leitura: pmp === null ? 'Sem fornecedores a pagar ou sem compras no período.' : `A empresa paga os fornecedores, em média, em ${Math.round(pmp)} dias.`,
      })
      const pme = dre.custos > 0 && bal.grupos.estoques > 0 ? (bal.grupos.estoques / dre.custos) * dias : null
      ind({
        id: 'pme',
        grupo: 'Prazos',
        nome: 'Prazo médio de estoque',
        valor: pme,
        formato: 'dias',
        situacao: faixa(pme, (x) => x <= 60, (x) => x <= 120),
        formula: '(Estoques ÷ Custo das vendas) × dias do período',
        oQueE: 'Em média, quantos dias a mercadoria fica parada no estoque até ser vendida.',
        leitura: pme === null ? 'Sem estoque ou sem custo das vendas no período.' : `O estoque atual dura cerca de ${Math.round(pme)} dias de vendas.`,
      })
      if (pmr !== null || pme !== null) {
        const ciclo = (pmr ?? 0) + (pme ?? 0) - (pmp ?? 0)
        ind({
          id: 'ciclo',
          grupo: 'Prazos',
          nome: 'Ciclo financeiro',
          valor: ciclo,
          formato: 'dias',
          situacao: faixa(ciclo, (x) => x <= 30, (x) => x <= 60),
          formula: 'Prazo de estoque + Prazo de recebimento − Prazo de pagamento',
          oQueE: 'Quantos dias a empresa precisa “bancar” a operação com dinheiro próprio entre pagar o fornecedor e receber do cliente.',
          leitura: ciclo <= 0 ? 'A empresa recebe dos clientes antes de pagar os fornecedores: o ciclo ajuda o caixa.' : `A empresa financia a operação por cerca de ${Math.round(ciclo)} dias entre pagar fornecedores e receber dos clientes.`,
        })
      }
    }
    // estrutura de custos
    const folha = div(dre.pessoal, base)
    if (dre.pessoal > 0)
      ind({
        id: 'folha',
        grupo: 'Estrutura de custos',
        nome: 'Peso da folha de pagamento',
        valor: folha,
        formato: '%',
        situacao: faixa(folha, (x) => x <= 0.3, (x) => x <= 0.45),
        formula: 'Despesas com pessoal ÷ Receita líquida',
        oQueE: 'Quanto das vendas vai para salários, encargos e pró-labore.',
        leitura: folha === null ? '—' : `A cada R$ 100 vendidos, R$ ${fmtX(folha * 100)} vão para a folha de pagamento.`,
      })
    const impostos = dre.deducoes + dre.tributos + dre.irCsll
    const carga = div(impostos, dre.receitaBruta)
    ind({
      id: 'carga',
      grupo: 'Estrutura de custos',
      nome: 'Carga tributária sobre o faturamento',
      valor: carga,
      formato: '%',
      formula: '(Impostos sobre vendas + Impostos e taxas + IRPJ/CSLL) ÷ Receita bruta',
      oQueE: 'Quanto do faturamento vai para impostos (inclui devoluções lançadas nas deduções, quando houver).',
      leitura: carga === null ? '—' : `De cada R$ 100 faturados, cerca de R$ ${fmtX(carga * 100)} foram para impostos e deduções.`,
    })
    const fin = div(dre.despFinanceiras, base)
    if (dre.despFinanceiras > 0)
      ind({
        id: 'fin',
        grupo: 'Estrutura de custos',
        nome: 'Peso das despesas financeiras',
        valor: fin,
        formato: '%',
        situacao: faixa(fin, (x) => x <= 0.02, (x) => x <= 0.05),
        formula: 'Despesas financeiras ÷ Receita líquida',
        oQueE: 'Quanto das vendas vai para juros, tarifas bancárias e encargos.',
        leitura: fin === null ? '—' : `A cada R$ 100 vendidos, R$ ${fmtX(fin * 100)} vão para juros e tarifas.`,
      })
  }
  return r
}

// ---------------------------------------------------------------- ponto de equilíbrio e fluxo de caixa

export interface PontoEquilibrio {
  custosVariaveis: number
  margemContribuicao: number
  margemContribuicaoPct: number | null
  custosFixos: number
  pontoEquilibrio: number | null
  folga: number | null
}

/** Estimativa: custos variáveis = deduções + custo das vendas + despesas com vendas; fixos = demais despesas operacionais + financeiras. */
export function pontoEquilibrio(dre: Dre): PontoEquilibrio {
  const custosVariaveis = r2(dre.deducoes + dre.custos + dre.vendas)
  const margemContribuicao = r2(dre.receitaBruta - custosVariaveis)
  const margemContribuicaoPct = dre.receitaBruta > 0 ? margemContribuicao / dre.receitaBruta : null
  const custosFixos = r2(dre.pessoal + dre.administrativas + dre.tributos + dre.depreciacao + Math.max(0, dre.despFinanceiras - dre.recFinanceiras))
  const pe = margemContribuicaoPct && margemContribuicaoPct > 0 ? r2(custosFixos / margemContribuicaoPct) : null
  return { custosVariaveis, margemContribuicao, margemContribuicaoPct, custosFixos, pontoEquilibrio: pe, folga: pe === null || !dre.receitaBruta ? null : (dre.receitaBruta - pe) / dre.receitaBruta }
}

export interface FluxoCaixa {
  lucro: number
  depreciacao: number
  clientes: number
  estoques: number
  outrosAtivos: number
  fornecedores: number
  obrigacoes: number
  operacional: number
  investimentos: number
  emprestimos: number
  socios: number
  financiamento: number
  variacaoCalculada: number
  caixaInicial: number
  caixaFinal: number
  variacaoReal: number
  diferenca: number
}

/** Fluxo de caixa indireto simplificado entre dois balanços e o resultado do período. */
export function fluxoCaixa(dre: Dre, ini: Balanco, fim: Balanco): FluxoCaixa {
  const d = (g: Grupo) => r2(fim.grupos[g] - ini.grupos[g])
  const lucro = dre.lucroLiquido
  const depreciacao = dre.depreciacao
  const clientes = -d('clientes')
  const estoques = -d('estoques')
  const outrosAtivos = -r2(d('tributos_recuperar') + d('outros_ac'))
  const fornecedores = d('fornecedores')
  const obrigacoes = r2(d('trabalhistas') + d('tributarias') + d('outros_pc'))
  const operacional = r2(lucro + depreciacao + clientes + estoques + outrosAtivos + fornecedores + obrigacoes)
  const investimentos = -r2(d('imobilizado') + d('intangivel') + depreciacao + d('investimentos') + d('rlp'))
  const emprestimos = r2(d('emprestimos_cp') + d('emprestimos_lp') + d('outros_pnc'))
  const socios = r2(fim.patrimonioLiquido - ini.patrimonioLiquido - lucro)
  const financiamento = r2(emprestimos + socios)
  const variacaoCalculada = r2(operacional + investimentos + financiamento)
  const variacaoReal = d('disponivel')
  return {
    lucro,
    depreciacao,
    clientes,
    estoques,
    outrosAtivos,
    fornecedores,
    obrigacoes,
    operacional,
    investimentos,
    emprestimos,
    socios,
    financiamento,
    variacaoCalculada,
    caixaInicial: ini.grupos.disponivel,
    caixaFinal: fim.grupos.disponivel,
    variacaoReal,
    diferenca: r2(variacaoReal - variacaoCalculada),
  }
}

// ---------------------------------------------------------------- análise completa de um período

export interface MesAnalise {
  per: Periodo
  dre: Dre | null
  caixa: number | null
}

export interface Analise {
  per: Periodo
  dias: number
  meses: number
  dre: Dre | null
  dreArquivo: Dre | null
  bal: Balanco | null
  balIni: Balanco | null
  ind: Indicador[]
  pe: PontoEquilibrio | null
  fluxo: FluxoCaixa | null
  anterior: { per: Periodo; dre: Dre | null; bal: Balanco | null } | null
  anoAnterior: { per: Periodo; dre: Dre | null } | null
  mensal: MesAnalise[]
  avisos: string[]
  plano: ContaPlano[]
}

export function periodoAnterior(p: Periodo): Periodo {
  if (p.rotulo.includes(' a ') && /^\d{2}\/\d{2}\/\d{4} a /.test(p.rotulo)) {
    const dias = diasEntre(p.ini, p.fim) + 1
    const fim = somaDias(p.ini, -1)
    const ini = somaDias(fim, -(dias - 1))
    return { ...p, ini, fim, rotulo: `${br(ini)} a ${br(fim)}`, curto: `${br(ini)} a ${br(fim)}` }
  }
  const qtd = 12 / ({ mes: 1, bimestre: 2, trimestre: 3, semestre: 6, ano: 12 } as const)[p.tipo]
  return p.n > 1 ? periodo(p.tipo, p.ano, p.n - 1) : periodo(p.tipo, p.ano - 1, qtd)
}

export function mesmoPeriodoAnoAnterior(p: Periodo): Periodo {
  const menosAno = (iso: string) => {
    const a = Number(iso.slice(0, 4)) - 1
    const md = iso.slice(5)
    return md === '02-29' ? `${a}-02-28` : `${a}-${md}`
  }
  const ini = menosAno(p.ini)
  const fim = menosAno(p.fim)
  if (/^\d{2}\/\d{2}\/\d{4} a /.test(p.rotulo)) return { ...p, ini, fim, ano: p.ano - 1, rotulo: `${br(ini)} a ${br(fim)}`, curto: `${br(ini)} a ${br(fim)}` }
  return periodo(p.tipo, p.ano - 1, p.n)
}

function dreDe(dados: DadosGer, plano: ContaPlano[], ini: string, fim: string): { dre: Dre | null; dreArquivo: Dre | null; avisos: string[] } {
  const mov = movimentoDoPeriodo(dados, plano, ini, fim)
  const arq = dados.bases.find((b) => b.tipo === 'dre' && b.dre && b.ini === ini && b.fim === fim)
  const dreArquivo = arq ? dreDoArquivo(arq.dre!, `DRE ${br(arq.ini)} a ${br(arq.fim)}`) : null
  const dre = mov ? dreDoMovimento(mov, plano) : dreArquivo
  return { dre, dreArquivo, avisos: mov?.avisos ?? [] }
}

export function analisar(dados: DadosGer, per: Periodo): Analise {
  const plano = planoDe(dados)
  const avisos: string[] = []
  const { dre, dreArquivo, avisos: av } = dreDe(dados, plano, per.ini, per.fim)
  avisos.push(...av)
  const bal = balancoEm(dados, plano, per.fim)
  const balIni = balancoEm(dados, plano, somaDias(per.ini, -1))
  const dias = diasEntre(per.ini, per.fim) + 1
  const meses = mesesEntre(per.ini, per.fim)
  if (!dre) avisos.push(`Sem dados de resultado para ${per.rotulo}: envie o balancete do período (ou os balancetes/razões de cada mês) ou a DRE.`)
  if (!bal) avisos.push(`Sem balancete com saldo em ${br(per.fim)}: as partes de balanço, caixa, dívidas e indicadores de liquidez ficam de fora.`)
  if (bal && Math.abs(bal.diferenca) > 1) avisos.push(`O balanço em ${br(per.fim)} não fecha por ${fmtR(bal.diferenca)}: confira a classificação das contas (aba Classificação).`)
  if (dre && dreArquivo && dre.detalhada && Math.abs(dre.lucroLiquido - dreArquivo.lucroLiquido) > 1)
    avisos.push(`O lucro calculado pelo balancete (${fmtR(dre.lucroLiquido)}) difere do lucro da DRE importada (${fmtR(dreArquivo.lucroLiquido)}). Confira a classificação das contas ou se há lançamento de encerramento no período.`)
  const ant = periodoAnterior(per)
  const aa = mesmoPeriodoAnoAnterior(per)
  const dAnt = dreDe(dados, plano, ant.ini, ant.fim).dre
  const bAnt = balancoEm(dados, plano, ant.fim)
  const dAA = dreDe(dados, plano, aa.ini, aa.fim).dre
  const mensal: MesAnalise[] =
    meses.length > 1
      ? meses.map((m) => ({ per: m, dre: dreDe(dados, plano, m.ini, m.fim).dre, caixa: balancoEm(dados, plano, m.fim)?.grupos.disponivel ?? null }))
      : []
  return {
    per,
    dias,
    meses: meses.length,
    dre,
    dreArquivo,
    bal,
    balIni,
    ind: indicadores(dre, bal, balIni, dias),
    pe: dre && dre.detalhada ? pontoEquilibrio(dre) : null,
    fluxo: dre && bal && balIni ? fluxoCaixa(dre, balIni, bal) : null,
    anterior: dAnt || bAnt ? { per: ant, dre: dAnt, bal: bAnt } : null,
    anoAnterior: dAA ? { per: aa, dre: dAA } : null,
    mensal,
    avisos,
    plano,
  }
}

// ---------------------------------------------------------------- textos e alertas

export interface Alerta {
  nivel: 'critico' | 'atencao' | 'positivo'
  titulo: string
  texto: string
}

export interface Extras {
  cmv?: { meses: number; cmv: number; receita: number; estoqueInicial: number; estoqueFinal: number } | null
  fornecedores?: { deveFicar: number; saldoContabil: number; abertas: number; antigas: number; valorAntigas: number; pendentes: number; maiores: { forn: string; aberto: number }[] } | null
}

export const variacao = (atual: number, anterior: number) => (Math.abs(anterior) < 0.005 ? null : (atual - anterior) / Math.abs(anterior))

export function alertas(a: Analise, extras: Extras = {}): Alerta[] {
  const r: Alerta[] = []
  const { dre, bal } = a
  if (dre) {
    if (dre.lucroLiquido < 0) r.push({ nivel: 'critico', titulo: 'Prejuízo no período', texto: `A empresa gastou mais do que ganhou: prejuízo de ${fmtR(-dre.lucroLiquido)}. Vale revisar preços, custos e as maiores despesas.` })
    else if (dre.receitaLiquida > 0 && dre.lucroLiquido / dre.receitaLiquida < 0.03)
      r.push({ nivel: 'atencao', titulo: 'Lucro baixo', texto: `O lucro ficou em ${fmtP(dre.lucroLiquido / dre.receitaLiquida)} das vendas. Pequenas variações de custo podem levar a prejuízo.` })
    else if (dre.lucroLiquido > 0) r.push({ nivel: 'positivo', titulo: 'Empresa lucrativa', texto: `O período fechou com lucro de ${fmtR(dre.lucroLiquido)}.` })
    if (a.anterior?.dre) {
      const v = variacao(dre.receitaBruta, a.anterior.dre.receitaBruta)
      if (v !== null && v <= -0.1) r.push({ nivel: 'atencao', titulo: 'Queda no faturamento', texto: `O faturamento caiu ${fmtP(-v, 0)} em relação a ${a.anterior.per.rotulo}.` })
      if (v !== null && v >= 0.1) r.push({ nivel: 'positivo', titulo: 'Faturamento em alta', texto: `O faturamento cresceu ${fmtP(v, 0)} em relação a ${a.anterior.per.rotulo}.` })
      const vd = variacao(dre.despesasOperacionais, a.anterior.dre.despesasOperacionais)
      const vr = v ?? 0
      if (vd !== null && vd > 0.1 && vd > vr + 0.05) r.push({ nivel: 'atencao', titulo: 'Despesas crescendo mais que as vendas', texto: `As despesas operacionais subiram ${fmtP(vd, 0)}, mais que o faturamento (${fmtP(vr, 0)}).` })
    }
    if (dre.receitaLiquida > 0 && dre.despFinanceiras / dre.receitaLiquida > 0.05)
      r.push({ nivel: 'atencao', titulo: 'Juros e tarifas pesando', texto: `Despesas financeiras consomem ${fmtP(dre.despFinanceiras / dre.receitaLiquida)} das vendas. Renegociar dívidas ou tarifas pode aumentar o lucro.` })
    if (dre.receitaLiquida > 0 && dre.pessoal / dre.receitaLiquida > 0.45) r.push({ nivel: 'atencao', titulo: 'Folha de pagamento alta', texto: `A folha representa ${fmtP(dre.pessoal / dre.receitaLiquida)} das vendas.` })
    if (dre.detalhada) {
      // a folha tem alerta próprio; aqui só despesas fora de pessoal, custo e impostos sobre vendas
      const gastos = dre.contas.filter((c) => GRUPOS[c.grupo].natureza === 'despesa' && !['deducoes', 'custos', 'pessoal', 'ir_csll'].includes(c.grupo))
      const tot = dre.despesasOperacionais + dre.outrasDespesas + dre.despFinanceiras
      if (gastos[0] && tot > 0 && gastos[0].valor / tot > 0.4)
        r.push({ nivel: 'atencao', titulo: 'Despesa concentrada', texto: `Uma única conta (${gastos[0].nome}) representa ${fmtP(gastos[0].valor / tot, 0)} das despesas operacionais.` })
    }
  }
  if (bal) {
    if (bal.patrimonioLiquido < 0) r.push({ nivel: 'critico', titulo: 'Patrimônio dos sócios negativo', texto: `As dívidas superam tudo o que a empresa tem em ${fmtR(-bal.patrimonioLiquido)} (passivo a descoberto).` })
    if (bal.passivoCirculante > 0 && bal.ativoCirculante / bal.passivoCirculante < 1)
      r.push({ nivel: 'critico', titulo: 'Contas de curto prazo maiores que os recursos', texto: `Os recursos de curto prazo (${fmtR(bal.ativoCirculante)}) não cobrem as contas a pagar em até 12 meses (${fmtR(bal.passivoCirculante)}).` })
    if (bal.ativoTotal > 0 && (bal.passivoCirculante + bal.passivoNaoCirculante) / bal.ativoTotal > 0.7)
      r.push({ nivel: 'atencao', titulo: 'Endividamento elevado', texto: `${fmtP((bal.passivoCirculante + bal.passivoNaoCirculante) / bal.ativoTotal, 0)} dos bens e direitos estão comprometidos com dívidas.` })
    if (dre && a.meses > 0) {
      const gastoMensal = (dre.custos + dre.despesasOperacionais - dre.depreciacao + dre.despFinanceiras) / a.meses
      if (gastoMensal > 0) {
        const cob = bal.grupos.disponivel / gastoMensal
        if (cob < 1) r.push({ nivel: 'atencao', titulo: 'Caixa curto', texto: `O dinheiro em caixa e bancos (${fmtR(bal.grupos.disponivel)}) cobre menos de 1 mês de gastos (média de ${fmtR(gastoMensal)} por mês).` })
        else if (cob >= 3) r.push({ nivel: 'positivo', titulo: 'Reserva de caixa', texto: `O caixa cobre cerca de ${Math.floor(cob)} meses de gastos.` })
      }
    }
  }
  const pmr = a.ind.find((i) => i.id === 'pmr')?.valor
  if (pmr && pmr > 60) r.push({ nivel: 'atencao', titulo: 'Recebimento demorado', texto: `Os clientes levam ${Math.round(pmr)} dias, em média, para pagar. Rever prazos e cobrança libera caixa.` })
  if (extras.fornecedores && extras.fornecedores.antigas > 0)
    r.push({ nivel: 'atencao', titulo: 'Fornecedores em aberto há mais de 90 dias', texto: `${extras.fornecedores.antigas} nota(s), somando ${fmtR(extras.fornecedores.valorAntigas)}, estão em aberto há mais de 90 dias na conciliação de fornecedores.` })
  if (extras.cmv && dre && dre.custos > 0 && Math.abs(extras.cmv.cmv - dre.custos) / dre.custos > 0.05)
    r.push({ nivel: 'atencao', titulo: 'CMV diferente do contábil', texto: `O CMV da calculadora (${fmtR(extras.cmv.cmv)}) difere do custo contabilizado (${fmtR(dre.custos)}). Vale conferir o estoque.` })
  const ordem = { critico: 0, atencao: 1, positivo: 2 }
  return r.sort((x, y) => ordem[x.nivel] - ordem[y.nivel])
}

/** Frases do "Resumo em 1 minuto". */
export function resumoSimples(a: Analise): string[] {
  const f: string[] = []
  const { dre, bal } = a
  if (dre) {
    const base = dre.receitaBruta || 1
    f.push(
      `No período, a empresa faturou ${fmtR(dre.receitaBruta)}. Depois de pagar impostos sobre as vendas, o custo do que vendeu e as despesas, ${dre.lucroLiquido >= 0 ? `ficou com lucro de ${fmtR(dre.lucroLiquido)}` : `teve prejuízo de ${fmtR(-dre.lucroLiquido)}`} — ${dre.lucroLiquido >= 0 ? `sobraram R$ ${fmtX((dre.lucroLiquido / base) * 100)}` : `faltaram R$ ${fmtX((-dre.lucroLiquido / base) * 100)}`} de cada R$ 100 faturados.`,
    )
    if (a.anterior?.dre) {
      const v = variacao(dre.receitaBruta, a.anterior.dre.receitaBruta)
      const vl = variacao(dre.lucroLiquido, a.anterior.dre.lucroLiquido)
      if (v !== null)
        f.push(
          `Comparado a ${a.anterior.per.rotulo}, o faturamento ${v >= 0 ? 'subiu' : 'caiu'} ${fmtP(Math.abs(v), 0)}${vl !== null ? ` e o resultado ${a.anterior.dre.lucroLiquido >= 0 && dre.lucroLiquido >= 0 ? (vl >= 0 ? `melhorou ${fmtP(Math.abs(vl), 0)}` : `diminuiu ${fmtP(Math.abs(vl), 0)}`) : dre.lucroLiquido >= a.anterior.dre.lucroLiquido ? 'melhorou' : 'piorou'}` : ''}.`,
        )
    }
  }
  if (bal) {
    f.push(`Em ${br(bal.data)}, a empresa tinha ${fmtR(bal.grupos.disponivel)} em caixa e bancos, ${fmtR(bal.ativoTotal)} em bens e direitos no total e ${fmtR(bal.passivoCirculante + bal.passivoNaoCirculante)} em dívidas e contas a pagar.`)
    const lc = a.ind.find((i) => i.id === 'lc')
    if (lc && lc.valor !== null) f.push(lc.leitura)
  }
  if (a.fluxo) f.push(`O caixa ${a.fluxo.variacaoReal >= 0 ? 'aumentou' : 'diminuiu'} ${fmtR(Math.abs(a.fluxo.variacaoReal))} no período: a operação ${a.fluxo.operacional >= 0 ? `gerou ${fmtR(a.fluxo.operacional)}` : `consumiu ${fmtR(-a.fluxo.operacional)}`}.`)
  return f
}

/** Situação geral (semáforo) a partir dos indicadores e alertas. */
export function situacaoGeral(a: Analise, al: Alerta[]): { situacao: Situacao; texto: string } {
  const criticos = al.filter((x) => x.nivel === 'critico').length
  const atencao = al.filter((x) => x.nivel === 'atencao').length
  if (!a.dre && !a.bal) return { situacao: 'neutro', texto: 'Sem dados suficientes para avaliar.' }
  if (criticos) return { situacao: 'ruim', texto: `Pede atenção: ${criticos} ponto(s) crítico(s) e ${atencao} de atenção.` }
  if (atencao >= 3) return { situacao: 'atencao', texto: `Estável, com ${atencao} pontos de atenção.` }
  if (atencao) return { situacao: 'bom', texto: `Saudável, com ${atencao} ponto(s) de atenção.` }
  return { situacao: 'bom', texto: 'Saudável: nenhum ponto de atenção relevante.' }
}

export const br = (iso: string) => (iso ? iso.split('-').reverse().join('/') : '')
