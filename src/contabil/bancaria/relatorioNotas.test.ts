// Layouts dos relatórios do sistema fiscal (Registro Detalhado), com dados fictícios.
import { describe, expect, it } from 'vitest'
import { docsDeNotas, sugerirNota } from './documentos'
import { cfopFinanceiro, detectarMapaNotas, lerNotas, normalizarDocumento, numeroCelula } from './relatorioNotas'
import type { Movimento, Nota } from './tipos'

// cabeçalho do "Registro de Entradas/Saídas - Detalhado" (uma linha por item), como sai do .xlsx (números com ponto)
const CAB_ITENS = ['', 'Código', 'Nome Produto', 'Código EAN', 'Tipo Produto', 'Código do NCM', 'N° NF', 'Mod.', 'Dt. Escrituração', 'Unid.', 'Quantidade', '', 'CFOP', '', 'CST ICMS ', 'Tipo Tributacao', 'Nome Forn/Cliente', 'CNPJ/CPF Forn/Cliente', 'Inscrição Estadual', 'Municipio Forn/Cliente', 'Uf Forn/Cliente', 'Vr Total Item', 'Desconto', 'Frete', 'Seguro', 'Outras Desp.', 'ICMS CIAP', 'IMP / EXP', 'Compõe Total', 'BC ICMS', '% ICMS', 'VR ICMS', 'Isentas', 'Outras', 'Motivo Desoneração', 'Vr FCP', 'FCP ST', 'FCP Retido', 'Modalidade BC ST', '% MVA ST', 'BC ICMS ST', '% Red BC ST', '% ICMS ST ', 'ICMS ST', 'BC ST Retido', 'ICMS ST Retido', 'CST IPI', 'Vr. BC IPI', '% IPI', 'VR IPI', 'CST PIS', 'Tipo Crédito Pis', 'Nat. Rec. PIS', 'Vr. BC PIS', '% PIS', 'Vr. PIS', 'Vr. PIS ST', 'CST COFINS', 'Tipo Crédito COFINS', 'Nat. Rec. COFINS', 'Vr. BC COFINS', '% COFINS ', 'Vr. COFINS', '', 'Vr. COFINS ST', 'PIS Retido', 'COFINS Retido', 'CSLL Retido ', 'IRRF Retido', 'INSS Retido']
const item = (o: Record<string, string>) => CAB_ITENS.map((c) => o[c.trim()] ?? (/^(Vr|VR|%|BC|ICMS|FCP|Frete|Seguro|Outras|Desconto|Isentas|PIS|COFINS|CSLL|IRRF|INSS)/.test(c.trim()) ? '0' : ''))

describe('Registro de Entradas/Saídas – Detalhado (por item)', () => {
  const linhas = [
    ['', 'Registro de Entradas - Detalhado (Exportar como Excel)'],
    ['', 'Empresa: EMPRESA EXEMPLO LTDA \nCNPJ: 11111111000191 - Cidade: São Paulo - SP'],
    [],
    CAB_ITENS,
    // NF 500 com 2 itens, frete, desconto, IPI e ICMS ST
    item({ 'N° NF': '500', 'Dt. Escrituração': '03/10/2026', CFOP: '2102', 'Nome Forn/Cliente': 'Distribuidora Alfa Ltda', 'CNPJ/CPF Forn/Cliente': '11222333000181', 'Vr Total Item': '1000', Desconto: '10', Frete: '50', 'VR IPI': '25.5', 'ICMS ST': '30' }),
    item({ 'N° NF': '500', 'Dt. Escrituração': '03/10/2026', CFOP: '2102', 'Nome Forn/Cliente': 'Distribuidora Alfa Ltda', 'CNPJ/CPF Forn/Cliente': '11222333000181', 'Vr Total Item': '200.25', 'Outras Desp.': '4.75' }),
    // remessa (CFOP 1949): não é compra
    item({ 'N° NF': '501', 'Dt. Escrituração': '04/10/2026', CFOP: '1949', 'Nome Forn/Cliente': 'Armazem Geral SA', 'CNPJ/CPF Forn/Cliente': '44555666000199', 'Vr Total Item': '5000' }),
    // compra de pessoa física (CPF completado com zeros)
    item({ 'N° NF': '502', 'Dt. Escrituração': '05/10/2026', CFOP: '1102', 'Nome Forn/Cliente': 'Joao da Silva', 'CNPJ/CPF Forn/Cliente': '00052998224725', 'Vr Total Item': '0.125' }),
    // com retenção
    item({ 'N° NF': '503', 'Dt. Escrituração': '06/10/2026', CFOP: '1933', 'Nome Forn/Cliente': 'Servicos Beta Ltda', 'CNPJ/CPF Forn/Cliente': '77888999000100', 'Vr Total Item': '1000', 'PIS Retido': '6.5', 'COFINS Retido': '30', 'CSLL Retido': '10', 'IRRF Retido': '15' }),
  ]

  it('reconhece as colunas', () => {
    const m = detectarMapaNotas(linhas)
    const cab = linhas[m.cabecalho]
    expect(m.itens).toBe(true)
    expect([m.numero, m.data, m.cnpj, m.nome, m.valor, m.cfop, m.desconto].map((i) => cab[i])).toEqual(['N° NF', 'Dt. Escrituração', 'CNPJ/CPF Forn/Cliente', 'Nome Forn/Cliente', 'Vr Total Item', 'CFOP', 'Desconto'])
    expect(m.acrescimos.map((i) => cab[i].trim()).sort()).toEqual(['FCP ST', 'Frete', 'ICMS ST', 'Outras Desp.', 'Seguro', 'VR IPI'].sort())
    expect(m.retencoes.map((i) => cab[i].trim()).sort()).toEqual(['COFINS Retido', 'CSLL Retido', 'INSS Retido', 'IRRF Retido', 'PIS Retido'])
  })

  it('soma os itens por nota e deixa de fora remessas', () => {
    const r = lerNotas(linhas, detectarMapaNotas(linhas), 'entrada')
    expect(r.notas.map((n) => n.numero)).toEqual(['500', '502', '503'])
    // 1000 − 10 + 50 + 25,50 + 30 + 200,25 + 4,75
    expect(r.notas[0]).toMatchObject({ data: '2026-10-03', cnpj: '11222333000181', nome: 'DISTRIBUIDORA ALFA LTDA', valor: 1300.5, valor_liquido: 1300.5 })
    expect(r.notas[1]).toMatchObject({ cnpj: '52998224725', valor: 0.13 })
    expect(r.notas[2]).toMatchObject({ valor: 1000, valor_liquido: 938.5 })
    expect(r.avisos.join(' ')).toContain('1949 (1)')
  })
})

describe('Registro de Serviços – Detalhado (tomados / prestados)', () => {
  const CAB = ['', 'Numero', 'Modelo', 'Data', 'Nome Fornecedor/Cliente', 'CNPJ', 'Município Fornec/Cliente', 'UF Fornec/Cliente', 'Município de Incidência', '', 'Atividade', '', 'Valor Serviços', 'Deduções Perm. por Lei', 'Desconto Incondicional', 'Valor Desconto', 'Desconto Condicional', 'Vr. Contabil', 'BC ISS', 'Alíquota', 'ISSQN', 'INSS', 'IRRF', 'CSLL', 'Centro de Custo', 'CST Pis', 'Tipo Débito Pis', '', 'BC Pis', 'Aliquota Pis', 'Vr. PIS', 'Vr. PIS Retido', 'CST Cofins', 'Tipo Débito Cofins', 'BC Cofins', 'Alíquota Cofins', 'Vr, Cofins', 'Vr. Cofins Retido']
  const l = (o: Record<string, string>) => CAB.map((c) => o[c] ?? '0')
  // datas como número de série do Excel (46296 = 01/10/2026)
  const linhas = [
    ['', 'Registro de Serviços - Detalhado (Exportar como Excel)'],
    ['', 'Empresa: EMPRESA EXEMPLO LTDA'],
    CAB,
    l({ Numero: '329', Data: '46296', 'Nome Fornecedor/Cliente': 'JUNIOR CONSULTORIA', CNPJ: '02365677000159', 'Valor Serviços': '950', 'Vr. Contabil': '950', ISSQN: '47.5' }),
    l({ Numero: '330', Data: '46297', 'Nome Fornecedor/Cliente': 'GAMA ASSESSORIA LTDA', CNPJ: '77888999000100', 'Valor Serviços': '1100', 'Desconto Incondicional': '100', 'Vr. Contabil': '1000', IRRF: '15', CSLL: '10', 'Vr. PIS Retido': '6.5', 'Vr. Cofins Retido': '30', INSS: '110' }),
    l({ Numero: '2600000072188', Data: '46298', 'Nome Fornecedor/Cliente': 'Pessoa Fisica Exemplo', CNPJ: '00052998224725', 'Valor Serviços': '115.33', 'Vr. Contabil': '115.33' }),
  ]

  it('usa o valor contábil, desconta as retenções e guarda o ISSQN', () => {
    const m = detectarMapaNotas(linhas)
    expect(m.itens).toBe(false)
    expect(linhas[m.cabecalho][m.valor]).toBe('Vr. Contabil')
    expect(linhas[m.cabecalho][m.iss]).toBe('ISSQN')
    const r = lerNotas(linhas, m, 'servico_tomado')
    expect(r.notas).toHaveLength(3)
    expect(r.notas[0]).toMatchObject({ numero: '329', data: '2026-10-01', valor: 950, valor_liquido: 950, iss: 47.5 })
    expect(r.notas[1]).toMatchObject({ valor: 1000, valor_liquido: 828.5 })
    expect(r.notas[2]).toMatchObject({ numero: '2600000072188', cnpj: '52998224725', data: '2026-10-03' })
  })

  it('o extrato pode vir com ou sem a retenção do ISS', () => {
    const r = lerNotas(linhas, detectarMapaNotas(linhas), 'servico_tomado')
    const notas: Nota[] = r.notas.map((n, i) => ({ ...n, id: `n${i}`, cliente_id: 'c1', pago: 0, aberto: n.valor_liquido, arquivo: '' }))
    const docs = docsDeNotas(notas)
    const mov = (valor: number): Movimento => ({ id: 'm', cliente_id: 'c1', conta_bancaria_id: 'cb', data: '2026-10-05', descricao: 'PIX ENVIADO JUNIOR CONSULTORIA', documento: '', valor, natureza: 'D', chave: '', contrapartida: '', historico: '', complemento: '', tem_nf: false, nf_numero: '', regra_id: null, arquivo: '', exportado_em: null, vinculos: [], desconsiderado: false, obs_cliente: '', obs_cliente_em: null, link_id: null })
    expect(sugerirNota(mov(950), docs, [])?.partes[0].doc.numero).toBe('329')
    const s = sugerirNota(mov(902.5), docs, [])
    expect(s?.partes[0].doc.numero).toBe('329')
    expect(s?.motivo).toContain('ISS')
  })
})

describe('utilidades', () => {
  it('CPF completado com zeros volta a 11 dígitos; CNPJ que começa com 000 fica', () => {
    expect(normalizarDocumento('00052998224725')).toBe('52998224725')
    expect(normalizarDocumento('00000000000191')).toBe('00000000000191')
    expect(normalizarDocumento('11.222.333/0001-81')).toBe('11222333000181')
  })
  it('número do xlsx (ponto decimal) e do CSV (formato brasileiro)', () => {
    expect(numeroCelula('26.710000000000001')).toBeCloseTo(26.71)
    expect(numeroCelula('0.125')).toBe(0.125)
    expect(numeroCelula('1.234,56')).toBe(1234.56)
    expect(numeroCelula('1.234')).toBe(1234)
    expect(numeroCelula('950')).toBe(950)
  })
  it('CFOP com e sem valor a pagar/receber', () => {
    for (const c of ['1102', '2102', '5102', '6108', '5405', '1933', '1556', '5551']) expect(cfopFinanceiro(c)).toBe(true)
    for (const c of ['5949', '6949', '6905', '5152', '1202', '5411', '5929', '5556']) expect(cfopFinanceiro(c)).toBe(false)
  })
})
