import { describe, expect, it } from 'vitest'
import { gerarXlsx } from '../../lib/planilha'
import { lerRelatorioCmv, NOME_PF } from './relatorio'

const CAB = ['Dt. Escrituração', 'N° NF', 'CFOP', 'Código do NCM', 'Nome Produto', 'Unid.', 'Quantidade', 'Vr Total Item', 'Desconto', 'Frete', 'VR IPI', 'ICMS ST', 'VR ICMS', 'Vr. Contábil', 'CNPJ/CPF Forn/Cliente', 'Nome Forn/Cliente']

function arquivo(titulo: string, linhas: (string | number)[][]) {
  const colunas = CAB.map((_, i) => ({ titulo: i === 0 ? 'Empresa: DELTA IMPORTS LTDA - CNPJ: 11.222.333/0001-81' : i === 1 ? titulo : ' ' }))
  return gerarXlsx({ aba: 'R', colunas, linhas: [CAB, ...linhas] })
}

describe('lerRelatorioCmv', () => {
  it('lê o registro de entradas detalhado por nota', () => {
    const x = arquivo('Registro de Entradas - Detalhado', [
      ['05/10/2026', '123', '2102', '8517.12.31', 'Celular A', 'UN', '10', '1.000,00', '0', '50,00', '0', '0', '120,00', '1.050,00', '11.222.333/0002-62', 'Fornecedor SA'],
      ['05/10/2026', '123', '2102', '8517.12.31', 'Celular B', 'UN', '5', '500,00', '20,00', '0', '0', '0', '60,00', '480,00', '11.222.333/0002-62', 'Fornecedor SA'],
      ['10/11/2026', '130', '1102', '39269090', 'Peça', 'UN', '1', '10,00', '0', '0', '0', '0', '0', '10,00', '11.222.333/0002-62', 'Fornecedor SA'],
    ])
    const r = lerRelatorioCmv(x, 'entradas.xlsx', 'id1')
    expect(r.arquivo.t).toBe('E')
    expect(r.arquivo.cnpj).toBe('11222333000181')
    expect(r.arquivo.competencias).toEqual(['2026-10', '2026-11'])
    const out = r.linhas.find((l) => l.comp === '2026-10')!
    expect(out).toMatchObject({ cfop: '2102', ncm: '85171231', nota: '123', qtd: 15, custo: 1530, icms: 180, n: 2, data: '2026-10-05' })
  })

  it('agrupa as saídas para pessoa física', () => {
    const x = arquivo('Registro de Saídas - Detalhado', [
      ['05/10/2026', '1', '5102', '85171231', 'Celular', 'UN', '1', '300,00', '0', '0', '0', '0', '0', '300,00', '529.982.247-25', 'Fulano'],
      ['06/10/2026', '2', '5102', '85171231', 'Celular', 'UN', '2', '600,00', '0', '0', '0', '0', '0', '600,00', '111.444.777-35', 'Beltrano'],
    ])
    const r = lerRelatorioCmv(x, 'saidas.xlsx', 'id2')
    expect(r.arquivo.t).toBe('S')
    expect(r.linhas).toHaveLength(1)
    expect(r.linhas[0]).toMatchObject({ nome: NOME_PF, doc: '', qtd: 3, valor: 900 })
    expect(r.linhas[0].nota).toBeUndefined()
  })
})
