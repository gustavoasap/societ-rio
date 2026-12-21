import { describe, expect, it } from 'vitest'
import { chaveExtrato, extratosRepetidos, type Extrato } from './dados'

const ext = (p: Partial<Extrato>): Extrato => ({
  conta_bancaria_id: 'c1', arquivo: 'a.pdf', importado: '2026-12-01', movimentos: 10, ini: '2026-05-01', fim: '2026-05-31',
  exportados: 0, baixas: 0, classificados: 0, entradas: 100, saidas: 50, ...p,
})

describe('extratosRepetidos', () => {
  it('marca o mesmo extrato importado de novo (mesmo período, quantidade e totais), mesmo em outra conta', () => {
    const a = ext({})
    const b = ext({ conta_bancaria_id: 'c2', arquivo: 'a (1).pdf', importado: '2026-12-09' })
    const c = ext({ arquivo: 'junho.pdf', ini: '2026-06-01', fim: '2026-06-30' })
    const r = extratosRepetidos([a, b, c])
    expect(r.get(chaveExtrato(a))).toEqual([b])
    expect(r.get(chaveExtrato(b))).toEqual([a])
    expect(r.has(chaveExtrato(c))).toBe(false)
  })
  it('não marca quando os totais diferem', () => {
    expect(extratosRepetidos([ext({}), ext({ arquivo: 'b.pdf', saidas: 50.01 })]).size).toBe(0)
  })
})
