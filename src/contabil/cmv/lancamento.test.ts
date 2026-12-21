import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { lerXlsx } from '../../tributario/importacao/xlsx'
import { CONTAS_PADRAO, gerarLancamento, ultimoDia } from './lancamento'

const modelo = new Uint8Array(readFileSync(new URL('./modelo-lancamentos.xlsx', import.meta.url)))

describe('lançamento contábil do CMV', () => {
  it('último dia do mês', () => {
    expect(ultimoDia('2026-02')).toBe('2026-02-28')
    expect(ultimoDia('2028-02')).toBe('2028-02-29')
    expect(ultimoDia('2026-05')).toBe('2026-05-31')
    expect(ultimoDia('2026-12')).toBe('2026-12-31')
  })

  it('preenche o modelo: data no último dia, MM/AAAA, valor do CMV e contas 270/23/305', () => {
    const arq = gerarLancamento(modelo, [{ competencia: '2026-05', valor: 155215.434 }], CONTAS_PADRAO)
    const c = lerXlsx(arq)
    expect(c[0].slice(0, 6)).toEqual(['Data', 'Conta', 'Valor', 'Debito', 'Credito', 'Historico'])
    expect(c).toHaveLength(2)
    const [data, conta, valor, deb, cred, hist] = c[1]
    expect(new Date(Date.UTC(1899, 11, 30) + Number(data) * 86_400_000).toISOString().slice(0, 10)).toBe('2026-05-31')
    expect(conta).toBe('05/2026')
    expect(valor).toBe(155215.43)
    expect([deb, cred, hist]).toEqual([270, 23, 305])
    expect(c[1].slice(8).filter((v) => v !== '' && v !== null && v !== undefined)).toEqual([]) // Documento e CNPJ vazios
  })

  it('aceita várias competências (uma linha por mês)', () => {
    const c = lerXlsx(gerarLancamento(modelo, [{ competencia: '2026-04', valor: 0 }, { competencia: '2026-06', valor: 10 }], CONTAS_PADRAO))
    expect(c.slice(1).map((l) => l[1])).toEqual(['04/2026', '06/2026'])
  })
})
