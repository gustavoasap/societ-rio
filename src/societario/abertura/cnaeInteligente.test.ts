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
  it('não confunde serviço com comércio nem palavras parecidas', () => {
    expect(codigos('conserto de eletrodomésticos')).not.toContain('4753900')
    expect(codigos('locação de carros')).toEqual(['7711000'])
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
