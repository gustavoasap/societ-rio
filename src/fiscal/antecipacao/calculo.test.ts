import { describe, expect, it } from 'vitest'
import { lerNumeroBR } from '../../lib/format'
import { calcularItem, faixaPercentual, itemVazio, lerColagem, lerPercentual, memoria, mvaAjustada, porNota, sugerirAliqInter, totalizar } from './calculo'

// Linhas da planilha do escritório (06.2026 e 11.2026)
const semSt4 = itemVazio({ nf: '2568403', ufOrigem: 'GO', ufDestino: 'SP', ncm: '85163100', valorUnit: 155.2, quantidade: 70, mva: 0.77, aliqInter: 0.04, aliqInterna: 0.18 })
const semSt12 = itemVazio({ nf: '184121', ufOrigem: 'SC', ufDestino: 'SP', ncm: '33019010', valorUnit: 24.74, quantidade: 150, aliqInter: 0.12, aliqInterna: 0.18 })

describe('antecipação de ICMS', () => {
  it('sem ST: diferença entre a alíquota interna e a interestadual (planilha 06.2026)', () => {
    const c = calcularItem(semSt4)
    expect(c.valorTotal).toBeCloseTo(10864, 6)
    expect(c.icmsInterUnit).toBeCloseTo(6.208, 6)
    expect(c.icmsInterTotal).toBeCloseTo(434.56, 6)
    expect(c.icmsInternoUnit).toBeCloseTo(27.936, 6)
    expect(c.icmsInternoTotal).toBeCloseTo(1955.52, 6)
    expect(c.percentual).toBeCloseTo(0.14, 9)
    expect(c.antecipacaoUnit).toBeCloseTo(21.728, 6)
    expect(c.antecipacaoTotal).toBeCloseTo(1520.96, 6)
    expect(c.mvaAjustada).toBeNull() // MVA informada, mas sem ST não entra

    const d = calcularItem(semSt12)
    expect(d.percentual).toBeCloseTo(0.06, 9)
    expect(d.antecipacaoUnit).toBeCloseTo(1.4844, 6)
    expect(d.antecipacaoTotal).toBeCloseTo(222.66, 6)
  })

  it('com ST: MVA ajustada e antecipação como na fórmula da planilha', () => {
    // MVA 72,15%, inter 12%, interna 18% → MVA aj = (1,7215 × 0,88 ÷ 0,82) − 1
    const aj = mvaAjustada(0.7215, 0.12, 0.18)
    expect(aj).toBeCloseTo((1.7215 * 0.88) / 0.82 - 1, 12)
    const c = calcularItem(itemVazio({ valorUnit: 100, quantidade: 3, st: true, mva: 0.7215, aliqInter: 0.12, aliqInterna: 0.18 }))
    expect(c.mvaAjustada).toBeCloseTo(aj, 12)
    expect(c.baseStUnit).toBeCloseTo(100 * (1 + aj), 9)
    expect(c.antecipacaoUnit).toBeCloseTo(100 * (1 + aj) * 0.18 - 12, 9)
    expect(c.antecipacaoTotal).toBeCloseTo(c.antecipacaoUnit * 3, 9)
    expect(c.percentual).toBeCloseTo(c.antecipacaoUnit / 100, 12)
  })

  it('item incompleto não entra no total e diz o que falta', () => {
    const c = calcularItem(itemVazio({ valorUnit: 10, quantidade: 1, st: true, aliqInter: 0.12 }))
    expect(c.completo).toBe(false)
    expect(c.temPercentual).toBe(false)
    expect(c.pendencias).toEqual(['alíquota interna', 'MVA-ST original'])
    expect(c.antecipacaoTotal).toBe(0)
  })

  it('sem valor unitário e quantidade: já traz o % de antecipação (sem e com ST)', () => {
    const sem = calcularItem(itemVazio({ aliqInter: 0.04, aliqInterna: 0.18 }))
    expect(sem.completo).toBe(false)
    expect(sem.temPercentual).toBe(true)
    expect(sem.percentual).toBeCloseTo(0.14, 12)
    expect(sem.temUnitario).toBe(false)
    expect(memoria(sem)).toContain('14,00%')

    const aj = mvaAjustada(0.7215, 0.12, 0.18)
    const com = calcularItem(itemVazio({ st: true, mva: 0.7215, aliqInter: 0.12, aliqInterna: 0.18 }))
    expect(com.percentual).toBeCloseTo((1 + aj) * 0.18 - 0.12, 12)
    // o % sem valor é o mesmo que sai com valor
    expect(com.percentual).toBeCloseTo(calcularItem({ ...com.item, valorUnit: 117.6, quantidade: 1 }).percentual, 12)

    // só com o valor unitário: antecipação por unidade, sem total
    const unit = calcularItem(itemVazio({ valorUnit: 100, aliqInter: 0.12, aliqInterna: 0.18 }))
    expect(unit.temUnitario).toBe(true)
    expect(unit.antecipacaoUnit).toBeCloseTo(6, 9)
    expect(unit.antecipacaoTotal).toBe(0)
    expect(totalizar([unit]).antecipacao).toBe(0)
    expect(faixaPercentual([sem, com, unit].map((c) => c))).toEqual({ min: 0.06, max: expect.any(Number) })
  })

  it('total do mês arredondado só no fim (como o SUBTOTAL do Excel)', () => {
    const t = totalizar([semSt4, semSt12].map(calcularItem))
    expect(t.antecipacao).toBe(1743.62)
    expect(t.notas).toBe(2)
    expect(porNota([semSt4, semSt12, { ...semSt12, id: 'x' }].map(calcularItem)).map((g) => g.itens.length)).toEqual([1, 2])
  })

  it('sugere a alíquota interestadual pela origem e destino', () => {
    expect(sugerirAliqInter('SP', 'BA')).toBe(0.07)
    expect(sugerirAliqInter('SP', 'ES')).toBe(0.07)
    expect(sugerirAliqInter('GO', 'SP')).toBe(0.12)
    expect(sugerirAliqInter('SC', 'SP')).toBe(0.12)
    expect(sugerirAliqInter('SP', 'SP')).toBeNull()
  })

  it('lê percentuais e linhas coladas da planilha', () => {
    expect(lerPercentual('18')).toBe(0.18)
    expect(lerPercentual('72,15%')).toBeCloseTo(0.7215, 12)
    const cola = [
      'NF\tESTADO - ORIGEM\tESTADO - DESTINO\tNCM\tPRODUTO\tVALOR UNITÁRIO\tQUANTIDADE',
      '2568403\tGO\tSP\t85163100\tSECADOR\t155,20\t70\t10.864,00\tNÃO\t77%\t\t4%\t6,21\t434,56\t18%\t27,94\t1.955,52\t14%\t21,73\t1.520,96',
      '45233\tSC\tSP\t85122011\tFAROL\t117,6\t1\tSIM\t0,7215\t12\t18',
    ].join('\n')
    const itens = lerColagem(cola, lerNumeroBR)
    expect(itens).toHaveLength(2)
    expect(itens[0]).toMatchObject({ nf: '2568403', ufOrigem: 'GO', valorUnit: 155.2, quantidade: 70, st: false, mva: null, aliqInter: 0.04, aliqInterna: 0.18 })
    expect(itens[1]).toMatchObject({ st: true, mva: 0.7215, aliqInter: 0.12, aliqInterna: 0.18 })
  })
})
