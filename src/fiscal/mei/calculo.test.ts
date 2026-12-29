import { describe, expect, it } from 'vitest'
import { DOMParser } from '@xmldom/xmldom'
import { calcular, dadosVazios, limiteAnual, limitePadrao, mesInicio, orientacao, type DadosMei } from './calculo'
import { classeCfop, lerXml, planejarImportacao } from './xml'

const doc = (xml: string) => new DOMParser().parseFromString(xml, 'text/xml') as unknown as Document

const nfe = (o: { chave: string; emit: string; dest: string; data: string; itens: [string, number, number?][]; tpNF?: string; mod?: string; cStat?: string }) => `<?xml version="1.0"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe${o.chave}" versao="4.00">
<ide><mod>${o.mod ?? '55'}</mod><nNF>123</nNF><dhEmi>${o.data}T10:00:00-03:00</dhEmi><tpNF>${o.tpNF ?? '1'}</tpNF></ide>
<emit><CNPJ>${o.emit}</CNPJ><xNome>EMITENTE</xNome></emit><dest><CNPJ>${o.dest}</CNPJ><xNome>DESTINO</xNome></dest>
${o.itens.map(([cfop, v, desc], i) => `<det nItem="${i + 1}"><prod><CFOP>${cfop}</CFOP><vProd>${v.toFixed(2)}</vProd>${desc ? `<vDesc>${desc.toFixed(2)}</vDesc>` : ''}</prod></det>`).join('')}
</infNFe></NFe><protNFe><infProt><cStat>${o.cStat ?? '100'}</cStat></infProt></protNFe></nfeProc>`

const MEI = '11111111000111'
const OUTRO = '22222222000122'

describe('limites do MEI', () => {
  it('usa 81 mil até 2026, 110 mil em 2027 e 140 mil depois, com valor editável', () => {
    expect([2025, 2026, 2027, 2028, 2030].map(limitePadrao)).toEqual([81000, 81000, 110000, 140000, 140000])
    expect(limiteAnual(2027, { '2027': 120000 })).toBe(120000)
    expect(limiteAnual(2027, { '2027': 0 })).toBe(110000)
  })

  it('início de atividade: proporcional com fração de mês como mês inteiro', () => {
    expect(mesInicio('2026-05-20', 2026)).toBe(5)
    expect(mesInicio('2025-05-20', 2026)).toBe(1)
    expect(mesInicio('2027-02-01', 2026)).toBe(13)
    expect(mesInicio(null, 2026)).toBe(1)
    const c = calcular(dadosVazios(), '2026-05-20', 2026, { hoje: '2026-12-04' })
    expect(c.mesesAtivos).toBe(8)
    expect(c.mensal).toBe(6750)
    expect(c.limite).toBe(54000)
    expect(c.proporcional).toBe(true)
    const c27 = calcular(dadosVazios(), '2027-10-03', 2027, { hoje: '2026-12-04' })
    expect(c27.mensal).toBe(9166.67)
    expect(c27.limite).toBe(27500.01)
    expect(c27.porMes).toBe(9166.67)
  })

  it('soma notas, sem nota e devoluções; ignora canceladas e outros anos', () => {
    const d: DadosMei = {
      notas: {
        a: { n: '1', d: '2026-01-10', v: 5000, t: 'NF-e' },
        b: { n: '2', d: '2026-01-20', v: 3000, t: 'NFS-e' },
        c: { n: '3', d: '2026-02-05', v: 1000, t: 'NFC-e' },
        'a-D': { n: '9', d: '2026-02-08', v: 500, t: 'DEV' },
        x: { n: '4', d: '2026-03-01', v: 99999, t: 'NF-e' },
        y: { n: '5', d: '2025-12-31', v: 7000, t: 'NF-e' },
      },
      semNota: { '2026-03': 250 },
    }
    const c = calcular(d, '2020-01-01', 2026, { canceladas: { x: 1 }, hoje: '2026-12-04' })
    expect(c.meses[0]).toMatchObject({ mercadorias: 5000, servicos: 3000, total: 8000, acumulado: 8000, qtd: 2 })
    expect(c.meses[1]).toMatchObject({ mercadorias: 1000, devolucoes: 500, total: 500, acumulado: 8500 })
    expect(c.meses[2]).toMatchObject({ semNota: 250, total: 250, qtd: 0 })
    expect(c.total).toBe(8750)
    expect(c.saldo).toBe(72250)
    expect(c.status.k).toBe(0)
    // cancelar a nota original também cancela a devolução vinculada a ela
    expect(calcular(d, '2020-01-01', 2026, { canceladas: { x: 1, a: 1 }, hoje: '2026-12-04' }).total).toBe(4250)
  })

  it('faixas de situação e orientação de desenquadramento', () => {
    const com = (v: number) => calcular({ notas: { a: { n: '1', d: '2026-06-01', v, t: 'NF-e' } }, semNota: {} }, '2020-01-01', 2026, { hoje: '2026-12-04' })
    expect([50000, 60000, 75000, 85000, 100000].map((v) => com(v).status.k)).toEqual([0, 1, 2, 3, 4])
    const ate20 = com(85000)
    expect(ate20.mesExcesso).toBe(6)
    expect(ate20.excesso).toBe(4000)
    expect(orientacao(ate20, false)?.texto).toContain('1º de janeiro de 2027')
    expect(orientacao(ate20, false)?.texto).toContain('julho de 2026')
    const mais20 = com(100000)
    expect(mais20.mesExcesso20).toBe(6)
    expect(orientacao(mais20, false)?.texto).toContain('a partir de 1º de janeiro de 2026')
    expect(orientacao(mais20, true)?.texto).toContain('retroativamente ao início da atividade')
  })

  it('projeção e quanto ainda pode faturar por mês no ano corrente', () => {
    const d: DadosMei = { notas: {}, semNota: { '2026-01': 6000, '2026-02': 6000, '2026-03': 6000 } }
    const c = calcular(d, '2020-01-01', 2026, { hoje: '2026-03-15' })
    expect(c.projecao).toBe(72000)
    expect(c.porMes).toBe(r(63000 / 10))
  })
})

const r = (v: number) => Math.round(v * 100) / 100

describe('leitura dos XMLs', () => {
  it('classifica CFOPs', () => {
    expect(['5102', '6102', '5405', '5933', '5949', '5910', '5202', '1202', '2411'].map(classeCfop)).toEqual([
      'venda',
      'venda',
      'venda',
      'venda',
      'outro',
      'outro',
      'devCompra',
      'devVenda',
      'devVenda',
    ])
  })

  it('NF-e de venda: soma itens de venda, desconta desconto e ignora remessa', () => {
    const [it] = lerXml(doc(nfe({ chave: '3126', emit: MEI, dest: OUTRO, data: '2026-04-10', itens: [['5102', 1000, 100], ['5949', 500]] })), 'a.xml')
    expect(it).toMatchObject({ k: 'nfe', chave: '3126', t: 'NF-e', d: '2026-04-10', venda: 900, cfops: '5102, 5949' })
  })

  it('NFS-e nacional, ABRASF e cancelamentos', () => {
    const nac = lerXml(
      doc(`<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse"><infNFSe Id="NFS999"><nNFSe>7</nNFSe><emit><CNPJ>${MEI}</CNPJ><xNome>MEI</xNome></emit>
      <valores><vServPrest><vServ>1500.00</vServ></vServPrest><vDescIncond>100.00</vDescIncond></valores><DPS><infDPS><dCompet>2026-05-31</dCompet><toma><xNome>TOMADOR</xNome></toma></infDPS></DPS></infNFSe></NFSe>`),
      'n.xml',
    )
    expect(nac[0]).toMatchObject({ k: 'nfse', chave: '999', n: '7', d: '2026-05-31', v: 1400, tomador: 'TOMADOR' })
    const abrasf = lerXml(
      doc(`<CompNfse><Nfse><InfNfse><Numero>55</Numero><Competencia>2026-06-01T00:00:00</Competencia><Valores><ValorServicos>800,00</ValorServicos></Valores>
      <PrestadorServico><IdentificacaoPrestador><Cnpj>${MEI}</Cnpj></IdentificacaoPrestador><RazaoSocial>MEI</RazaoSocial></PrestadorServico><OrgaoGerador><CodigoMunicipio>3106200</CodigoMunicipio></OrgaoGerador></InfNfse></Nfse>
      <NfseCancelamento><Confirmacao/></NfseCancelamento></CompNfse>`),
      'b.xml',
    )
    expect(abrasf[0]).toMatchObject({ k: 'nfse', n: '55', d: '2026-06-01', v: 800, cancelada: true, chave: `NFSE-${MEI}-55-3106200` })
    const ev = lerXml(doc(`<procEventoNFe><evento><infEvento><chNFe>3126</chNFe><tpEvento>110111</tpEvento></infEvento></evento></procEventoNFe>`), 'c.xml')
    expect(ev).toEqual([{ k: 'cancel', chave: '3126' }])
    expect(lerXml(doc('<qualquer/>'), 'x.xml')[0].k).toBe('ign')
  })

  it('distribui entre as empresas acompanhadas e separa compras e empresas fora do acompanhamento', () => {
    const itens = [
      ...lerXml(doc(nfe({ chave: 'V1', emit: MEI, dest: OUTRO, data: '2026-04-10', itens: [['5102', 1000]] })), 'venda.xml'),
      ...lerXml(doc(nfe({ chave: 'C1', emit: OUTRO, dest: MEI, data: '2026-04-11', itens: [['5102', 400]] })), 'compra.xml'),
      ...lerXml(doc(nfe({ chave: 'D1', emit: OUTRO, dest: MEI, data: '2026-04-12', itens: [['5202', 200]] })), 'devolucao.xml'),
      ...lerXml(doc(nfe({ chave: 'X1', emit: '33333333000133', dest: OUTRO, data: '2026-04-12', itens: [['5102', 50]] })), 'base.xml'),
      ...lerXml(doc(nfe({ chave: 'R1', emit: MEI, dest: OUTRO, data: '2026-04-12', itens: [['5949', 50]] })), 'remessa.xml'),
      { k: 'cancel' as const, chave: 'V9' },
    ]
    const p = planejarImportacao(itens, new Map([[MEI, 'cli-1']]), new Map([['33333333000133', { id: 'cli-3', nome: 'OUTRA MEI' }]]))
    expect(p.porCliente.get('cli-1')).toEqual({
      V1: { n: '123', d: '2026-04-10', v: 1000, t: 'NF-e', c: 'DESTINO', cfop: '5102' },
      'D1-D': { n: '123', d: '2026-04-12', v: 200, t: 'DEV', c: 'EMITENTE', cfop: '5202' },
    })
    expect(p.canceladas).toEqual(['V9'])
    expect(p.foraDoAcompanhamento.get('33333333000133')).toEqual({ clienteId: 'cli-3', nome: 'OUTRA MEI', qtd: 1 })
    expect(p.ignoradas.map((i) => i.arquivo)).toEqual(['compra.xml', 'base.xml', 'remessa.xml'])
  })
})
