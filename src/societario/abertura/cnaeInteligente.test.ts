import { describe, expect, it } from 'vitest'
import lista from '../cnaes.json'
import { COMUNS, sugerirCnaes } from './cnaeInteligente'

const tabela = new Map(lista as [string, string][])
const codigos = (t: string, ja: string[] = []) => sugerirCnaes(t, tabela, ja).map((c) => c.codigo)

describe('sugestão de CNAEs pelo texto do cliente', () => {
  it('só usa códigos que existem na tabela oficial', () => {
    for (const [, cs] of COMUNS) for (const c of cs) expect(tabela.has(c), c).toBe(true)
  })
  it('entende o jeito comum de escrever', () => {
    expect(codigos('venda de roupas e calçados pela internet')).toEqual(['4781400', '4782201'])
    expect(codigos('Restaurante\nMarketing digital')).toEqual(['5611201', '7319003'])
    expect(codigos('cama, mesa e banho')).toEqual(['4755503'])
    expect(codigos('loja de tintas')).toEqual(['4741500'])
    expect(codigos('fabricação de móveis de madeira')).toEqual(['3101200'])
  })
  it('reconhece telefone em todas as formas', () => {
    for (const t of ['comercio de telefone', 'Comércio de telefones', 'venda de aparelhos telefônicos', 'loja de celular', 'vendo iphone']) expect(codigos(t), t).toEqual(['4752100'])
    expect(codigos('atacado de telefones')).toEqual(['4652400'])
    expect(codigos('fabricação de telefones')).toEqual(['2632900'])
    expect(codigos('manutenção de telefone')).toEqual(['9512600'])
  })
  it('reconhece mercadorias comuns', () => {
    const casos: [string, string][] = [['tv', '4753900'], ['sofá', '4754701'], ['pneus', '4530705'], ['frutas', '4724500'], ['remédios', '4771701'], ['alimentos', '4729699'], ['produtos de limpeza', '4789005'], ['camisas', '4781400'], ['motos', '4541203']]
    for (const [t, c] of casos) expect(codigos(`comércio de ${t}`), t).toEqual([c])
  })
  it('não confunde serviço com comércio nem palavras parecidas', () => {
    expect(codigos('conserto de eletrodomésticos')).not.toContain('4753900')
    expect(codigos('locação de carros')).toEqual(['7711000'])
    expect(codigos('limpeza de sofá')).toEqual(['8121400'])
    expect(codigos('robótica')).not.toContain('4774100')
    expect(codigos('decoração')).not.toContain('4789004')
  })
  it('aceita o código escrito e ignora o que já está na lista', () => {
    expect(codigos('4713-0/02')).toEqual(['4713002'])
    expect(codigos('roupas, brinquedos', ['4781400'])).toEqual(['4763601'])
  })
  it('deixa em branco quando não dá para entender', () => {
    for (const t of ['', 'não sei ainda', 'xpto', 'quero vender coisas', 'vendas online', 'impressão 3d']) expect(codigos(t), t).toEqual([])
  })
})
