import { describe, expect, it } from 'vitest'
import { explicarRetorno, formatarIe, iePrincipal, lerRetorno, mesmaIe, montarConsulta } from './sefazCadastro'

const resposta = `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body>
<nfeResultMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/CadConsultaCadastro4"><retConsCad versao="2.00" xmlns="http://www.portalfiscal.inf.br/nfe">
<infCons><verAplic>SP_NFE_PL_008i2</verAplic><cStat>112</cStat><xMotivo>Consulta cadastro com mais de uma ocorrência</xMotivo><UF>SP</UF><CNPJ>11222333000181</CNPJ><dhCons>2026-12-15T10:00:00-03:00</dhCons><cUF>35</cUF>
<infCad><IE>111222333444</IE><CNPJ>11222333000181</CNPJ><UF>SP</UF><cSit>0</cSit><indCredNFe>0</indCredNFe><indCredCTe>4</indCredCTe><xNome>ALFA COMERCIO LTDA</xNome><dIniAtiv>2010-01-01</dIniAtiv><dUltSit>2015-05-05</dUltSit></infCad>
<infCad><IE>123456789012</IE><CNPJ>11222333000181</CNPJ><UF>SP</UF><cSit>1</cSit><indCredNFe>1</indCredNFe><indCredCTe>4</indCredCTe><xNome>ALFA COMERCIO &amp; CIA LTDA</xNome><xRegApur>SIMPLES NACIONAL</xRegApur><CNAE>4781400</CNAE><dIniAtiv>2015-06-01</dIniAtiv><dUltSit>2015-06-01</dUltSit><ender><xLgr>RUA A</xLgr><nro>10</nro><cMun>3550308</cMun><xMun>SAO PAULO</xMun><CEP>01001000</CEP></ender></infCad>
</infCons></retConsCad></nfeResultMsg></soap:Body></soap:Envelope>`

describe('consulta cadastro SEFAZ', () => {
  it('monta o pedido', () => {
    const x = montarConsulta('11.222.333/0001-81', 'SP')
    expect(x).toContain('<CNPJ>11222333000181</CNPJ>')
    expect(x).toContain('<xServ>CONS-CAD</xServ><UF>SP</UF>')
    expect(() => montarConsulta('123', 'SP')).toThrow()
  })
  it('lê o retorno e escolhe a IE habilitada', () => {
    const r = lerRetorno(resposta)
    expect(r.cStat).toBe('112')
    expect(r.cadastros).toHaveLength(2)
    const p = iePrincipal(r.cadastros)!
    expect(p.ie).toBe('123456789012')
    expect(p.habilitada).toBe(true)
    expect(p.nome).toBe('ALFA COMERCIO & CIA LTDA')
    expect(p.regime).toBe('SIMPLES NACIONAL')
    expect(p.municipio).toBe('SAO PAULO')
    expect(explicarRetorno(r)).toBeNull()
  })
  it('CNPJ sem IE', () => {
    const r = lerRetorno(
      '<retConsCad><infCons><cStat>259</cStat><xMotivo>Rejeição: CNPJ da consulta não cadastrado como contribuinte na UF</xMotivo></infCons></retConsCad>',
    )
    expect(r.cadastros).toHaveLength(0)
    expect(explicarRetorno(r)).toMatch(/sem inscrição estadual/)
  })
  it('formata e compara', () => {
    expect(formatarIe('123456789012')).toBe('123.456.789.012')
    expect(mesmaIe('123.456.789.012', '123456789012')).toBe(true)
    expect(mesmaIe(null, '1')).toBe(false)
  })
})

import { propor, ufDoEndereco } from './consultaIeSefaz'
import type { Cliente } from './tipos'

describe('proposta de gravação da IE', () => {
  const cad = { ie: '123456789012', habilitada: true } as Parameters<typeof propor>[1]
  const cli = (tipo: string | null, inscricao: string | null) => ({ tipo_inscricao: tipo, inscricao }) as Cliente
  it('preenche quando não tem número', () => {
    expect(propor(cli(null, null), cad)).toMatchObject({ inscricao: '123.456.789.012', tipo: 'estadual', marcar: true })
  })
  it('só marca o tipo quando o número confere', () => {
    expect(propor(cli(null, '123456789012'), cad)).toMatchObject({ tipo: 'estadual', marcar: true })
    expect(propor(cli('estadual', '123.456.789.012'), cad)).toBeNull()
  })
  it('não marca sozinho quando diverge ou é municipal', () => {
    expect(propor(cli('estadual', '999'), cad)?.marcar).toBe(false)
    expect(propor(cli('municipal', '555'), cad)).toMatchObject({ tipo: 'ambas', inscricao: '555', marcar: false })
  })
  it('IE não habilitada não grava', () => {
    expect(propor(cli(null, null), { ...cad, habilitada: false })).toBeNull()
  })
  it('UF do endereço', () => {
    expect(ufDoEndereco('RUA X, 1 - SAO PAULO/SP - CEP 05095-000')).toBe('SP')
    expect(ufDoEndereco('BRUSQUE/SC - CEP 88355-201')).toBe('SC')
    expect(ufDoEndereco(null)).toBeNull()
  })
})
