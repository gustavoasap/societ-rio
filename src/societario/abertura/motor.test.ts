import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { comLtda, conferirEstrutura, cpfValido, errosDoPasso, montarBlocos, montarPassos, moedaBR, normalizarPasso, perguntasVisiveis, respostasFinais, tituloPasso } from './motor'
import { montarPdf, nomeArquivoPdf, textoPdf } from './pdf'
import type { Atividades, Estrutura, Respostas } from './tipos'

// Os dois formulários iniciais, lidos da própria migration
const sql = readFileSync('supabase/migrations/20261225000000_formulario_abertura.sql', 'utf8')
const [geral, way] = [...sql.matchAll(/\$json\$([\s\S]*?)\$json\$/g)].map((m) => JSON.parse(m[1]) as Estrutura)

const socio = (nome: string, extra = {}) => ({ nome_socio: nome, estado_civil: 'Solteiro(a)', ...extra })
const base = (natureza: string, socios: string, pessoal: Record<string, unknown>[]): Respostas => ({ empresa: [{ natureza, num_socios: socios }], pessoal: pessoal as Respostas[string] })
const visiveis = (e: Estrutura, r: Respostas, i: number) => perguntasVisiveis(e, r, montarPassos(e, r)[i]).map((p) => p.id)

describe('formulários iniciais', () => {
  it('são válidos', () => {
    expect(conferirEstrutura('Geral', geral)).toEqual([])
    expect(conferirEstrutura('Way', way)).toEqual([])
  })
  it('abrem uma seção de informações pessoais por sócio', () => {
    expect(montarPassos(geral, base('Sociedade Empresária Limitada', '1', []))).toHaveLength(2)
    const p = montarPassos(geral, base('Sociedade Empresária Limitada', '3', []))
    expect(p.map(tituloPasso)).toEqual(['Informações da Empresa', 'Informações Pessoais - Sócio 1 de 3', 'Informações Pessoais - Sócio 2 de 3', 'Informações Pessoais - Sócio 3 de 3'])
    expect(montarPassos(geral, base('', '99999', []))).toHaveLength(21)
  })
  it('só pedem os dados do cônjuge do sócio casado', () => {
    const r = base('Sociedade Empresária Limitada', '2', [socio('A'), socio('B', { estado_civil: 'Casado(a)' })])
    expect(visiveis(geral, r, 1)).not.toContain('regime_bens')
    expect(visiveis(geral, r, 2)).toEqual(expect.arrayContaining(['regime_bens', 'cpf_conjuge', 'nome_conjuge']))
  })
  it('não deixam passar sem as obrigatórias', () => {
    const r = base('', '', [])
    const erros = errosDoPasso(geral, r, montarPassos(geral, r)[0])
    expect(Object.keys(erros)).toEqual(geral.secoes[0].perguntas.filter((p) => p.obrigatoria).map((p) => p.id))
    expect(errosDoPasso(geral, r, montarPassos(geral, r)[1])).toHaveProperty('rg')
    expect(errosDoPasso(geral, r, montarPassos(geral, r)[1])).not.toHaveProperty('cnh')
  })
})

describe('razão social', () => {
  it('termina com um único LTDA', () => {
    for (const n of ['Padaria Sol', 'Padaria Sol ltda', 'Padaria Sol - LTDA.', 'Padaria Sol LTDA']) expect(comLtda(n)).toBe('Padaria Sol LTDA')
    expect(comLtda('  ')).toBe('')
  })
  it('é o nome do titular no Empresário Individual, que tem um só', () => {
    const r = base('Empresário Individual', '2', [socio('Maria da Silva')])
    expect(errosDoPasso(geral, r, montarPassos(geral, r)[0])).toHaveProperty('num_socios')
    expect(errosDoPasso(geral, r, montarPassos(geral, r)[0])).not.toHaveProperty('razao_social')
    expect(respostasFinais(geral, r).empresa[0].razao_social).toBe('Maria da Silva')
  })
})

describe('endereço e atividades do formulário Way', () => {
  const erros = (dados: Record<string, unknown>) => {
    const r = { empresa: [dados] } as Respostas
    return errosDoPasso(way, r, montarPassos(way, r)[0])
  }
  const vazio = { cep: '', logradouro: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '' }
  it('no endereço WAY pede só o Box; em outro, o endereço completo', () => {
    expect(erros({}).endereco_empresa).toMatch(/Escolha/)
    expect(erros({ endereco_empresa: { ...vazio, fixo: true } }).endereco_empresa).toBe('Informe: Box.')
    expect(erros({ endereco_empresa: { ...vazio, fixo: true, complemento: 'Box 12' } }).endereco_empresa).toBeUndefined()
    expect(erros({ endereco_empresa: { ...vazio, fixo: false } }).endereco_empresa).toMatch(/obrigatório/)
    const r = respostasFinais(way, { empresa: [{ endereco_empresa: { ...vazio, fixo: true, complemento: 'Box 12' } }] })
    expect(r.empresa[0].endereco_empresa).toMatchObject({ cep: '05095-000', logradouro: 'Rua Camacam', numero: '249', complemento: 'Box 12' })
  })
  it('exige o número do IPTU no endereço da empresa', () => {
    const completo = { cep: '01001-000', logradouro: 'Praça da Sé', numero: '1', complemento: '', bairro: 'Sé', cidade: 'São Paulo', uf: 'SP', fixo: false }
    expect(erros({ endereco_empresa: { ...completo, iptu: ' ' } }).endereco_empresa).toBe('Complete o endereço: número do IPTU.')
    expect(erros({ endereco_empresa: { ...completo, iptu: '123.456' } }).endereco_empresa).toBeUndefined()
  })
  it('pergunta se deseja acrescentar atividades', () => {
    const a: Atividades = { predefinidas: [{ codigo: '4713002', descricao: 'Lojas de variedades' }], objeto: '', acrescentar: '', texto: '', cnaes: [] }
    expect(erros({ atividades: a }).atividades).toMatch(/acrescentar/)
    expect(erros({ atividades: { ...a, acrescentar: 'Não' } }).atividades).toBeUndefined()
    expect(erros({ atividades: { ...a, acrescentar: 'Sim' } }).atividades).toMatch(/Descreva/)
  })
  it('não oferece endereço pré-definido no pessoal nem no formulário geral', () => {
    expect(way.secoes[1].perguntas.some((p) => p.enderecoFixo || p.iptu)).toBe(false)
    expect(geral.secoes.flatMap((s) => s.perguntas).some((p) => p.enderecoFixo || p.blocoId)).toBe(false)
  })
})

describe('envio', () => {
  it('formata o capital social e a razão social ao avançar', () => {
    for (const v of ['10000', '10.000', '10000,00', 'R$ 10.000,00']) expect(moedaBR(v)).toBe('R$ 10.000,00')
    const r: Respostas = { empresa: [{ natureza: 'Sociedade Empresária Limitada', razao_social: 'Sol', capital_social: '10000' }] }
    expect(normalizarPasso(geral, r, montarPassos(geral, r)[0]).empresa[0]).toMatchObject({ razao_social: 'Sol LTDA', capital_social: 'R$ 10.000,00' })
  })
  it('descarta respostas que deixaram de valer', () => {
    const r = base('Sociedade Empresária Limitada', '1', [socio('A', { regime_bens: 'Comunhão parcial de bens' }), socio('B')])
    const f = respostasFinais(geral, r)
    expect(f.pessoal).toHaveLength(1)
    expect(f.pessoal[0]).not.toHaveProperty('regime_bens')
  })
  it('valida CPF', () => {
    expect(cpfValido('529.982.247-25')).toBe(true)
    expect(cpfValido('529.982.247-26')).toBe(false)
    expect(cpfValido('111.111.111-11')).toBe(false)
  })
  it('gera o PDF com uma página por seção', async () => {
    const r = respostasFinais(geral, base('Sociedade Empresária Limitada', '2', [socio('A'), socio('B')]))
    const doc = await montarPdf({ formulario: 'F', cliente: 'C', estrutura: geral, respostas: r, data: new Date() })
    expect(montarBlocos(geral, r)).toHaveLength(3)
    expect(doc.getNumberOfPages()).toBe(3)
    expect(textoPdf('Ação “x” – 😀')).toBe('Ação "x" - ')
    expect(nomeArquivoPdf('Way|ASAP', 'João')).toBe('Joao - Way ASAP.pdf')
  })
})

describe('conferência do cadastro', () => {
  it('aponta condição quebrada', () => {
    const e = structuredClone(geral)
    e.secoes[1].perguntas.find((p) => p.id === 'estado_civil')!.opcoes = ['Solteiro', 'Casado']
    expect(conferirEstrutura('x', e).join()).toMatch(/não existe mais/)
    const f = structuredClone(geral)
    f.secoes.reverse()
    expect(conferirEstrutura('x', f).join()).toMatch(/repetição/)
  })
})
