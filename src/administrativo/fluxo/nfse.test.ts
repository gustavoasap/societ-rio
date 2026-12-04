import { describe, expect, it } from 'vitest'
import { lerCsvTexto } from '../../lib/planilhaSimples'
import { dataNota, lerRelatorioNfse } from './nfse'

const CAB =
  'Tipo do cliente;Nome do cliente;Documento do cliente;Nome do vendedor;Data de emissão;Data do RPS;RPS;Série;Número;Número da venda;Serviço prestado;CNAE;Descrição do serviço;Status;Valor base;Valor de desconto;ISS retido;Valor do ISS;Alíquota do ISS;Valor de dedução do ISS;Valor do INSS;Alíquota do INSS;Valor de dedução do INSS;Valor do PIS;Alíquota do PIS;Valor do COFINS;Alíquota do COFINS;Valor do CSLL;Alíquota do CSLL;Valor do IRRF;Alíquota do IRRF;Valor total;'
const linha = (nome: string, doc: string, emissao: string, rpsData: string, rps: string, numero: string, status: string, valor: string, extra = 'R$ 0,00') =>
  `Jurídica;${nome};${doc};Vendedor;${emissao};${rpsData};${rps};900;${numero};1;171901 | Contabilidade;6920-6/01;1 Honorários mensais de assessoria contábil. 360,00   ;${status};R$ ${valor};R$ 0,00;Não;R$ 0,00;R$ 0,00;R$ 0,00;${extra};R$ 0,00;R$ 0,00;R$ 0,00;R$ 0,00;R$ 0,00;R$ 0,00;R$ 0,00;R$ 0,00;R$ 0,00;R$ 0,00;R$ ${valor};`

const CSV = [
  CAB,
  linha('LOJA EXEMPLO LTDA', '11222333000181', '25-11-2026', '25-11-2026', '363', '518', 'Emitida com Sucesso', '360,00'),
  linha('COMERCIO TESTE LTDA', '44555666000199', '', '19-11-2026', '347', '347', 'Falha na Emissão', '1.080,00'),
  linha('SERVICOS MODELO ME', '77888999000100', '', '15-11-2026', '340', '512', 'Emitida com Sucesso', '250,00', 'R$ 27,50'),
].join('\n')

describe('relatório de NFS-e do Conta Azul', () => {
  it('lê data no formato dd-mm-aaaa', () => {
    expect(dataNota('25-11-2026')).toBe('2026-11-25')
    expect(dataNota('05/01/2027')).toBe('2027-01-05')
    expect(dataNota('2026-10-13')).toBe('2026-10-13')
    expect(dataNota('')).toBeNull()
  })

  it('lê as notas, usa a data do RPS quando não há emissão e soma as retenções', () => {
    const r = lerRelatorioNfse(lerCsvTexto(CSV))
    expect(r.ignoradas).toEqual([])
    expect(r.notas).toHaveLength(3)
    const [a, b, c] = r.notas
    expect(a).toMatchObject({ chave: '900|363', numero: '518', data_emissao: '2026-11-25', cnpj: '11222333000181', valor_total: 360, status: 'Emitida com Sucesso' })
    expect(a.descricao).toBe('1 Honorários mensais de assessoria contábil. 360,00')
    expect(b).toMatchObject({ data_emissao: '2026-11-19', status: 'Falha na Emissão', valor_total: 1080 })
    expect(c).toMatchObject({ data_emissao: '2026-11-15', valor_retencoes: 27.5, iss_retido: false })
  })

  it('reimportar a mesma nota fica com a última linha', () => {
    const csv = [CSV, linha('COMERCIO TESTE LTDA', '44555666000199', '20-11-2026', '19-11-2026', '347', '520', 'Emitida com Sucesso', '1.080,00')].join('\n')
    const r = lerRelatorioNfse(lerCsvTexto(csv))
    expect(r.notas).toHaveLength(3)
    expect(r.notas.find((n) => n.chave === '900|347')).toMatchObject({ status: 'Emitida com Sucesso', numero: '520', data_emissao: '2026-11-20' })
  })

  it('recusa outro arquivo', () => {
    expect(() => lerRelatorioNfse([['Data', 'Valor'], ['01/01/2026', '10']], 'extrato.csv')).toThrow(/Conta Azul/)
  })
})
