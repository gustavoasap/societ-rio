import { describe, expect, it } from 'vitest'
import { baseAcumulada, calcular, memoriaRbt12, type Dados } from './calculo'

// Planilha de projeção do escritório (empresa aberta em 15/05/2026, Anexo I)
const planilha: Dados = {
  inicio: '2026-05-15',
  atividades: [{ id: 'a', anexo: 'I', descricao: 'Revenda' }],
  meses: {
    '2026-05': { receitas: { a: 0 } },
    '2026-06': { receitas: { a: 54462.73 } },
    '2026-07': { receitas: { a: 126217.11 } },
    '2026-08': { receitas: { a: 144041 } },
    '2026-09': { receitas: { a: 124155.72 } },
  },
}

describe('projeção do Simples Nacional', () => {
  it('confere com a planilha do escritório (Anexo I, início de atividade)', () => {
    const l = calcular(planilha, '2026-05', '2026-09')
    expect(l.map((x) => x.regra)).toEqual(['inicio', 'media', 'media', 'media', 'media'])
    expect(l.map((x) => x.rbt12)).toEqual([0, 0, 326776.38, 722719.36, 974162.52])
    expect(l.map((x) => x.imposto)).toEqual([0, 2178.51, 6919.53, 10928.04, 10417.07])
    expect(l[2].atividades[0].efetiva).toBeCloseTo(0.05482243159680023, 12)
    expect(l[4].atividades[0].faixa).toBe(4)
  })

  it('projeta o mês seguinte mesmo sem faturamento informado', () => {
    const l = calcular(planilha, '2026-10', '2026-10')
    expect(l[0].mes).toBe(6)
    expect(l[0].rbt12).toBe(r((0 + 54462.73 + 126217.11 + 144041 + 124155.72) / 5 * 12))
    expect(l[0].imposto).toBe(0)
    expect(l[0].atividades[0].efetiva).toBeGreaterThan(0.08)
  })

  it('a partir do 13º mês usa a soma dos 12 meses anteriores', () => {
    expect(baseAcumulada([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], 13)).toEqual({ valor: 2 + 3 + 4 + 5 + 6 + 7 + 8 + 9 + 10 + 11 + 12 + 13, regra: 'rbt12' })
    expect(baseAcumulada([5, 7], 0)).toEqual({ valor: 60, regra: 'inicio' })
  })

  it('segrega receitas: faixa pela RBT12 total e tabela de cada anexo, com Fator R', () => {
    const meses: Dados['meses'] = {}
    for (let k = 0; k < 14; k++) {
      const c = `${2025 + Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`
      meses[c] = { receitas: { com: 50000, srv: 30000 }, folha: 25000 }
    }
    const d: Dados = {
      inicio: '2025-01-10',
      atividades: [
        { id: 'com', anexo: 'I', descricao: 'Comércio' },
        { id: 'srv', anexo: 'III_V', descricao: 'Serviços' },
      ],
      meses,
    }
    const l = calcular(d, '2026-02', '2026-02')[0]
    expect(l.regra).toBe('rbt12')
    expect(l.rbt12).toBe(960000)
    expect(l.fatorR).toBeCloseTo(0.3125)
    expect(l.atividades[0]).toMatchObject({ anexoAplicado: 'I', faixa: 4, imposto: 4178.13 })
    expect(l.atividades[1]).toMatchObject({ anexoAplicado: 'III', faixa: 4, imposto: 3686.25 })
    expect(l.imposto).toBe(7864.38)
    // partilha soma o imposto
    const t = Object.values(l.atividades[0].tributos).reduce((a, b) => a + (b ?? 0), 0)
    expect(t).toBeCloseTo(4178.13, 1)

    // sem folha suficiente vai para o Anexo V
    for (const c of Object.keys(meses)) meses[c].folha = 5000
    expect(calcular(d, '2026-02', '2026-02')[0].atividades[1].anexoAplicado).toBe('V')
  })

  it('avisa meses sem faturamento e explica a RBT12', () => {
    const d: Dados = { ...planilha, meses: { '2026-05': { receitas: { a: 10000 } }, '2026-07': { receitas: { a: 20000 } } } }
    const l = calcular(d, '2026-05', '2026-07')
    expect(l[2].alertas.some((a) => a.includes('sem faturamento'))).toBe(true)
    expect(memoriaRbt12(l[0])).toContain('× 12')
    expect(memoriaRbt12(l[2])).toContain('÷ 2 meses')
    // memória correta mesmo calculando só um mês no meio
    expect(memoriaRbt12(calcular(d, '2026-07', '2026-07')[0])).toContain('de 05/2026 a 06/2026 ÷ 2 meses')
  })
})

const r = (v: number) => Math.round(v * 100) / 100
