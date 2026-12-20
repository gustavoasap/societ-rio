import { describe, expect, it } from 'vitest'
import { combinaBusca } from './lancamentos'

const cat = {
  conta: (r: string) => (r === '13' ? { classificacao: '1.1.2.01.001', descricao: 'Clientes a receber' } : r === '900' ? { classificacao: '1.1.9.01.001', descricao: 'Pendências a identificar' } : undefined),
  historico: (c: string) => (c === '77' ? { descricao: 'PENDENCIA - VERIFICAR COM CLIENTE' } : undefined),
}
const mov = (p: Partial<Parameters<typeof combinaBusca>[0]>) => ({ descricao: 'PIX RECEBIDO FULANO', documento: '', complemento: '', nf_numero: '', contrapartida: '', historico: '', valor: 150.5, ...p })

describe('busca na tabela', () => {
  it('acha pelo texto do histórico padrão, sem diferença de acento e maiúsculas', () => {
    expect(combinaBusca(mov({ historico: '77' }), 'pendência', cat)).toBe(true)
    expect(combinaBusca(mov({ historico: '10' }), 'pendencia', cat)).toBe(false)
  })
  it('acha pelo nome, código e classificação da conta', () => {
    expect(combinaBusca(mov({ contrapartida: '900' }), 'pendencias', cat)).toBe(true)
    expect(combinaBusca(mov({ contrapartida: '13' }), 'clientes', cat)).toBe(true)
    expect(combinaBusca(mov({ contrapartida: '13' }), '1.1.2.01', cat)).toBe(true)
  })
  it('várias palavras: todas precisam aparecer; valor no formato brasileiro', () => {
    expect(combinaBusca(mov({ historico: '77' }), 'fulano pendencia', cat)).toBe(true)
    expect(combinaBusca(mov({ historico: '77' }), 'beltrano pendencia', cat)).toBe(false)
    expect(combinaBusca(mov({}), '150,50', cat)).toBe(true)
  })
})
