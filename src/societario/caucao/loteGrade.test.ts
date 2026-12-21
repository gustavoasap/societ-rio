import { describe, expect, it } from 'vitest'
import { alteracaoDaLinha, comErro, linhaVazia, novoClienteDaLinha, pendentesDoTipo, validarGrade } from './loteGrade'
import { estadoEtapas, faseAtual, finalizado, prontoParaTransferir } from './etapas'
import type { Caucao } from './tipos'

const c = (o: Partial<Caucao>) =>
  ({
    id: 'x',
    cliente: 'X',
    valor_caucao: null,
    data_recebimento: null,
    junta_uf: null,
    taxa_junta: null,
    data_pagamento_taxa: null,
    valor_certificado: null,
    data_pagamento_certificado: null,
    data_apropriacao: null,
    ...o,
  }) as Caucao

const HOJE = '2026-12-09'
const base = [
  c({ id: 'a', cliente: 'PADARIA PAO QUENTE LTDA', valor_caucao: 1000 }),
  c({ id: 'b', cliente: 'TECHSOFT', valor_caucao: 500, data_recebimento: '2026-11-01', data_apropriacao: '2026-11-30' }),
  c({ id: 'c', cliente: 'CLINICA', taxa_junta: 218.99, data_pagamento_taxa: '2026-11-10' }),
]

describe('lançamento em lote por grade', () => {
  it('ignora linhas vazias', () => {
    const r = validarGrade('recebimentos', [linhaVazia('1')], base, HOJE)
    expect(r[0].vazia).toBe(true)
    expect(r[0].problemas).toHaveLength(0)
  })

  it('recebimento: exige cliente, data e valor; recusa data futura', () => {
    const [r] = validarGrade('recebimentos', [linhaVazia('1', { valor: '100' })], base, HOJE)
    expect(r.problemas.map((p) => p.texto)).toEqual(expect.arrayContaining(['Selecione o cliente.', 'Informe a data.']))
    const [f] = validarGrade('recebimentos', [linhaVazia('1', { caucaoId: 'a', valor: '1.000,00', data: '2026-12-20' })], base, HOJE)
    expect(comErro(f)).toBe(true)
  })

  it('recebimento válido grava valor e data', () => {
    const [r] = validarGrade('recebimentos', [linhaVazia('1', { caucaoId: 'a', valor: 'R$ 1.000,00', data: '2026-12-01' })], base, HOJE)
    expect(comErro(r)).toBe(false)
    expect(r.problemas).toHaveLength(0)
    expect(alteracaoDaLinha('recebimentos', r)).toEqual({ valor_caucao: 1000, data_recebimento: '2026-12-01' })
  })

  it('não deixa lançar em cliente finalizado nem repetido', () => {
    const r = validarGrade(
      'certificados',
      [linhaVazia('1', { caucaoId: 'b', valor: '180', data: '2026-12-01' }), linhaVazia('2', { caucaoId: 'a', valor: '180', data: '2026-12-01' }), linhaVazia('3', { caucaoId: 'a', valor: '180', data: '2026-12-01' })],
      base,
      HOJE,
    )
    expect(comErro(r[0])).toBe(true)
    expect(r[1].problemas.some((p) => p.texto === 'Cliente repetido na lista.')).toBe(true)
  })

  it('taxa: avisa substituição e grava a junta', () => {
    const [r] = validarGrade('taxas', [linhaVazia('1', { caucaoId: 'c', valor: '281,08', data: '2026-12-02', juntaUf: 'MG' })], base, HOJE)
    expect(comErro(r)).toBe(false)
    expect(r.problemas.filter((p) => p.gravidade === 'alerta')).toHaveLength(2)
    expect(alteracaoDaLinha('taxas', r)).toEqual({ taxa_junta: 281.08, data_pagamento_taxa: '2026-12-02', junta_uf: 'MG' })
  })

  it('certificado com valor 0 (não se aplica) é aceito', () => {
    const [r] = validarGrade('certificados', [linhaVazia('1', { caucaoId: 'a', valor: '0', data: '2026-12-02' })], base, HOJE)
    expect(comErro(r)).toBe(false)
  })

  it('clientes: recusa nome já cadastrado (ignorando Ltda e acento) e repetido', () => {
    const r = validarGrade(
      'clientes',
      [linhaVazia('1', { nome: 'Padaria Pão Quente' }), linhaVazia('2', { nome: 'Nova Empresa' }), linhaVazia('3', { nome: 'nova empresa ltda' })],
      base,
      HOJE,
    )
    expect(comErro(r[0])).toBe(true)
    expect(comErro(r[1])).toBe(true)
    const [ok] = validarGrade('clientes', [linhaVazia('1', { nome: 'Mercado Bom', valor: '800', responsavel: 'p1', parceiroId: 'p1', cobertura: '3' })], base, HOJE)
    expect(comErro(ok)).toBe(false)
    expect(novoClienteDaLinha(ok)).toMatchObject({
      cliente: 'MERCADO BOM',
      valor_caucao: 800,
      responsavel_tipo: 'parceiro',
      responsavel_parceiro_id: 'p1',
      cobertura_meses: 3,
    })
  })

  it('pendentes: quem não tem o lançamento e não foi finalizado', () => {
    expect(pendentesDoTipo('recebimentos', base).map((x) => x.id)).toEqual(['a', 'c'])
    expect(pendentesDoTipo('taxas', base).map((x) => x.id)).toEqual(['a'])
  })
})

describe('etapas do caução', () => {
  it('fase atual e conclusão', () => {
    const x = c({ valor_caucao: 1000, data_recebimento: '2026-11-01', taxa_junta: 0, valor_certificado: 180 })
    expect(estadoEtapas(x)).toEqual({ caucao: 'ok', taxa: 'ok', certificado: 'parcial', transferencia: 'pendente' })
    expect(faseAtual(x)).toBe('certificado')
    expect(prontoParaTransferir(x)).toBe(false)
    const y = { ...x, data_pagamento_certificado: '2026-11-05' }
    expect(prontoParaTransferir(y)).toBe(true)
    expect(faseAtual(y)).toBe('transferencia')
    expect(finalizado({ ...y, data_apropriacao: '2026-11-30' })).toBe(true)
    expect(faseAtual({ ...y, data_apropriacao: '2026-11-30' })).toBe(null)
  })
})
