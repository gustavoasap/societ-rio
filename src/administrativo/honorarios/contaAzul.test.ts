import { describe, expect, it } from 'vitest'
import type { EstadoMes } from './anteriores'
import { conciliarContaAzul, ehContaAzul, lerLinhasContaAzul } from './contaAzul'
import type { ClienteRef } from './extrato'

const CAB = [
  'Identificador do cliente', 'Nome do cliente', 'Data de competência', 'Data de vencimento', 'Descrição', 'Origem do lançamento', 'Situação',
  'Valor original da parcela (R$)', 'Valor recebido da parcela (R$)', 'Juros realizado (R$)', 'Multa realizado (R$)', 'Desconto realizado (R$)',
  'Valor total recebido da parcela (R$)', 'Data do último pagamento',
]
const venda = (doc: string | null, nome: string | null, desc: string, sit: string, valor: number, rec: number, pago: string, desconto = 0, origem = 'Venda') => [
  doc, nome, '01/09/2026', '10/09/2026', desc, origem, sit, valor, rec, 0, 0, desconto, rec ? rec - desconto - 2.19 : 0, pago,
]
const celulas = [
  CAB,
  venda('11111111000101', 'ALFA', 'Pix recebido - Alfa', 'Quitado', 360, 360, '08/09/2026', 0, 'Lançamento Financeiro'),
  venda('11111111000101', 'ALFA', 'Venda 1', 'Quitado', 360, 360, '08/09/2026'),
  venda('22222222000102', 'BETA', 'Venda 2', 'Quitado', 360, 360, '10/09/2026', 70),
  venda('33333333000103', 'GAMA', 'Venda 3', 'Atrasado', 360, 0, ''),
  venda('44444444000104', 'DELTA', 'Venda 4', 'Perdido/Desconsiderado', 360, 0, ''),
  venda('55555555000105', 'EPSILON', 'Venda 5', 'Quitado', 360, 360, '10/09/2026'),
  venda('66666666000106', 'ZETA', 'Venda 6', 'Quitado', 360, 360, '11/09/2026'),
  venda('77777777000107', 'INATIVA', 'Venda 7', 'Quitado', 360, 360, '11/09/2026'),
  venda(null, null, 'Pix recebido - Fulano', 'Quitado', 180, 180, '10/09/2026', 0, 'Lançamento Financeiro'),
  // CNPJ diferente (filial): não liga pelo nome
  venda('11111111000292', 'ALFA', 'Venda 8', 'Quitado', 360, 360, '12/09/2026'),
]
const clientes: ClienteRef[] = ['ALFA', 'BETA', 'GAMA', 'DELTA', 'EPSILON', 'ZETA', 'INATIVA'].map((n, i) => ({
  id: n, codigo: i + 1, razao_social: n, nome_fantasia: null, cnpj: `${String(i + 1).repeat(8)}00010${i + 1}`, responsavel: null, status: 'assinado',
}))
const base: EstadoMes = { motivo: null, base: 360, valor: 360, recebido: 0, recebidoEm: null }
const estado = (id: string): EstadoMes =>
  id === 'EPSILON' ? { ...base, recebido: 360, recebidoEm: '2026-09-18' }
  : id === 'ZETA' ? { ...base, recebido: 360, recebidoEm: '2026-09-11' }
  : id === 'DELTA' ? { ...base, recebido: 360, recebidoEm: '2026-10-18' }
  : id === 'INATIVA' ? { ...base, motivo: 'Cliente inativo' }
  : base

describe('Visão Contas a Receber do Conta Azul', () => {
  const linhas = lerLinhasContaAzul(celulas)
  it('reconhece o layout e lê a parcela sem a tarifa do boleto e com o desconto', () => {
    expect(ehContaAzul(celulas)).toBe(true)
    expect(ehContaAzul([['Razão Social', 'Vencimento', 'Data Pagto']])).toBe(false)
    expect(linhas).toHaveLength(10)
    expect(linhas[1]).toMatchObject({ mes: '2026-09', recebido: 360, pago: '2026-09-08', avulso: false })
    expect(linhas[2]).toMatchObject({ devido: 290, recebido: 290 })
  })
  it('dá baixa no que falta, sem repetir o Pix avulso, e aponta o resto', () => {
    const p = conciliarContaAzul(linhas, clientes, estado)
    expect(p.itens.map((i) => [i.clienteId, i.valorRecebido, i.recebidoEm, i.valorAjustado])).toEqual([
      ['ALFA', 360, '2026-09-08', undefined],
      ['BETA', 290, '2026-09-10', 290],
    ])
    expect([p.conferidos, p.divergencias, p.emAberto]).toEqual([1, 1, 1])
    expect(p.ignorados.map((i) => i.motivo).join('\n')).toMatch(/Mesmo recebimento de Venda 1[\s\S]*recebido no portal em 18\/10\/2026[\s\S]*Já recebido no portal em 18\/09\/2026[\s\S]*sem data da baixa/)
    expect(p.semVinculo.map((s) => s.nome)).toEqual(['ALFA', 'Pix recebido - Fulano'])
  })
  it('corrige data e valor dos já recebidos quando pedido', () => {
    const p = conciliarContaAzul(linhas, clientes, estado, { corrigir: true })
    expect(p.itens.find((i) => i.clienteId === 'EPSILON')).toMatchObject({ recebidoEm: '2026-09-10', valorRecebido: 360 })
    expect(p.itens.some((i) => i.clienteId === 'ZETA' || i.clienteId === 'DELTA')).toBe(false)
  })
})
