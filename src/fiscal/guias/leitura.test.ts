import { describe, expect, it } from 'vitest'
import {
  cnpjValido,
  competenciaAnterior,
  extrairCnpjs,
  identificarEmpresa,
  lerCompetencia,
  lerDocumento,
  lerTipo,
  lerTributo,
  lerValor,
  lerVencimento,
  lerXml,
  ehXmlDeNota,
  nomeCompetencia,
  type EmpresaBase,
} from './leitura'

// CNPJs válidos (dígitos conferidos)
const A = '11222333000181'
const A_FILIAL = '11222333000262'
const B = '45997418000153'
const ORGAO = '00394460005887' // Receita Federal

const empresas: EmpresaBase[] = [
  { id: 'a', codigo: 1, razao_social: 'ALFA COMERCIO LTDA', cnpj: '11.222.333/0001-81' },
  { id: 'b', codigo: 2, razao_social: 'BETA SERVICOS LTDA', cnpj: B },
  { id: 'c', codigo: 3, razao_social: 'SEM CNPJ', cnpj: null },
]

describe('CNPJ', () => {
  it('confere o dígito verificador', () => {
    expect(cnpjValido(A)).toBe(true)
    expect(cnpjValido(A_FILIAL)).toBe(true)
    expect(cnpjValido(B)).toBe(true)
    expect(cnpjValido('11222333000182')).toBe(false)
    expect(cnpjValido('11111111111111')).toBe(false)
  })

  it('acha formatado, com espaços e só números, sem repetir e sem números maiores', () => {
    const t = `CNPJ: 11.222.333/0001-81 Razão Social ALFA\nOutro 45 997 418/0001-53? não. ${B} de novo 11.222.333/0001-81 ` + `linha 8589000000${A}12345`
    expect(extrairCnpjs(t)).toEqual([A, B])
    expect(extrairCnpjs('45.997.418 / 0001 - 53')).toEqual([B])
    expect(extrairCnpjs('11.222.333/0001-82')).toEqual([])
  })
})

describe('identificar a empresa', () => {
  it('pelo CNPJ exato, ignorando CNPJs que não são da base', () => {
    expect(identificarEmpresa([ORGAO, B], empresas)).toMatchObject({ clienteId: 'b', como: 'cnpj', ambigua: false })
  })
  it('primeiro CNPJ da base ganha e avisa quando há duas empresas da base', () => {
    expect(identificarEmpresa([A, B], empresas)).toMatchObject({ clienteId: 'a', ambigua: true })
  })
  it('filial fora da base vai para a matriz pela raiz', () => {
    expect(identificarEmpresa([A_FILIAL], empresas)).toMatchObject({ clienteId: 'a', como: 'raiz' })
  })
  it('sem CNPJ conhecido: não identifica', () => {
    expect(identificarEmpresa([ORGAO], empresas)).toMatchObject({ clienteId: null, como: 'nenhum', cnpjs: [ORGAO] })
  })
})

describe('competência', () => {
  it('DAS: mês por extenso', () => {
    expect(lerCompetencia('Documento de Arrecadação do Simples Nacional Período de Apuração Novembro/2026 Data de Vencimento 22/12/2026')).toBe('2026-11')
  })
  it('DARF: data do período de apuração', () => {
    expect(lerCompetencia('02 Período de Apuração 30/09/2026 03 Número do CPF ou CNPJ')).toBe('2026-09')
  })
  it('FGTS / GPS: competência mm/aaaa', () => {
    expect(lerCompetencia('Guia do FGTS Digital - GFD Competência: 10/2026 Vencimento 20/11/2026')).toBe('2026-10')
  })
  it('PGDAS: PA', () => {
    expect(lerCompetencia('Extrato do Simples Nacional Período de Apuração (PA): 08/2026')).toBe('2026-08')
  })
  it('relatório: período de datas', () => {
    expect(lerCompetencia('Registro de Apuração do ICMS Período: 01/07/2026 a 31/07/2026')).toBe('2026-07')
  })
  it('mês abreviado e sem rótulo', () => {
    expect(lerCompetencia('Referência NOV/2026')).toBe('2026-11')
    expect(lerCompetencia('nada aqui 2026')).toBeNull()
  })
  it('pelo nome do arquivo quando o texto não diz', () => {
    expect(lerDocumento('', 'DAS_ALFA_2026-11.pdf', empresas).competencia).toBe('2026-11')
  })
})

describe('vencimento e valor', () => {
  it('lê a data de vencimento', () => {
    expect(lerVencimento('Pagar este documento até 22/12/2026')).toBe('2026-12-22')
    expect(lerVencimento('Data de Vencimento 20/11/2026')).toBe('2026-11-20')
    expect(lerVencimento('sem data')).toBeNull()
  })
  it('lê o valor total', () => {
    expect(lerValor('Valor Total do Documento 1.234,56')).toBe(1234.56)
    expect(lerValor('Principal 100,00 Multa 0,00 Juros 0,00 Total a Recolher 100,00')).toBe(100)
    expect(lerValor('sem valor')).toBeNull()
  })
})

describe('tipo e tributo', () => {
  it('guia x relatório', () => {
    expect(lerTipo('Documento de Arrecadação do Simples Nacional')).toBe('guia')
    expect(lerTipo('DARF Receita Federal')).toBe('guia')
    expect(lerTipo('Extrato do Simples Nacional - PGDAS-D')).toBe('relatorio')
    expect(lerTipo('Livro Registro de Apuração do ICMS')).toBe('relatorio')
    expect(lerTipo('qualquer coisa', 'Apuracao PIS COFINS.pdf')).toBe('relatorio')
    // "das" minúsculo é palavra comum, não a sigla
    expect(lerTipo('Resumo das notas de apuração')).toBe('relatorio')
  })
  it('tributo pelo texto e pelos códigos do DARF', () => {
    expect(lerTributo('Documento de Arrecadação do Simples Nacional')).toBe('DAS - Simples Nacional')
    expect(lerTributo('Relação das notas')).toBe('')
    expect(lerTributo('Guia do FGTS Digital')).toBe('FGTS')
    expect(lerTributo('DARF numerado DCTFWeb')).toBe('INSS (DCTFWeb)')
    expect(lerTributo('DARF Código da Receita 2089 ... 2372')).toBe('IRPJ / CSLL')
    expect(lerTributo('Código 8109-01 e 2172-01')).toBe('PIS / COFINS')
    expect(lerTributo('Nota Fiscal de Serviços ISSQN')).toBe('ISS')
    expect(lerTributo('GNRE')).toBe('ICMS-ST')
  })
})

describe('documento inteiro', () => {
  it('DAS da empresa A', () => {
    const t =
      'Documento de Arrecadação do Simples Nacional CNPJ Razão Social 11.222.333/0001-81 ALFA COMERCIO LTDA Período de Apuração Vencimento Número do Documento Novembro/2026 22/12/2026 07.20.26330.1234567-8 Pagar este documento até 22/12/2026 Valor Total do Documento 3.456,78'
    expect(lerDocumento(t, 'das.pdf', empresas)).toMatchObject({
      clienteId: 'a',
      competencia: '2026-11',
      tipo: 'guia',
      tributo: 'DAS - Simples Nacional',
      vencimento: '2026-12-22',
      valor: 3456.78,
    })
  })
  it('CNPJ só no nome do arquivo', () => {
    expect(lerDocumento('documento escaneado', `${B}_darf.pdf`, empresas).clienteId).toBe('b')
  })
})

describe('auxiliares', () => {
  it('nome e competência anterior', () => {
    expect(nomeCompetencia('2026-03')).toBe('Março/2026')
    expect(competenciaAnterior(new Date(2026, 0, 15))).toBe('2025-12')
    expect(competenciaAnterior(new Date(2026, 11, 21))).toBe('2026-11')
  })
})

describe('notas fiscais', () => {
  const nfe = `<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe3326" versao="4.00">
    <ide><cUF>33</cUF><mod>55</mod><serie>1</serie><nNF>001234</nNF><dhEmi>2026-11-15T10:20:00-03:00</dhEmi></ide>
    <emit><CNPJ>${A}</CNPJ><xNome>ALFA COMERCIO LTDA</xNome></emit>
    <dest><CNPJ>${ORGAO}</CNPJ><xNome>CLIENTE FINAL &amp; CIA</xNome></dest>
    <total><ICMSTot><vProd>1000.00</vProd><vNF>1050.50</vNF></ICMSTot></total></infNFe></NFe></nfeProc>`

  it('NF-e: emitente é o cliente', () => {
    expect(lerXml(nfe, empresas)).toMatchObject({ clienteId: 'a', tipo: 'nota', tributo: 'NF-e', numero: '1234', emissao: '2026-11-15', competencia: '2026-11', valor: 1050.5, contraparte: 'CLIENTE FINAL & CIA' })
  })

  it('NFS-e emitida para o cliente (tomador na base)', () => {
    const nfse = `<CompNfse><Nfse><InfNfse><Numero>87</Numero><DataEmissao>2026-10-05T09:00:00</DataEmissao>
      <ValoresNfse><ValorLiquidoNfse>950.00</ValorLiquidoNfse></ValoresNfse>
      <PrestadorServico><IdentificacaoPrestador><CpfCnpj><Cnpj>${ORGAO}</Cnpj></CpfCnpj></IdentificacaoPrestador><RazaoSocial>ESCRITORIO</RazaoSocial></PrestadorServico>
      <TomadorServico><IdentificacaoTomador><CpfCnpj><Cnpj>${B}</Cnpj></CpfCnpj></IdentificacaoTomador><RazaoSocial>BETA SERVICOS LTDA</RazaoSocial></TomadorServico>
      <Servico><Valores><ValorServicos>1000.00</ValorServicos></Valores></Servico></InfNfse></Nfse></CompNfse>`
    expect(ehXmlDeNota(nfse)).toBe(true)
    expect(lerXml(nfse, empresas)).toMatchObject({ clienteId: 'b', tributo: 'NFS-e', numero: '87', emissao: '2026-10-05', valor: 950, contraparte: 'ESCRITORIO' })
  })

  it('NFS-e padrão nacional', () => {
    const x = `<NFSe><infNFSe Id="NFS1"><nNFSe>15</nNFSe><dhProc>2026-09-30T12:00:00-03:00</dhProc><emit><CNPJ>${B}</CNPJ><xNome>BETA</xNome></emit>
      <DPS><infDPS><toma><CNPJ>${ORGAO}</CNPJ><xNome>TOMADOR</xNome></toma></infDPS></DPS><valores><vLiq>500.00</vLiq></valores></infNFSe></NFSe>`
    expect(lerXml(x, empresas)).toMatchObject({ clienteId: 'b', numero: '15', competencia: '2026-09', valor: 500, contraparte: 'TOMADOR' })
  })

  it('DANFE e DANFSe em PDF', () => {
    const danfe = `DANFE Documento Auxiliar da Nota Fiscal Eletrônica Nº 000.001.234 Série 1 CHAVE DE ACESSO 3326... ALFA COMERCIO LTDA CNPJ 11.222.333/0001-81 DATA DA EMISSÃO 15/11/2026 VALOR TOTAL DA NOTA 1.050,50`
    expect(lerDocumento(danfe, 'nf.pdf', empresas)).toMatchObject({ clienteId: 'a', tipo: 'nota', tributo: 'NF-e', numero: '1234', emissao: '2026-11-15', competencia: '2026-11', valor: 1050.5 })
    const danfse = `DANFSe Documento Auxiliar da NFS-e Número da NFS-e 87 Data e Hora da emissão da NFS-e 05/10/2026 09:00 Prestador CNPJ ${B} Valor Líquido da NFS-e R$ 950,00`
    expect(lerDocumento(danfse, 'nfse.pdf', empresas)).toMatchObject({ clienteId: 'b', tipo: 'nota', tributo: 'NFS-e', numero: '87', emissao: '2026-10-05', valor: 950 })
  })

  it('guia de ISS que cita NFS-e continua guia', () => {
    expect(lerTipo('Documento de Arrecadação Municipal - ISS referente às NFS-e')).toBe('guia')
  })
})
