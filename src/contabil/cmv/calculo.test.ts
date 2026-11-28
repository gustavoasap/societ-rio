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
    expect(r.ignorados).toEqual({ parceiros: 2, notas: 1, cfops: 0 })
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
