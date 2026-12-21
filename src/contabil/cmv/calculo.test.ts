import { describe, expect, it } from 'vitest'
import { calcularCmv, configPadrao, estoqueFinalDe, lerEstoqueColado, mesmoEstoque, resumoNotas, tratamentoPadrao, type MovCmv } from './calculo'

const mov = (p: Partial<MovCmv>): MovCmv => ({
  arq: 'a',
  t: 'E',
  cfop: '1102',
  ncm: '85171231',
  desc: 'Celular',
  un: 'UN',
  doc: '11222333000181',
  nome: 'Fornecedor',
  qtd: 0,
  custo: 0,
  icms: 0,
  pis: 0,
  cofins: 0,
  valor: 0,
  n: 1,
  ...p,
})

describe('tratamento padrão do CFOP', () => {
  it('classifica compras, vendas, devoluções e transferências', () => {
    expect(tratamentoPadrao('1102')).toBe('compra')
    expect(tratamentoPadrao('2403')).toBe('compra')
    expect(tratamentoPadrao('5102')).toBe('venda')
    expect(tratamentoPadrao('6108')).toBe('venda')
    expect(tratamentoPadrao('5202')).toBe('dev_compra')
    expect(tratamentoPadrao('1202')).toBe('dev_venda')
    expect(tratamentoPadrao('5152')).toBe('neutro')
    expect(tratamentoPadrao('6949')).toBe('neutro')
  })
})

describe('calcularCmv', () => {
  const cfg = configPadrao('simples')

  it('custo médio ponderado: CMV = EI + compras − EF', () => {
    const r = calcularCmv(
      [mov({ qtd: 10, custo: 1200, valor: 1200 }), mov({ t: 'S', cfop: '5102', qtd: 12, valor: 3000, doc: '' })],
      [{ ncm: '85171231', desc: 'Celular', un: 'UN', qtd: 5, valor: 500 }],
      cfg,
    )
    const l = r.linhas[0]
    expect(l.dispQ).toBe(15)
    expect(l.dispV).toBe(1700)
    expect(l.custoMedio).toBeCloseTo(113.3333, 4)
    expect(l.efQ).toBe(3)
    expect(l.efV).toBe(340)
    expect(l.cmv).toBe(1360)
    expect(r.totais.cmv).toBe(r.totais.eiV + r.totais.liqV - r.totais.efV)
    expect(l.receita).toBe(3000)
  })

  it('devolução de compra reduz as compras e devolução de venda reduz a saída', () => {
    const r = calcularCmv(
      [
        mov({ qtd: 10, custo: 1000 }),
        mov({ t: 'S', cfop: '5202', qtd: 2, custo: 200 }),
        mov({ t: 'S', cfop: '5102', qtd: 6, valor: 900 }),
        mov({ t: 'E', cfop: '1202', qtd: 1, valor: 150 }),
      ],
      [],
      cfg,
    )
    const l = r.linhas[0]
    expect(l.liqQ).toBe(8)
    expect(l.liqV).toBe(800)
    expect(l.saidaQ).toBe(5)
    expect(l.efQ).toBe(3)
    expect(l.efV).toBe(300)
    expect(l.cmv).toBe(500)
    expect(l.receita).toBe(750)
  })

  it('ignora transferências, parceiros e notas excluídos', () => {
    const movs = [
      mov({ qtd: 10, custo: 1000, nota: '1' }),
      mov({ qtd: 5, custo: 999, nota: '2' }),
      mov({ t: 'S', cfop: '5949', qtd: 4, valor: 400, doc: '15436940000103', nome: 'AMAZON' }),
      mov({ t: 'S', cfop: '5102', qtd: 3, valor: 600, doc: '15436940000103', nome: 'AMAZON' }),
      mov({ t: 'S', cfop: '5102', qtd: 2, valor: 500, doc: '' , nome: 'PF' }),
    ]
    const notas = resumoNotas(movs, cfg)
    expect(notas).toHaveLength(2)
    const r = calcularCmv(movs, [], { ...cfg, parceirosExcluidos: ['15436940000103'], notasExcluidas: [notas[1].chave] })
    const l = r.linhas[0]
    expect(l.compQ).toBe(10)
    expect(l.saidaQ).toBe(2)
    expect(l.cmv).toBe(200)
    expect(r.ignorados).toEqual({ parceiros: 2, notas: 1, cfops: 0, movidas: 0, produtos: 0, receitaProdutos: 0, cedidas: 0 })
  })

  it('tira os impostos recuperáveis do custo no Lucro Real', () => {
    const r = calcularCmv([mov({ qtd: 1, custo: 100, icms: 12, pis: 1.65, cofins: 7.6 })], [], configPadrao('real'))
    expect(r.linhas[0].compV).toBe(78.75)
    const p = calcularCmv([mov({ qtd: 1, custo: 100, icms: 12, pis: 1.65, cofins: 7.6 })], [], configPadrao('presumido'))
    expect(p.linhas[0].compV).toBe(88)
  })

  it('saída maior que o disponível zera o estoque e marca negativo', () => {
    const r = calcularCmv([mov({ qtd: 2, custo: 200 }), mov({ t: 'S', cfop: '5102', qtd: 5, valor: 1000 })], [], cfg)
    expect(r.linhas[0].negativo).toBe(true)
    expect(r.linhas[0].efV).toBe(0)
    expect(r.linhas[0].cmv).toBe(200)
  })

  it('estoque final vira o inicial do mês seguinte', () => {
    const r = calcularCmv([mov({ qtd: 10, custo: 1000 }), mov({ t: 'S', cfop: '5102', qtd: 4, valor: 800 })], [], cfg)
    const ef = estoqueFinalDe(r.linhas)
    expect(ef).toEqual([{ ncm: '85171231', desc: 'Celular', un: 'UN', qtd: 6, valor: 600 }])
    expect(mesmoEstoque(ef, [{ ...ef[0], desc: 'x' }])).toBe(true)
    expect(mesmoEstoque(ef, [{ ...ef[0], valor: 601 }])).toBe(false)
  })
})

describe('lerEstoqueColado', () => {
  it('aceita NCM, descrição, quantidade e valor', () => {
    expect(lerEstoqueColado('8517.12.31\tCelular\t5\t1.234,50\n39269090;Peça;10;100')).toEqual([
      { ncm: '85171231', desc: 'Celular', un: '', qtd: 5, valor: 1234.5 },
      { ncm: '39269090', desc: 'Peça', un: '', qtd: 10, valor: 100 },
    ])
  })
})

describe('créditos por regime', () => {
  it('segue o regime, salvo ajuste manual', async () => {
    const { normalizarConfig } = await import('./calculo')
    expect(normalizarConfig({ deduzir: { icms: true, pis: true, cofins: true } }, 'simples').deduzir).toEqual({ icms: false, pis: false, cofins: false })
    expect(normalizarConfig({ deduzir: { icms: true, pis: false, cofins: false }, deduzirManual: true }, 'simples').deduzir).toEqual({ icms: true, pis: false, cofins: false })
    expect(normalizarConfig(null, 'real').deduzir).toEqual({ icms: true, pis: true, cofins: true })
  })
})

describe('encadearMeses', () => {
  it('estoque inicial é sempre o final do mês anterior', async () => {
    const { encadearMeses, configPadrao } = await import('./calculo')
    const cfg = configPadrao('simples')
    const r = encadearMeses([
      { comp: '2026-05', movimento: [mov({ qtd: 4, custo: 480 }), mov({ t: 'S', cfop: '5102', qtd: 6, valor: 1000 })], estoque: [{ ncm: '1', desc: '', un: '', qtd: 99, valor: 9999 }], config: cfg, fechada: false, resultado: [] },
      { comp: '2026-04', movimento: [mov({ qtd: 10, custo: 1000 }), mov({ t: 'S', cfop: '5102', qtd: 4, valor: 800 })], estoque: [], config: cfg, fechada: false, resultado: [] },
      { comp: '2026-07', movimento: [mov({ ncm: '39269090', qtd: 1, custo: 10 })], estoque: [], config: cfg, fechada: false, resultado: [] },
    ])
    expect(r.map((x) => x.comp)).toEqual(['2026-04', '2026-05', '2026-07'])
    expect(r[0].origem).toBe('nenhum')
    expect(r[1].origem).toBe('anterior')
    // abril: EF 6 un. a 100 = 600 · maio: (600 + 480) ÷ (6 + 4) = 108 → EF 4 × 108 = 432
    expect(r[1].estoque).toEqual([{ ncm: '85171231', desc: 'Celular', un: 'UN', qtd: 6, valor: 600 }])
    expect(r[1].res!.totais.efV).toBe(432)
    expect(r[1].res!.totais.cmv).toBe(648)
    // julho: falta junho (aviso), herda maio; NCM novo começa do zero
    expect(r[2].avisos[0]).toMatch(/Falta/)
    expect(r[2].estoque[0].valor).toBe(432)
    expect(r[2].res!.linhas.find((l) => l.ncm === '39269090')!.eiQ).toBe(0)
  })
})

describe('kits e vínculos', () => {
  it('kit vendido baixa os componentes comprados em outro NCM e sai da lista sem custo', async () => {
    const { calcularCmv, configPadrao, produtosVendidos } = await import('./calculo')
    const cfg = configPadrao('simples')
    const movs = [
      mov({ ncm: '33029019', desc: 'Essência hidrossolúvel', qtd: 30, custo: 300 }),
      mov({ t: 'S', cfop: '5102', ncm: '33079000', desc: 'Kit 3 essências', cod: 'KIT3', qtd: 5, valor: 500, doc: '' }),
    ]
    const sem = calcularCmv(movs, [], cfg)
    const lista = produtosVendidos(movs, cfg, sem)
    expect(lista).toEqual([{ chave: 'P:KIT3', cod: 'KIT3', desc: 'Kit 3 essências', ncm: '33079000', qtd: 5, receita: 500, situacao: 'sem_compra', vinculo: null }])
    const comKit = { ...cfg, vinculos: [{ chave: 'P:KIT3', ncmVenda: '33079000', desc: 'Kit 3 essências', componentes: [{ ncm: '33029019', fator: 3 }] }] }
    const r = calcularCmv(movs, [], comKit)
    expect(r.linhas.map((l) => l.ncm)).toEqual(['33029019'])
    const l = r.linhas[0]
    expect(l.vendQ).toBe(15)
    expect(l.efQ).toBe(15)
    expect(l.cmv).toBe(150)
    expect(l.receita).toBe(500)
    expect(l.memo.find((x) => x.kit)?.qtd).toBe(15)
    expect(produtosVendidos(movs, comKit, r)[0].situacao).toBe('vinculado')
  })

  it('vínculo por NCM vale para todas as vendas do NCM e rateia a receita', async () => {
    const { calcularCmv, configPadrao } = await import('./calculo')
    const cfg = { ...configPadrao('simples'), vinculos: [{ chave: 'N:99999999', ncmVenda: '99999999', desc: 'Kit', componentes: [{ ncm: 'A', fator: 1 }, { ncm: 'B', fator: 3 }] }] }
    const r = calcularCmv(
      [mov({ ncm: 'A', qtd: 10, custo: 100 }), mov({ ncm: 'B', qtd: 30, custo: 60 }), mov({ t: 'S', cfop: '5102', ncm: '99999999', qtd: 2, valor: 80 })],
      [],
      cfg,
    )
    expect(r.linhas.find((l) => l.ncm === 'A')).toMatchObject({ vendQ: 2, receita: 20, cmv: 20 })
    expect(r.linhas.find((l) => l.ncm === 'B')).toMatchObject({ vendQ: 6, receita: 60, cmv: 12 })
  })
})

describe('pareceKit', () => {
  it('reconhece kits pela descrição', async () => {
    const { pareceKit } = await import('./calculo')
    expect(pareceKit('Kit Essencia Hidrossoluvel. Vanilla. Lavanda e Bamboo')).toBe(true)
    expect(pareceKit('Tapete Higienico para Caes Good Pad 80cmx60cm 30 Unidades')).toBe(true)
    expect(pareceKit('Oleo de Ricino 100% Puro Natural')).toBe(false)
  })
})

describe('mudar a competência de uma nota', () => {
  it('sai do mês de origem e entra no de destino, sem duplicar ao reimportar', async () => {
    const { calcularCmv, configPadrao, chaveNota, linhasDaNota, receberNota, devolverNota, resumoNotas } = await import('./calculo')
    const cfg = configPadrao('simples')
    const maio = [mov({ qtd: 10, custo: 1000, nota: '1' }), mov({ qtd: 5, custo: 600, nota: '2' })]
    const k = chaveNota(maio[1])
    const cfgMaio = { ...cfg, notasMovidas: { [k]: '2026-06' } }
    expect(calcularCmv(maio, [], cfgMaio).totais.compV).toBe(1000)
    expect(resumoNotas(maio, cfgMaio)[1].movidaPara).toBe('2026-06')
    let junho = receberNota([mov({ qtd: 1, custo: 50, nota: '9', arq: 'b' })], linhasDaNota(maio, k), '2026-05')
    junho = receberNota(junho, linhasDaNota(maio, k), '2026-05')
    expect(junho).toHaveLength(2)
    expect(calcularCmv(junho, [], cfg).totais.compV).toBe(650)
    expect(resumoNotas(junho, cfg).find((n) => n.nota === '2')!.veioDe).toBe('2026-05')
    expect(devolverNota(junho, k, '2026-05')).toHaveLength(1)
  })
})

describe('produtos desconsiderados', () => {
  it('saem do CMV e da receita e aparecem como desconsiderados', async () => {
    const { calcularCmv, configPadrao, produtosVendidos } = await import('./calculo')
    const movs = [
      mov({ qtd: 10, custo: 1000 }),
      mov({ t: 'S', cfop: '5102', qtd: 2, valor: 400, cod: 'CEL' }),
      mov({ t: 'S', cfop: '5102', ncm: '85102000', desc: 'Maquina Dragao', cod: 'DRAGAO', qtd: 4, valor: 72.9 }),
    ]
    const cfg = { ...configPadrao('simples'), produtosExcluidos: ['P:DRAGAO'] }
    const r = calcularCmv(movs, [], cfg)
    expect(r.linhas.map((l) => l.ncm)).toEqual(['85171231'])
    expect(r.totais.receita).toBe(400)
    expect(r.ignorados.produtos).toBe(1)
    expect(r.ignorados.receitaProdutos).toBe(72.9)
    expect(produtosVendidos(movs, cfg, r).find((p) => p.cod === 'DRAGAO')!.situacao).toBe('excluido')
  })
})

describe('motivoFora', () => {
  it('explica por que a linha não entra, na mesma conta do cálculo', async () => {
    const { calcularCmv, configPadrao, motivoFora, chaveNota } = await import('./calculo')
    const movs = [
      mov({ qtd: 10, custo: 1000, nota: '1' }),
      mov({ qtd: 1, custo: 10, nota: '2' }),
      mov({ qtd: 1, custo: 10, nota: '3' }),
      mov({ t: 'S', cfop: '5949', qtd: 4, valor: 400, doc: '15436940000103', nome: 'AMAZON' }),
      mov({ t: 'S', cfop: '6949', qtd: 4, valor: 400, doc: '1', nome: 'X' }),
      mov({ t: 'S', cfop: '5102', qtd: 1, valor: 9, cod: 'DRAGAO' }),
    ]
    const cfg = { ...configPadrao('simples'), parceirosExcluidos: ['15436940000103'], produtosExcluidos: ['P:DRAGAO'], notasExcluidas: [chaveNota(movs[1])], notasMovidas: { [chaveNota(movs[2])]: '2026-06' } }
    expect(movs.map((m) => motivoFora(m, cfg))).toEqual([null, 'Nota desconsiderada', 'Nota levada para 06/2026', 'Fornecedor/cliente desconsiderado', 'CFOP fora do CMV', 'Produto desconsiderado'])
    const r = calcularCmv(movs, [], cfg)
    const ig = r.ignorados
    expect(ig.parceiros + ig.produtos + ig.movidas + ig.notas + ig.cfops).toBe(movs.filter((m) => motivoFora(m, cfg)).length)
  })
})

describe('kit com produtos do mesmo NCM', () => {
  it('três essências do mesmo NCM baixam 3 unidades por kit, e a busca acha as essências', async () => {
    const { calcularCmv, configPadrao, produtosComprados, sugerirComprados } = await import('./calculo')
    const movs = [
      mov({ ncm: '33029019', cod: 'VLAR0537', desc: 'Essencia Hidrossoluvel de Bamboo 10ml', qtd: 100, custo: 584.59 }),
      mov({ ncm: '33029019', cod: 'VLAR0538', desc: 'Essencia Hidrossoluvel de Vanilla 10ml', qtd: 100, custo: 584.59 }),
      mov({ ncm: '33029019', cod: 'VLAR0542', desc: 'Essencia Hidrossoluvel de Lavanda 10ml', qtd: 100, custo: 584.59 }),
      mov({ ncm: '96032900', cod: 'X', desc: 'Escova', qtd: 1, custo: 10 }),
      mov({ t: 'S', cfop: '6106', ncm: '33029019', cod: 'AD-KT09-ABNQ', desc: 'Kit Essencia Hidrossoluvel. Vanilla. Lavanda e Bam', qtd: 98, valor: 3020.77 }),
    ]
    const cfg = configPadrao('simples')
    const sug = sugerirComprados(produtosComprados(movs, [], cfg), 'Kit Essencia Hidrossoluvel. Vanilla. Lavanda e Bam', '33029019')
    expect(sug.slice(0, 3).map((p) => p.cod).sort()).toEqual(['VLAR0537', 'VLAR0538', 'VLAR0542'])
    expect(sug.some((p) => p.cod === 'X')).toBe(false)
    const comKit = {
      ...cfg,
      vinculos: [
        {
          chave: 'P:AD-KT09-ABNQ',
          ncmVenda: '33029019',
          desc: 'Kit',
          componentes: [
            { ncm: '33029019', fator: 1, cod: 'VLAR0537' },
            { ncm: '33029019', fator: 1, cod: 'VLAR0538' },
            { ncm: '33029019', fator: 1, cod: 'VLAR0542' },
          ],
        },
      ],
    }
    const l = calcularCmv(movs, [], comKit).linhas.find((x) => x.ncm === '33029019')!
    expect(l.vendQ).toBe(294)
    expect(l.efQ).toBe(6)
    expect(l.receita).toBe(3020.77)
  })
})

describe('CFOP desconsiderado tira a nota inteira', () => {
  it('nota com item em CFOP marcado como Não considerar sai toda do cálculo', async () => {
    const { calcularCmv, configPadrao, resumoNotas, motivoFora, notasForaPorCfop } = await import('./calculo')
    const movs = [
      mov({ cfop: '2923', qtd: 10, custo: 1000, nota: '50' }),
      mov({ cfop: '2102', qtd: 5, custo: 500, nota: '50' }),
      mov({ cfop: '2102', qtd: 2, custo: 200, nota: '51' }),
    ]
    const cfg = { ...configPadrao('simples'), cfops: { '2923': 'neutro' as const } }
    const r = calcularCmv(movs, [], cfg)
    expect(r.totais.compV).toBe(200)
    const notas = resumoNotas(movs, cfg)
    expect(notas.map((n) => [n.nota, n.foraPorCfop])).toEqual([['50', '2923'], ['51', null]])
    const mapa = notasForaPorCfop(movs, cfg)
    expect(movs.map((m) => motivoFora(m, cfg, mapa))).toEqual(['CFOP fora do CMV', 'Nota desconsiderada pelo CFOP 2923', null])
    // sem a marcação, a nota 50 entra inteira
    expect(calcularCmv(movs, [], configPadrao('simples')).totais.compV).toBe(1700)
  })
})

describe('devolução de compra sem a compra', () => {
  it('aponta a devolução que ficou quando a compra foi desconsiderada', async () => {
    const { calcularCmv, configPadrao, chaveNota, devolucoesSemCompra, devolucaoMaiorQueCompra } = await import('./calculo')
    const movs = [
      mov({ ncm: '33051000', qtd: 30, custo: 1305.6, nota: '61437', doc: '9' }),
      mov({ t: 'S', cfop: '5202', ncm: '33051000', qtd: 30, custo: 1305.6, nota: '1', doc: '9' }),
    ]
    const cfg = { ...configPadrao('simples'), notasExcluidas: [chaveNota(movs[0])] }
    const l = calcularCmv(movs, [], cfg).linhas[0]
    // estoque nunca negativo: a devolução sem a compra fica fora e vira alerta
    expect(l.liqV).toBe(0)
    expect(l.dispQ).toBe(0)
    expect(l.cmv).toBe(0)
    expect(l.devExcQ).toBe(30)
    expect(l.devExcV).toBe(1305.6)
    expect(devolucaoMaiorQueCompra(l)).toBe(true)
    expect([...devolucoesSemCompra(movs, cfg)]).toEqual([[chaveNota(movs[1]), ['61437']]])
    // desconsiderando as duas, zera
    const ambas = { ...cfg, notasExcluidas: [chaveNota(movs[0]), chaveNota(movs[1])] }
    expect(calcularCmv(movs, [], ambas).totais.cmv).toBe(0)
    expect(devolucoesSemCompra(movs, ambas).size).toBe(0)
  })
})

describe('estoque nunca negativo', () => {
  it('devolução maior que o estoque só abate o que existe; saída maior que o disponível zera o estoque', async () => {
    const { calcularCmv, configPadrao } = await import('./calculo')
    const cfg = configPadrao('simples')
    const r = calcularCmv(
      [mov({ qtd: 10, custo: 100 }), mov({ t: 'S', cfop: '5202', qtd: 15, custo: 150, nota: '9' }), mov({ t: 'S', cfop: '5102', qtd: 3, valor: 90 })],
      [{ ncm: '85171231', desc: '', un: '', qtd: 2, valor: 20 }],
      cfg,
    )
    const l = r.linhas[0]
    expect(l.devCompQ).toBe(12)
    expect(l.devCompV).toBe(120)
    expect(l.devExcQ).toBe(3)
    expect(l.dispQ).toBe(0)
    expect(l.efQ).toBe(0)
    expect(l.cmv).toBe(0)
    expect(l.semEstoqueQ).toBe(3)
    for (const x of r.linhas) {
      expect(x.dispQ).toBeGreaterThanOrEqual(0)
      expect(x.efQ).toBeGreaterThanOrEqual(0)
      expect(x.efV).toBeGreaterThanOrEqual(0)
      expect(x.cmv).toBeGreaterThanOrEqual(0)
    }
  })
})

describe('sugestoesNcm', () => {
  it('aponta compra desconsiderada, compra em outro mês, kit e falta de estoque inicial', async () => {
    const { calcularCmv, configPadrao, chaveNota, sugestoesNcm } = await import('./calculo')
    const movs = [
      mov({ qtd: 2, custo: 20, nota: '7' }),
      mov({ qtd: 5, custo: 50, nota: '8' }),
      mov({ t: 'S', cfop: '5102', qtd: 6, valor: 600, cod: 'KIT2', desc: 'Kit 2 celulares' }),
    ]
    const cfg = { ...configPadrao('simples'), notasExcluidas: [chaveNota(movs[1])] }
    const res = calcularCmv(movs, [], cfg)
    const s = sugestoesNcm(res.linhas[0], {
      movimento: movs,
      cfg,
      res,
      outrosMeses: [{ ...mov({ qtd: 10, custo: 100, nota: '99', nome: 'Fornecedor B' }), comp: '2026-07' }],
      competencia: '2026-06',
      primeiroMes: true,
    })
    const titulos = s.map((x) => x.titulo)
    expect(titulos).toContain('Compra NF 8 está fora do cálculo')
    expect(titulos).toContain('Há compra deste NCM em 07/2026')
    expect(titulos).toContain('Primeira apuração sem estoque inicial')
    expect(titulos).toContain('Produto vendido parece kit')
    expect(s.find((x) => x.titulo.startsWith('Compra NF 8'))!.acoes[0]).toEqual({ tipo: 'considerar_nota', chave: chaveNota(movs[1]), rotulo: 'Considerar a NF 8' })
  })
})

describe('conferirMes', () => {
  it('lista as inconsistências do mês', async () => {
    const { calcularCmv, configPadrao, conferirMes } = await import('./calculo')
    const cfg = configPadrao('simples')
    const movs = [mov({ qtd: 2, custo: 20 }), mov({ t: 'S', cfop: '5102', qtd: 5, valor: 10, cod: 'X' }), mov({ ncm: '11111111', un: 'CX', qtd: 1, custo: 5 }), mov({ ncm: '11111111', un: 'UN', qtd: 1, custo: 5 })]
    const res = calcularCmv(movs, [], cfg)
    const ids = conferirMes(res, movs, cfg, { arquivos: [] }).map((p) => p.id)
    expect(ids).toContain('saida_sem_estoque')
    expect(ids).toContain('unidades')
    expect(ids).toContain('abaixo_custo')
    expect(conferirMes(res, movs.slice(0, 1), cfg, { arquivos: [] }).map((p) => p.id)).toContain('falta_registro')
    const ok = [mov({ qtd: 10, custo: 100 }), mov({ t: 'S', cfop: '5102', qtd: 5, valor: 300, cod: 'Y' })]
    expect(conferirMes(calcularCmv(ok, [], cfg), ok, cfg, { arquivos: [] })).toEqual([])
  })
})

describe('ajuste manual de itens (meia nota)', () => {
  it('quantidade e valor unitário editados entram no custo médio; créditos acompanham', async () => {
    const { calcularCmv, configPadrao, chaveItem, resumoNotas } = await import('./calculo')
    const movs = [mov({ qtd: 100, custo: 1000, icms: 120, nota: '10' }), mov({ t: 'S', cfop: '5102', qtd: 10, valor: 300 })]
    const k = chaveItem(movs[0])
    // meia nota: 50 un. a 10,00
    const cfg = { ...configPadrao('simples'), ajustesItens: { [k]: { qtd: 50, unit: 10 } } }
    const l = calcularCmv(movs, [], cfg).linhas[0]
    expect(l.compQ).toBe(50)
    expect(l.compV).toBe(500)
    expect(l.efQ).toBe(40)
    expect(l.cmv).toBe(100)
    expect(resumoNotas(movs, cfg)[0]).toMatchObject({ ajustada: true, qtd: 50, custo: 500 })
    // valor unitário editado no Lucro Real: ICMS proporcional (120 × 0,8 = 96)
    const real = { ...configPadrao('real'), ajustesItens: { [k]: { qtd: 100, unit: 8 } } }
    expect(calcularCmv(movs, [], real).linhas[0].compV).toBe(704)
    // sem ajuste, a nota inteira
    expect(calcularCmv(movs, [], configPadrao('simples')).linhas[0].compV).toBe(1000)
  })
})

describe('nota intercompany (comprada pela 100, vendida pela 29)', () => {
  it('a nota conta uma única vez: sai da origem e entra no destino sem crédito', async () => {
    const { calcularCmv, configPadrao, chaveNota, linhasParaCeder, receberIntercompany, removerIntercompany, conferirParIntercompany, resumoNotas, motivoFora } = await import('./calculo')
    const nota = mov({ qtd: 100, custo: 1000, icms: 120, pis: 16.5, cofins: 76, nota: '555', doc: '99', nome: 'Fornecedor X' })
    const k = chaveNota(nota)
    // empresa 100 (Lucro Real): comprou; empresa 29 (Simples): vendeu 60 un.
    const movOrigem = [nota, mov({ ncm: '11111111', qtd: 5, custo: 50, nota: '556', doc: '99' })]
    const movDestino0 = [mov({ t: 'S', cfop: '5102', qtd: 60, valor: 1500 })]
    const origem = { cliente: 'c100', codigo: 100, nome: 'EMPRESA 100', comp: '2026-06' }
    const destino = { cliente: 'c29', codigo: 29, nome: 'DELTA', comp: '2026-06' }
    const cfgOrigemAntes = configPadrao('real')
    const cfgOrigem = { ...cfgOrigemAntes, notasCedidas: { [k]: destino } }
    const movDestino = receberIntercompany(movDestino0, linhasParaCeder(movOrigem, k), origem)
    const cfgDestino = configPadrao('real') // mesmo no Real, a nota de outra empresa não dá crédito

    const o = calcularCmv(movOrigem, [], cfgOrigem)
    const d = calcularCmv(movDestino, [], cfgDestino)
    expect(o.linhas.find((l) => l.ncm === '85171231')).toBeUndefined() // saiu da 100
    expect(o.ignorados.cedidas).toBe(1)
    const ld = d.linhas.find((l) => l.ncm === '85171231')!
    expect(ld.compQ).toBe(100)
    expect(ld.compV).toBe(1000) // custo cheio, sem tirar ICMS/PIS/COFINS
    expect(ld.efQ).toBe(40)
    expect(ld.cmv).toBe(600)
    // contada uma vez: compras da 100 sem a nota + compras da 29 com a nota = compras originais da 100 + nota cheia
    const antes = calcularCmv(movOrigem, [], cfgOrigemAntes)
    expect(o.totais.compV + d.totais.compV).toBeCloseTo(antes.totais.compV + 120 + 16.5 + 76, 2)
    // situação das notas e motivo
    expect(resumoNotas(movOrigem, cfgOrigem).find((n) => n.nota === '555')!.cedidaPara).toEqual(destino)
    expect(resumoNotas(movDestino, cfgDestino).find((n) => n.nota === '555')!.veioDeEmpresa).toEqual(origem)
    expect(motivoFora(nota, cfgOrigem)).toBe('Nota cedida à empresa 029 (06/2026)')
    // reimportar a origem não traz a nota de volta (a cessão fica na configuração)
    expect(calcularCmv([...movOrigem], [], cfgOrigem).totais.compV).toBe(o.totais.compV)
    // receber de novo não duplica
    expect(calcularCmv(receberIntercompany(movDestino, linhasParaCeder(movOrigem, k), origem), [], cfgDestino).totais.compV).toBe(d.totais.compV)
    // par conferido
    const mapa = (cliente: string) => (cliente === 'c100' ? { movimento: movOrigem, cfg: cfgOrigem } : { movimento: movDestino, cfg: cfgDestino })
    expect(conferirParIntercompany({ cliente: 'c100', comp: '2026-06', movimento: movOrigem, cfg: cfgOrigem }, mapa)).toEqual([])
    expect(conferirParIntercompany({ cliente: 'c29', comp: '2026-06', movimento: movDestino, cfg: cfgDestino }, mapa)).toEqual([])
    // se um lado falhar, a conferência aponta
    const semPar = conferirParIntercompany({ cliente: 'c100', comp: '2026-06', movimento: movOrigem, cfg: cfgOrigem }, () => ({ movimento: movDestino0, cfg: cfgDestino }))
    expect(semPar[0]).toMatchObject({ nota: '555', problema: 'falta_no_destino' })
    // desfazer: volta tudo
    expect(calcularCmv(removerIntercompany(movDestino, k, origem), [], cfgDestino).totais.compV).toBe(0)
  })
})

describe('venda com estoque de outra empresa (vende X, estoque e CMV na Y)', () => {
  it('X fica só com a receita; Y baixa o estoque e fica com o CMV', async () => {
    const { calcularCmv, configPadrao, mesmasBaixas, produtosVendidos } = await import('./calculo')
    const Y = { cliente: 'c100', codigo: 100, nome: 'EMPRESA Y' }
    // X (029): vendeu 10 un. do produto P (estoque da Y) e 2 un. de um produto próprio
    const movX = [
      mov({ qtd: 5, custo: 50, ncm: '22222222', nota: '1' }),
      mov({ t: 'S', cfop: '5102', qtd: 10, valor: 300, cod: 'P' }),
      mov({ t: 'E', cfop: '1202', qtd: 1, valor: 30, cod: 'P' }),
      mov({ t: 'S', cfop: '5102', ncm: '22222222', qtd: 2, valor: 40, cod: 'Q' }),
    ]
    const cfgX = { ...configPadrao('simples'), estoqueDeOutra: [{ chave: 'P:P', ncmVenda: '85171231', desc: 'Produto P', empresa: Y }] }
    const x = calcularCmv(movX, [], cfgX)
    const lp = x.linhas.find((l) => l.ncm === '85171231')!
    expect(lp.receita).toBe(270) // 300 − 30 de devolução
    expect(lp.vendQ).toBe(0) // não baixa o estoque da X
    expect(lp.cmv).toBe(0)
    expect(lp.vendOutraQ).toBe(9)
    expect(x.linhas.find((l) => l.ncm === '22222222')!.cmv).toBe(20) // produto próprio segue normal
    expect(x.baixasParaOutras).toEqual({ c100: { codigo: 100, nome: 'EMPRESA Y', itens: [{ ncm: '85171231', desc: 'Celular', cod: 'P', qtd: 9 }] } })
    expect(produtosVendidos(movX, cfgX, x).find((p) => p.cod === 'P')!.situacao).toBe('outra_empresa')

    // Y (100): comprou 20 un. a 10,00; recebe a baixa de 9 un. vendidas pela X
    const movY = [mov({ qtd: 20, custo: 200, nota: '9' })]
    const cfgY = { ...configPadrao('presumido'), baixasDeOutras: { c29: x.baixasParaOutras!.c100 } }
    const y = calcularCmv(movY, [], cfgY)
    const ly = y.linhas[0]
    expect(ly.vendQ).toBe(9)
    expect(ly.efQ).toBe(11)
    expect(ly.cmv).toBe(90)
    expect(ly.receita).toBe(0)
    expect(ly.baixaRecebidaQ).toBe(9)
    // conferência do par
    expect(mesmasBaixas(x.baixasParaOutras!.c100, cfgY.baixasDeOutras.c29)).toBe(true)
    expect(mesmasBaixas(x.baixasParaOutras!.c100, { codigo: 100, nome: '', itens: [{ ncm: '85171231', desc: '', qtd: 8 }] })).toBe(false)
  })

  it('kit vendido com estoque de outra empresa baixa os componentes lá', async () => {
    const { calcularCmv, configPadrao } = await import('./calculo')
    const cfgX = {
      ...configPadrao('simples'),
      estoqueDeOutra: [{ chave: 'P:KIT', ncmVenda: '33079000', desc: 'Kit', empresa: { cliente: 'c100', codigo: 100, nome: 'Y' } }],
      vinculos: [{ chave: 'P:KIT', ncmVenda: '33079000', desc: 'Kit', componentes: [{ ncm: '33029019', fator: 3 }] }],
    }
    const x = calcularCmv([mov({ t: 'S', cfop: '6106', ncm: '33079000', cod: 'KIT', qtd: 4, valor: 120 })], [], cfgX)
    expect(x.baixasParaOutras!.c100.itens).toEqual([{ ncm: '33029019', desc: '', qtd: 12 }])
    expect(x.totais.cmv).toBe(0)
    expect(x.totais.receita).toBe(120)
  })
})

describe('baixa recebida de outra empresa com NCM diferente do comprado', () => {
  it('na dona do estoque, o produto vendido vinculado ao comprado baixa o NCM da compra', async () => {
    const { calcularCmv, configPadrao, produtosVendidos } = await import('./calculo')
    // 029 vende PERFUME CHICLETE (NCM 33079000) com estoque da 100
    const x = calcularCmv(
      [mov({ t: 'S', cfop: '6108', ncm: '33079000', cod: 'PERFUMECHICLETE', desc: 'PERFUME CHICLETE', qtd: 2, valor: 19 })],
      [],
      { ...configPadrao('simples'), estoqueDeOutra: [{ chave: 'P:PERFUMECHICLETE', ncmVenda: '33079000', desc: 'PERFUME CHICLETE', empresa: { cliente: 'c100', codigo: 100, nome: 'Y' } }] },
    )
    const baixa = x.baixasParaOutras!.c100
    expect(baixa.itens).toEqual([{ ncm: '33079000', desc: 'PERFUME CHICLETE', cod: 'PERFUMECHICLETE', qtd: 2 }])
    // 100 comprou BODY SPLASH CHICLETE (NCM 33072010) em outro mês: está no estoque inicial
    const ei = [{ ncm: '33072010', desc: 'BODY SPLASH CHICLETE', un: 'UN', qtd: 300, valor: 2221.8 }]
    const sem = calcularCmv([], ei, { ...configPadrao('presumido'), baixasDeOutras: { c29: baixa } })
    expect(sem.linhas.find((l) => l.ncm === '33079000')!.negativo).toBe(true) // sem vínculo: sai sem estoque
    expect(produtosVendidos([], { ...configPadrao('presumido'), baixasDeOutras: { c29: baixa } }, sem)[0]).toMatchObject({ cod: 'PERFUMECHICLETE', situacao: 'sem_compra', vendidoPor: '100 - Y'.replace('100', '100') })
    const cfg = {
      ...configPadrao('presumido'),
      baixasDeOutras: { c29: baixa },
      vinculos: [{ chave: 'P:PERFUMECHICLETE', ncmVenda: '33079000', desc: 'PERFUME CHICLETE', componentes: [{ ncm: '33072010', fator: 1, cod: '11230007', desc: 'BODY SPLASH CHICLETE' }] }],
    }
    const y = calcularCmv([], ei, cfg)
    expect(y.linhas.find((l) => l.ncm === '33079000')).toBeUndefined()
    const l = y.linhas.find((x2) => x2.ncm === '33072010')!
    expect(l.vendQ).toBe(2)
    expect(l.efQ).toBe(298)
    expect(l.cmv).toBe(14.81)
    // baixa antiga gravada sem código (por NCM) também acha o vínculo pela descrição
    const antigo = calcularCmv([], ei, { ...cfg, vinculos: [{ ...cfg.vinculos[0], chave: 'D:PERFUME CHICLETE' }], baixasDeOutras: { c29: { ...baixa, itens: [{ ncm: '33079000', desc: 'PERFUME CHICLETE', qtd: 2 }] } } })
    expect(antigo.linhas.find((x2) => x2.ncm === '33072010')!.vendQ).toBe(2)
  })
})
