import { describe, expect, it } from 'vitest'
import { calcularDre, calcularEstoque, calcularProdutos, calcularRetorno, custoDasLinhas, custoMaterialProjeto, drePorProduto, precificar, resultadoVendas, resumoKit, gramasProjeto } from './calculos'
import type { TipoImpressao } from './tipos'

const TIPOS: TipoImpressao[] = [
  { id: 't-ok', nome: 'Para vender', vende: true, conta_custo: true, chave: 'ok', ordem: 0, ativo: true },
  { id: 't-falha', nome: 'Falhou', vende: false, conta_custo: true, chave: 'falha', ordem: 1, ativo: true },
  { id: 't-teste', nome: 'Teste / descarte', vende: false, conta_custo: true, chave: 'teste', ordem: 2, ativo: true },
  { id: 't-uso', nome: 'Uso próprio', vende: false, conta_custo: true, chave: 'uso_proprio', ordem: 3, ativo: true },
  { id: 't-presente', nome: 'Presente pessoal', vende: false, conta_custo: false, chave: null, ordem: 4, ativo: true },
]
const linha = (ls: { rotulo: string; valor: number }[], rotulo: string) => ls.find((l) => l.rotulo === rotulo)?.valor ?? 0
import type { BaseI3D } from './tipos'

function base(parcial: Partial<BaseI3D> = {}): BaseI3D {
  return {
    tipos: [],
    fornecedores: [],
    materiais: [
      { id: 'pla-preto', nome: 'PLA Preto', categoria: 'filamento', tipo_id: null, cor: 'Preto', cor_hex: '#000000', marca: null, unidade: 'g', estoque_minimo: null, ativo: true, observacao: null },
      { id: 'pla-branco', nome: 'PLA Branco', categoria: 'filamento', tipo_id: null, cor: 'Branco', cor_hex: '#ffffff', marca: null, unidade: 'g', estoque_minimo: null, ativo: true, observacao: null },
    ],
    equipamentos: [],
    compras: [],
    compraItens: [],
    projetos: [{ id: 'chaveiro', nome: 'Chaveiro', pasta_id: null, descricao: null, foto: null, origem_url: null, licenca: null, tempo_min: 60, unidades_por_impressao: 4, pos_processo_min: 0, preco_venda: null, ativo: true }],
    projetoMateriais: [
      { id: 'pm1', projeto_id: 'chaveiro', material_id: 'pla-preto', quantidade: 30, ordem: 0 },
      { id: 'pm2', projeto_id: 'chaveiro', material_id: 'pla-branco', quantidade: 10, ordem: 1 },
    ],
    partes: [],
    arquivos: [],
    pastas: [],
    icones: [],
    marcas: [],
    kits: [],
    kitItens: [],
    tiposImpressao: TIPOS,
    impressoes: [],
    impressaoMateriais: [],
    canais: [{ id: 'avulsa', nome: 'Venda avulsa', tipo: 'avulsa', comissao_pct: 0, tarifa_fixa: 0, anuncio_pct: 0, imposto_pct: 0, ativo: true }],
    vendas: [],
    vendaItens: [],
    tiposDespesa: [{ id: 'anuncios', nome: 'Anúncios' }],
    despesas: [],
    config: { kwh: 1, mao_obra_hora: 0, margem_pct: 50, falha_pct: 0, embalagem: 0 },
    ...parcial,
  }
}

describe('compras', () => {
  it('rateia frete e desconto pelo valor das linhas', () => {
    const m = custoDasLinhas({ frete: 30, desconto: 10 }, [
      { id: 'a', valor: 100, quantidade: 1000 },
      { id: 'b', valor: 300, quantidade: 1000 },
    ])
    expect(m.get('a')).toBeCloseTo(105)
    expect(m.get('b')).toBeCloseTo(315)
  })
})

describe('estoque por custo médio', () => {
  const b = base({
    compras: [
      { id: 'c1', data: '2026-01-01', fornecedor_id: null, frete: 0, desconto: 0, observacao: null },
      { id: 'c2', data: '2026-02-01', fornecedor_id: null, frete: 20, desconto: 0, observacao: null },
    ],
    compraItens: [
      { id: 'i1', compra_id: 'c1', material_id: 'pla-preto', quantidade: 1000, valor: 100 },
      { id: 'i2', compra_id: 'c2', material_id: 'pla-preto', quantidade: 1000, valor: 120 },
    ],
    impressoes: [{ id: 'imp1', data: '2026-01-15', projeto_id: 'chaveiro', equipamento_id: null, placas: 1, quantidade: 4, tipo_id: null, resultado: 'ok', tempo_min: null, observacao: null }],
    impressaoMateriais: [{ id: 'im1', impressao_id: 'imp1', material_id: 'pla-preto', quantidade: 500 }],
  })

  it('calcula o custo médio ponderado móvel e o valor do estoque', () => {
    const e = calcularEstoque(b)
    const p = e.materiais.get('pla-preto')!
    // 1ª compra: 1000 g a R$ 0,10; consome 500 g (R$ 50); 2ª compra: 1000 g a R$ 140 (com frete)
    expect(e.custoImpressao.get('imp1')).toBeCloseTo(50)
    expect(p.saldo).toBe(1500)
    expect(p.valor).toBeCloseTo(50 + 140)
    expect(p.custoMedio).toBeCloseTo(190 / 1500)
  })

  it('custo estimado do projeto usa o custo médio atual; sem compra fica incompleto', () => {
    const e = calcularEstoque(b)
    const c = custoMaterialProjeto('chaveiro', b, e)
    expect(c.completo).toBe(false) // não há compra do branco
    expect(c.porImpressao).toBeCloseTo(30 * (190 / 1500))
  })

  it('consumo sem nenhuma compra fica negativo e sem custo', () => {
    const e = calcularEstoque({ ...b, compras: [], compraItens: [] })
    expect(e.semCusto.has('imp1')).toBe(true)
    expect(e.materiais.get('pla-preto')!.negativo).toBe(true)
  })

  it('consumo antes da primeira compra recebe o custo dessa compra', () => {
    const e = calcularEstoque({ ...b, compras: [b.compras[1]], compraItens: [b.compraItens[1]] })
    // 500 g consumidos em 15/01; a compra de 01/02 custa R$ 140 por 1000 g
    expect(e.semCusto.has('imp1')).toBe(false)
    expect(e.custoImpressao.get('imp1')).toBeCloseTo(70)
    const p = e.materiais.get('pla-preto')!
    expect(p.saldo).toBe(500)
    expect(p.valor).toBeCloseTo(70)
  })
})

describe('produtos, vendas e DRE', () => {
  const b = base({
    compras: [{ id: 'c1', data: '2026-01-01', fornecedor_id: null, frete: 0, desconto: 0, observacao: null }],
    compraItens: [
      { id: 'i1', compra_id: 'c1', material_id: 'pla-preto', quantidade: 1000, valor: 100 },
      { id: 'i2', compra_id: 'c1', material_id: 'pla-branco', quantidade: 1000, valor: 100 },
    ],
    equipamentos: [{ id: 'imp', nome: 'A1', tipo: 'impressora', valor: 3000, data_compra: '2026-01-01', fornecedor_id: null, potencia_w: 100, vida_util_horas: 3000, ativo: true, observacao: null }],
    impressoes: [
      { id: 'ok', data: '2026-01-10', projeto_id: 'chaveiro', equipamento_id: 'imp', placas: 1, quantidade: 4, tipo_id: null, resultado: 'ok', tempo_min: 60, observacao: null },
      { id: 'falha', data: '2026-01-11', projeto_id: 'chaveiro', equipamento_id: 'imp', placas: 1, quantidade: 0, tipo_id: null, resultado: 'falha', tempo_min: 30, observacao: null },
    ],
    impressaoMateriais: [
      { id: 'a', impressao_id: 'ok', material_id: 'pla-preto', quantidade: 30 },
      { id: 'b', impressao_id: 'ok', material_id: 'pla-branco', quantidade: 10 },
      { id: 'c', impressao_id: 'falha', material_id: 'pla-preto', quantidade: 20 },
    ],
    vendas: [{ id: 'v1', data: '2026-01-20', canal_id: 'avulsa', cliente: null, frete_cobrado: 0, desconto: 0, taxas: 2, impostos: 0, frete_pago: 0, observacao: null }],
    vendaItens: [{ id: 'vi1', venda_id: 'v1', projeto_id: 'chaveiro', kit_id: null, quantidade: 2, preco_unitario: 15 }],
    despesas: [{ id: 'd1', data: '2026-01-05', tipo_id: 'anuncios', descricao: 'Ads', valor: 5, canal_id: null, observacao: null }],
  })
  const e = calcularEstoque(b)
  const p = calcularProdutos(b, e)

  it('o custo da impressão boa vira custo das peças; a venda baixa pelo custo médio', () => {
    // impressão boa: 30 g × 0,10 + 10 g × 0,10 = R$ 4,00 por 4 peças = R$ 1,00 cada
    expect(p.projetos.get('chaveiro')).toMatchObject({ produzido: 4, vendido: 2, saldo: 2 })
    expect(p.cmvItem.get('vi1')).toBeCloseTo(2)
    const [r] = resultadoVendas(b, p)
    expect(r).toMatchObject({ receitaBruta: 30, deducoes: 2, receitaLiquida: 28, cmv: 2, lucro: 26 })
  })

  it('DRE: falha vira perda e a depreciação sai das horas impressas', () => {
    const d = calcularDre(b, e, p, { inicio: '2026-01-01', fim: '2026-01-31' })
    expect(d.receitaBruta).toBe(30)
    expect(d.cmv).toBe(2)
    expect(linha(d.semVenda, 'Perdas com falhas de impressão')).toBe(2) // 20 g × 0,10
    expect(d.totalDespesas).toBe(5)
    expect(d.resultado).toBe(30 - 2 - 2 - 2 - 5)
    expect(d.depreciacao).toBeCloseTo(1.5) // 1,5 h × R$ 1/h
    expect(d.cmi).toBe(4)
  })

  it('teste/descarte e uso próprio: o filamento sai do estoque e vira custo, sem gerar peça', () => {
    const b2: BaseI3D = {
      ...b,
      impressoes: [
        ...b.impressoes,
        { id: 'cubo', data: '2026-01-12', projeto_id: null, equipamento_id: 'imp', placas: 1, quantidade: 0, tipo_id: null, resultado: 'teste', tempo_min: 15, observacao: 'cubo de calibração' },
        { id: 'tool', data: '2026-01-13', projeto_id: 'chaveiro', equipamento_id: 'imp', placas: 1, quantidade: 3, tipo_id: null, resultado: 'uso_proprio', tempo_min: 15, observacao: null },
      ],
      impressaoMateriais: [
        ...b.impressaoMateriais,
        { id: 'd', impressao_id: 'cubo', material_id: 'pla-preto', quantidade: 10 },
        { id: 'f', impressao_id: 'tool', material_id: 'pla-branco', quantidade: 50 },
      ],
    }
    const e2 = calcularEstoque(b2)
    const p2 = calcularProdutos(b2, e2)
    // o estoque de filamento baixa
    expect(e2.materiais.get('pla-preto')!.saldo).toBe(1000 - 30 - 20 - 10)
    expect(e2.materiais.get('pla-branco')!.saldo).toBe(1000 - 10 - 50)
    // nenhuma peça para vender a mais
    expect(p2.projetos.get('chaveiro')).toMatchObject({ produzido: 4, saldo: 2 })
    const d = calcularDre(b2, e2, p2, { inicio: '2026-01-01', fim: '2026-01-31' })
    expect(linha(d.semVenda, 'Teste / descarte (filamento)')).toBe(1) // 10 g × 0,10
    expect(linha(d.semVenda, 'Uso próprio (filamento)')).toBe(5) // 50 g × 0,10
    expect(d.resultado).toBe(30 - 2 - 2 - 2 - 5 - 1 - 5)
  })

  it('tipo cadastrado sem contabilizar: baixa o estoque mas fica fora do resultado', () => {
    const b2: BaseI3D = {
      ...b,
      impressoes: [...b.impressoes, { id: 'pres', data: '2026-01-14', projeto_id: 'chaveiro', equipamento_id: null, placas: 1, quantidade: 1, tipo_id: 't-presente', resultado: null, tempo_min: 10, observacao: null }],
      impressaoMateriais: [...b.impressaoMateriais, { id: 'g', impressao_id: 'pres', material_id: 'pla-preto', quantidade: 30 }],
    }
    const e2 = calcularEstoque(b2)
    const p2 = calcularProdutos(b2, e2)
    expect(e2.materiais.get('pla-preto')!.saldo).toBe(1000 - 30 - 20 - 30)
    expect(p2.projetos.get('chaveiro')).toMatchObject({ produzido: 4 })
    const d = calcularDre(b2, e2, p2, { inicio: '2026-01-01', fim: '2026-01-31' })
    expect(linha(d.foraDoResultado, 'Presente pessoal')).toBe(3)
    expect(d.resultado).toBe(30 - 2 - 2 - 2 - 5)
  })

  it('cor sem filamento definido no projeto usa o custo médio do filamento em estoque', () => {
    const b2: BaseI3D = { ...b, projetoMateriais: [{ id: 'x', projeto_id: 'livre', material_id: null, quantidade: 100, ordem: 0 }] }
    // em estoque: preto 950 g e branco 990 g, ambos a R$ 0,10/g
    expect(custoMaterialProjeto('livre', b2, e).porImpressao).toBeCloseTo(10)
    expect(gramasProjeto('livre', b2)).toBe(100)
  })

  it('DRE por produto rateia as taxas da venda', () => {
    const [x] = drePorProduto(b, p, null)
    expect(x).toMatchObject({ chave: 'p:chaveiro', projeto_id: 'chaveiro', quantidade: 2, receita: 30, deducoes: 2, cmv: 2, lucro: 26 })
  })

  it('retorno: quanto do investimento já voltou', () => {
    const r = calcularRetorno(b, e, p, '2026-01-31')
    expect(r.totalInvestido).toBe(3000 + 200 + 5)
    expect(r.recebido).toBe(28)
    expect(r.faltaRecuperar).toBe(3205 - 28)
    expect(r.lucroMensalMedio).toBe(19)
    expect(r.mesesParaRetorno).toBe(Math.ceil((3205 - 28) / 19))
  })

  it('kit: a venda baixa cada componente e o custo soma no item do kit', () => {
    const b2: BaseI3D = {
      ...b,
      kits: [{ id: 'kit', nome: 'Par de chaveiros', descricao: null, foto: null, preco_venda: 25, ativo: true }],
      kitItens: [{ id: 'ki', kit_id: 'kit', projeto_id: 'chaveiro', quantidade: 2, ordem: 0 }],
      vendaItens: [{ id: 'vk', venda_id: 'v1', projeto_id: null, kit_id: 'kit', quantidade: 1, preco_unitario: 25 }],
    }
    const p2 = calcularProdutos(b2, e)
    // 2 chaveiros a R$ 1,00
    expect(p2.cmvItem.get('vk')).toBeCloseTo(2)
    expect(p2.projetos.get('chaveiro')).toMatchObject({ vendido: 2, saldo: 2 })
    expect(resumoKit('kit', b2, e, p2)).toMatchObject({ montaveis: 1 })
    expect(resumoKit('kit', b2, e, p2).custo).toBeCloseTo(2)
    const [x] = drePorProduto(b2, p2, null)
    expect(x).toMatchObject({ chave: 'k:kit', kit_id: 'kit', quantidade: 1, receita: 25, cmv: 2 })
  })

  it('venda sem produção registrada usa a estimativa do projeto', () => {
    const b2 = { ...b, impressoes: [], impressaoMateriais: [] }
    const p2 = calcularProdutos(b2, calcularEstoque(b2))
    expect(p2.estimados.has('vi1')).toBe(true)
    expect(p2.cmvItem.get('vi1')).toBeCloseTo(2) // (30 + 10) g × 0,10 / 4 peças × 2
  })
})

describe('precificação', () => {
  const config = { kwh: 1, mao_obra_hora: 30, margem_pct: 30, falha_pct: 10, embalagem: 1 }
  it('venda avulsa: custo ÷ (1 − margem)', () => {
    const p = precificar({ custoMaterial: 10, minutos: 120, posProcessoMin: 10, potenciaW: 150, custoHoraMaquina: 1, config, canal: { comissao_pct: 0, tarifa_fixa: 0, anuncio_pct: 0, imposto_pct: 0 } })
    // 10 + 1 (falhas) + 0,30 energia + 2 máquina + 5 mão de obra + 1 embalagem = 19,30
    expect(p.custoProducao).toBeCloseTo(19.3)
    expect(p.sugerido).toBeCloseTo(19.3 / 0.7, 2)
    expect(p.analise!.margem).toBeCloseTo(0.3, 2)
  })
  it('marketplace: comissão, anúncio, imposto e tarifa fixa entram no preço', () => {
    const p = precificar({ custoMaterial: 10, minutos: 0, posProcessoMin: 0, potenciaW: 0, custoHoraMaquina: 0, config: { ...config, falha_pct: 0, embalagem: 0 }, canal: { comissao_pct: 20, tarifa_fixa: 4, anuncio_pct: 5, imposto_pct: 5 } })
    expect(p.sugerido).toBeCloseTo(14 / 0.4, 2)
    expect(p.analise!.lucro).toBeCloseTo(p.sugerido! * 0.3, 1)
  })
  it('taxas + margem acima de 100% não têm preço possível', () => {
    const p = precificar({ custoMaterial: 10, minutos: 0, posProcessoMin: 0, potenciaW: 0, custoHoraMaquina: 0, config, canal: { comissao_pct: 80, tarifa_fixa: 0, anuncio_pct: 0, imposto_pct: 0 } })
    expect(p.sugerido).toBeNull()
  })
})

describe('projeto de montar (partes)', () => {
  // banquinho: 1 assento (1 por mesa, 20 g) + 4 pernas (2 por mesa, 10 g por mesa) — PLA a R$ 0,10/g
  const b = base({
    compras: [{ id: 'c1', data: '2026-01-01', fornecedor_id: null, frete: 0, desconto: 0, observacao: null }],
    compraItens: [{ id: 'i1', compra_id: 'c1', material_id: 'pla-preto', quantidade: 1000, valor: 100 }],
    projetos: [{ id: 'banco', nome: 'Banquinho', pasta_id: null, descricao: null, foto: null, origem_url: null, licenca: null, tempo_min: 100, unidades_por_impressao: 1, pos_processo_min: 0, preco_venda: 20, ativo: true }],
    partes: [
      { id: 'assento', projeto_id: 'banco', nome: 'Assento', ordem: 0, tempo_min: 60, pecas_por_mesa: 1, por_produto: 1, arquivo_nome: null },
      { id: 'perna', projeto_id: 'banco', nome: 'Perna', ordem: 1, tempo_min: 20, pecas_por_mesa: 2, por_produto: 4, arquivo_nome: null },
    ],
    projetoMateriais: [
      { id: 'pa', projeto_id: 'banco', material_id: 'pla-preto', quantidade: 20, ordem: 0, parte_id: 'assento' },
      { id: 'pp', projeto_id: 'banco', material_id: 'pla-preto', quantidade: 10, ordem: 1, parte_id: 'perna' },
    ],
    impressoes: [
      { id: 'ia', data: '2026-01-02', projeto_id: 'banco', parte_id: 'assento', equipamento_id: null, placas: 2, quantidade: 2, tipo_id: 't-ok', resultado: 'ok', tempo_min: null, observacao: null },
      { id: 'ip', data: '2026-01-03', projeto_id: 'banco', parte_id: 'perna', equipamento_id: null, placas: 3, quantidade: 6, tipo_id: 't-ok', resultado: 'ok', tempo_min: null, observacao: null },
    ],
    impressaoMateriais: [
      { id: 'ma', impressao_id: 'ia', material_id: 'pla-preto', quantidade: 40 },
      { id: 'mp', impressao_id: 'ip', material_id: 'pla-preto', quantidade: 30 },
    ],
    vendas: [{ id: 'v1', data: '2026-01-04', canal_id: 'avulsa', cliente: null, frete_cobrado: 0, frete_pago: 0, taxas: 0, desconto: 0, impostos: 0, observacao: null }],
    vendaItens: [{ id: 'vi1', venda_id: 'v1', projeto_id: 'banco', kit_id: null, quantidade: 1, preco_unitario: 20 }],
  })

  it('custo e gramas de UM produto somam as partes', () => {
    const e = calcularEstoque(b)
    // assento 20 g + 4 pernas × (10 g / 2 por mesa) = 40 g = R$ 4,00
    expect(custoMaterialProjeto('banco', b, e).porImpressao).toBeCloseTo(4)
    expect(gramasProjeto('banco', b)).toBeCloseTo(40)
  })

  it('só monta o produto quando há todas as partes, e o custo das partes vai para o produto', () => {
    const e = calcularEstoque(b)
    const pr = calcularProdutos(b, e)
    // 2 assentos e 6 pernas → monta 1 banquinho (4 pernas); sobram 1 assento e 2 pernas
    const banco = pr.projetos.get('banco')!
    expect(banco.produzido).toBe(1)
    expect(pr.partes.get('assento')!.saldo).toBe(1)
    expect(pr.partes.get('perna')!.saldo).toBe(2)
    expect(pr.partes.get('perna')!.valor).toBeCloseTo(1) // 2 × R$ 0,50
    // vendido 1 banquinho: CMV = assento R$ 2 + 4 pernas × R$ 0,50 = R$ 4
    expect(pr.cmvItem.get('vi1')).toBeCloseTo(4)
    expect(banco.saldo).toBe(0)
  })
})
