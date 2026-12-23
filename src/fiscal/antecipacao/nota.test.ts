import { describe, expect, it } from 'vitest'
import { DOMParser } from '@xmldom/xmldom'
import { aliqInterDoItem, conferirEmpresa, lerDanfeLinhas, lerNfeXml } from './nota'

const CHAVE = '42260611222333000181550010000452331000000017' // SC, emitente 11.222.333/0001-81, NF 45233

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe${CHAVE}" versao="4.00">
<ide><nNF>45233</nNF><mod>55</mod><tpNF>1</tpNF><dhEmi>2026-07-03T10:00:00-03:00</dhEmi></ide>
<emit><CNPJ>11222333000181</CNPJ><xNome>FORNECEDOR SC LTDA</xNome><enderEmit><UF>SC</UF></enderEmit></emit>
<dest><CNPJ>23998007000140</CNPJ><enderDest><UF>SP</UF></enderDest></dest>
<det nItem="1"><prod><xProd>FAROL LD AUX NEBL</xProd><NCM>85122011</NCM><qCom>1.0000</qCom><vUnCom>117.6000000000</vUnCom></prod>
<imposto><ICMS><ICMS00><orig>0</orig><CST>00</CST><pICMS>12.00</pICMS></ICMS00></ICMS></imposto></det>
<det nItem="2"><prod><xProd>LAMPADA H3</xProd><NCM>85392110</NCM><qCom>2</qCom><vUnCom>5.85</vUnCom></prod>
<imposto><ICMS><ICMS00><orig>1</orig><CST>00</CST><pICMS>4.00</pICMS></ICMS00></ICMS></imposto></det>
<det nItem="3"><prod><xProd>CABIDE</xProd><NCM>39249000</NCM><qCom>16</qCom><vUnCom>10.77</vUnCom></prod>
<imposto><ICMS><ICMSSN102><orig>2</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS></imposto></det>
</infNFe></NFe></nfeProc>`

describe('leitura da NF-e', () => {
  it('XML: NF, Estados, NCM, produto, valor, quantidade e alíquota interestadual de cada item', () => {
    const [n] = lerNfeXml(new DOMParser().parseFromString(xml, 'application/xml') as unknown as Document, 'nota.xml')
    expect(n).toMatchObject({ nf: '45233', chave: CHAVE, emissao: '2026-07-03', emitCnpj: '11222333000181', destCnpj: '23998007000140', ufOrigem: 'SC', ufDestino: 'SP' })
    expect(n.itens.map((i) => [i.nf, i.ufOrigem, i.ufDestino, i.ncm, i.produto, i.valorUnit, i.quantidade, i.aliqInter])).toEqual([
      ['45233', 'SC', 'SP', '85122011', 'FAROL LD AUX NEBL', 117.6, 1, 0.12],
      ['45233', 'SC', 'SP', '85392110', 'LAMPADA H3', 5.85, 2, 0.04],
      // Simples sem destaque, origem 2 (importado) → 4%
      ['45233', 'SC', 'SP', '39249000', 'CABIDE', 10.77, 16, 0.04],
    ])
  })

  it('confere o CNPJ do destinatário com a empresa selecionada', () => {
    const [n] = lerNfeXml(new DOMParser().parseFromString(xml, 'application/xml') as unknown as Document, 'nota.xml')
    expect(conferirEmpresa(n, '23.998.007/0001-40').situacao).toBe('ok')
    expect(conferirEmpresa(n, '23998007000221').situacao).toBe('filial')
    expect(conferirEmpresa(n, '11444777000161').situacao).toBe('outra')
    expect(conferirEmpresa(n, '11222333000181').situacao).toBe('venda')
  })

  it('alíquota interestadual: destacada, importado ou pela rota', () => {
    expect(aliqInterDoItem(7, '0', 'SP', 'BA')).toBe(0.07)
    expect(aliqInterDoItem(18, '0', 'SC', 'SP')).toBe(0.12) // destaque fora de 4/7/12: vai pela rota
    expect(aliqInterDoItem(null, '0', 'SP', 'BA')).toBe(0.07)
    expect(aliqInterDoItem(null, '3', 'SP', 'BA')).toBe(0.04)
  })

  it('PDF (DANFE): itens pelas linhas de texto e dados da chave de acesso', () => {
    const linhas = [
      'DANFE DOCUMENTO AUXILIAR DA NOTA FISCAL ELETRÔNICA',
      'CHAVE DE ACESSO',
      CHAVE.replace(/(\d{4})/g, '$1 ').trim(),
      'DESTINATÁRIO / REMETENTE',
      'NOME / RAZÃO SOCIAL CNPJ / CPF DATA DA EMISSÃO',
      'DEBORA PAZIN LEAO 23.998.007/0001-40 03/07/2026',
      'MUNICÍPIO FONE / FAX UF INSCRIÇÃO ESTADUAL',
      'SAO PAULO SP 123456789',
      'DADOS DOS PRODUTOS / SERVIÇOS',
      'CÓDIGO DESCRIÇÃO DO PRODUTO / SERVIÇO NCM/SH CST CFOP UN QUANT V.UNIT V.TOTAL BC ICMS V.ICMS V.IPI ALÍQ. ICMS ALÍQ. IPI',
      'A123 FAROL LD AUX 85122011 000 6102 UN 1,0000 117,6000 117,60 117,60 14,11 0,00 12,00 0,00',
      'NEBL VIDRO ASTRA',
      '7788 LAMPADA H3 85392110 100 6102 UN 2,0000 5,8500 11,70 11,70 0,47 0,00 4,00 0,00',
      'DADOS ADICIONAIS',
    ]
    const n = lerDanfeLinhas(linhas, 'danfe.pdf')!
    expect(n).toMatchObject({ nf: '45233', emitCnpj: '11222333000181', destCnpj: '23998007000140', ufOrigem: 'SC', ufDestino: 'SP' })
    expect(n.itens.map((i) => [i.ncm, i.produto, i.quantidade, i.valorUnit, i.aliqInter])).toEqual([
      ['85122011', 'FAROL LD AUX NEBL VIDRO ASTRA', 1, 117.6, 0.12],
      ['85392110', 'LAMPADA H3', 2, 5.85, 0.04],
    ])
  })
})
