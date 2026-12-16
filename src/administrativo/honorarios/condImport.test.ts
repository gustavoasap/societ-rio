import { describe, expect, it } from 'vitest'
import { analisarCondicoes, cnpjDigitos } from './condImport'
import type { ClienteHon, PlanoParceiro } from './calculo'

const cli = (o: Partial<ClienteHon>): ClienteHon => ({
  id: 'c1',
  codigo: 1,
  razao_social: 'EMPRESA A',
  nome_fantasia: null,
  cnpj: '01234567000189',
  responsavel: null,
  status: 'assinado',
  data_inicio_servicos: null,
  carencia_meses: null,
  data_abertura: '2026-12-23',
  parceiro_id: 'way',
  sem_honorario: false,
  sem_honorario_motivo: null,
  ...o,
})
const clientes = [
  cli({}),
  cli({ id: 'c2', cnpj: '11222333000144', parceiro_id: null }),
  cli({ id: 'c3', cnpj: '55666777000188', parceiro_id: 'outro' }),
]
const parceiros = [
  { id: 'way', nome: 'Way Group' },
  { id: 'outro', nome: 'Contabiliza Parceiros' },
]
const planos: PlanoParceiro[] = [
  { id: 'w3', parceiro_id: 'way', nome: 'Way Group - 3 meses', meses: 3, ativo: true },
  { id: 'w6', parceiro_id: 'way', nome: 'Way Group - 6 meses', meses: 6, ativo: true },
]
const cab = ['CNPJ', 'Parceiro', 'Plano']

describe('importação de condições por planilha', () => {
  it('CNPJ que perdeu o zero à esquerda no Excel', () => {
    expect(cnpjDigitos('1234567000189')).toBe('01234567000189')
    expect(cnpjDigitos('01.234.567/0001-89')).toBe('01234567000189')
  })

  it('acha o plano pelo nome ou pelo número de meses e o parceiro pelo nome parcial', () => {
    const r = analisarCondicoes(
      [cab, ['1234567000189', 'Way', '3'], ['11222333000144', 'WAY GROUP', 'Way Group - 6 meses']],
      clientes,
      parceiros,
      planos,
      [],
    )
    expect(r[0]).toMatchObject({ nivel: 'ok', plano: { id: 'w3' } })
    // sem parceiro na Base: grava o da planilha (advertência)
    expect(r[1]).toMatchObject({ nivel: 'advertencia', plano: { id: 'w6' }, gravarParceiro: true })
  })

  it('sem cobertura não precisa de parceiro; erros de parceiro diferente e plano inexistente', () => {
    const r = analisarCondicoes(
      [cab, ['01234567000189', '', 'Sem cobertura'], ['55666777000188', 'Way Group', '3 meses'], ['01234567000189', 'Way', '12'], ['999', 'Way', '3']],
      clientes,
      parceiros,
      planos,
      [],
    )
    expect(r[0]).toMatchObject({ semCobertura: true })
    expect(r[1].nivel).toBe('erro')
    expect(r[1].motivos.join()).toMatch(/Contabiliza/)
    expect(r[2].motivos.join()).toMatch(/não cadastrado/)
    expect(r[3].motivos.join()).toMatch(/CNPJ inválido/)
    // CNPJ repetido: só a última linha vale (a 1ª vira erro)
    expect(r[0].nivel).toBe('erro')
  })

  it('marca quando a condição já é a mesma', () => {
    const r = analisarCondicoes([cab, ['01234567000189', 'Way', '3']], clientes, parceiros, planos, [{ cliente_id: 'c1', plano_id: 'w3', observacao: null }])
    expect(r[0].semMudanca).toBe(true)
  })
})

describe('planos com os mesmos meses', () => {
  it('pelo número de meses fica ambíguo; pelo nome acha o plano certo', () => {
    const mais = [...planos, { id: 'w3p', parceiro_id: 'way', nome: 'Way Group - 3 meses Promoção', meses: 3, ativo: true }]
    const r = analisarCondicoes([cab, ['01234567000189', 'Way', '3'], ['11222333000144', 'Way', 'Way Group - 3 meses Promoção']], clientes, parceiros, mais, [])
    expect(r[0].nivel).toBe('erro')
    expect(r[0].motivos.join()).toMatch(/2 planos de 3 meses/)
    expect(r[1].plano?.id).toBe('w3p')
  })
})

describe('modelo de planilha', () => {
  it('a planilha no formato do modelo é lida de volta (CNPJ como texto)', async () => {
    const { gerarXlsxAbas } = await import('../../lib/planilha')
    const { lerXlsx } = await import('../../lib/planilhaSimples')
    const arq = gerarXlsxAbas([
      { aba: 'Condições', colunas: cab.map((titulo) => ({ titulo })), linhas: [['01.234.567/0001-89', 'Way', 'Way Group - 3 meses']] },
      { aba: 'Planos cadastrados', colunas: [{ titulo: 'Parceiro' }], linhas: [['Way Group']] },
    ])
    const linhas = lerXlsx((arq as Uint8Array).buffer as ArrayBuffer)
    const r = analisarCondicoes(linhas, clientes, parceiros, planos, [])
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ nivel: 'ok', plano: { id: 'w3' } })
  })
})
