import { describe, expect, it } from 'vitest'
import { cpfValido, dispensaSocios, socioPorNome } from './socios'

describe('sócios do cadastro', () => {
  it('valida CPF pelos dígitos verificadores', () => {
    expect(cpfValido('957.568.170-34')).toBe(true)
    expect(cpfValido('957.568.170-35')).toBe(false)
    expect(cpfValido('111.111.111-11')).toBe(false)
    expect(cpfValido('123')).toBe(false)
  })
  it('acha o sócio pelo nome sem diferenciar acento e maiúsculas', () => {
    const s = [{ nome: 'JOSÉ DA SILVA', cpf: '957.568.170-34', qualificacao: null }]
    expect(socioPorNome(s, 'Jose da Silva')?.cpf).toBe('957.568.170-34')
    expect(socioPorNome(s, 'MARIA')).toBeUndefined()
  })
})

describe('sócio só com CPF', () => {
  it('o contrato completa nome e endereço pelo CPF', async () => {
    const { mesclarSocios, socioVazio, camposFaltando, socioSoNomeCpf } = await import('./socios')
    const atuais = [{ ...socioVazio(), nome: '', cpf: '228.096.258-67' }]
    expect(socioSoNomeCpf(atuais[0])).toBe(true)
    expect(camposFaltando(atuais[0])).toContain('nome')
    const r = mesclarSocios(atuais, [{ ...socioVazio(), nome: 'THIAGO FERNANDES RIBEIRO', cpf: '228.096.258-67', rua: 'RUA CARAPICUIBA', cep: '30692-570' }])
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ nome: 'THIAGO FERNANDES RIBEIRO', rua: 'RUA CARAPICUIBA' })
  })
})

describe('MEI', () => {
  it('dispensa sócios só para MEI', () => {
    expect(dispensaSocios({ regime_tributario: 'mei' })).toBe(true)
    expect(dispensaSocios({ regime_tributario: 'simples' })).toBe(false)
    expect(dispensaSocios({ regime_tributario: null })).toBe(false)
  })
})
