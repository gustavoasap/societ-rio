// Calculadora de CMV por NCM pelo custo médio ponderado (inventário periódico, mensal).
//
//   Custo médio  = (Estoque inicial R$ + Compras líquidas R$) ÷ (Estoque inicial qtd + Compras líquidas qtd)
//   Estoque final = (Disponível qtd − Saídas líquidas qtd) × Custo médio
//   CMV          = Estoque inicial + Compras líquidas − Estoque final
//
// Compras líquidas = compras − devoluções de compra (pelo valor da nota). Devoluções de venda voltam ao estoque pelo
// custo médio (reduzem a quantidade vendida). Base legal: Lei 6.404/76, art. 183, II; Decreto-Lei 1.598/77, arts. 13 e 14;
// RIR/2018 (Decreto 9.580/2018), arts. 301 a 308; NBC TG 16 / CPC 16 (R1) — Estoques, itens 10, 11, 25 e 27.
import { movimentoEstoque, type MovEstoque } from '../../tributario/engine/estoque'

export type TipoMov = 'E' | 'S'

/** Movimento agregado (CFOP × NCM × unidade × parceiro [× nota nas entradas e devoluções de compra]). */
export interface MovCmv {
  arq: string
  t: TipoMov
  cfop: string
  ncm: string
  desc: string
  /** código do produto no sistema (liga o produto vendido ao kit/vínculo) */
  cod?: string
  un: string
  doc: string
  nome: string
  nota?: string
  data?: string
  /** nota de compra trazida de outra empresa (intercompany) */
  ic?: EmpresaIntercompany
  qtd: number
  /** produtos − desconto + frete + seguro + outras despesas + IPI + ICMS-ST */
  custo: number
  icms: number
  pis: number
  cofins: number
  /** valor contábil (nas saídas, a receita) */
  valor: number
  /** itens somados */
  n: number
}

export interface ArquivoCmv {
  id: string
  nome: string
  t: TipoMov
  cnpj: string
  empresa: string
  competencias: string[]
  itens: number
  importado_em: string
}

export interface EstoqueNcm {
  ncm: string
  desc: string
  un: string
  qtd: number
  valor: number
}

export interface ConfigCmv {
  /** Tratamento escolhido por CFOP (sobrepõe o padrão). */
  cfops: Record<string, MovEstoque>
  /** Parceiros fora do cálculo (chaveParceiro). */
  parceirosExcluidos: string[]
  /** Notas fora do cálculo (chaveNota). */
  notasExcluidas: string[]
  /** Impostos recuperáveis tirados do custo de aquisição. */
  deduzir: { icms: boolean; pis: boolean; cofins: boolean }
  /** true quando o contador ajustou os créditos à mão; senão seguem o regime tributário da empresa. */
  deduzirManual?: boolean
  /** Kits e vínculos: produto vendido (ou NCM inteiro) que baixa o estoque de outros NCMs comprados. */
  vinculos?: Vinculo[]
  /** Produtos fora do cálculo (chaveProdutoVendido): ex.: vendidos sem entrada prevista. Saem do CMV e da receita. */
  produtosExcluidos?: string[]
  /** Itens de nota editados à mão ("meia nota"): chaveItem → quantidade e valor unitário considerados. Valem só no mês. */
  ajustesItens?: Record<string, AjusteItem>
  /**
   * Produtos vendidos por esta empresa com mercadoria de OUTRA empresa (intercompany): aqui fica só a receita; a baixa do
   * estoque e o CMV vão para a empresa dona do estoque. Passa para os meses seguintes.
   */
  estoqueDeOutra?: RegraEstoqueOutra[]
  /** Baixas recebidas de vendas feitas por outras empresas com o estoque desta (cliente que vendeu → itens). Do mês. */
  baixasDeOutras?: Record<string, BaixasEmpresa>
  /** Notas de compra cedidas a outra empresa (intercompany): saem do CMV desta e entram no da outra. */
  notasCedidas?: Record<string, EmpresaIntercompany>
  /** Notas deste mês levadas para outra competência (chaveNota → AAAA-MM de destino). */
  notasMovidas?: Record<string, string>
}

/** Venda feita por esta empresa com mercadoria de outra: 'P:<código>' (produto) ou 'N:<NCM>' (todas as vendas do NCM). */
export interface RegraEstoqueOutra {
  chave: string
  ncmVenda: string
  desc: string
  empresa: { cliente: string; codigo: number; nome: string }
}

export interface BaixaOutra {
  ncm: string
  desc: string
  /** código do produto vendido (permite vincular, na dona do estoque, ao produto comprado) */
  cod?: string
  /** quantidade líquida (vendas − devoluções de venda) */
  qtd: number
}

export interface BaixasEmpresa {
  codigo: number
  nome: string
  itens: BaixaOutra[]
}

/** Empresa do outro lado de uma nota intercompany e a competência dela. */
export interface EmpresaIntercompany {
  cliente: string
  codigo: number
  nome: string
  comp: string // AAAA-MM
}

/** Prefixo do arquivo das linhas de nota trazidas de outra empresa (arq = 'intercompany:<cliente>:AAAA-MM'). */
export const ARQ_IC = 'intercompany:'

/** Prefixo do arquivo das linhas de nota trazidas de outro mês (arq = 'movida:AAAA-MM'). */
export const ARQ_MOVIDA = 'movida:'

/**
 * Vínculo de venda → compra. Cada unidade vendida baixa `fator` unidades de cada componente, pelo custo médio do NCM
 * do componente. Serve para kits (1 kit = 3 essências) e para o mesmo produto com NCM diferente na compra e na venda.
 * `chave`: 'P:<código do produto>' (só aquele produto) ou 'N:<NCM>' (todas as vendas do NCM).
 */
export interface Vinculo {
  chave: string
  ncmVenda: string
  desc: string
  /** cada componente é um produto comprado (desc/cod só identificam; o custo é o médio do NCM). O mesmo NCM pode aparecer em vários. */
  componentes: { ncm: string; fator: number; desc?: string; cod?: string }[]
}

export const chaveProdutoVendido = (m: Pick<MovCmv, 'cod' | 'desc'>) => (m.cod ? `P:${m.cod}` : `D:${m.desc.trim().toUpperCase()}`)

/** Vínculo que vale para a linha de venda: o do produto; senão o do NCM. */
export function vinculoDe(m: Pick<MovCmv, 'cod' | 'desc' | 'ncm'>, mapa: Map<string, Vinculo>) {
  const v = mapa.get(chaveProdutoVendido(m)) ?? (m.cod ? mapa.get(`D:${m.desc.trim().toUpperCase()}`) : undefined) ?? mapa.get(`N:${m.ncm}`)
  return v && v.componentes.some((c) => c.ncm && c.fator > 0) ? v : null
}

export type OrigemEI = 'anterior' | 'manual' | 'nenhum'

export const NOME_TRATAMENTO: Record<MovEstoque, string> = {
  compra: 'Compra (entra no estoque)',
  dev_venda: 'Devolução de venda (volta ao estoque)',
  venda: 'Venda (baixa pelo custo médio)',
  dev_compra: 'Devolução de compra (reduz compras)',
  neutro: 'Não considerar',
}
export const TRATAMENTOS_ENTRADA: MovEstoque[] = ['compra', 'dev_venda', 'neutro']
export const TRATAMENTOS_SAIDA: MovEstoque[] = ['venda', 'dev_compra', 'neutro']

/**
 * Créditos na entrada conforme o regime tributário:
 * - Simples Nacional / MEI: não aproveita créditos (LC 123/2006, art. 23) — ICMS, PIS e COFINS ficam no custo;
 * - Lucro Presumido: credita o ICMS (LC 87/1996, arts. 19 e 20); PIS/COFINS cumulativos não geram crédito (Lei 9.718/1998);
 * - Lucro Real: credita ICMS, PIS e COFINS não cumulativos (Lei 10.637/2002, art. 3º; Lei 10.833/2003, art. 3º).
 * IPI e ICMS-ST ficam sempre no custo (comércio não credita IPI; o substituído não credita a ST).
 */
export function creditosDoRegime(regime: string | null | undefined): ConfigCmv['deduzir'] {
  return { icms: regime === 'presumido' || regime === 'real', pis: regime === 'real', cofins: regime === 'real' }
}

/** Configuração inicial conforme o regime: no Simples o ICMS/PIS/COFINS da compra não gera crédito e fica no custo. */
export function configPadrao(regime: string | null | undefined): ConfigCmv {
  return { cfops: {}, parceirosExcluidos: [], notasExcluidas: [], deduzir: creditosDoRegime(regime) }
}

/** Ajusta a configuração salva: créditos seguem o regime atual, a não ser que tenham sido ajustados à mão. */
export function normalizarConfig(c: Partial<ConfigCmv> | null | undefined, regime: string | null | undefined): ConfigCmv {
  const base = configPadrao(regime)
  const manual = Boolean(c?.deduzirManual)
  return {
    cfops: c?.cfops ?? {},
    parceirosExcluidos: c?.parceirosExcluidos ?? [],
    notasExcluidas: c?.notasExcluidas ?? [],
    deduzir: manual && c?.deduzir ? c.deduzir : base.deduzir,
    deduzirManual: manual,
    vinculos: c?.vinculos ?? [],
    ajustesItens: c?.ajustesItens ?? {},
    notasCedidas: c?.notasCedidas ?? {},
    estoqueDeOutra: c?.estoqueDeOutra ?? [],
    baixasDeOutras: c?.baixasDeOutras ?? {},
    produtosExcluidos: c?.produtosExcluidos ?? [],
    notasMovidas: c?.notasMovidas ?? {},
  }
}

export const tipoDoCfop = (cfop: string): TipoMov => (Number(cfop[0]) >= 5 ? 'S' : 'E')

/** Tratamento padrão do CFOP (natureza da Tabela de CFOP — Ajuste SINIEF 07/2001). */
export function tratamentoPadrao(cfop: string): MovEstoque {
  return movimentoEstoque(tipoDoCfop(cfop) === 'E' ? 'entrada' : 'saida', cfop) ?? 'neutro'
}

export const tratamentoCfop = (cfop: string, cfg: ConfigCmv): MovEstoque => cfg.cfops[cfop] ?? tratamentoPadrao(cfop)

/**
 * Notas inteiras fora do cálculo porque um CFOP delas foi marcado como "Não considerar" (chaveNota → CFOP).
 * Ex.: desconsiderar o 2923 tira do CMV toda a nota que tem itens nesse CFOP, não só esses itens.
 */
export function notasForaPorCfop(movimento: MovCmv[], cfg: ConfigCmv): Map<string, string> {
  const m = new Map<string, string>()
  for (const x of movimento) {
    if (cfg.cfops[x.cfop] !== 'neutro') continue
    const k = chaveNota(x)
    if (k && !m.has(k)) m.set(k, x.cfop)
  }
  return m
}

export const chaveParceiro = (m: Pick<MovCmv, 'doc' | 'nome'>) => (m.doc ? m.doc : `NOME:${m.nome.trim().toUpperCase()}`)
export const chaveNota = (m: Pick<MovCmv, 't' | 'nota' | 'doc' | 'nome'>) => (m.nota ? `${m.t}|${m.nota}|${chaveParceiro(m)}` : '')

// ---------------------------------------------------------------- Ajuste manual de itens da nota ("meia nota")

export interface AjusteItem {
  /** quantidade considerada */
  qtd: number
  /** valor unitário considerado (custo de compra por unidade, antes dos créditos) */
  unit: number
}

/** Identifica o item dentro da nota (CFOP × NCM × produto × unidade). */
export const chaveItem = (m: MovCmv) => {
  const kn = chaveNota(m)
  return kn ? `${kn}|${m.cfop}|${m.ncm}|${m.cod ?? m.desc}|${m.un}` : ''
}

/** Item com a quantidade/valor unitário editados (impostos e valor contábil acompanham na mesma proporção do custo). */
export function ajustarItem(m: MovCmv, cfg: ConfigCmv): MovCmv {
  const a = cfg.ajustesItens?.[chaveItem(m)]
  if (!a) return m
  const custo = Math.round(a.qtd * a.unit * 100) / 100
  const f = m.custo ? custo / m.custo : m.qtd ? a.qtd / m.qtd : 0
  return { ...m, qtd: a.qtd, custo, icms: m.icms * f, pis: m.pis * f, cofins: m.cofins * f, valor: m.valor * f }
}

export const aplicarAjustes = (movimento: MovCmv[], cfg: ConfigCmv) =>
  cfg.ajustesItens && Object.keys(cfg.ajustesItens).length ? movimento.map((m) => ajustarItem(m, cfg)) : movimento

/** Nota com algum item editado? */
export const notaAjustada = (chave: string, cfg: ConfigCmv) => Object.keys(cfg.ajustesItens ?? {}).some((k) => k.startsWith(`${chave}|`))

/** Custo da linha, tirando os impostos recuperáveis escolhidos. */
export function custoLiquido(m: MovCmv, cfg: ConfigCmv) {
  return m.custo - (cfg.deduzir.icms ? m.icms : 0) - (cfg.deduzir.pis ? m.pis : 0) - (cfg.deduzir.cofins ? m.cofins : 0)
}

export interface MemoCfop {
  cfop: string
  tratamento: MovEstoque
  qtd: number
  valor: number
  /** baixa feita como componente de kit/vínculo (descrição do produto vendido) */
  kit?: string
}

export interface LinhaCmv {
  ncm: string
  desc: string
  unidades: string[]
  eiQ: number
  eiV: number
  compQ: number
  compV: number
  devCompQ: number
  devCompV: number
  liqQ: number
  liqV: number
  dispQ: number
  dispV: number
  custoMedio: number
  vendQ: number
  devVendQ: number
  saidaQ: number
  receita: number
  efQ: number
  efV: number
  cmv: number
  /** saídas maiores que o disponível: estoque zerado e CMV limitado ao disponível */
  negativo: boolean
  /** quantidade que saiu além do disponível (não vira estoque negativo) */
  semEstoqueQ?: number
  /** devolução de compra além do estoque (sem a compra correspondente): fica fora do cálculo para não gerar estoque negativo */
  devExcQ?: number
  devExcV?: number
  /** vendido aqui com estoque de outra empresa (só receita; a baixa e o CMV estão lá) */
  vendOutraQ?: number
  /** baixado aqui por vendas de outra empresa com o estoque desta (intercompany) */
  baixaRecebidaQ?: number
  memo: MemoCfop[]
}

export interface TotaisCmv {
  eiV: number
  compV: number
  devCompV: number
  liqV: number
  dispV: number
  efV: number
  cmv: number
  receita: number
}

export interface ResultadoCmv {
  linhas: LinhaCmv[]
  totais: TotaisCmv
  ignorados: { parceiros: number; notas: number; cfops: number; movidas: number; produtos: number; receitaProdutos: number; cedidas?: number }
  /** baixas a fazer nas empresas donas do estoque (cliente → itens) */
  baixasParaOutras?: Record<string, BaixasEmpresa>
}

const r2 = (n: number) => Math.round(n * 100) / 100
const r4 = (n: number) => Math.round(n * 10000) / 10000
const vazio = (ncm: string): LinhaCmv => ({
  ncm,
  desc: '',
  unidades: [],
  eiQ: 0,
  eiV: 0,
  compQ: 0,
  compV: 0,
  devCompQ: 0,
  devCompV: 0,
  liqQ: 0,
  liqV: 0,
  dispQ: 0,
  dispV: 0,
  custoMedio: 0,
  vendQ: 0,
  devVendQ: 0,
  saidaQ: 0,
  receita: 0,
  efQ: 0,
  efV: 0,
  cmv: 0,
  negativo: false,
  memo: [],
})

/** Calcula o CMV por NCM. */
export function calcularCmv(movOriginal: MovCmv[], estoqueInicial: EstoqueNcm[], cfg: ConfigCmv): ResultadoCmv {
  const movimento = aplicarAjustes(movOriginal, cfg)
  const porNcm = new Map<string, LinhaCmv>()
  const linha = (ncm: string) => {
    let l = porNcm.get(ncm)
    if (!l) porNcm.set(ncm, (l = vazio(ncm)))
    return l
  }
  for (const e of estoqueInicial) {
    const l = linha(e.ncm)
    l.eiQ += e.qtd
    l.eiV += e.valor
    if (!l.desc) l.desc = e.desc
    for (const u of (e.un ?? '').split('/')) if (u && !l.unidades.includes(u)) l.unidades.push(u)
  }

  const vinculos = new Map((cfg.vinculos ?? []).map((v) => [v.chave, v]))
  const regrasOutra = new Map((cfg.estoqueDeOutra ?? []).map((r) => [r.chave, r]))
  const baixasPara = new Map<string, { codigo: number; nome: string; itens: Map<string, BaixaOutra> }>()
  const forParceiro = new Set(cfg.parceirosExcluidos)
  const forNota = new Set(cfg.notasExcluidas)
  const forNotaCfop = notasForaPorCfop(movimento, cfg)
  const ignorados = { parceiros: 0, notas: 0, cfops: 0, movidas: 0, produtos: 0, receitaProdutos: 0, cedidas: 0 }
  const cedidas = cfg.notasCedidas ?? {}
  const forProduto = new Set(cfg.produtosExcluidos ?? [])
  const movidas = cfg.notasMovidas ?? {}
  for (const m of movimento) {
    if (forParceiro.has(chaveParceiro(m))) {
      ignorados.parceiros++
      continue
    }
    if (forProduto.size && forProduto.has(chaveProdutoVendido(m))) {
      ignorados.produtos++
      const t = tratamentoCfop(m.cfop, cfg)
      if (t === 'venda') ignorados.receitaProdutos += m.valor
      else if (t === 'dev_venda') ignorados.receitaProdutos -= m.valor
      continue
    }
    const kn = chaveNota(m)
    if (kn && cedidas[kn] && !m.ic) {
      ignorados.cedidas++
      continue
    }
    if (kn && movidas[kn]) {
      ignorados.movidas++
      continue
    }
    if (kn && (forNota.has(kn) || forNotaCfop.has(kn))) {
      ignorados.notas++
      continue
    }
    const trat = tratamentoCfop(m.cfop, cfg)
    if (trat === 'neutro') {
      ignorados.cfops++
      continue
    }
    const regra = trat === 'venda' || trat === 'dev_venda' ? (regrasOutra.get(chaveProdutoVendido(m)) ?? regrasOutra.get(`N:${m.ncm}`)) : undefined
    if (regra) {
      // venda com estoque de outra empresa: aqui só a receita; a baixa (pelos componentes, se for kit) vai para a dona do estoque
      const sinal = trat === 'venda' ? 1 : -1
      const l = linha(m.ncm)
      if (!l.desc) l.desc = m.desc
      l.receita += sinal * m.valor
      l.vendOutraQ = (l.vendOutraQ ?? 0) + sinal * m.qtd
      const vk = vinculoDe(m, vinculos)
      const comps = vk ? vk.componentes.filter((c) => c.ncm && c.fator > 0) : [{ ncm: m.ncm, fator: 1, desc: m.desc, cod: m.cod }]
      const dest = baixasPara.get(regra.empresa.cliente) ?? { codigo: regra.empresa.codigo, nome: regra.empresa.nome, itens: new Map<string, BaixaOutra>() }
      for (const c of comps) {
        const cod = c.cod ?? (vk ? '' : (m.cod ?? ''))
        const k = `${c.ncm}|${cod}`
        const it = dest.itens.get(k) ?? { ncm: c.ncm, desc: c.desc || (c.ncm === m.ncm ? m.desc : ''), ...(cod ? { cod } : {}), qtd: 0 }
        it.qtd += sinal * m.qtd * c.fator
        dest.itens.set(k, it)
      }
      baixasPara.set(regra.empresa.cliente, dest)
      continue
    }
    const v = trat === 'venda' || trat === 'dev_venda' ? vinculoDe(m, vinculos) : null
    if (v) {
      // kit / vínculo: baixa os componentes; a receita é rateada pela quantidade baixada de cada um
      const comps = v.componentes.filter((c) => c.ncm && c.fator > 0)
      const totalFator = comps.reduce((s, c) => s + c.fator, 0)
      for (const c of comps) {
        const lc = linha(c.ncm)
        const q = m.qtd * c.fator
        const rec = (m.valor * c.fator) / totalFator
        if (trat === 'venda') {
          lc.vendQ += q
          lc.receita += rec
        } else {
          lc.devVendQ += q
          lc.receita -= rec
        }
        const kit = v.desc || v.chave
        const mm = lc.memo.find((x) => x.cfop === m.cfop && x.kit === kit)
        if (mm) {
          mm.qtd += q
          mm.valor += rec
        } else lc.memo.push({ cfop: m.cfop, tratamento: trat, qtd: q, valor: rec, kit })
      }
      continue
    }
    const l = linha(m.ncm)
    if (!l.desc) l.desc = m.desc
    if (m.un && !l.unidades.includes(m.un)) l.unidades.push(m.un)
    let valor = 0
    if (trat === 'compra') {
      valor = custoLiquido(m, cfg)
      l.compQ += m.qtd
      l.compV += valor
    } else if (trat === 'dev_compra') {
      valor = custoLiquido(m, cfg)
      l.devCompQ += m.qtd
      l.devCompV += valor
    } else if (trat === 'venda') {
      valor = m.valor
      l.vendQ += m.qtd
      l.receita += m.valor
    } else {
      valor = m.valor
      l.devVendQ += m.qtd
      l.receita -= m.valor
    }
    const memo = l.memo.find((x) => x.cfop === m.cfop && !x.kit)
    if (memo) {
      memo.qtd += m.qtd
      memo.valor += valor
    } else l.memo.push({ cfop: m.cfop, tratamento: trat, qtd: m.qtd, valor })
  }

  // baixas de vendas feitas por outras empresas com o estoque desta: saem pelo custo médio daqui (CMV aqui, receita lá)
  // (o produto vendido pode estar vinculado aqui ao produto comprado com outro NCM: a baixa vai para o NCM da compra)
  for (const b of Object.values(cfg.baixasDeOutras ?? {})) {
    for (const it of b.itens) {
      if (!it.qtd) continue
      const v = vinculoDe({ cod: it.cod, desc: it.desc, ncm: it.ncm }, vinculos)
      const destinos = v ? v.componentes.filter((c) => c.ncm && c.fator > 0).map((c) => ({ ncm: c.ncm, q: it.qtd * c.fator, desc: c.desc })) : [{ ncm: it.ncm, q: it.qtd, desc: it.desc }]
      for (const d of destinos) {
        const l = linha(d.ncm)
        if (!l.desc) l.desc = d.desc ?? it.desc
        if (d.q > 0) l.vendQ += d.q
        else l.devVendQ += -d.q
        l.baixaRecebidaQ = (l.baixaRecebidaQ ?? 0) + d.q
        const kit = `venda pela empresa ${String(b.codigo).padStart(3, '0')}${v ? ` · ${it.desc.slice(0, 30)}` : ''}`
        const mm = l.memo.find((x) => x.cfop === 'IC' && x.kit === kit && x.tratamento === (d.q > 0 ? 'venda' : 'dev_venda'))
        if (mm) mm.qtd += Math.abs(d.q)
        else l.memo.push({ cfop: 'IC', tratamento: d.q > 0 ? 'venda' : 'dev_venda', qtd: Math.abs(d.q), valor: 0, kit })
      }
    }
  }

  const linhas = [...porNcm.values()].map((l) => {
    l.eiQ = r4(l.eiQ)
    l.eiV = r2(l.eiV)
    l.compQ = r4(l.compQ)
    l.compV = r2(l.compV)
    l.devCompQ = r4(l.devCompQ)
    l.devCompV = r2(l.devCompV)
    // estoque nunca negativo: a devolução de compra só abate até o que existe (estoque inicial + compras do mês);
    // o excedente (devolução sem a compra correspondente) fica fora do cálculo e vira alerta
    const baseQ = Math.max(0, l.eiQ + l.compQ)
    const baseV = Math.max(0, l.eiV + l.compV)
    if (l.devCompQ > baseQ + 1e-9 || l.devCompV > baseV + 0.005) {
      const usadoQ = Math.min(l.devCompQ, baseQ)
      const usadoV = Math.min(l.devCompQ > 0 ? l.devCompV * (usadoQ / l.devCompQ) : l.devCompV, baseV)
      l.devExcQ = r4(l.devCompQ - usadoQ)
      l.devExcV = r2(l.devCompV - usadoV)
      l.devCompQ = r4(usadoQ)
      l.devCompV = r2(usadoV)
    }
    l.liqQ = r4(l.compQ - l.devCompQ)
    l.liqV = r2(l.compV - l.devCompV)
    l.dispQ = r4(l.eiQ + l.liqQ)
    l.dispV = r2(l.eiV + l.liqV)
    l.vendQ = r4(l.vendQ)
    l.devVendQ = r4(l.devVendQ)
    l.saidaQ = r4(l.vendQ - l.devVendQ)
    l.receita = r2(l.receita)
    l.custoMedio = l.dispQ > 0 ? l.dispV / l.dispQ : 0
    if (l.dispQ <= 0) {
      // nada disponível em quantidade: o valor que sobrou (ex.: nota complementar) vai todo para o CMV
      l.efQ = 0
      l.efV = 0
      l.negativo = l.saidaQ > 0
    } else if (l.saidaQ > l.dispQ) {
      l.efQ = 0
      l.efV = 0
      l.negativo = true
    } else {
      l.efQ = r4(l.dispQ - l.saidaQ)
      l.efV = r2(l.efQ * l.custoMedio)
    }
    if (l.negativo) l.semEstoqueQ = r4(l.saidaQ - Math.max(0, l.dispQ))
    l.cmv = r2(l.dispV - l.efV)
    l.memo = l.memo.map((x) => ({ ...x, qtd: r4(x.qtd), valor: r2(x.valor) })).sort((a, b) => a.cfop.localeCompare(b.cfop) || (a.kit ?? '').localeCompare(b.kit ?? ''))
    l.unidades.sort()
    return l
  })
  linhas.sort((a, b) => a.ncm.localeCompare(b.ncm))

  const soma = (f: (l: LinhaCmv) => number) => r2(linhas.reduce((s, l) => s + f(l), 0))
  return {
    linhas,
    totais: {
      eiV: soma((l) => l.eiV),
      compV: soma((l) => l.compV),
      devCompV: soma((l) => l.devCompV),
      liqV: soma((l) => l.liqV),
      dispV: soma((l) => l.dispV),
      efV: soma((l) => l.efV),
      cmv: soma((l) => l.cmv),
      receita: soma((l) => l.receita),
    },
    ignorados: { ...ignorados, receitaProdutos: r2(ignorados.receitaProdutos) },
    baixasParaOutras: baixasPara.size
      ? Object.fromEntries(
          [...baixasPara].map(([cli, b]) => [
            cli,
            { codigo: b.codigo, nome: b.nome, itens: [...b.itens.values()].map((i) => ({ ...i, qtd: r4(i.qtd) })).filter((i) => i.qtd !== 0).sort((a, c) => a.ncm.localeCompare(c.ncm)) },
          ]),
        )
      : undefined,
  }
}

/** As baixas que a outra empresa tem gravadas batem com as que esta empresa calcula? */
export function mesmasBaixas(a: BaixasEmpresa | undefined | null, b: BaixasEmpresa | undefined | null) {
  const norm = (x: BaixasEmpresa | undefined | null) =>
    JSON.stringify(
      (x?.itens ?? [])
        .filter((i) => Math.abs(i.qtd) > 1e-9)
        .map((i) => [i.ncm, i.cod ?? '', Math.round(i.qtd * 10000) / 10000])
        .sort(),
    )
  return norm(a) === norm(b)
}

/** Estoque final de uma apuração, que vira o estoque inicial do mês seguinte. */
export const estoqueFinalDe = (linhas: LinhaCmv[]): EstoqueNcm[] =>
  linhas.filter((l) => l.efQ !== 0 || l.efV !== 0).map((l) => ({ ncm: l.ncm, desc: l.desc, un: l.unidades.join('/'), qtd: l.efQ, valor: l.efV }))

/** Mesmo estoque? (para avisar quando o mês anterior foi alterado depois) */
export function mesmoEstoque(a: EstoqueNcm[], b: EstoqueNcm[]) {
  const m = (x: EstoqueNcm[]) => new Map(x.filter((e) => e.qtd || e.valor).map((e) => [e.ncm, `${r4(e.qtd)}|${r2(e.valor)}`]))
  const ma = m(a)
  const mb = m(b)
  return ma.size === mb.size && [...ma].every(([k, v]) => mb.get(k) === v)
}

export interface ResumoCfop {
  cfop: string
  t: TipoMov
  itens: number
  qtd: number
  valor: number
  tratamento: MovEstoque
  padrao: MovEstoque
}

export function resumoCfops(movimento: MovCmv[], cfg: ConfigCmv): ResumoCfop[] {
  const m = new Map<string, ResumoCfop>()
  for (const x of movimento) {
    const r = m.get(x.cfop) ?? { cfop: x.cfop, t: x.t, itens: 0, qtd: 0, valor: 0, tratamento: tratamentoCfop(x.cfop, cfg), padrao: tratamentoPadrao(x.cfop) }
    r.itens += x.n
    r.qtd += x.qtd
    r.valor += x.valor
    m.set(x.cfop, r)
  }
  return [...m.values()].map((r) => ({ ...r, qtd: r4(r.qtd), valor: r2(r.valor) })).sort((a, b) => a.cfop.localeCompare(b.cfop))
}

export interface ResumoParceiro {
  chave: string
  doc: string
  nome: string
  entradas: number
  saidas: number
  cfops: string[]
  excluido: boolean
}

export function resumoParceiros(movimento: MovCmv[], cfg: ConfigCmv): ResumoParceiro[] {
  const fora = new Set(cfg.parceirosExcluidos)
  const m = new Map<string, ResumoParceiro>()
  for (const x of movimento) {
    const k = chaveParceiro(x)
    const r = m.get(k) ?? { chave: k, doc: x.doc, nome: x.nome, entradas: 0, saidas: 0, cfops: [], excluido: fora.has(k) }
    if (x.t === 'E') r.entradas += x.valor
    else r.saidas += x.valor
    if (!r.cfops.includes(x.cfop)) r.cfops.push(x.cfop)
    m.set(k, r)
  }
  return [...m.values()]
    .map((r) => ({ ...r, entradas: r2(r.entradas), saidas: r2(r.saidas), cfops: r.cfops.sort() }))
    .sort((a, b) => b.entradas + b.saidas - (a.entradas + a.saidas))
}

export interface ResumoNota {
  chave: string
  t: TipoMov
  nota: string
  data: string
  doc: string
  nome: string
  cfops: string[]
  tratamento: MovEstoque
  itens: number
  qtd: number
  custo: number
  valor: number
  ncms: string[]
  excluida: boolean
  /** levada para outra competência (AAAA-MM) */
  movidaPara: string | null
  /** trazida de outra competência (AAAA-MM) */
  veioDe: string | null
  /** fora porque um CFOP da nota foi marcado como "Não considerar" */
  foraPorCfop: string | null
  /** algum item com quantidade/valor editado à mão */
  ajustada: boolean
  /** cedida a outra empresa (intercompany) */
  cedidaPara: EmpresaIntercompany | null
  /** trazida de outra empresa (intercompany) */
  veioDeEmpresa: EmpresaIntercompany | null
}

/** Notas de compra (entradas) e de devolução de compra (saídas), para marcar as que não entram no CMV. */
export function resumoNotas(movOriginal: MovCmv[], cfg: ConfigCmv): ResumoNota[] {
  const movimento = aplicarAjustes(movOriginal, cfg)
  const fora = new Set(cfg.notasExcluidas)
  const porCfop = notasForaPorCfop(movimento, cfg)
  const m = new Map<string, ResumoNota>()
  for (const x of movimento) {
    const k = chaveNota(x)
    if (!k) continue
    // notas de compra e devolução de compra, inclusive as que ficaram fora por um CFOP marcado como "Não considerar"
    const atual = tratamentoCfop(x.cfop, cfg)
    const trat = atual === 'neutro' ? tratamentoPadrao(x.cfop) : atual
    if (trat !== 'compra' && trat !== 'dev_compra') continue
    const r =
      m.get(k) ??
      ({
        chave: k,
        t: x.t,
        nota: x.nota!,
        data: x.data ?? '',
        doc: x.doc,
        nome: x.nome,
        cfops: [],
        tratamento: trat,
        itens: 0,
        qtd: 0,
        custo: 0,
        valor: 0,
        ncms: [],
        excluida: fora.has(k),
        movidaPara: cfg.notasMovidas?.[k] ?? null,
        veioDe: x.arq.startsWith(ARQ_MOVIDA) ? x.arq.slice(ARQ_MOVIDA.length) : null,
        foraPorCfop: porCfop.get(k) ?? null,
        ajustada: notaAjustada(k, cfg),
        cedidaPara: x.ic ? null : (cfg.notasCedidas?.[k] ?? null),
        veioDeEmpresa: x.ic ?? null,
      } as ResumoNota)
    r.itens += x.n
    r.qtd += x.qtd
    r.custo += custoLiquido(x, cfg)
    r.valor += x.valor
    if (!r.cfops.includes(x.cfop)) r.cfops.push(x.cfop)
    if (!r.ncms.includes(x.ncm)) r.ncms.push(x.ncm)
    m.set(k, r)
  }
  return [...m.values()]
    .map((r) => ({ ...r, qtd: r4(r.qtd), custo: r2(r.custo), valor: r2(r.valor) }))
    .sort((a, b) => a.t.localeCompare(b.t) || a.data.localeCompare(b.data) || a.nota.localeCompare(b.nota, 'pt-BR', { numeric: true }))
}

/** Lê o estoque colado do Excel: NCM, [descrição], quantidade, valor total (separados por tabulação ou ponto e vírgula). */
export function lerEstoqueColado(textoColado: string): EstoqueNcm[] {
  const num = (s: string) => {
    const t = s.replace(/R\$|\s/g, '')
    if (!t) return NaN
    return /,\d+$/.test(t) || t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t)
  }
  const saida: EstoqueNcm[] = []
  for (const bruta of textoColado.split(/\r?\n/)) {
    const cols = bruta.split(/\t|;/).map((c) => c.trim())
    const ncm = (cols[0] ?? '').replace(/\D/g, '')
    if (!ncm) continue
    const nums = cols.slice(1).map(num)
    // as duas últimas colunas numéricas são quantidade e valor total
    const idx = nums.map((n, i) => (Number.isFinite(n) ? i : -1)).filter((i) => i >= 0)
    if (idx.length < 2) continue
    const qtd = nums[idx[idx.length - 2]]
    const valor = nums[idx[idx.length - 1]]
    const desc = cols.slice(1).find((c, i) => !Number.isFinite(nums[i]) && c) ?? ''
    saida.push({ ncm, desc, un: '', qtd, valor })
  }
  return saida
}

// ---------------------------------------------------------------- Encadeamento mensal

export interface MesEncadear {
  comp: string // AAAA-MM
  movimento: MovCmv[]
  /** estoque inicial gravado (só vale na primeira apuração da empresa) */
  estoque: EstoqueNcm[]
  config: ConfigCmv
  fechada: boolean
  /** resultado gravado (meses fechados não são recalculados) */
  resultado: LinhaCmv[]
}

export interface MesEncadeado {
  comp: string
  estoque: EstoqueNcm[]
  origem: OrigemEI
  res: ResultadoCmv | null // null nos meses fechados (mantidos como estão)
  ef: EstoqueNcm[]
  avisos: string[]
}

const proximoMes = (c: string) => {
  const [a, m] = c.split('-').map(Number)
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`
}

/**
 * Encadeia as apurações em ordem: o estoque inicial de cada mês é SEMPRE o estoque final do mês anterior.
 * Só a primeira apuração da empresa tem estoque inicial próprio (inventário de abertura). NCMs novos começam do zero.
 * Meses fechados não são recalculados; se o estoque inicial deles não bate com o final do anterior, vem um aviso.
 */
export function encadearMeses(meses: MesEncadear[]): MesEncadeado[] {
  const ord = [...meses].sort((a, b) => a.comp.localeCompare(b.comp))
  const saida: MesEncadeado[] = []
  let anterior: { comp: string; ef: EstoqueNcm[] } | null = null
  for (const m of ord) {
    const avisos: string[] = []
    if (anterior && proximoMes(anterior.comp) !== m.comp) avisos.push(`Falta a apuração do(s) mês(es) entre ${anterior.comp} e ${m.comp}: o estoque inicial veio do estoque final de ${anterior.comp}.`)
    const estoque = anterior ? anterior.ef : m.estoque
    const origem: OrigemEI = anterior ? 'anterior' : m.estoque.length ? 'manual' : 'nenhum'
    if (m.fechada) {
      if (anterior && !mesmoEstoque(m.estoque, anterior.ef)) avisos.push(`Mês fechado com estoque inicial diferente do estoque final de ${anterior.comp}: reabra para recalcular.`)
      const ef = estoqueFinalDe(m.resultado)
      saida.push({ comp: m.comp, estoque: m.estoque, origem, res: null, ef, avisos })
      anterior = { comp: m.comp, ef }
      continue
    }
    const res = calcularCmv(m.movimento, estoque, m.config)
    const ef = estoqueFinalDe(res.linhas)
    saida.push({ comp: m.comp, estoque, origem, res, ef, avisos })
    anterior = { comp: m.comp, ef }
  }
  return saida
}

// ---------------------------------------------------------------- Produtos vendidos e comprados (kits e vínculos)

export type SituacaoVendido = 'vinculado' | 'sem_compra' | 'negativo' | 'kit' | 'ok' | 'excluido' | 'outra_empresa'

export interface ProdutoVendido {
  /** vendido por outra empresa com o estoque desta (baixa recebida): código e nome de quem vendeu */
  vendidoPor?: string
  chave: string
  cod: string
  desc: string
  ncm: string
  qtd: number
  receita: number
  situacao: SituacaoVendido
  vinculo: Vinculo | null
}

/** Parece kit/combo pela descrição (para conferir o vínculo). */
export const pareceKit = (desc: string) => /\b(kit|kt|combo|conjunto|jogo|pack|c\/\s*\d+|\d+\s*(un|und|unid|unidades|pcs|pecas)\b)/i.test(desc.normalize('NFD').replace(/[̀-ͯ]/g, ''))

/** Todos os produtos vendidos do mês, com a situação do custo (base da tela de kits e vínculos). */
export function produtosVendidos(movimento: MovCmv[], cfg: ConfigCmv, res: ResultadoCmv): ProdutoVendido[] {
  const vinculos = new Map((cfg.vinculos ?? []).map((v) => [v.chave, v]))
  const fora = new Set(cfg.parceirosExcluidos)
  const foraNota = new Set(cfg.notasExcluidas)
  const porNcm = new Map(res.linhas.map((l) => [l.ncm, l]))
  const foraProduto = new Set(cfg.produtosExcluidos ?? [])
  const regras = new Map((cfg.estoqueDeOutra ?? []).map((r) => [r.chave, r]))
  const regraDe = (p: Pick<ProdutoVendido, 'chave' | 'ncm'>) => regras.get(p.chave) ?? regras.get(`N:${p.ncm}`)
  const m = new Map<string, ProdutoVendido>()
  for (const x of movimento) {
    if (fora.has(chaveParceiro(x))) continue
    const kn = chaveNota(x)
    if (kn && (foraNota.has(kn) || cfg.notasMovidas?.[kn])) continue
    const trat = tratamentoCfop(x.cfop, cfg)
    if (trat !== 'venda' && trat !== 'dev_venda') continue
    const k = chaveProdutoVendido(x)
    const sinal = trat === 'venda' ? 1 : -1
    const r = m.get(k) ?? { chave: k, cod: x.cod ?? '', desc: x.desc, ncm: x.ncm, qtd: 0, receita: 0, situacao: 'ok' as SituacaoVendido, vinculo: vinculoDe(x, vinculos) }
    r.qtd += sinal * x.qtd
    r.receita += sinal * x.valor
    m.set(k, r)
  }
  // produtos vendidos por outras empresas com o estoque desta (baixas recebidas): também podem ser vinculados à compra
  for (const b of Object.values(cfg.baixasDeOutras ?? {})) {
    for (const it of b.itens) {
      const k = chaveProdutoVendido({ cod: it.cod, desc: it.desc })
      const r = m.get(k) ?? { chave: k, cod: it.cod ?? '', desc: it.desc, ncm: it.ncm, qtd: 0, receita: 0, situacao: 'ok' as SituacaoVendido, vinculo: vinculoDe({ cod: it.cod, desc: it.desc, ncm: it.ncm }, vinculos), vendidoPor: `${String(b.codigo).padStart(3, '0')} - ${b.nome}` }
      r.qtd += it.qtd
      m.set(k, r)
    }
  }
  return [...m.values()]
    .map((r) => {
      const l = porNcm.get(r.ncm)
      const situacao: SituacaoVendido = foraProduto.has(r.chave) ? 'excluido' : regraDe(r) ? 'outra_empresa' : r.vinculo ? 'vinculado' : !l || l.dispQ <= 0 ? 'sem_compra' : l.negativo ? 'negativo' : pareceKit(r.desc) ? 'kit' : 'ok'
      return { ...r, qtd: r4(r.qtd), receita: r2(r.receita), situacao }
    })
    .sort((a, b) => ORDEM_SITUACAO[a.situacao] - ORDEM_SITUACAO[b.situacao] || b.receita - a.receita)
}
const ORDEM_SITUACAO: Record<SituacaoVendido, number> = { sem_compra: 0, negativo: 1, kit: 2, vinculado: 3, outra_empresa: 4, ok: 5, excluido: 6 }

export interface ProdutoComprado {
  cod: string
  desc: string
  ncm: string
  qtd: number
  custo: number
}

/** Produtos comprados do mês (e NCMs do estoque inicial) para escolher os componentes do vínculo. */
export function produtosComprados(movOriginal: MovCmv[], estoque: EstoqueNcm[], cfg: ConfigCmv): ProdutoComprado[] {
  const movimento = aplicarAjustes(movOriginal, cfg)
  const m = new Map<string, ProdutoComprado>()
  for (const x of movimento) {
    if (tratamentoCfop(x.cfop, cfg) !== 'compra') continue
    const k = `${x.ncm}|${x.cod ?? x.desc}`
    const r = m.get(k) ?? { cod: x.cod ?? '', desc: x.desc, ncm: x.ncm, qtd: 0, custo: 0 }
    r.qtd += x.qtd
    r.custo += custoLiquido(x, cfg)
    m.set(k, r)
  }
  for (const e of estoque) if (![...m.values()].some((p) => p.ncm === e.ncm)) m.set(`${e.ncm}|EI`, { cod: '', desc: `${e.desc || 'Estoque inicial'} (estoque inicial)`, ncm: e.ncm, qtd: e.qtd, custo: e.valor })
  return [...m.values()].map((p) => ({ ...p, qtd: r4(p.qtd), custo: r2(p.custo) })).sort((a, b) => a.desc.localeCompare(b.desc))
}

/** Linhas de uma nota (para levar a outra competência). */
export const linhasDaNota = (movimento: MovCmv[], chave: string) => movimento.filter((m) => chaveNota(m) === chave && !m.arq.startsWith(ARQ_MOVIDA))

/** Movimento de destino com a nota trazida de `origem` (substitui uma cópia anterior da mesma nota). */
export function receberNota(movimento: MovCmv[], linhas: MovCmv[], origem: string): MovCmv[] {
  const chaves = new Set(linhas.map(chaveNota))
  const arq = `${ARQ_MOVIDA}${origem}`
  return [...movimento.filter((m) => !(m.arq === arq && chaves.has(chaveNota(m)))), ...linhas.map((l) => ({ ...l, arq }))]
}

/** Tira do destino a nota trazida de `origem`. */
export const devolverNota = (movimento: MovCmv[], chave: string, origem: string) => movimento.filter((m) => !(m.arq === `${ARQ_MOVIDA}${origem}` && chaveNota(m) === chave))

/** Por que a linha ficou fora do cálculo (mesma ordem do calcularCmv); null quando entra. */
export function motivoFora(m: MovCmv, cfg: ConfigCmv, foraPorCfop?: Map<string, string>): string | null {
  if ((cfg.parceirosExcluidos ?? []).includes(chaveParceiro(m))) return 'Fornecedor/cliente desconsiderado'
  if ((cfg.produtosExcluidos ?? []).includes(chaveProdutoVendido(m))) return 'Produto desconsiderado'
  const kn = chaveNota(m)
  const cedida = kn && !m.ic ? cfg.notasCedidas?.[kn] : null
  if (cedida) return `Nota cedida à empresa ${String(cedida.codigo).padStart(3, '0')} (${cedida.comp.slice(5)}/${cedida.comp.slice(0, 4)})`
  const destino = kn ? cfg.notasMovidas?.[kn] : null
  if (destino) return `Nota levada para ${destino.slice(5)}/${destino.slice(0, 4)}`
  if (kn && cfg.notasExcluidas.includes(kn)) return 'Nota desconsiderada'
  const porCfop = kn ? foraPorCfop?.get(kn) : undefined
  if (porCfop && porCfop !== m.cfop) return `Nota desconsiderada pelo CFOP ${porCfop}`
  if (tratamentoCfop(m.cfop, cfg) === 'neutro') return 'CFOP fora do CMV'
  return null
}

const PALAVRAS_GENERICAS = new Set(['kit', 'kt', 'combo', 'conjunto', 'jogo', 'pack', 'de', 'da', 'do', 'das', 'dos', 'com', 'para', 'por', 'e', 'c', 'em', 'ml', 'un', 'und', 'unid', 'unidades', 'pcs', 'puro', 'natural', '100'])
const semAc = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Termos úteis para buscar o produto comprado a partir da descrição do vendido (sem "kit", "de", "com"...). */
export const termosBusca = (texto: string) => [...new Set(semAc(texto).split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !PALAVRAS_GENERICAS.has(t)))]

/** Produtos comprados que combinam com a busca: quanto mais termos batem, mais acima; o NCM de venda ganha prioridade. */
export function sugerirComprados(comprados: ProdutoComprado[], busca: string, ncmVenda = ''): ProdutoComprado[] {
  const termos = termosBusca(busca)
  const d = busca.replace(/\D/g, '')
  const ncmBusca = d.length >= 4 && d.length === busca.replace(/[\s.]/g, '').length ? d : ''
  return comprados
    .map((p) => {
      const alvo = semAc(`${p.desc} ${p.cod}`)
      let n = termos.filter((t) => alvo.includes(t)).length
      if (ncmBusca && p.ncm.startsWith(ncmBusca)) n += 5
      if (n > 0 && ncmVenda && p.ncm === ncmVenda) n += 0.5
      return { p, n: termos.length || ncmBusca ? n : 1 }
    })
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || a.p.desc.localeCompare(b.p.desc))
    .map((x) => x.p)
}

// ---------------------------------------------------------------- Devoluções de compra sem a compra

/** Compras líquidas negativas: devolveu mais do que comprou no mês (a compra foi desconsiderada, movida ou está em outro mês). */
export const devolucaoMaiorQueCompra = (l: LinhaCmv) => (l.devExcQ ?? 0) > 0 || (l.devExcV ?? 0) > 0.005 || l.liqQ < 0 || l.liqV < -0.005

/**
 * Devoluções de compra que continuam no cálculo enquanto a compra do mesmo fornecedor (com algum NCM em comum) foi
 * desconsiderada, movida ou tirada pelo CFOP. Desconsiderar só a compra deixa a devolução abatendo compras que não estão
 * mais lá — o CMV fica negativo. Devolve: chave da devolução → notas de compra relacionadas.
 */
export function devolucoesSemCompra(movimento: MovCmv[], cfg: ConfigCmv): Map<string, string[]> {
  const notas = resumoNotas(movimento, cfg)
  const fora = (n: ResumoNota) => n.excluida || Boolean(n.movidaPara) || Boolean(n.foraPorCfop) || Boolean(n.cedidaPara)
  const saida = new Map<string, string[]>()
  for (const d of notas) {
    if (d.tratamento !== 'dev_compra' || fora(d)) continue
    const compras = notas.filter((c) => c.tratamento === 'compra' && fora(c) && (c.doc ? c.doc === d.doc : c.nome === d.nome) && c.ncms.some((x) => d.ncms.includes(x)))
    if (compras.length) saida.set(d.chave, compras.map((c) => c.nota))
  }
  return saida
}

// ---------------------------------------------------------------- Sugestões: por que faltou estoque?

/** Linha de compra de outro mês (para sugerir "a compra está em outro mês"). */
export type MovMes = MovCmv & { comp: string }

export type AcaoSugestao =
  | { tipo: 'considerar_nota' | 'desconsiderar_nota'; chave: string; rotulo: string }
  | { tipo: 'aba'; aba: 'estoque' | 'vinculos' | 'cfops' | 'notas'; rotulo: string }
  | { tipo: 'mes'; mes: string; rotulo: string }

export interface Sugestao {
  titulo: string
  texto: string
  acoes: AcaoSugestao[]
}

const mesBR = (c: string) => `${c.slice(5, 7)}/${c.slice(0, 4)}`

/**
 * Prováveis motivos de um NCM ter saído mais do que havia (ou devolvido mais do que comprou), com a ação de correção.
 * O estoque nunca fica negativo no cálculo; estas sugestões explicam o que faltou.
 */
export function sugestoesNcm(
  l: LinhaCmv,
  ctx: { movimento: MovCmv[]; cfg: ConfigCmv; res: ResultadoCmv; outrosMeses: MovMes[]; competencia: string; primeiroMes: boolean },
): Sugestao[] {
  const { movimento, cfg, res, outrosMeses, competencia, primeiroMes } = ctx
  const falta = l.negativo
  const devExc = devolucaoMaiorQueCompra(l)
  if (!falta && !devExc && l.unidades.length < 2) return []
  const out: Sugestao[] = []
  const notas = resumoNotas(movimento, cfg).filter((n) => n.ncms.includes(l.ncm))

  // 1) devolução de compra sem a compra
  if (devExc) {
    const orfas = devolucoesSemCompra(movimento, cfg)
    const devs = notas.filter((n) => n.tratamento === 'dev_compra' && orfas.has(n.chave))
    out.push({
      titulo: 'Devolução de compra maior que o estoque',
      texto:
        `Foram devolvidas ${(l.devCompQ + (l.devExcQ ?? 0)).toLocaleString('pt-BR')} un., mas só havia ${(l.eiQ + l.compQ).toLocaleString('pt-BR')} un. (estoque inicial + compras). ` +
        `O excedente (${(l.devExcQ ?? 0).toLocaleString('pt-BR')} un.) ficou fora do cálculo para não gerar estoque negativo.` +
        (devs.length ? ` A compra destas devoluções está fora do cálculo: ${devs.map((d) => `devolução NF ${d.nota} ↔ compra NF ${orfas.get(d.chave)!.join(', ')}`).join('; ')}.` : ''),
      acoes: devs.map((d) => ({ tipo: 'desconsiderar_nota' as const, chave: d.chave, rotulo: `Desconsiderar a devolução NF ${d.nota}` })),
    })
  }

  if (falta) {
    const semQ = l.semEstoqueQ ?? Math.max(0, l.saidaQ - l.dispQ)
    // 2) compras deste NCM que estão fora do cálculo
    const comprasFora = notas.filter((n) => n.tratamento === 'compra' && (n.excluida || n.movidaPara || n.foraPorCfop))
    for (const n of comprasFora) {
      out.push({
        titulo: `Compra NF ${n.nota} está fora do cálculo`,
        texto: n.foraPorCfop
          ? `A nota de ${n.nome} saiu porque o CFOP ${n.foraPorCfop} está como "Não considerar".`
          : n.movidaPara
            ? `A nota de ${n.nome} foi levada para ${mesBR(n.movidaPara)}.`
            : `A nota de ${n.nome} (${n.qtd.toLocaleString('pt-BR')} un.) foi desconsiderada.`,
        acoes: n.foraPorCfop
          ? [{ tipo: 'aba', aba: 'cfops', rotulo: 'Abrir CFOPs' }]
          : n.movidaPara
            ? [{ tipo: 'aba', aba: 'notas', rotulo: 'Abrir notas (desfazer)' }]
            : [{ tipo: 'considerar_nota', chave: n.chave, rotulo: `Considerar a NF ${n.nota}` }],
      })
    }
    // 3) compras do mesmo NCM em outros meses
    const porMes = new Map<string, { notas: Set<string>; qtd: number }>()
    for (const m of outrosMeses) {
      if (m.ncm !== l.ncm || m.comp === competencia || tratamentoCfop(m.cfop, cfg) !== 'compra') continue
      const x = porMes.get(m.comp) ?? { notas: new Set<string>(), qtd: 0 }
      if (m.nota) x.notas.add(`NF ${m.nota} (${m.nome.slice(0, 30)})`)
      x.qtd += m.qtd
      porMes.set(m.comp, x)
    }
    const meses = [...porMes.keys()].sort()
    const depois = meses.filter((c) => c > competencia)
    const antes = meses.filter((c) => c < competencia)
    if (depois.length) {
      const c = depois[0]
      const x = porMes.get(c)!
      out.push({
        titulo: `Há compra deste NCM em ${mesBR(c)}`,
        texto: `${x.qtd.toLocaleString('pt-BR')} un. compradas em ${mesBR(c)} (${[...x.notas].slice(0, 3).join(', ')}). Se a mercadoria chegou antes da escrituração, abra ${mesBR(c)} e use "Mover" na aba Notas para considerar a nota em ${mesBR(competencia)}.`,
        acoes: [{ tipo: 'mes', mes: c, rotulo: `Abrir ${mesBR(c)}` }],
      })
    }
    if (!antes.length && primeiroMes && l.eiQ === 0) {
      out.push({
        titulo: 'Primeira apuração sem estoque inicial',
        texto: `Este é o primeiro mês apurado e o NCM não tem estoque inicial. Se havia mercadoria no fim do mês anterior, informe o inventário de abertura na aba Estoque inicial.`,
        acoes: [{ tipo: 'aba', aba: 'estoque', rotulo: 'Abrir Estoque inicial' }],
      })
    } else if (l.eiQ === 0 && !primeiroMes) {
      out.push({
        titulo: 'Estoque inicial zerado',
        texto: `O mês anterior terminou sem saldo deste NCM. Confira se as compras dos meses anteriores foram importadas e se não há nota desconsiderada lá. Se havia mercadoria antes da primeira apuração, informe-a no estoque inicial do primeiro mês apurado.`,
        acoes: [],
      })
    }
    // 4) produtos vendidos que podem ser kit ou ter NCM diferente do comprado
    const vendidos = produtosVendidos(movimento, cfg, res).filter((p) => p.ncm === l.ncm && !p.vinculo && p.situacao !== 'excluido')
    if (vendidos.length) {
      const kits = vendidos.filter((p) => pareceKit(p.desc))
      out.push({
        titulo: kits.length ? 'Produto vendido parece kit' : 'Produto vendido pode ter outro NCM na compra',
        texto: `${vendidos
          .slice(0, 4)
          .map((p) => `${p.desc.slice(0, 45)} (${p.qtd.toLocaleString('pt-BR')} un.)`)
          .join('; ')}. ${kits.length ? 'Se cada venda leva mais de uma unidade, vincule os componentes com a quantidade.' : 'Se o mesmo produto foi comprado com outro NCM, vincule a venda ao NCM da compra.'} Se o produto não terá entrada, desconsidere-o.`,
        acoes: [{ tipo: 'aba', aba: 'vinculos', rotulo: 'Abrir Kits e vínculos' }],
      })
    }
    // 5) entradas do NCM em CFOP fora do CMV
    const neutras = new Map<string, number>()
    for (const m of movimento) if (m.t === 'E' && m.ncm === l.ncm && tratamentoCfop(m.cfop, cfg) === 'neutro') neutras.set(m.cfop, (neutras.get(m.cfop) ?? 0) + m.qtd)
    if (neutras.size) {
      out.push({
        titulo: 'Entradas deste NCM em CFOPs fora do CMV',
        texto: `${[...neutras].map(([c, q]) => `CFOP ${c}: ${q.toLocaleString('pt-BR')} un.`).join('; ')}. Retornos de remessa/marketplace não são compra; se algum desses CFOPs for compra de fato, mude o tratamento.`,
        acoes: [{ tipo: 'aba', aba: 'cfops', rotulo: 'Abrir CFOPs' }],
      })
    }
    if (!out.some((s) => s.acoes.length)) {
      out.push({
        titulo: 'Saída sem estoque',
        texto: `Saíram ${semQ.toLocaleString('pt-BR')} un. além do disponível. O estoque foi zerado (não fica negativo) e o CMV ficou limitado ao custo disponível.`,
        acoes: [],
      })
    }
  }
  if (l.unidades.length > 1) {
    out.push({
      titulo: 'Unidades diferentes no mesmo NCM',
      texto: `${l.unidades.join(', ')}: quantidades em caixa e em unidade somam no mesmo custo médio. Se a compra é em caixa e a venda em unidade, use um vínculo com o fator de conversão.`,
      acoes: [{ tipo: 'aba', aba: 'vinculos', rotulo: 'Abrir Kits e vínculos' }],
    })
  }
  return out
}

// ---------------------------------------------------------------- Conferência do mês (inconsistências)

export type GravidadePendencia = 'erro' | 'atencao'

export interface Pendencia {
  id: string
  gravidade: GravidadePendencia
  titulo: string
  detalhe: string
  /** NCMs envolvidos (clique abre o detalhamento) */
  ncms: string[]
  /** aba que resolve */
  aba: 'resultado' | 'vinculos' | 'notas' | 'cfops' | 'estoque' | 'arquivos'
  /** ação automática de correção */
  acao?: 'corrigir_intercompany'
}

/** Inconsistências do mês: o que impede o CMV de ficar certo (erro) e o que vale conferir (atenção). */
export function conferirMes(
  res: ResultadoCmv,
  movimento: MovCmv[],
  cfg: ConfigCmv,
  extra: {
    arquivos: ArquivoCmv[]
    eiDiferenteDoAnterior?: boolean
    mesFaltando?: string | null
    paresIntercompany?: { nota: string; problema: 'falta_no_destino' | 'falta_na_origem'; empresa: EmpresaIntercompany }[]
    /** empresas donas do estoque cujas baixas gravadas não batem com as vendas deste mês */
    baixasDesatualizadas?: { codigo: number; nome: string }[]
  },
): Pendencia[] {
  const out: Pendencia[] = []
  const q = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })
  const r = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  const temE = extra.arquivos.some((a) => a.t === 'E') || movimento.some((m) => m.t === 'E')
  const temS = extra.arquivos.some((a) => a.t === 'S') || movimento.some((m) => m.t === 'S')

  if (!movimento.length) out.push({ id: 'sem_arquivos', gravidade: 'erro', titulo: 'Mês sem relatórios importados', detalhe: 'Importe o Registro de Entradas e o Registro de Saídas detalhados do mês.', ncms: [], aba: 'arquivos' })
  else if (!temE || !temS)
    out.push({
      id: 'falta_registro',
      gravidade: 'erro',
      titulo: `Falta o Registro de ${temE ? 'Saídas' : 'Entradas'}`,
      detalhe: `Só o registro de ${temE ? 'entradas' : 'saídas'} foi importado neste mês: o CMV fica ${temE ? 'zerado (sem vendas)' : 'sem as compras'}.`,
      ncms: [],
      aba: 'arquivos',
    })
  if (extra.mesFaltando) out.push({ id: 'mes_faltando', gravidade: 'erro', titulo: 'Mês anterior não apurado', detalhe: `Falta a apuração de ${extra.mesFaltando}: o estoque inicial veio de um mês mais antigo.`, ncms: [], aba: 'arquivos' })
  if (extra.eiDiferenteDoAnterior) out.push({ id: 'ei_diferente', gravidade: 'erro', titulo: 'Estoque inicial diferente do final do mês anterior', detalhe: 'O mês anterior foi alterado depois desta apuração. Salve para atualizar (ou use "Conferir e recalcular a sequência").', ncms: [], aba: 'estoque' })

  const pares = extra.paresIntercompany ?? []
  if (pares.length)
    out.push({
      id: 'intercompany_par',
      gravidade: 'erro',
      titulo: 'Nota intercompany fora de par entre as empresas',
      detalhe: pares
        .map((p) =>
          p.problema === 'falta_no_destino'
            ? `NF ${p.nota} está cedida à empresa ${String(p.empresa.codigo).padStart(3, '0')} (${p.empresa.comp.slice(5)}/${p.empresa.comp.slice(0, 4)}), mas não chegou lá — não conta em nenhuma das duas`
            : `NF ${p.nota} foi trazida da empresa ${String(p.empresa.codigo).padStart(3, '0')}, mas continua no CMV de lá — conta duas vezes`,
        )
        .join('; ') + '. Use Corrigir para acertar as duas empresas.',
      ncms: [],
      aba: 'notas',
      acao: 'corrigir_intercompany',
    })
  if (extra.baixasDesatualizadas?.length)
    out.push({
      id: 'intercompany_baixa',
      gravidade: 'erro',
      titulo: 'Baixa de estoque na outra empresa desatualizada',
      detalhe: `As vendas deste mês com estoque de ${extra.baixasDesatualizadas.map((e) => `${String(e.codigo).padStart(3, '0')} - ${e.nome}`).join(', ')} não batem com a baixa gravada lá (o CMV de lá está errado). Use Corrigir para atualizar a outra empresa.`,
      ncms: [],
      aba: 'vinculos',
      acao: 'corrigir_intercompany',
    })
  for (const b of Object.values(res.baixasParaOutras ?? {}))
    out.push({
      id: `vendas_outra_${b.codigo}`,
      gravidade: 'atencao',
      titulo: `Vendas com estoque da empresa ${String(b.codigo).padStart(3, '0')}`,
      detalhe: `${b.itens.reduce((s, i) => s + i.qtd, 0).toLocaleString('pt-BR')} un. vendidas aqui saem do estoque de ${b.nome}: aqui fica só a receita; a baixa e o CMV estão lá. Fiscal: a mercadoria precisa ter vindo de lá com nota (venda entre as empresas ou venda à ordem).`,
      ncms: b.itens.map((i) => i.ncm),
      aba: 'vinculos',
    })
  for (const b of Object.values(cfg.baixasDeOutras ?? {}))
    if (b.itens.length)
      out.push({
        id: `baixas_de_${b.codigo}`,
        gravidade: 'atencao',
        titulo: `Baixas de vendas feitas pela empresa ${String(b.codigo).padStart(3, '0')}`,
        detalhe: `${b.itens.reduce((s, i) => s + i.qtd, 0).toLocaleString('pt-BR')} un. vendidas por ${b.nome} com o estoque desta empresa: baixadas aqui pelo custo médio (o CMV fica aqui; a receita, lá).`,
        ncms: b.itens.map((i) => i.ncm),
        aba: 'resultado',
      })
  const ic = notasRecebidas(movimento).size + Object.keys(cfg.notasCedidas ?? {}).length
  if (ic)
    out.push({
      id: 'intercompany_fiscal',
      gravidade: 'atencao',
      titulo: `${ic} nota(s) intercompany neste mês`,
      detalhe: 'Mercadoria comprada por uma empresa e vendida por outra: para estar correto no fiscal, emita a NF de venda entre as empresas (CFOP 5102/6102). Com essa NF importada nos registros, a calculadora trata sozinha e a cessão pode ser desfeita.',
      ncms: [],
      aba: 'notas',
    })
  const neg = res.linhas.filter((l) => l.negativo)
  if (neg.length)
    out.push({
      id: 'saida_sem_estoque',
      gravidade: 'erro',
      titulo: `${neg.length} NCM(s) venderam mais do que havia em estoque`,
      detalhe: `${q(neg.reduce((s, l) => s + (l.semEstoqueQ ?? 0), 0))} un. saíram sem estoque. O estoque foi zerado (não fica negativo) e o CMV desses NCMs ficou limitado ao custo disponível — provavelmente está menor do que o real. Clique no NCM para ver os prováveis motivos.`,
      ncms: neg.map((l) => l.ncm),
      aba: 'resultado',
    })
  const dev = res.linhas.filter((l) => devolucaoMaiorQueCompra(l))
  const orfas = devolucoesSemCompra(movimento, cfg)
  if (dev.length || orfas.size)
    out.push({
      id: 'devolucao_sem_compra',
      gravidade: 'erro',
      titulo: 'Devolução de compra sem a compra correspondente',
      detalhe:
        `${dev.length} NCM(s) com devolução maior que o estoque` +
        (dev.length ? ` (${r(dev.reduce((s, l) => s + (l.devExcV ?? 0), 0))} ficaram fora do cálculo)` : '') +
        (orfas.size ? `; ${orfas.size} devolução(ões) com a compra desconsiderada/movida (${[...orfas.values()].flat().map((n) => `NF ${n}`).join(', ')}).` : '.'),
      ncms: dev.map((l) => l.ncm),
      aba: orfas.size ? 'notas' : 'resultado',
    })
  const vendidos = produtosVendidos(movimento, cfg, res)
  const semCusto = vendidos.filter((p) => p.situacao === 'sem_compra')
  if (semCusto.length)
    out.push({
      id: 'vendido_sem_custo',
      gravidade: 'erro',
      titulo: `${semCusto.length} produto(s) vendido(s) sem custo no NCM`,
      detalhe: `${semCusto
        .slice(0, 3)
        .map((p) => p.desc.slice(0, 40))
        .join('; ')}${semCusto.length > 3 ? '…' : ''}. Vincule ao NCM comprado (kit ou NCM diferente) ou desconsidere o produto.`,
      ncms: [...new Set(semCusto.map((p) => p.ncm))],
      aba: 'vinculos',
    })
  const kits = vendidos.filter((p) => p.situacao === 'kit')
  if (kits.length)
    out.push({
      id: 'kit_sem_vinculo',
      gravidade: 'atencao',
      titulo: `${kits.length} produto(s) vendido(s) parecem kit e não têm vínculo`,
      detalhe: `${kits
        .slice(0, 3)
        .map((p) => p.desc.slice(0, 40))
        .join('; ')}. Sem vínculo, cada venda baixa 1 unidade do NCM.`,
      ncms: [...new Set(kits.map((p) => p.ncm))],
      aba: 'vinculos',
    })
  const unid = res.linhas.filter((l) => l.unidades.length > 1)
  if (unid.length)
    out.push({
      id: 'unidades',
      gravidade: 'atencao',
      titulo: `${unid.length} NCM(s) com unidades diferentes`,
      detalhe: `Caixa, peça e unidade somadas no mesmo custo médio (${unid
        .slice(0, 3)
        .map((l) => `${l.ncm}: ${l.unidades.join('/')}`)
        .join('; ')}). Confira se a compra e a venda estão na mesma unidade.`,
      ncms: unid.map((l) => l.ncm),
      aba: 'resultado',
    })
  const abaixo = res.linhas.filter((l) => l.receita > 0 && l.cmv > l.receita)
  if (abaixo.length)
    out.push({
      id: 'abaixo_custo',
      gravidade: 'atencao',
      titulo: `${abaixo.length} NCM(s) com CMV maior que a receita`,
      detalhe: 'Venda abaixo do custo: pode ser promoção, mas também kit sem vínculo, unidade errada ou compra com valor alto.',
      ncms: abaixo.map((l) => l.ncm),
      aba: 'resultado',
    })
  const semNcm = movimento.filter((m) => m.ncm === 'SEM NCM' && !motivoFora(m, cfg))
  if (semNcm.length)
    out.push({ id: 'sem_ncm', gravidade: 'atencao', titulo: `${semNcm.reduce((s, m) => s + m.n, 0)} item(ns) sem NCM`, detalhe: 'Itens sem NCM no relatório ficaram agrupados em "SEM NCM". Corrija o cadastro do produto no sistema e reimporte.', ncms: ['SEM NCM'], aba: 'resultado' })
  return out
}

/** Pendências que dá para contar só com o resultado gravado (visão mensal). */
export const pendenciasDoResultado = (linhas: LinhaCmv[]) =>
  linhas.filter((l) => l.negativo || devolucaoMaiorQueCompra(l)).length

// ---------------------------------------------------------------- Nota intercompany (comprada por uma empresa, vendida por outra)

/** Linhas da nota de compra na empresa de origem (para levar à empresa que vendeu). */
export const linhasParaCeder = (movimento: MovCmv[], chave: string) => movimento.filter((m) => chaveNota(m) === chave && !m.ic && !m.arq.startsWith(ARQ_MOVIDA))

/**
 * Movimento da empresa destino com a nota trazida da origem. Entra sem crédito de ICMS/PIS/COFINS (a NF não está no nome dela:
 * todos os tributos ficam no custo). Substitui uma cópia anterior da mesma nota vinda da mesma origem.
 */
export function receberIntercompany(movimento: MovCmv[], linhas: MovCmv[], origem: EmpresaIntercompany): MovCmv[] {
  const arq = `${ARQ_IC}${origem.cliente}:${origem.comp}`
  const chaves = new Set(linhas.map(chaveNota))
  return [
    ...movimento.filter((m) => !(m.arq === arq && chaves.has(chaveNota(m)))),
    ...linhas.map((l) => ({ ...l, arq, ic: origem, icms: 0, pis: 0, cofins: 0 })),
  ]
}

/** Tira da empresa destino a nota trazida da origem. */
export const removerIntercompany = (movimento: MovCmv[], chave: string, origem: Pick<EmpresaIntercompany, 'cliente' | 'comp'>) =>
  movimento.filter((m) => !(m.arq === `${ARQ_IC}${origem.cliente}:${origem.comp}` && chaveNota(m) === chave))

/** Notas recebidas de outras empresas neste movimento (chave → origem). */
export function notasRecebidas(movimento: MovCmv[]): Map<string, EmpresaIntercompany> {
  const m = new Map<string, EmpresaIntercompany>()
  for (const x of movimento) if (x.ic) m.set(chaveNota(x), x.ic)
  return m
}

/**
 * Confere o par intercompany: cada nota cedida aqui tem que estar recebida na outra empresa (e vice-versa), para a nota contar
 * uma única vez. `outro(cliente, comp)` devolve o movimento e a configuração da outra empresa naquele mês (ou null se não houver).
 */
export function conferirParIntercompany(
  aqui: { cliente: string; comp: string; movimento: MovCmv[]; cfg: ConfigCmv },
  outro: (cliente: string, comp: string) => { movimento: MovCmv[]; cfg: ConfigCmv } | null,
): { chave: string; nota: string; problema: 'falta_no_destino' | 'falta_na_origem'; empresa: EmpresaIntercompany }[] {
  const out: { chave: string; nota: string; problema: 'falta_no_destino' | 'falta_na_origem'; empresa: EmpresaIntercompany }[] = []
  for (const [chave, dest] of Object.entries(aqui.cfg.notasCedidas ?? {})) {
    const o = outro(dest.cliente, dest.comp)
    const ok = o?.movimento.some((m) => chaveNota(m) === chave && m.ic?.cliente === aqui.cliente && m.ic.comp === aqui.comp)
    if (!ok) out.push({ chave, nota: chave.split('|')[1], problema: 'falta_no_destino', empresa: dest })
  }
  for (const [chave, orig] of notasRecebidas(aqui.movimento)) {
    const o = outro(orig.cliente, orig.comp)
    // só é erro se a nota continua contando na origem (contada duas vezes)
    const continuaLa = o?.movimento.some((m) => chaveNota(m) === chave && !m.ic)
    const ced = o?.cfg.notasCedidas?.[chave]
    if (continuaLa && (!ced || ced.cliente !== aqui.cliente || ced.comp !== aqui.comp)) out.push({ chave, nota: chave.split('|')[1], problema: 'falta_na_origem', empresa: orig })
  }
  return out
}
