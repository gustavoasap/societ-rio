import { describe, expect, it } from 'vitest'
import { extrairSenhaTxt } from './senhaTxt'

describe('extrairSenhaTxt', () => {
  it('senha na mesma linha do rótulo', () => {
    expect(extrairSenhaTxt('Senha certificado: Ab12@34')).toEqual({ senha: 'Ab12@34', conferir: false })
    expect(extrairSenhaTxt('SENHA CERTIFICADO:1234')).toEqual({ senha: '1234', conferir: false })
    expect(extrairSenhaTxt('Senha do certificado digital - 9988')).toEqual({ senha: '9988', conferir: false })
    expect(extrairSenhaTxt('Senha certificado 5566')).toEqual({ senha: '5566', conferir: false })
  })
  it('senha na linha de baixo', () => {
    expect(extrairSenhaTxt('Senha certificado:\r\nXyz 789')).toEqual({ senha: 'Xyz 789', conferir: false })
    expect(extrairSenhaTxt('\uFEFFSENHA CERTIFICADO\n\n  abc123  \n')).toEqual({ senha: 'abc123', conferir: false })
  })
  it('só o texto padrão: sem senha', () => {
    expect(extrairSenhaTxt('SENHA CERTIFICADO').senha).toBe('')
    expect(extrairSenhaTxt('Senha certificado: ').senha).toBe('')
    expect(extrairSenhaTxt('   ').senha).toBe('')
  })
  it('arquivo só com a senha', () => {
    expect(extrairSenhaTxt('Q1w2e3')).toEqual({ senha: 'Q1w2e3', conferir: false })
    expect(extrairSenhaTxt('senha@2024')).toEqual({ senha: 'senha@2024', conferir: false })
    expect(extrairSenhaTxt('Senha123')).toEqual({ senha: 'Senha123', conferir: false })
  })
  it('"Senha:" sozinha também é rótulo', () => {
    expect(extrairSenhaTxt('Senha: 4321')).toEqual({ senha: '4321', conferir: false })
  })
  it('texto a mais pede conferência', () => {
    expect(extrairSenhaTxt('Senha certificado: 1234\nVence em 10/2027')).toEqual({ senha: '1234', conferir: true })
    expect(extrairSenhaTxt('Empresa X\nSenha certificado:\n1234')).toEqual({ senha: '1234', conferir: true })
  })
})
