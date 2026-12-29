// Cálculos do módulo Impressão 3D: custo médio, estoque, CMV, DRE, retorno e precificação.
// Funções puras (sem banco), testadas em calculos.test.ts.
import type { BaseI3D, Canal, Compra, CompraItem, ConfigI3D, Equipamento, Impressao, Projeto, TipoImpressao, Venda } from './tipos'

const r2 = (v: number) => Math.round(v * 100) / 100
const quase0 = (v: number) => Math.abs(v) < 1e-9

// ---------------------------------------------------------------- compras

/** Custo de cada linha da compra já com o frete e o desconto rateados pelo valor (ou pela quantidade, se tudo for zero). */
export function custoDasLinhas(compra: Pick<Compra, 'frete' | 'desconto'>, itens: Pick<CompraItem, 'id' | 'valor' | 'quantidade'>[]) {
  const extra = (compra.frete || 0) - (compra.desconto || 0)
  const totalValor = itens.reduce((s, i) => s + i.valor, 0)
  const totalQtd = itens.reduce((s, i) => s + i.quantidade, 0)
  const mapa = new Map<string, number>()
  for (const i of itens) {
    const peso = totalValor > 0 ? i.valor / totalValor : totalQtd > 0 ? i.quantidade / totalQtd : 0
    mapa.set(i.id, Math.max(0, i.valor + extra * peso))
  }
  return mapa
}

export function totalDaCompra(compra: Pick<Compra, 'frete' | 'desconto'>, itens: Pick<CompraItem, 'valor'>[]) {
  return r2(Math.max(0, itens.reduce((s, i) => s + i.valor, 0) + (compra.frete || 0) - (compra.desconto || 0)))
}

// ---------------------------------------------------------------- estoque de materiais (custo médio móvel)

export interface Movimento {
  data: string
  tipo: 'entrada' | 'saida'
  quantidade: number
  /** valor do movimento (entrada: custo pago; saída: custo médio × quantidade) */
  valor: number
  /** compra ou impressão de origem */
  origem: string
  saldo: number
  saldoValor: number
  custoMedio: number
}

export interface PosicaoMaterial {
  saldo: number
  valor: number
  /** custo médio por unidade (R$/g no filamento); último conhecido se o saldo zerou */
  custoMedio: number | null
  entradas: number
  saidas: number
  /** consumo maior que o comprado (falta lançar compra) */
  negativo: boolean
  movimentos: Movimento[]
}

export interface Estoque {
  materiais: Map<string, PosicaoMaterial>
  /** custo de material de cada impressão (id → R$) */
  custoImpressao: Map<string, number>
  /** impressões que consumiram material sem custo conhecido */
  semCusto: Set<string>
}

export function calcularEstoque(b: Pick<BaseI3D, 'materiais' | 'compras' | 'compraItens' | 'impressoes' | 'impressaoMateriais'>): Estoque {
  type Ev = { data: string; ordem: number; criado: string; material: string; tipo: 'entrada' | 'saida'; qtd: number; valor: number; origem: string; ref?: string }
  const eventos: Ev[] = []
  const compras = new Map(b.compras.map((c) => [c.id, c]))
  const porCompra = new Map<string, CompraItem[]>()
  for (const i of b.compraItens) porCompra.set(i.compra_id, [...(porCompra.get(i.compra_id) ?? []), i])
  for (const [id, itens] of porCompra) {
    const c = compras.get(id)
    if (!c) continue
    const custos = custoDasLinhas(c, itens)
    for (const i of itens) eventos.push({ data: c.data, ordem: 0, criado: c.criado_em ?? '', material: i.material_id, tipo: 'entrada', qtd: i.quantidade, valor: custos.get(i.id) ?? i.valor, origem: c.id })
  }
  const impressoes = new Map(b.impressoes.map((i) => [i.id, i]))
  for (const m of b.impressaoMateriais) {
    const imp = impressoes.get(m.impressao_id)
    if (!imp) continue
    eventos.push({ data: imp.data, ordem: 1, criado: imp.criado_em ?? '', material: m.material_id, tipo: 'saida', qtd: m.quantidade, valor: 0, origem: imp.id, ref: m.id })
  }
  // no mesmo dia, as compras entram antes do consumo
  eventos.sort((a, b) => a.data.localeCompare(b.data) || a.ordem - b.ordem || a.criado.localeCompare(b.criado))

  const materiais = new Map<string, PosicaoMaterial>()
  for (const m of b.materiais) materiais.set(m.id, { saldo: 0, valor: 0, custoMedio: null, entradas: 0, saidas: 0, negativo: false, movimentos: [] })
  const custoImpressao = new Map<string, number>()
  const semCusto = new Set<string>()
  // consumo sem custo (impressão antes de qualquer compra): recebe o custo da próxima compra do material
  const pendentes = new Map<string, { origem: string; qtd: number; mov: Movimento }[]>()

  for (const e of eventos) {
    let p = materiais.get(e.material)
    if (!p) {
      p = { saldo: 0, valor: 0, custoMedio: null, entradas: 0, saidas: 0, negativo: false, movimentos: [] }
      materiais.set(e.material, p)
    }
    let valor = e.valor
    if (e.tipo === 'entrada') {
      p.entradas += e.qtd
      const unit = e.qtd > 0 ? e.valor / e.qtd : 0
      for (const pend of pendentes.get(e.material) ?? []) {
        const v = pend.qtd * unit
        pend.mov.valor = v
        custoImpressao.set(pend.origem, (custoImpressao.get(pend.origem) ?? 0) + v)
        semCusto.delete(pend.origem)
      }
      pendentes.delete(e.material)
      if (p.saldo < 0) {
        // havia consumo sem compra: a entrada cobre o buraco ao custo novo
        p.saldo += e.qtd
        p.valor = p.saldo > 0 ? (p.saldo * e.valor) / e.qtd : 0
      } else {
        p.saldo += e.qtd
        p.valor += e.valor
      }
      p.custoMedio = e.qtd > 0 ? (p.saldo > 0 ? p.valor / p.saldo : e.valor / e.qtd) : p.custoMedio
    } else {
      p.saidas += e.qtd
      const cm = p.custoMedio
      if (cm === null) semCusto.add(e.origem)
      valor = (cm ?? 0) * e.qtd
      p.saldo -= e.qtd
      p.valor -= valor
      if (p.saldo <= 1e-9) {
        if (p.saldo < -1e-6) p.negativo = true
        p.valor = 0
      }
      custoImpressao.set(e.origem, (custoImpressao.get(e.origem) ?? 0) + valor)
    }
    if (quase0(p.saldo)) p.saldo = 0
    const mov: Movimento = { data: e.data, tipo: e.tipo, quantidade: e.qtd, valor, origem: e.origem, saldo: p.saldo, saldoValor: p.valor, custoMedio: p.custoMedio ?? 0 }
    p.movimentos.push(mov)
    if (e.tipo === 'saida' && p.custoMedio === null) pendentes.set(e.material, [...(pendentes.get(e.material) ?? []), { origem: e.origem, qtd: e.qtd, mov }])
  }
  for (const p of materiais.values()) p.valor = Math.max(0, p.valor)
  return { materiais, custoImpressao, semCusto }
}

// ---------------------------------------------------------------- projetos

/** Custo médio do filamento em estoque (todas as cores), usado para as cores que só são escolhidas na impressão. */
export function custoMedioFilamentos(materiais: BaseI3D['materiais'] | undefined, estoque: Estoque) {
  const fil = materiais ? new Set(materiais.filter((m) => m.categoria === 'filamento').map((m) => m.id)) : null
  let saldo = 0
  let valor = 0
  for (const [id, p] of estoque.materiais) {
    if (fil && !fil.has(id)) continue
    if (p.saldo > 0) {
      saldo += p.saldo
      valor += p.valor
    }
  }
  if (saldo > 0) return valor / saldo
  // sem saldo: média dos custos médios conhecidos
  const cms = [...estoque.materiais].filter(([id, p]) => (!fil || fil.has(id)) && p.custoMedio !== null).map(([, p]) => p.custoMedio!)
  return cms.length ? cms.reduce((s, v) => s + v, 0) / cms.length : null
}

/** Custo estimado de material de UMA impressão do projeto, pelo custo médio atual. Cores sem filamento definido usam o custo médio do filamento em estoque.
 * Projeto de montar: custo de UM produto = soma, por parte, do custo da mesa ÷ peças por mesa × quantas o produto leva. */
export function custoMaterialProjeto(projetoId: string, b: Pick<BaseI3D, 'projetoMateriais'> & Partial<Pick<BaseI3D, 'materiais' | 'partes'>>, estoque: Estoque) {
  let total = 0
  let completo = true
  let mediaGeral: number | null | undefined
  const partes = new Map((b.partes ?? []).filter((p) => p.projeto_id === projetoId).map((p) => [p.id, p]))
  for (const pm of b.projetoMateriais) {
    if (pm.projeto_id !== projetoId) continue
    let fator = 1
    if (partes.size) {
      const parte = pm.parte_id ? partes.get(pm.parte_id) : undefined
      if (!parte) continue
      fator = parte.por_produto / (parte.pecas_por_mesa || 1)
    }
    let cm: number | null | undefined
    if (pm.material_id) cm = estoque.materiais.get(pm.material_id)?.custoMedio
    else {
      if (mediaGeral === undefined) mediaGeral = custoMedioFilamentos(b.materiais, estoque)
      cm = mediaGeral
    }
    if (cm === null || cm === undefined) completo = false
    else total += cm * pm.quantidade * fator
  }
  return { porImpressao: total, completo }
}

/** Partes de um projeto de montar, na ordem. */
export const partesDoProjeto = (projetoId: string, b: Partial<Pick<BaseI3D, 'partes'>>) => (b.partes ?? []).filter((p) => p.projeto_id === projetoId).sort((a, c) => a.ordem - c.ordem)

/** Custo de material de UMA peça do projeto: custo médio das peças prontas ou, sem produção, a estimativa pelo filamento. */
export function custoPecaProjeto(projetoId: string, b: Pick<BaseI3D, 'projetoMateriais' | 'projetos'> & Partial<Pick<BaseI3D, 'materiais' | 'partes'>>, estoque: Estoque, produtos?: Produtos) {
  const pronto = produtos?.projetos.get(projetoId)?.custoMedio
  if (pronto !== null && pronto !== undefined) return pronto
  const un = b.projetos.find((p) => p.id === projetoId)?.unidades_por_impressao || 1
  return custoMaterialProjeto(projetoId, b, estoque).porImpressao / un
}

/** Custo, tempo e acabamento de UM kit (soma dos componentes) e quantos kits dá para montar com as peças prontas. */
export function resumoKit(kitId: string, b: Pick<BaseI3D, 'kitItens' | 'projetos' | 'projetoMateriais'> & Partial<Pick<BaseI3D, 'materiais' | 'partes'>>, estoque: Estoque, produtos?: Produtos) {
  let custo = 0
  let minutos = 0
  let posProcesso = 0
  let montaveis = Infinity
  const itens = b.kitItens.filter((k) => k.kit_id === kitId)
  for (const k of itens) {
    const p = b.projetos.find((x) => x.id === k.projeto_id)
    custo += custoPecaProjeto(k.projeto_id, b, estoque, produtos) * k.quantidade
    if (p) {
      minutos += ((p.tempo_min ?? 0) / (p.unidades_por_impressao || 1)) * k.quantidade
      posProcesso += p.pos_processo_min * k.quantidade
    }
    montaveis = Math.min(montaveis, Math.floor(Math.max(0, produtos?.projetos.get(k.projeto_id)?.saldo ?? 0) / k.quantidade))
  }
  return { custo, minutos, posProcesso, montaveis: itens.length && Number.isFinite(montaveis) ? montaveis : 0, itens }
}

/** Gramas de filamento de uma impressão do projeto (projeto de montar: de UM produto, somando as partes). */
export function gramasProjeto(projetoId: string, b: Pick<BaseI3D, 'projetoMateriais' | 'materiais'> & Partial<Pick<BaseI3D, 'partes'>>) {
  const filamentos = new Set(b.materiais.filter((m) => m.categoria === 'filamento').map((m) => m.id))
  const partes = new Map(partesDoProjeto(projetoId, b).map((p) => [p.id, p]))
  return b.projetoMateriais
    .filter((pm) => pm.projeto_id === projetoId && (!pm.material_id || filamentos.has(pm.material_id)))
    .reduce((s, pm) => {
      if (!partes.size) return s + pm.quantidade
      const parte = pm.parte_id ? partes.get(pm.parte_id) : undefined
      return parte ? s + (pm.quantidade * parte.por_produto) / (parte.pecas_por_mesa || 1) : s
    }, 0)
}

// ---------------------------------------------------------------- tipo de cada impressão

/** Tipo da impressão: pelo cadastro (tipo_id) ou, em registros antigos, pela chave em "resultado". */
export function tipoImpressao(i: Pick<Impressao, 'tipo_id' | 'resultado'>, tipos: TipoImpressao[]): TipoImpressao {
  const t = (i.tipo_id && tipos.find((x) => x.id === i.tipo_id)) || tipos.find((x) => x.chave && x.chave === i.resultado)
  if (t) return t
  const ok = i.resultado === 'ok' || (!i.tipo_id && !i.resultado)
  const nomes: Record<string, string> = { ok: 'Para vender', falha: 'Falhou', teste: 'Teste / descarte', uso_proprio: 'Uso próprio' }
  return { id: i.tipo_id ?? '', nome: nomes[i.resultado ?? 'ok'] ?? 'Outro', vende: ok, conta_custo: true, chave: i.resultado, ordem: 0, ativo: true }
}

/** Linha da DRE onde entra o filamento de um tipo que não vende. */
export const rotuloDreTipo = (t: TipoImpressao) => (t.chave === 'falha' ? 'Perdas com falhas de impressão' : `${t.nome} (filamento)`)

// ---------------------------------------------------------------- produtos prontos (estoque de peças) e CMV

export interface PosicaoProduto {
  produzido: number
  vendido: number
  saldo: number
  valor: number
  custoMedio: number | null
}

/** Partes impressas de projetos de montar, ainda não montadas num produto. */
export interface PosicaoParte {
  produzido: number
  saldo: number
  valor: number
}

export interface Produtos {
  projetos: Map<string, PosicaoProduto>
  /** estoque de partes aguardando montagem (id da parte → posição) */
  partes: Map<string, PosicaoParte>
  /** custo de cada item vendido (id do item → R$) */
  cmvItem: Map<string, number>
  /** itens vendidos sem peça produzida antes: custo pela estimativa do projeto */
  estimados: Set<string>
}

export function calcularProdutos(b: Pick<BaseI3D, 'impressoes' | 'vendas' | 'vendaItens' | 'projetos' | 'projetoMateriais' | 'kitItens' | 'tiposImpressao'> & Partial<Pick<BaseI3D, 'materiais' | 'partes'>>, estoque: Estoque): Produtos {
  type Ev = { data: string; ordem: number; criado: string; projeto: string; tipo: 'entrada' | 'saida'; qtd: number; valor: number; ref: string; parte?: string }
  const ev: Ev[] = []
  const todasPartes = new Map((b.partes ?? []).map((p) => [p.id, p]))
  for (const i of b.impressoes) {
    if (!tipoImpressao(i, b.tiposImpressao).vende || !i.projeto_id || i.quantidade <= 0) continue
    const parte = i.parte_id && todasPartes.get(i.parte_id)?.projeto_id === i.projeto_id ? i.parte_id : undefined
    ev.push({ data: i.data, ordem: 0, criado: i.criado_em ?? '', projeto: i.projeto_id, tipo: 'entrada', qtd: i.quantidade, valor: estoque.custoImpressao.get(i.id) ?? 0, ref: i.id, parte })
  }
  const vendas = new Map(b.vendas.map((v) => [v.id, v]))
  for (const it of b.vendaItens) {
    const v = vendas.get(it.venda_id)
    if (!v) continue
    if (it.projeto_id) ev.push({ data: v.data, ordem: 1, criado: v.criado_em ?? '', projeto: it.projeto_id, tipo: 'saida', qtd: it.quantidade, valor: 0, ref: it.id })
    // kit: baixa cada componente (quantidade no kit × kits vendidos); o custo soma no item do kit
    else if (it.kit_id)
      for (const k of b.kitItens.filter((x) => x.kit_id === it.kit_id))
        ev.push({ data: v.data, ordem: 1, criado: v.criado_em ?? '', projeto: k.projeto_id, tipo: 'saida', qtd: k.quantidade * it.quantidade, valor: 0, ref: it.id })
  }
  ev.sort((a, b) => a.data.localeCompare(b.data) || a.ordem - b.ordem || a.criado.localeCompare(b.criado))

  const projetos = new Map<string, PosicaoProduto>()
  for (const p of b.projetos) projetos.set(p.id, { produzido: 0, vendido: 0, saldo: 0, valor: 0, custoMedio: null })
  const cmvItem = new Map<string, number>()
  const estimados = new Set<string>()
  const unidades = new Map(b.projetos.map((p) => [p.id, p.unidades_por_impressao || 1]))

  const partes = new Map<string, PosicaoParte>()
  const entrada = (p: PosicaoProduto, qtd: number, valor: number) => {
    p.produzido += qtd
    if (p.saldo < 0) {
      p.saldo += qtd
      p.valor = p.saldo > 0 ? (p.saldo * valor) / qtd : 0
    } else {
      p.saldo += qtd
      p.valor += valor
    }
    p.custoMedio = p.saldo > 0 ? p.valor / p.saldo : valor / qtd
  }

  for (const e of ev) {
    let p = projetos.get(e.projeto)
    if (!p) {
      p = { produzido: 0, vendido: 0, saldo: 0, valor: 0, custoMedio: null }
      projetos.set(e.projeto, p)
    }
    if (e.tipo === 'entrada' && e.parte) {
      // parte impressa: vai para o estoque de partes; com todas as partes de um produto, ele é montado
      const pp = partes.get(e.parte) ?? { produzido: 0, saldo: 0, valor: 0 }
      pp.produzido += e.qtd
      pp.saldo += e.qtd
      pp.valor += e.valor
      partes.set(e.parte, pp)
      const lista = partesDoProjeto(e.projeto, b)
      const montaveis = Math.min(...lista.map((x) => Math.floor((partes.get(x.id)?.saldo ?? 0) / x.por_produto)))
      if (lista.length && montaveis > 0) {
        let valor = 0
        for (const x of lista) {
          const px = partes.get(x.id)!
          const usar = x.por_produto * montaveis
          const v = (px.valor / px.saldo) * usar
          valor += v
          px.saldo -= usar
          px.valor = px.saldo > 0 ? px.valor - v : 0
        }
        entrada(p, montaveis, valor)
      }
    } else if (e.tipo === 'entrada') {
      entrada(p, e.qtd, e.valor)
    } else {
      p.vendido += e.qtd
      let unit: number
      if (p.saldo >= e.qtd && p.custoMedio !== null) unit = p.custoMedio
      else if (p.custoMedio !== null && p.saldo > 0) {
        // parte do estoque, parte sem produção registrada (usa o mesmo custo)
        unit = p.custoMedio
      } else {
        const est = custoMaterialProjeto(e.projeto, b, estoque).porImpressao / (unidades.get(e.projeto) ?? 1)
        unit = p.custoMedio ?? est
        estimados.add(e.ref)
      }
      const custo = unit * e.qtd
      cmvItem.set(e.ref, (cmvItem.get(e.ref) ?? 0) + custo)
      p.saldo -= e.qtd
      p.valor -= custo
      if (p.saldo <= 0) p.valor = 0
    }
  }
  for (const p of projetos.values()) p.valor = Math.max(0, p.valor)
  return { projetos, partes, cmvItem, estimados }
}

// ---------------------------------------------------------------- resultado de cada venda

export interface ResultadoVenda {
  venda: Venda
  receitaProdutos: number
  receitaBruta: number
  deducoes: number
  receitaLiquida: number
  cmv: number
  lucroBruto: number
  fretePago: number
  lucro: number
  margem: number | null
  estimado: boolean
}

export function resultadoVendas(b: Pick<BaseI3D, 'vendas' | 'vendaItens'>, produtos: Produtos): ResultadoVenda[] {
  const itens = new Map<string, typeof b.vendaItens>()
  for (const i of b.vendaItens) itens.set(i.venda_id, [...(itens.get(i.venda_id) ?? []), i])
  return b.vendas.map((v) => {
    const its = itens.get(v.id) ?? []
    const receitaProdutos = its.reduce((s, i) => s + i.quantidade * i.preco_unitario, 0)
    const receitaBruta = receitaProdutos + v.frete_cobrado
    const deducoes = v.desconto + v.taxas + v.impostos
    const receitaLiquida = receitaBruta - deducoes
    const cmv = its.reduce((s, i) => s + (produtos.cmvItem.get(i.id) ?? 0), 0)
    const lucroBruto = receitaLiquida - cmv
    const lucro = lucroBruto - v.frete_pago
    return {
      venda: v,
      receitaProdutos: r2(receitaProdutos),
      receitaBruta: r2(receitaBruta),
      deducoes: r2(deducoes),
      receitaLiquida: r2(receitaLiquida),
      cmv: r2(cmv),
      lucroBruto: r2(lucroBruto),
      fretePago: r2(v.frete_pago),
      lucro: r2(lucro),
      margem: receitaBruta > 0 ? lucro / receitaBruta : null,
      estimado: its.some((i) => produtos.estimados.has(i.id)),
    }
  })
}

// ---------------------------------------------------------------- depreciação das impressoras

export function custoHoraEquipamento(e: Pick<Equipamento, 'valor' | 'vida_util_horas'> | undefined | null) {
  return e && e.vida_util_horas && e.vida_util_horas > 0 ? e.valor / e.vida_util_horas : 0
}

export function minutosDaImpressao(i: Impressao, projeto: Projeto | undefined) {
  return i.tempo_min ?? (projeto?.tempo_min ?? 0) * (i.placas || 1)
}

// ---------------------------------------------------------------- DRE gerencial

export interface Linha {
  rotulo: string
  valor: number
}

export interface Dre {
  receitaProdutos: number
  fretesCobrados: number
  receitaBruta: number
  descontos: number
  taxas: number
  impostos: number
  receitaLiquida: number
  cmv: number
  lucroBruto: number
  fretesPagos: number
  despesas: Linha[]
  totalDespesas: number
  /** filamento de impressões que não viram peça para vender e contam como custo (falhas, testes, uso próprio, presentes…) */
  semVenda: Linha[]
  totalSemVenda: number
  /** filamento de tipos marcados para não contabilizar: só informativo, fora do resultado */
  foraDoResultado: Linha[]
  totalForaDoResultado: number
  resultado: number
  depreciacao: number
  resultadoAposDepreciacao: number
  /** custo das mercadorias impressas no período (material consumido nas impressões boas) */
  cmi: number
  pecasVendidas: number
  pecasImpressas: number
  vendas: number
}

export type Periodo = { inicio: string; fim: string } | null

const dentro = (data: string, p: Periodo) => !p || (data >= p.inicio && data <= p.fim)

export function calcularDre(b: BaseI3D, estoque: Estoque, produtos: Produtos, periodo: Periodo): Dre {
  const rv = resultadoVendas(b, produtos).filter((r) => dentro(r.venda.data, periodo))
  const soma = (f: (r: ResultadoVenda) => number) => rv.reduce((s, r) => s + f(r), 0)
  const receitaProdutos = soma((r) => r.receitaProdutos)
  const fretesCobrados = soma((r) => r.venda.frete_cobrado)
  const descontos = soma((r) => r.venda.desconto)
  const taxas = soma((r) => r.venda.taxas)
  const impostos = soma((r) => r.venda.impostos)
  const receitaBruta = receitaProdutos + fretesCobrados
  const receitaLiquida = receitaBruta - descontos - taxas - impostos
  const cmv = soma((r) => r.cmv)
  const lucroBruto = receitaLiquida - cmv
  const fretesPagos = soma((r) => r.venda.frete_pago)

  const nomes = new Map(b.tiposDespesa.map((t) => [t.id, t.nome]))
  const porTipo = new Map<string, number>()
  for (const d of b.despesas) if (dentro(d.data, periodo)) porTipo.set(d.tipo_id, (porTipo.get(d.tipo_id) ?? 0) + d.valor)
  const despesas = [...porTipo].map(([id, v]) => ({ rotulo: nomes.get(id) ?? 'Outras', valor: r2(v) })).sort((a, b) => b.valor - a.valor)
  const totalDespesas = despesas.reduce((s, d) => s + d.valor, 0)

  const imps = b.impressoes.filter((i) => dentro(i.data, periodo))
  // filamento que não virou peça para vender: por tipo, dentro ou fora do resultado
  const semVendaMap = new Map<string, Linha>()
  const foraMap = new Map<string, Linha>()
  let cmi = 0
  let pecasImpressas = 0
  for (const i of imps) {
    const t = tipoImpressao(i, b.tiposImpressao)
    const v = estoque.custoImpressao.get(i.id) ?? 0
    if (t.vende) {
      cmi += v
      pecasImpressas += i.quantidade
      continue
    }
    const alvo = t.conta_custo ? semVendaMap : foraMap
    const rotulo = t.conta_custo ? rotuloDreTipo(t) : t.nome
    const l = alvo.get(rotulo) ?? { rotulo, valor: 0 }
    l.valor += v
    alvo.set(rotulo, l)
  }
  const ordenar = (m: Map<string, Linha>) => [...m.values()].map((l) => ({ ...l, valor: r2(l.valor) })).sort((a, b) => b.valor - a.valor)
  const semVenda = ordenar(semVendaMap)
  const foraDoResultado = ordenar(foraMap)
  const totalSemVenda = semVenda.reduce((s, l) => s + l.valor, 0)
  const totalForaDoResultado = foraDoResultado.reduce((s, l) => s + l.valor, 0)

  const projetos = new Map(b.projetos.map((p) => [p.id, p]))
  const equips = new Map(b.equipamentos.map((e) => [e.id, e]))
  const impressoraPadrao = b.equipamentos.find((e) => e.tipo === 'impressora' && e.ativo)
  const depreciacao = imps.reduce((s, i) => {
    const e = (i.equipamento_id && equips.get(i.equipamento_id)) || impressoraPadrao
    return s + (custoHoraEquipamento(e) * minutosDaImpressao(i, projetos.get(i.projeto_id ?? ''))) / 60
  }, 0)

  const resultado = lucroBruto - fretesPagos - totalDespesas - totalSemVenda
  return {
    receitaProdutos: r2(receitaProdutos),
    fretesCobrados: r2(fretesCobrados),
    receitaBruta: r2(receitaBruta),
    descontos: r2(descontos),
    taxas: r2(taxas),
    impostos: r2(impostos),
    receitaLiquida: r2(receitaLiquida),
    cmv: r2(cmv),
    lucroBruto: r2(lucroBruto),
    fretesPagos: r2(fretesPagos),
    despesas,
    totalDespesas: r2(totalDespesas),
    semVenda,
    totalSemVenda: r2(totalSemVenda),
    foraDoResultado,
    totalForaDoResultado: r2(totalForaDoResultado),
    resultado: r2(resultado),
    depreciacao: r2(depreciacao),
    resultadoAposDepreciacao: r2(resultado - depreciacao),
    cmi: r2(cmi),
    pecasVendidas: b.vendaItens.filter((i) => rv.some((r) => r.venda.id === i.venda_id)).reduce((s, i) => s + i.quantidade, 0),
    pecasImpressas,
    vendas: rv.length,
  }
}

// ---------------------------------------------------------------- DRE por produto

export interface DreProduto {
  /** "p:<id do projeto>" ou "k:<id do kit>" */
  chave: string
  projeto_id: string | null
  kit_id: string | null
  quantidade: number
  receita: number
  deducoes: number
  cmv: number
  lucro: number
  margem: number | null
  estimado: boolean
}

export function drePorProduto(b: BaseI3D, produtos: Produtos, periodo: Periodo): DreProduto[] {
  const vendas = new Map(b.vendas.filter((v) => dentro(v.data, periodo)).map((v) => [v.id, v]))
  const itensPorVenda = new Map<string, typeof b.vendaItens>()
  for (const i of b.vendaItens) if (vendas.has(i.venda_id)) itensPorVenda.set(i.venda_id, [...(itensPorVenda.get(i.venda_id) ?? []), i])
  const acc = new Map<string, DreProduto>()
  for (const [vid, its] of itensPorVenda) {
    const v = vendas.get(vid)!
    const total = its.reduce((s, i) => s + i.quantidade * i.preco_unitario, 0)
    // descontos, taxas, impostos e o frete líquido (pago − cobrado) da venda divididos pelo valor de cada item
    const extras = v.desconto + v.taxas + v.impostos + v.frete_pago - v.frete_cobrado
    for (const i of its) {
      const receita = i.quantidade * i.preco_unitario
      const peso = total > 0 ? receita / total : 1 / its.length
      const chave = i.kit_id ? `k:${i.kit_id}` : `p:${i.projeto_id}`
      const p = acc.get(chave) ?? { chave, projeto_id: i.projeto_id, kit_id: i.kit_id, quantidade: 0, receita: 0, deducoes: 0, cmv: 0, lucro: 0, margem: null, estimado: false }
      p.quantidade += i.quantidade
      p.receita += receita
      p.deducoes += extras * peso
      p.cmv += produtos.cmvItem.get(i.id) ?? 0
      p.estimado ||= produtos.estimados.has(i.id)
      acc.set(chave, p)
    }
  }
  return [...acc.values()]
    .map((p) => {
      const lucro = p.receita - p.deducoes - p.cmv
      return { ...p, receita: r2(p.receita), deducoes: r2(p.deducoes), cmv: r2(p.cmv), lucro: r2(lucro), margem: p.receita > 0 ? lucro / p.receita : null }
    })
    .sort((a, b) => b.lucro - a.lucro)
}

// ---------------------------------------------------------------- retorno do investimento

export interface Retorno {
  equipamentos: number
  materiais: number
  despesas: number
  totalInvestido: number
  recebido: number
  lucroAcumulado: number
  estoqueMateriais: number
  estoqueProdutos: number
  /** quanto do que foi gasto já voltou em dinheiro (receita líquida − fretes pagos) */
  fracaoRecuperada: number
  faltaRecuperar: number
  /** lucro operacional médio dos últimos 3 meses com movimento */
  lucroMensalMedio: number | null
  mesesParaRetorno: number | null
}

export function calcularRetorno(b: BaseI3D, estoque: Estoque, produtos: Produtos, hojeISO: string): Retorno {
  const equipamentos = b.equipamentos.reduce((s, e) => s + e.valor, 0)
  const porCompra = new Map<string, CompraItem[]>()
  for (const i of b.compraItens) porCompra.set(i.compra_id, [...(porCompra.get(i.compra_id) ?? []), i])
  const materiais = b.compras.reduce((s, c) => s + totalDaCompra(c, porCompra.get(c.id) ?? []), 0)
  const despesas = b.despesas.reduce((s, d) => s + d.valor, 0)
  const rv = resultadoVendas(b, produtos)
  const fretesPagos = rv.reduce((s, r) => s + r.fretePago, 0)
  const totalInvestido = equipamentos + materiais + despesas + fretesPagos
  const recebido = rv.reduce((s, r) => s + r.receitaLiquida, 0)
  const tudo = calcularDre(b, estoque, produtos, null)

  let estoqueMateriais = 0
  for (const p of estoque.materiais.values()) estoqueMateriais += p.valor
  let estoqueProdutos = 0
  for (const p of produtos.projetos.values()) estoqueProdutos += p.valor

  // média dos últimos 3 meses fechados + o atual, só meses com algum movimento
  const mesHoje = hojeISO.slice(0, 7)
  const meses: string[] = []
  for (let k = 0; k < 3; k++) {
    const [a, m] = mesHoje.split('-').map(Number)
    const d = new Date(a, m - 1 - k, 1)
    meses.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }
  const resultados = meses
    .map((m) => {
      const [a, mm] = m.split('-').map(Number)
      const fim = `${m}-${String(new Date(a, mm, 0).getDate()).padStart(2, '0')}`
      const d = calcularDre(b, estoque, produtos, { inicio: `${m}-01`, fim })
      return d.vendas > 0 || d.totalDespesas > 0 ? d.resultado : null
    })
    .filter((v): v is number => v !== null)
  const lucroMensalMedio = resultados.length ? resultados.reduce((s, v) => s + v, 0) / resultados.length : null
  const faltaRecuperar = Math.max(0, totalInvestido - recebido)
  return {
    equipamentos: r2(equipamentos),
    materiais: r2(materiais),
    despesas: r2(despesas + fretesPagos),
    totalInvestido: r2(totalInvestido),
    recebido: r2(recebido),
    lucroAcumulado: tudo.resultado,
    estoqueMateriais: r2(estoqueMateriais),
    estoqueProdutos: r2(estoqueProdutos),
    fracaoRecuperada: totalInvestido > 0 ? recebido / totalInvestido : 0,
    faltaRecuperar: r2(faltaRecuperar),
    lucroMensalMedio: lucroMensalMedio === null ? null : r2(lucroMensalMedio),
    mesesParaRetorno: faltaRecuperar <= 0 ? 0 : lucroMensalMedio && lucroMensalMedio > 0 ? Math.ceil(faltaRecuperar / lucroMensalMedio) : null,
  }
}

// ---------------------------------------------------------------- precificação

export interface EntradaPreco {
  /** custo de material de UMA peça */
  custoMaterial: number
  /** tempo de impressão de UMA peça (min) */
  minutos: number
  posProcessoMin: number
  potenciaW: number
  custoHoraMaquina: number
  config: ConfigI3D
  canal: Pick<Canal, 'comissao_pct' | 'tarifa_fixa' | 'anuncio_pct' | 'imposto_pct'>
  /** frete que você paga por peça (frete grátis / subsídio) */
  fretePorPeca?: number
  margemPct?: number
  /** preço informado para conferir o lucro */
  precoInformado?: number | null
}

export interface Preco {
  material: number
  reservaFalhas: number
  energia: number
  maquina: number
  maoObra: number
  embalagem: number
  custoProducao: number
  tarifaFixa: number
  frete: number
  pctVariavel: number
  margemPct: number
  /** preço sugerido; null se as taxas + margem passam de 100% */
  sugerido: number | null
  /** análise do preço (sugerido ou informado) */
  analise: { preco: number; comissao: number; anuncio: number; imposto: number; lucro: number; margem: number; markup: number } | null
}

export function precificar(e: EntradaPreco): Preco {
  const horas = e.minutos / 60
  const material = e.custoMaterial
  const reservaFalhas = material * (e.config.falha_pct / 100)
  const energia = (e.potenciaW / 1000) * horas * e.config.kwh
  const maquina = e.custoHoraMaquina * horas
  const maoObra = (e.posProcessoMin / 60) * e.config.mao_obra_hora
  const embalagem = e.config.embalagem
  const custoProducao = material + reservaFalhas + energia + maquina + maoObra + embalagem
  const tarifaFixa = e.canal.tarifa_fixa
  const frete = e.fretePorPeca ?? 0
  const pctVariavel = (e.canal.comissao_pct + e.canal.anuncio_pct + e.canal.imposto_pct) / 100
  const margemPct = e.margemPct ?? e.config.margem_pct
  const divisor = 1 - pctVariavel - margemPct / 100
  const sugerido = divisor > 0 ? r2((custoProducao + tarifaFixa + frete) / divisor) : null
  const preco = e.precoInformado ?? sugerido
  const analise =
    preco === null || preco === undefined
      ? null
      : (() => {
          const comissao = (preco * e.canal.comissao_pct) / 100
          const anuncio = (preco * e.canal.anuncio_pct) / 100
          const imposto = (preco * e.canal.imposto_pct) / 100
          const lucro = preco - comissao - anuncio - imposto - tarifaFixa - frete - custoProducao
          return { preco, comissao: r2(comissao), anuncio: r2(anuncio), imposto: r2(imposto), lucro: r2(lucro), margem: preco > 0 ? lucro / preco : 0, markup: custoProducao > 0 ? preco / custoProducao : 0 }
        })()
  return {
    material: r2(material),
    reservaFalhas: r2(reservaFalhas),
    energia: r2(energia),
    maquina: r2(maquina),
    maoObra: r2(maoObra),
    embalagem: r2(embalagem),
    custoProducao: r2(custoProducao),
    tarifaFixa,
    frete,
    pctVariavel,
    margemPct,
    sugerido,
    analise,
  }
}

// ---------------------------------------------------------------- utilidades de exibição

export function duracao(min: number | null | undefined) {
  if (!min) return '—'
  const h = Math.floor(min / 60)
  const m = Math.round(min % 60)
  return h ? `${h}h${m ? String(m).padStart(2, '0') : ''}` : `${m} min`
}

export function quantidadeTexto(q: number, unidade: string) {
  if (unidade === 'g' && Math.abs(q) >= 1000) return `${(q / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} kg`
  return `${q.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} ${unidade}`
}
