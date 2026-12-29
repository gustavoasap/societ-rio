import { describe, expect, it } from 'vitest'
import { compararImpressoes, moverImpressao } from './ordem'

const imp = (id: string, data: string, criado: string, sequencia: number | null = null) => ({ id, data, criado_em: criado, sequencia })

describe('ordem das impressões', () => {
  const base = [imp('a', '2026-12-01', '1'), imp('b', '2026-12-01', '2'), imp('c', '2026-12-01', '3'), imp('d', '2026-12-02', '4')]

  it('sem ordem manual segue a ordem de registro', () => {
    expect([...base].sort(compararImpressoes).map((x) => x.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('subir troca com a vizinha do mesmo dia e renumera o dia', () => {
    const r = moverImpressao(base, 'a', -1)!
    expect(r.mudaData).toBeNull()
    const aplicado = base.map((x) => ({ ...x, ...r.mudancas.find((m) => m.id === x.id) }))
    expect(aplicado.sort(compararImpressoes).map((x) => x.id)).toEqual(['b', 'a', 'c', 'd'])
  })

  it('passar da última do dia leva para o dia seguinte, como a primeira dele', () => {
    const r = moverImpressao(base, 'c', -1)!
    expect(r.mudaData).toBe('2026-12-02')
    const aplicado = base.map((x) => ({ ...x, ...r.mudancas.find((m) => m.id === x.id) }))
    expect(aplicado.sort(compararImpressoes).map((x) => `${x.id}@${x.data.slice(8)}`)).toEqual(['a@01', 'b@01', 'c@02', 'd@02'])
  })

  it('não move além das pontas', () => {
    expect(moverImpressao(base, 'd', -1)).toBeNull()
    expect(moverImpressao(base, 'a', 1)).toBeNull()
  })

  it('impressão nova (sem ordem) fica depois das já ordenadas do dia', () => {
    const l = [imp('x', '2026-12-01', '9', 1), imp('y', '2026-12-01', '1')]
    expect(l.sort(compararImpressoes).map((x) => x.id)).toEqual(['x', 'y'])
  })
})
