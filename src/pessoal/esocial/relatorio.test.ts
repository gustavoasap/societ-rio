import { describe, expect, it } from 'vitest'
import { linhaDaRodada, precisaReenviar, type EventoRodada, type ItemRodada } from './relatorio'

const ev = (p: Partial<EventoRodada> & Pick<EventoRodada, 'id' | 'tipo'>): EventoRodada => ({
  competencia: '2026-03-01',
  status: 'processado',
  origem: 'api',
  falta_procuracao: false,
  enviado_em: '2026-12-01T10:00:00Z',
  ...p,
})

const item = (p: Partial<ItemRodada> = {}): ItemRodada => ({ clienteId: 'c1', idsAntes: [], tinhaTabelas: false, estado: 'pronto', resultado: { cliente_id: 'c1', acao: 'em_dia', mensagem: 'Tudo enviado.', ok: true }, ...p })

describe('resultado da rodada de envio', () => {
  it('empresa que já tinha S-1000/S-1005: lista só os S-1299 enviados agora, mês a mês, com o atraso', () => {
    const antigos = [ev({ id: 'a', tipo: 'S-1000' }), ev({ id: 'b', tipo: 'S-1005' }), ev({ id: 'c', tipo: 'S-1299', competencia: '2026-03-01' })]
    const novos = [
      ev({ id: 'd', tipo: 'S-1299', competencia: '2026-04-01' }),
      ev({ id: 'e', tipo: 'S-1299', competencia: '2026-11-01' }),
    ]
    const l = linhaDaRodada(item({ idsAntes: ['a', 'b', 'c'], tinhaTabelas: true }), [...antigos, ...novos])
    expect(l.situacao).toBe('ok')
    expect(l.tinhaTabelas).toBe(true)
    expect(l.tabelasAgora).toEqual([])
    expect(l.meses).toEqual([
      { competencia: '2026-04', dias: 200 },
      { competencia: '2026-11', dias: 0 },
    ])
  })

  it('empresa nova: S-1000 e S-1005 enviados agora', () => {
    const l = linhaDaRodada(item(), [ev({ id: 'x', tipo: 'S-1005' }), ev({ id: 'y', tipo: 'S-1000' })])
    expect(l.tabelasAgora).toEqual(['S-1000', 'S-1005'])
  })

  it('falta de procuração: pelo retorno do servidor ou pelo evento recusado agora', () => {
    expect(linhaDaRodada(item({ resultado: { cliente_id: 'c1', acao: 'procuracao', mensagem: 'x', ok: false } }), []).situacao).toBe('procuracao')
    const l = linhaDaRodada(item({ resultado: { cliente_id: 'c1', acao: 'erro', mensagem: 'x', ok: false } }), [ev({ id: 'z', tipo: 'S-1000', status: 'erro', falta_procuracao: true })])
    expect(l.situacao).toBe('procuracao')
    expect(precisaReenviar(l)).toBe(true)
  })

  it('outros problemas e lote ainda em processamento precisam de reenvio; em dia não', () => {
    const prob = linhaDaRodada(item({ resultado: { cliente_id: 'c1', acao: 'cadastro', mensagem: 'CNAE inválido', ok: false } }), [])
    expect(prob.situacao).toBe('problema')
    const ag = linhaDaRodada(item({ resultado: { cliente_id: 'c1', acao: 'aguardar', mensagem: 'em processamento', ok: true } }), [])
    expect(ag.situacao).toBe('aguardando')
    expect([prob, ag].every(precisaReenviar)).toBe(true)
    expect(precisaReenviar(linhaDaRodada(item(), []))).toBe(false)
  })

  it('ignora eventos de antes da rodada e os manuais', () => {
    const l = linhaDaRodada(item({ idsAntes: ['old'] }), [ev({ id: 'old', tipo: 'S-1299' }), ev({ id: 'm', tipo: 'S-1000', origem: 'manual' })])
    expect(l.meses).toEqual([])
    expect(l.tabelasAgora).toEqual([])
  })

  it('S-1000/S-1005 que o eSocial disse já existirem contam como "já tinham", não como enviados agora', () => {
    const l = linhaDaRodada(item(), [ev({ id: 'x', tipo: 'S-1000', origem: 'existente' }), ev({ id: 'y', tipo: 'S-1005', origem: 'existente' })])
    expect(l.tinhaTabelas).toBe(true)
    expect(l.tabelasAgora).toEqual([])
  })

  it('na fila / em andamento', () => {
    expect(linhaDaRodada(item({ estado: 'rodando', resultado: null }), []).situacao).toBe('rodando')
  })
})
