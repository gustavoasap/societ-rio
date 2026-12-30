import { describe, expect, it } from 'vitest'
import { avaliarBaixa, entraNaBusca } from './baixadas'
import { deBrasilApi, deCnpja, deSerpro } from '../lib/cnpj'

describe('busca de empresas baixadas', () => {
  it('reconhece a baixa e a data em todas as fontes', () => {
    const esperado = { tipo: 'baixada', data: '2026-08-14' }
    expect(avaliarBaixa(deBrasilApi({ descricao_situacao_cadastral: 'BAIXADA', data_situacao_cadastral: '2026-08-14' }))).toEqual(esperado)
    expect(avaliarBaixa(deCnpja({ status: { id: 8, text: 'Baixada' }, statusDate: '2026-08-14' }))).toEqual(esperado)
    expect(avaliarBaixa(deSerpro({ situacaoCadastral: { codigo: '8', data: '20260814' } }))).toEqual(esperado)
  })
  it('baixada sem data não é inativada; inapta e ativa não são baixa', () => {
    expect(avaliarBaixa({ situacao: 'BAIXADA', dataSituacao: null })).toEqual({ tipo: 'sem_data' })
    expect(avaliarBaixa({ situacao: 'Inapta', dataSituacao: '2026-01-01' })).toEqual({ tipo: 'nao_baixada', situacao: 'INAPTA' })
    expect(avaliarBaixa({ situacao: 'ATIVA', dataSituacao: '2026-01-01' }).tipo).toBe('nao_baixada')
    expect(avaliarBaixa({ situacao: null, dataSituacao: null })).toEqual({ tipo: 'nao_baixada', situacao: null })
  })
  it('consulta ativos e inativos sem data; não mexe em quem já tem data nem em distrato', () => {
    const c = { cnpj: '12345678000190', status: 'assinado' as const, data_encerramento: null, motivo_encerramento: null }
    expect(entraNaBusca(c)).toBe(true)
    expect(entraNaBusca({ ...c, status: 'encerrado' })).toBe(true)
    expect(entraNaBusca({ ...c, status: 'encerrado', data_encerramento: '2026-05-01' })).toBe(false)
    expect(entraNaBusca({ ...c, status: 'encerrado', motivo_encerramento: 'distrato' })).toBe(false)
    expect(entraNaBusca({ ...c, cnpj: null })).toBe(false)
  })
})
