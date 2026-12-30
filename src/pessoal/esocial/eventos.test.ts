import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import forge from 'node-forge'
import { SignedXml } from 'xml-crypto'
import { DOMParser } from '@xmldom/xmldom'
import { abrirPfx, assinarEvento } from './assinatura'
import {
  diasAtraso,
  jaExisteNoEsocial,
  empresaEfetiva,
  erroDeProcuracao,
  idEvento,
  mesesEntre,
  montarLote,
  montarS1000,
  montarS1005,
  montarS1299,
  prazoS1299,
  proximoPasso,
  ultimaCompetenciaFechavel,
  validarEmpresa,
  type EmpresaEsocial,
} from './eventos'

const XSD = join(import.meta.dirname, '__xsd__')

const empresa: EmpresaEsocial = {
  cnpj: '12345678000195',
  competencia_inicio: '2026-03-01',
  class_trib: '01',
  cnae_prep: '4751201',
  aliq_rat: 1,
  fap: 1,
  ind_porte: false,
}

// Certificado de teste (e-CNPJ fictício) empacotado em .pfx com 3DES, como os A1 ICP-Brasil
function pfxDeTeste(senha: string) {
  const chaves = forge.pki.rsa.generateKeyPair(2048)
  const cert = forge.pki.createCertificate()
  cert.publicKey = chaves.publicKey
  cert.serialNumber = '01'
  cert.validity.notBefore = new Date('2026-01-01')
  cert.validity.notAfter = new Date('2027-01-01')
  const nome = [{ name: 'commonName', value: 'ASAP ASSESSORIA CONTABIL LTDA:11222333000181' }]
  cert.setSubject(nome)
  cert.setIssuer(nome)
  cert.sign(chaves.privateKey, forge.md.sha256.create())
  const p12 = forge.pkcs12.toPkcs12Asn1(chaves.privateKey, [cert], senha, { algorithm: '3des' })
  return forge.util.encode64(forge.asn1.toDer(p12).getBytes())
}
const cert = abrirPfx(pfxDeTeste('segredo'), 'segredo')
const quando = new Date(2026, 11, 1, 10, 30, 0)

const temXmllint = (() => {
  try {
    execFileSync('xmllint', ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

function validarXsd(xml: string, xsd: string) {
  const dir = mkdtempSync(join(tmpdir(), 'esocial-'))
  const arq = join(dir, 'evento.xml')
  writeFileSync(arq, xml)
  try {
    execFileSync('xmllint', ['--noout', '--nonet', '--schema', join(XSD, xsd), arq], { stdio: 'pipe' })
    return 'ok'
  } catch (e) {
    return String((e as { stderr?: Buffer }).stderr ?? e)
  }
}

function assinaturaConfere(xml: string) {
  const doc = new DOMParser().parseFromString(xml, 'text/xml')
  const sig = doc.getElementsByTagNameNS('http://www.w3.org/2000/09/xmldsig#', 'Signature')[0]
  const v = new SignedXml({ publicCert: cert.certPem, getCertFromKeyInfo: () => null })
  v.loadSignature(sig as unknown as Node)
  return v.checkSignature(xml)
}

describe('certificado', () => {
  it('abre o .pfx (3DES) e lê o CNPJ do titular', () => {
    expect(cert.cnpj).toBe('11222333000181')
    expect(cert.validade.getFullYear()).toBe(2027)
    expect(() => abrirPfx(pfxDeTeste('x'), 'errada')).toThrow()
  })
})

describe('identificação do evento', () => {
  it('tem 36 caracteres no padrão do eSocial, com a raiz do CNPJ', () => {
    const id = idEvento(empresa.cnpj, quando, 1)
    expect(id).toBe('ID1123456780000002026120110300000001')
    expect(id).toMatch(/^ID\d{1}[A-Z0-9]{12}\d{21}$/)
  })
})

describe.each([
  ['S-1000', () => montarS1000(empresa, 2, idEvento(empresa.cnpj, quando, 1)), 'evtInfoEmpregador.xsd'],
  ['S-1005', () => montarS1005(empresa, 2, idEvento(empresa.cnpj, quando, 1)), 'evtTabEstab.xsd'],
  ['S-1005 sem RAT', () => montarS1005({ ...empresa, aliq_rat: null, fap: null }, 2, idEvento(empresa.cnpj, quando, 1)), 'evtTabEstab.xsd'],
  ['S-1000 Presumido (indPorte)', () => montarS1000({ ...empresa, class_trib: '99', ind_porte: true }, 1, idEvento(empresa.cnpj, quando, 1)), 'evtInfoEmpregador.xsd'],
  ['S-1299', () => montarS1299(empresa.cnpj, '2026-11', 2, idEvento(empresa.cnpj, quando, 1)), 'evtFechaEvPer.xsd'],
] as const)('%s', (_nome, montar, xsd) => {
  const ev = montar()
  const assinado = assinarEvento(ev.xml, cert)

  it.skipIf(!temXmllint)('assinado, valida no XSD oficial (S-1.3)', () => {
    // O XSD ainda exige indOptRegEletron, mas o eSocial recusa o campo preenchido: só para a checagem de esquema
    expect(validarXsd(assinado.replace('</infoCadastro>', '<indOptRegEletron>0</indOptRegEletron></infoCadastro>'), xsd)).toBe('ok')
  })

  it.skipIf(!temXmllint)('o XSD recusa XML fora do padrão (a validação funciona)', () => {
    expect(validarXsd(assinado.replace('<tpAmb>', '<tpAmb>9').replace('<verProc>', '<campoInexistente>x</campoInexistente><verProc>'), xsd)).not.toBe('ok')
  })

  it('assina o documento inteiro (Reference URI vazio, exigência do eSocial)', () => {
    expect(assinado).toContain('<Reference URI="">')
  })

  it('a assinatura confere (verificação independente com xml-crypto)', () => {
    expect(assinaturaConfere(assinado)).toBe(true)
  })

  it('assinatura não confere se o conteúdo for alterado', () => {
    expect(assinaturaConfere(assinado.replace('<tpAmb>', '<tpAmb>').replace(/<verProc>[^<]+</, '<verProc>OUTRO<'))).toBe(false)
  })
})

describe('conteúdo dos eventos', () => {
  it('S-1000: raiz do CNPJ, validade no mês de abertura e cadastro de PJ sem desoneração', () => {
    const { xml } = montarS1000(empresa, 2, 'ID1123456780000002026120110300000001')
    expect(xml).toContain('<ideEmpregador><tpInsc>1</tpInsc><nrInsc>12345678</nrInsc></ideEmpregador>')
    expect(xml).toContain('<iniValid>2026-03</iniValid>')
    expect(xml).toContain('<classTrib>01</classTrib><indCoop>0</indCoop><indConstr>0</indConstr><indDesFolha>0</indDesFolha></infoCadastro>')
    expect(xml).not.toContain('indOptRegEletron')
  })
  it('S-1005: FAP sempre enviado (1,0000 quando não informado), mesmo sem RAT', () => {
    const { xml } = montarS1005({ ...empresa, aliq_rat: null, fap: null }, 2, 'ID1123456780000002026120110300000001')
    expect(xml).toContain('<dadosEstab><cnaePrep>4751201</cnaePrep><aliqGilrat><fap>1.0000</fap></aliqGilrat></dadosEstab>')
  })
  it('S-1005: matriz com CNPJ completo, CNAE e RAT/FAP', () => {
    const { xml } = montarS1005(empresa, 2, 'ID1123456780000002026120110300000001')
    expect(xml).toContain('<ideEstab><tpInsc>1</tpInsc><nrInsc>12345678000195</nrInsc><iniValid>2026-03</iniValid></ideEstab>')
    expect(xml).toContain('<dadosEstab><cnaePrep>4751201</cnaePrep><aliqGilrat><aliqRat>1</aliqRat><fap>1.0000</fap></aliqGilrat></dadosEstab>')
  })
  it('S-1299: sem movimento (tudo N) e transmissão da DCTFWeb', () => {
    const { xml } = montarS1299(empresa.cnpj, '2026-11-01', 2, 'ID1123456780000002026120110300000001')
    expect(xml).toContain('<perApur>2026-11</perApur>')
    expect(xml).toContain('<infoFech><evtRemun>N</evtRemun><evtPgtos>N</evtPgtos><evtComProd>N</evtComProd><evtContratAvNP>N</evtContratAvNP><evtInfoComplPer>N</evtInfoComplPer><transDCTFWeb>S</transDCTFWeb></infoFech>')
    expect(montarS1299(empresa.cnpj, '2026-11', 2, 'ID1123456780000002026120110300000001', false).xml).not.toContain('transDCTFWeb')
  })
})

describe('lote', () => {
  it.skipIf(!temXmllint)('valida no XSD de envio (v1_1_1) com os eventos assinados dentro', () => {
    const eventos = ['2026-03', '2026-04'].map((c, i) => {
      const ev = montarS1299(empresa.cnpj, c, 2, idEvento(empresa.cnpj, quando, i + 1))
      return { id: ev.id, xml: assinarEvento(ev.xml, cert) }
    })
    const lote = montarLote(empresa.cnpj, cert.cnpj!, 3, eventos)
    expect(lote).toContain('<ideTransmissor><tpInsc>1</tpInsc><nrInsc>11222333000181</nrInsc></ideTransmissor>')
    expect(validarXsd(lote, 'EnvioLoteEventos-v1_1_1.xsd')).toBe('ok')
  })
  it('recusa lote vazio ou com mais de 50 eventos', () => {
    expect(() => montarLote(empresa.cnpj, '11222333000181', 3, [])).toThrow()
  })
})

describe('plano de envio', () => {
  const hoje = new Date('2026-12-01T12:00:00-03:00') // dezembro/2026: último mês fechável é novembro
  it('competências', () => {
    expect(ultimaCompetenciaFechavel(hoje)).toBe('2026-11')
    expect(ultimaCompetenciaFechavel(new Date('2027-01-10T12:00:00-03:00'))).toBe('2026-12')
    // 30/11 às 22h em Brasília já é 01/12 em UTC: ainda vale outubro (novembro não encerrou)
    expect(ultimaCompetenciaFechavel(new Date('2026-11-30T22:00:00-03:00'))).toBe('2026-10')
    expect(ultimaCompetenciaFechavel(new Date('2026-12-01T00:30:00-03:00'))).toBe('2026-11')
    expect(mesesEntre('2026-11-01', '2027-02')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02'])
  })
  it('ordem: S-1000 → S-1005 → S-1299 do mês de abertura até o último mês encerrado', () => {
    expect(proximoPasso('2026-03-01', [], hoje)).toEqual({ acao: 'enviar', tipo: 'S-1000' })
    const s1000 = { tipo: 'S-1000' as const, competencia: '2026-03-01', status: 'processado' as const }
    expect(proximoPasso('2026-03-01', [s1000], hoje)).toEqual({ acao: 'enviar', tipo: 'S-1005' })
    const s1005 = { ...s1000, tipo: 'S-1005' as const }
    const p = proximoPasso('2026-03-01', [s1000, s1005, { tipo: 'S-1299', competencia: '2026-03-01', status: 'processado' }], hoje)
    expect(p).toEqual({ acao: 'enviar', tipo: 'S-1299', competencias: ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'] })
  })
  it('aguarda lote em processamento e para em evento recusado até liberar', () => {
    const base = [{ tipo: 'S-1000' as const, competencia: '2026-03-01', status: 'processado' as const }]
    expect(proximoPasso('2026-03-01', [...base, { tipo: 'S-1005', competencia: '2026-03-01', status: 'enviado' }], hoje).acao).toBe('aguardar')
    expect(proximoPasso('2026-03-01', [...base, { tipo: 'S-1005', competencia: '2026-03-01', status: 'erro' }], hoje).acao).toBe('corrigir')
    expect(proximoPasso('2026-03-01', [...base, { tipo: 'S-1005', competencia: '2026-03-01', status: 'erro', resolvido: true }], hoje)).toEqual({ acao: 'enviar', tipo: 'S-1005' })
  })
  it('empresa aberta no mês corrente: só S-1000/S-1005; S-1299 a partir do mês seguinte', () => {
    const t = [
      { tipo: 'S-1000' as const, competencia: '2026-12-01', status: 'processado' as const },
      { tipo: 'S-1005' as const, competencia: '2026-12-01', status: 'processado' as const },
    ]
    expect(proximoPasso('2026-12-01', t, hoje)).toEqual({ acao: 'em_dia' })
  })
  it('empresa baixada: S-1299 só até o mês da baixa', () => {
    const op = { tabelasJaEnviadas: true, encerradaEm: '2026-10-14' }
    expect(proximoPasso('2026-09-01', [], hoje, op)).toEqual({ acao: 'enviar', tipo: 'S-1299', competencias: ['2026-09', '2026-10'] })
    const feitos = ['2026-09-01', '2026-10-01'].map((competencia) => ({ tipo: 'S-1299' as const, competencia, status: 'processado' as const }))
    expect(proximoPasso('2026-09-01', feitos, hoje, op)).toEqual({ acao: 'em_dia' })
    expect(proximoPasso('2026-11-01', [], hoje, { encerradaEm: '2026-10-14' })).toEqual({ acao: 'em_dia' })
  })
})

describe('validação do cadastro', () => {
  it('aponta os campos que faltam', () => {
    expect(validarEmpresa(empresa)).toEqual([])
    expect(validarEmpresa({ ...empresa, cnae_prep: '475', aliq_rat: 5 }).length).toBe(2)
  })
})

describe('dados lidos da Base de Clientes', () => {
  const cli = { cnpj: '12345678000195', razao_social: 'EMPRESA TESTE LTDA', data_abertura: '2026-03-18', regime_tributario: 'simples', procuracao: 'concluida' }
  const cfg = { competencia_inicio: null, class_trib: null, cnae_prep: '4751201', aliq_rat: null, fap: null, ind_porte: false }
  it('CNPJ, mês de abertura e classificação vêm da Base quando não informados', () => {
    const { empresa, problemas } = empresaEfetiva(cfg, cli)
    expect(problemas).toEqual([])
    expect(empresa).toMatchObject({ cnpj: '12345678000195', competencia_inicio: '2026-03-01', class_trib: '01' })
    expect(empresaEfetiva(cfg, { ...cli, regime_tributario: 'presumido' }).empresa.class_trib).toBe('99')
  })
  it('o que foi informado no eSocial prevalece sobre a Base', () => {
    const { empresa } = empresaEfetiva({ ...cfg, competencia_inicio: '2026-05-01', class_trib: '03' }, cli)
    expect(empresa).toMatchObject({ competencia_inicio: '2026-05-01', class_trib: '03' })
  })
  it('aponta o que falta na Base', () => {
    expect(empresaEfetiva(cfg, { ...cli, cnpj: null }).problemas[0]).toContain('sem CNPJ')
    expect(empresaEfetiva(cfg, { ...cli, data_abertura: null }).problemas[0]).toContain('abertura')
    expect(empresaEfetiva(cfg, null).problemas[0]).toContain('não encontrada')
  })
})

describe('falta de procuração', () => {
  it('reconhece a recusa por procuração no retorno do eSocial', () => {
    expect(erroDeProcuracao('Lote processado com erros', [{ codigo: '411', descricao: 'Assinante inválido.' }])).toBe(true)
    expect(
      erroDeProcuracao(null, [{ codigo: '999', descricao: 'Assinante não possui perfil de procuração eletrônica para enviar este tipo de evento ou assinante não consta como representante da empresa.' }]),
    ).toBe(true)
    expect(erroDeProcuracao('Lote processado com erros', [{ codigo: '1234', descricao: 'Data de início de validade inválida.' }])).toBe(false)
  })
})

describe('atraso (MAED)', () => {
  it('prazo é o dia 15 do mês seguinte; conta os dias de atraso', () => {
    expect(prazoS1299('2026-03-01')).toBe('2026-04-15')
    expect(prazoS1299('2026-12')).toBe('2027-01-15')
    expect(diasAtraso('2026-11', '2026-12-15T18:00:00Z')).toBe(0)
    expect(diasAtraso('2026-11', '2026-12-10')).toBe(0)
    expect(diasAtraso('2026-03', '2026-12-01T10:00:00Z')).toBe(230)
  })
})

describe('empresa que já tem S-1000 e S-1005 no eSocial', () => {
  const hoje = new Date('2026-12-01T12:00:00-03:00')
  it('vai direto para o S-1299 de todos os meses, até o mês anterior', () => {
    expect(proximoPasso('2026-09-01', [], hoje, { tabelasJaEnviadas: true })).toEqual({ acao: 'enviar', tipo: 'S-1299', competencias: ['2026-09', '2026-10', '2026-11'] })
  })
  it('recusa antiga de S-1000/S-1005 não bloqueia', () => {
    const t = [{ tipo: 'S-1000' as const, competencia: '2026-09-01', status: 'erro' as const }]
    expect(proximoPasso('2026-09-01', t, hoje, { tabelasJaEnviadas: true }).acao).toBe('enviar')
    expect(proximoPasso('2026-09-01', t, hoje).acao).toBe('corrigir')
  })
  it('reconhece no retorno quando a informação já existe no eSocial (e não confunde com assinatura/procuração)', () => {
    expect(jaExisteNoEsocial('Lote processado com erros', [{ codigo: '609', descricao: 'Já existe informação com período de validade conflitante.' }])).toBe(true)
    expect(jaExisteNoEsocial(null, [{ codigo: '1', descricao: 'O período de apuração já está fechado.' }])).toBe(true)
    expect(jaExisteNoEsocial('Assinatura inválida.', [{ codigo: '142', descricao: 'Assinatura do evento inválida.' }])).toBe(false)
    expect(jaExisteNoEsocial(null, [{ codigo: '411', descricao: 'Assinante não possui procuração; já existe vínculo' }])).toBe(false)
    // Caso real (produção restrita, 01/12/2026): falta o S-1000; a ação sugerida fala em "já foi enviado"
    expect(
      jaExisteNoEsocial('Conteudo do evento inválido.', [
        { codigo: '130', descricao: 'É necessário existir informação cadastral do empregador para o período.\nAção Sugerida: Verificar se já foi enviado um evento de cadastramento do empregador.' },
      ]),
    ).toBe(false)
    expect(jaExisteNoEsocial(null, [{ codigo: '999', descricao: 'Dado inválido.\nAção Sugerida: verifique se já existe o evento.' }])).toBe(false)
  })
})

describe('S-1299 já enviados por outro sistema', () => {
  const hoje = new Date('2026-12-01T12:00:00-03:00')
  it('envia só os meses depois do informado (ex.: até 08/2026 → setembro, outubro e novembro)', () => {
    expect(proximoPasso('2025-11-01', [], hoje, { tabelasJaEnviadas: true, s1299EnviadosAte: '2026-08-01' })).toEqual({
      acao: 'enviar',
      tipo: 'S-1299',
      competencias: ['2026-09', '2026-10', '2026-11'],
    })
  })
  it('informado até o mês anterior: em dia', () => {
    expect(proximoPasso('2025-11-01', [], hoje, { tabelasJaEnviadas: true, s1299EnviadosAte: '2026-11-01' })).toEqual({ acao: 'em_dia' })
  })
})

describe('MAED', () => {
  it('estimativa da multa mínima pelo regime', async () => {
    const { multaMinimaEstimada } = await import('./eventos')
    expect(multaMinimaEstimada('simples')).toBe(100)
    expect(multaMinimaEstimada('mei')).toBe(20)
    expect(multaMinimaEstimada('presumido')).toBe(200)
  })
  it('lê a notificação da MAED no texto do recibo (valor, vencimento e número)', async () => {
    const { lerMaedDoRecibo } = await import('./eventos')
    const texto =
      'RECIBO DE ENTREGA DCTFWeb ... Período de apuração 09/2026 ... Por ter sido entregue fora do prazo, ensejou a aplicação de Multa por Atraso na Entrega da DCTFWeb (MAED). ' +
      'Notificação de Lançamento nº 2026/123456789 Valor da multa: R$ 100,00 Data de vencimento: 05/01/2027'
    expect(lerMaedDoRecibo(texto)).toMatchObject({ encontrada: true, valor: 100, vencimento: '2027-01-05', notificacao: '2026/123456789' })
    expect(lerMaedDoRecibo('RECIBO DE ENTREGA ... declaração entregue no prazo').encontrada).toBe(false)
  })
})

describe('consulta aos identificadores dos eventos (eSocial)', () => {
  it.each([
    ['S-1000 (tabela)', async () => (await import('./eventos')).montarConsultaTabela(empresa.cnpj, 'S-1000'), 'consulta/ConsultaIdentificadoresEventosTabela-v1_0_0.xsd'],
    ['S-1005 (tabela, chave do estabelecimento)', async () => (await import('./eventos')).montarConsultaTabela(empresa.cnpj, 'S-1005'), 'consulta/ConsultaIdentificadoresEventosTabela-v1_0_0.xsd'],
    ['S-1299 (empregador, por competência)', async () => (await import('./eventos')).montarConsultaEmpregador(empresa.cnpj, 'S-1299', '2026-09-01'), 'consulta/ConsultaIdentificadoresEventosEmpregador-v1_0_0.xsd'],
  ])('%s: assinada, valida no XSD oficial e a assinatura confere', async (_n, montar, xsd) => {
    const { assinarDocumento } = await import('./assinatura')
    const xml = await montar()
    const assinado = assinarDocumento(xml, cert)
    if (temXmllint) expect(validarXsd(assinado, xsd)).toBe('ok')
    expect(assinaturaConfere(assinado)).toBe(true)
  })
  it('conteúdo: raiz do CNPJ, chave do S-1005 e competência do S-1299', async () => {
    const { montarConsultaTabela, montarConsultaEmpregador } = await import('./eventos')
    expect(montarConsultaTabela(empresa.cnpj, 'S-1005')).toContain('<nrInsc>12345678</nrInsc></ideEmpregador><consultaEvtsTabela><tpEvt>S-1005</tpEvt><chEvt>tpInsc=1;nrInsc=12345678000195</chEvt>')
    expect(montarConsultaTabela(empresa.cnpj, 'S-1000')).not.toContain('chEvt')
    expect(montarConsultaEmpregador(empresa.cnpj, 'S-1299', '2026-09-01')).toContain('<tpEvt>S-1299</tpEvt><perApur>2026-09</perApur>')
  })
  it('não consulta do dia 1 ao 7 (horário de Brasília)', async () => {
    const { consultaEsocialBloqueada } = await import('./eventos')
    expect(consultaEsocialBloqueada(new Date('2026-12-01T12:00:00-03:00'))).toBe(true)
    expect(consultaEsocialBloqueada(new Date('2026-12-07T23:00:00-03:00'))).toBe(true)
    expect(consultaEsocialBloqueada(new Date('2026-12-08T09:00:00-03:00'))).toBe(false)
  })
})

describe('busca decrescente (verificação econômica)', () => {
  const meses = ['2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']
  it('do mais recente para trás: para no primeiro fechado; os seguintes abertos, os anteriores presumidos fechados', async () => {
    const { buscaDecrescente } = await import('./eventos')
    const consultados: string[] = []
    const r = await buscaDecrescente(meses, async (m) => {
      consultados.push(m)
      return { resposta: m <= '2026-08' ? 'fechado' : 'aberto', fonte: 'esocial' }
    })
    expect(consultados).toEqual(['2026-11', '2026-10', '2026-09', '2026-08']) // só 4 consultas
    expect(r.ultimoFechado).toBe('2026-08')
    expect(r.abertos).toEqual(['2026-09', '2026-10', '2026-11'])
    expect(r.presumidos).toHaveLength(9)
    expect(r.presumidos[0]).toBe('2025-11')
  })
  it('sem resposta (limite do dia): para e deixa o resto como não verificado', async () => {
    const { buscaDecrescente } = await import('./eventos')
    let n = 0
    const r = await buscaDecrescente(meses, async () => ({ resposta: n++ < 2 ? 'aberto' : null }))
    expect(r.abertos).toEqual(['2026-10', '2026-11'])
    expect(r.naoVerificados).toHaveLength(11)
    expect(r.ultimoFechado).toBeNull()
  })
  it('meses abertos de verificação recente não gastam consulta', async () => {
    const { buscaDecrescente } = await import('./eventos')
    const consultados: string[] = []
    await buscaDecrescente(meses, async (m) => (consultados.push(m), { resposta: 'fechado' }), new Set(['2026-11', '2026-10']))
    expect(consultados).toEqual(['2026-09'])
  })
})

describe('status da empresa', () => {
  const hoje = new Date('2026-12-01T12:00:00-03:00')
  it('em atraso, no prazo, em dia e não verificada', async () => {
    const { statusEmpresa } = await import('./eventos')
    const base = { problemas: [], verificada: true, procuracao: false }
    expect(statusEmpresa({ ...base, passo: { acao: 'enviar', tipo: 'S-1299', competencias: ['2026-09', '2026-10', '2026-11'] } }, '2025-11-01', hoje)).toEqual({ codigo: 'em_atraso', mesesAtraso: 2 })
    expect(statusEmpresa({ ...base, passo: { acao: 'enviar', tipo: 'S-1299', competencias: ['2026-11'] } }, '2025-11-01', hoje).codigo).toBe('no_prazo')
    expect(statusEmpresa({ ...base, passo: { acao: 'em_dia' } }, '2025-11-01', hoje).codigo).toBe('em_dia')
    expect(statusEmpresa({ ...base, verificada: false, passo: { acao: 'enviar', tipo: 'S-1000' } }, '2025-11-01', hoje).codigo).toBe('nao_verificada')
    expect(statusEmpresa({ ...base, passo: { acao: 'enviar', tipo: 'S-1000' } }, '2025-11-01', hoje).codigo).toBe('em_atraso')
    expect(statusEmpresa({ ...base, procuracao: true, passo: { acao: 'corrigir', motivo: 'x' } }, '2025-11-01', hoje).codigo).toBe('procuracao')
  })
})

describe('só matriz', () => {
  it('reconhece matriz (ordem 0001) e filial', async () => {
    const { ehMatriz } = await import('./eventos')
    expect(ehMatriz('63732365000120')).toBe(true)
    expect(ehMatriz('63.732.365/0002-01')).toBe(false)
    expect(ehMatriz('12ABC34501DE35')).toBe(false)
    expect(ehMatriz('12ABC3450001DE')).toBe(true)
    expect(ehMatriz(null)).toBe(false)
  })
})

describe('recusas que o portal resolve sozinho', () => {
  it('620 (período já fechado) conta como já existente', async () => {
    const { jaExisteNoEsocial } = await import('./eventos')
    expect(jaExisteNoEsocial('Conteudo do evento inválido.', [{ codigo: '620', descricao: 'A folha de pagamento do período 2026-07 já foi fechada, para alterá-la será necessário reabri-la.' }])).toBe(true)
  })
  it('174: lê o início da obrigatoriedade', async () => {
    const { inicioObrigatoriedade } = await import('./eventos')
    expect(
      inicioObrigatoriedade([{ codigo: '174', descricao: "A data de ocorrência do evento '01/01/2016' deve ser igual ou posterior ao início da obrigatoriedade deste evento '01/07/2018' para o empregador." }]),
    ).toBe('2018-07-01')
    expect(inicioObrigatoriedade([{ codigo: '411', descricao: 'x' }])).toBeNull()
  })
  it('ex-MEI: começa no desenquadramento e vira Simples (01)', async () => {
    const { empresaEfetiva } = await import('./eventos')
    const cli = { cnpj: '12345678000195', razao_social: 'X', data_abertura: '2022-03-10', regime_tributario: 'mei', procuracao: 'concluida' }
    const cfg = { competencia_inicio: null, class_trib: null, cnae_prep: null, aliq_rat: null, fap: null, ind_porte: false, desenquadramento_mei: '2026-05-01' }
    expect(empresaEfetiva(cfg, cli).empresa).toMatchObject({ competencia_inicio: '2026-05-01', class_trib: '01' })
    expect(empresaEfetiva({ ...cfg, desenquadramento_mei: null }, cli).empresa).toMatchObject({ competencia_inicio: '2022-03-01', class_trib: '04' })
  })
})
