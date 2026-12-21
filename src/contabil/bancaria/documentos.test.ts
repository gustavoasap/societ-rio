import { describe, expect, it } from 'vitest'
import { dadosVazios, type Dados } from '../fornecedores/conciliacao'
import {
  buscarDocs,
  completarCnpjs,
  contaDoTipo,
  docsDeFornecedores,
  docsDeNotas,
  montarBaixa,
  sugerirNota,
  sugerirTodas,
  type Documento,
} from './documentos'
import { detectarMapaNotas, lerNotas } from './relatorioNotas'
import type { ContaPlano, Movimento, Nota } from './tipos'

const nota = (p: Partial<Nota>): Nota => ({
  id: p.id ?? Math.random().toString(36).slice(2),
  cliente_id: 'c1',
  tipo: 'entrada',
  numero: '',
  data: '2026-10-01',
  vencimento: null,
  cnpj: '',
  nome: '',
  valor: 0,
  valor_liquido: p.valor_liquido ?? p.valor ?? 0,
  iss: 0,
  pago: 0,
  aberto: p.aberto ?? p.valor_liquido ?? p.valor ?? 0,
  chave: '',
  arquivo: '',
  ...p,
})

const mov = (p: Partial<Movimento>): Movimento => ({
  id: p.id ?? 'm1',
  cliente_id: 'c1',
  conta_bancaria_id: 'cb',
  data: '2026-10-10',
  descricao: '',
  documento: '',
  valor: 0,
  natureza: 'D',
  chave: '',
  contrapartida: '',
  historico: '',
  complemento: '',
  tem_nf: false,
  nf_numero: '',
  regra_id: null,
  arquivo: '',
  exportado_em: null,
  vinculos: [],
  desconsiderado: false,
  obs_cliente: '',
  obs_cliente_em: null,
  link_id: null,
  ...p,
})

const docs = docsDeNotas([
  nota({ id: 'a', numero: '1520', nome: 'DISTRIBUIDORA ALFA COSMETICOS LTDA', cnpj: '11222333000181', valor: 1250 }),
  nota({ id: 'b', numero: '88', nome: 'BETA EMBALAGENS LTDA', cnpj: '44555666000199', valor: 300 }),
  nota({ id: 'c', numero: '89', nome: 'BETA EMBALAGENS LTDA', cnpj: '44555666000199', valor: 200, data: '2026-10-03' }),
  nota({ id: 'd', tipo: 'servico_tomado', numero: '45', nome: 'CONTABIL GAMA SERVICOS', cnpj: '77888999000100', valor: 1000, valor_liquido: 938.5 }),
  nota({ id: 'e', tipo: 'servico_prestado', numero: '310', nome: 'CLIENTE DELTA SA', cnpj: '12345678000195', valor: 5000, valor_liquido: 4615 }),
  nota({ id: 'f', numero: '77', nome: 'AMAZON SERVICOS DE VAREJO', cnpj: '15436940000103', valor: 89.9 }),
])

describe('sugestão de notas para o extrato', () => {
  it('CNPJ no PIX + valor: forte', () => {
    const s = sugerirNota(mov({ descricao: 'PIX ENVIADO 11.222.333/0001-81', valor: 1250 }), docs, [])
    expect(s?.forte).toBe(true)
    expect(s?.partes.map((p) => p.doc.id)).toEqual(['a'])
    expect(s?.motivo).toContain('mesmo CNPJ')
  })

  it('nome do fornecedor no extrato + valor', () => {
    const s = sugerirNota(mov({ descricao: 'PAG BOLETO DISTRIBUIDORA ALFA', valor: 1250 }), docs, [])
    expect(s?.forte).toBe(true)
    expect(s?.partes[0].doc.id).toBe('a')
  })

  it('serviço tomado pelo valor líquido (retenções)', () => {
    const s = sugerirNota(mov({ descricao: 'TED GAMA SERVICOS CONTABEIS', valor: 938.5 }), docs, [])
    expect(s?.partes[0].doc.id).toBe('d')
    expect(s?.forte).toBe(true)
  })

  it('1ª palavra do nome basta (ENERGISA MATO GROSSO ↔ PAG BOLETO ENERGISA); só o nome com valor parcial não sugere', () => {
    const d = docsDeNotas([nota({ id: 'en', tipo: 'servico_tomado', numero: '77', nome: 'ENERGISA MATO GROSSO', valor: 39 })])
    const s = sugerirNota(mov({ descricao: 'PAG BOLETO ENERGISA', valor: 39 }), [...docs, ...d], [])
    expect(s?.partes[0].doc.id).toBe('en')
    expect(s?.forte).toBe(true)
    expect(sugerirNota(mov({ descricao: 'PAG BOLETO ENERGISA', valor: 20 }), d, [])).toBeNull()
  })

  it('recebimento procura serviço prestado', () => {
    const s = sugerirNota(mov({ descricao: 'PIX RECEBIDO CLIENTE DELTA', valor: 4615, natureza: 'C' }), docs, [])
    expect(s?.partes[0].doc.tipo).toBe('servico_prestado')
    // pagamento não procura serviço prestado
    expect(sugerirNota(mov({ descricao: 'PIX ENVIADO CLIENTE DELTA', valor: 4615 }), docs, [])).toBeNull()
  })

  it('várias notas do mesmo fornecedor somando o valor', () => {
    const s = sugerirNota(mov({ descricao: 'PAGAMENTO BETA EMBALAGENS', valor: 500 }), docs, [])
    expect(s?.partes.map((p) => p.doc.id).sort()).toEqual(['b', 'c'])
    expect(s?.partes.reduce((t, p) => t + p.valor, 0)).toBe(500)
  })

  it('só o valor: sugere se for único, sem marcar como forte', () => {
    const s = sugerirNota(mov({ descricao: 'PAGAMENTO TITULO', valor: 1250 }), docs, [])
    expect(s?.partes[0].doc.id).toBe('a')
    expect(s?.forte).toBe(false)
    expect(sugerirNota(mov({ descricao: 'PAGAMENTO TITULO', valor: 999 }), docs, [])).toBeNull()
  })

  it('exceção (AMAZON) não procura nota', () => {
    expect(sugerirNota(mov({ descricao: 'COMPRA AMAZON SERVICOS', valor: 89.9 }), docs, [{ texto: 'amazon' }])).toBeNull()
    expect(sugerirNota(mov({ descricao: 'COMPRA AMAZON SERVICOS', valor: 89.9 }), docs, [])?.partes[0].doc.id).toBe('f')
  })

  it('nota escriturada muito depois do pagamento (entrada: mais de 15 dias) não entra', () => {
    expect(sugerirNota(mov({ descricao: 'PIX 11222333000181', valor: 1250, data: '2026-09-10' }), docs, [])).toBeNull()
    expect(sugerirNota(mov({ descricao: 'PIX 11222333000181', valor: 1250, data: '2026-09-20' }), docs, [])?.partes[0].doc.id).toBe('a')
  })

  it('em lote não usa a mesma nota duas vezes', () => {
    const r = sugerirTodas([mov({ id: 'x1', descricao: 'PIX 11222333000181', valor: 1250 }), mov({ id: 'x2', descricao: 'PIX 11222333000181', valor: 1250, data: '2026-10-11' })], docs, [])
    expect(r.get('x1')?.partes[0].doc.id).toBe('a')
    expect(r.has('x2')).toBe(false)
  })

  it('movimento desconsiderado não procura nota', () => {
    const r = sugerirTodas([mov({ id: 'x1', descricao: 'PIX 11222333000181', valor: 1250, desconsiderado: true })], docs, [])
    expect(r.size).toBe(0)
  })

  it('busca por razão social, CNPJ, NF ou valor', () => {
    expect(buscarDocs(docs, 'beta').map((d) => d.id)).toEqual(['b', 'c'])
    expect(buscarDocs(docs, '11.222.333').map((d) => d.id)).toEqual(['a'])
    expect(buscarDocs(docs, '310').map((d) => d.id)).toEqual(['e'])
    expect(buscarDocs(docs, '938,50').map((d) => d.id)).toEqual(['d'])
    expect(buscarDocs(docs, '1.250,00').map((d) => d.id)).toEqual(['a'])
  })

  it('monta o lançamento da baixa (conta, complemento, NF e vínculo)', () => {
    const b = montarBaixa(mov({ id: 'm9' }), [{ doc: docs[1], valor: 300 }, { doc: docs[2], valor: 200 }], '39', '301')
    expect(b).toMatchObject({ id: 'm9', contrapartida: '39', historico: '301', complemento: 'PAGTO BETA EMBALAGENS LTDA', tem_nf: true, nf_numero: '88, 89' })
    expect(b.vinculos.map((v) => [v.origem, v.id, v.valor])).toEqual([
      ['nota', 'b', 300],
      ['nota', 'c', 200],
    ])
  })
})

describe('Conciliação de Fornecedores como origem', () => {
  const dados: Dados = {
    ...dadosVazios(),
    lancs: [
      { id: 'l1', data: '2026-09-05', hist: 'Vr. NF nº 117917 de F. L. Cavalini Cosmeticos CNPJ 01.234.567/0001-89', d: 0, c: 800, nf: '117917', forn: 'F. L. CAVALINI COSMETICOS', tit: 't1' },
      { id: 'l2', data: '2026-09-06', hist: 'Vr. NF 5 de OUTRO', d: 0, c: 100, nf: '5', forn: 'OUTRO', tit: 't2' },
      { id: 'l3', data: '2026-09-20', hist: 'Pagto NF 5', d: 100, c: 0, nf: '5', forn: 'OUTRO', tit: 't2' },
    ],
    titulos: [
      { id: 't1', forn: 'F. L. CAVALINI COSMETICOS', nf: '117917', data: '2026-09-05', forma: 'avista', ajustes: [], obs: '' },
      { id: 't2', forn: 'OUTRO', nf: '5', data: '2026-09-06', forma: 'avista', ajustes: [], obs: '' },
    ],
  }

  it('títulos em aberto viram notas de entrada (com o CNPJ do histórico)', () => {
    const d = docsDeFornecedores([{ id: 'cf', conta: 'Fornecedores a pagar', dados }], [])
    expect(d).toHaveLength(1)
    expect(d[0]).toMatchObject({ origem: 'forn', conc: 'cf', id: 't1', nf: '117917', aberto: 800, cnpj: '01234567000189' })
    const s = sugerirNota(mov({ descricao: 'PAG BOLETO CAVALINI COSMETICOS', valor: 800 }), d, [])
    expect(s?.forte).toBe(true)
  })

  it('pagamento já baixado no extrato some do aberto até o razão trazê-lo', () => {
    const vinc = [{ id: 'm1', data: '2026-10-10', descricao: '', vinculos: [{ origem: 'forn' as const, id: 't1', conc: 'cf', tipo: 'entrada' as const, valor: 800, nf: '117917', nome: 'X' }] }]
    expect(docsDeFornecedores([{ id: 'cf', conta: 'F', dados }], vinc)).toHaveLength(0)
    // o razão trouxe o pagamento (mesmo valor, data próxima) e ele foi vinculado lá: não desconta de novo
    const comRazao: Dados = { ...dados, lancs: [...dados.lancs, { id: 'l4', data: '2026-10-11', hist: 'PAGTO', d: 300, c: 0, nf: '117917', forn: 'X', tit: 't1' }] }
    const vinc2 = [{ ...vinc[0], vinculos: [{ ...vinc[0].vinculos[0], valor: 300 }] }]
    expect(docsDeFornecedores([{ id: 'cf', conta: 'F', dados: comRazao }], vinc2)[0].aberto).toBe(500)
  })

  it('aprende o CNPJ do fornecedor pelo extrato já vinculado', () => {
    const semCnpj: Documento[] = docsDeNotas([nota({ id: 'z', nome: 'ZETA LTDA', valor: 50 })])
    const r = completarCnpjs(semCnpj, [{ id: 'm', data: '2026-10-01', descricao: 'PIX 98.765.432/0001-10', vinculos: [{ origem: 'nota', id: 'q', tipo: 'entrada', valor: 1, nf: '', nome: 'ZETA LTDA' }] }])
    expect(r[0].cnpj).toBe('98765432000110')
  })
})

describe('relatório de notas e contas', () => {
  it('lê o relatório (cabeçalho, valor líquido e vencimento)', () => {
    const linhas = [
      ['Relatório de serviços tomados'],
      ['Nº Nota', 'Emissão', 'Vencimento', 'CNPJ Prestador', 'Razão Social', 'Valor dos Serviços', 'Valor Líquido'],
      ['45', '01/10/2026', '10/10/2026', '77.888.999/0001-00', 'Contabil Gama Servicos', '1.000,00', '938,50'],
      ['46', '02/10/2026', '', '77.888.999/0001-00', 'Contabil Gama Servicos', '500,00', ''],
      ['', '', '', '', 'Total', '1.500,00', ''],
    ]
    const m = detectarMapaNotas(linhas)
    expect(m).toMatchObject({ cabecalho: 1, numero: 0, data: 1, vencimento: 2, cnpj: 3, nome: 4, valor: 5, liquido: 6 })
    const r = lerNotas(linhas, m, 'servico_tomado')
    expect(r.notas).toHaveLength(2)
    expect(r.notas[0]).toMatchObject({ numero: '45', data: '2026-10-01', vencimento: '2026-10-10', cnpj: '77888999000100', nome: 'CONTABIL GAMA SERVICOS', valor: 1000, valor_liquido: 938.5 })
    expect(r.notas[1].valor_liquido).toBe(500)
    expect(new Set(r.notas.map((n) => n.chave)).size).toBe(2)
  })

  it('conta de cada tipo: empresa > todas > sugerida do plano', () => {
    const plano: ContaPlano[] = [
      { reduzido: '57', classificacao: '1.1.4.02.001', descricao: 'Adiantamentos a fornecedores', tipo: 'A' },
      { reduzido: '39', classificacao: '2.1.1.03.001', descricao: 'Fornecedores a pagar - cta. integrada', tipo: 'A' },
      { reduzido: '13', classificacao: '1.1.4.22.001', descricao: 'Clientes a receber - cta. integrada', tipo: 'A' },
    ]
    expect(contaDoTipo('entrada', [], 'c1', plano)).toMatchObject({ conta: '39', origem: 'sugerida' })
    expect(contaDoTipo('servico_prestado', [], 'c1', plano)).toMatchObject({ conta: '13', origem: 'sugerida' })
    const cfg = [
      { cliente_id: null, tipo: 'entrada' as const, conta: '346', historico: '' },
      { cliente_id: 'c1', tipo: 'entrada' as const, conta: '39', historico: '301' },
    ]
    expect(contaDoTipo('entrada', cfg, 'c1', plano)).toMatchObject({ conta: '39', historico: '301', origem: 'empresa' })
    expect(contaDoTipo('entrada', cfg, 'c2', plano)).toMatchObject({ conta: '346', origem: 'todas' })
  })
})
