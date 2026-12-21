import { describe, expect, it } from 'vitest'
import { lerArquivoGerencial, periodoDoCabecalho, tipoDoArquivo } from './leitura'
import { classificar } from './plano'
import { alertas, analisar, dadosGerVazios, dreDoArquivo, resumoSimples, type Base, type DadosGer } from './calculo'
import { periodo } from '../fornecedores/conciliacao'

// Balancete de janeiro (com saldo anterior de dezembro) e de fevereiro
const cab = ['Classificação', 'Descrição', 'Saldo Anterior', 'Débito', 'Crédito', 'Saldo Atual']
const balJan = [
  ['EMPRESA EXEMPLO LTDA'],
  ['BALANCETE DE VERIFICAÇÃO - Período: 01/01/2026 a 31/01/2026'],
  cab,
  ['1', 'ATIVO', '', '', '', ''],
  ['1.1', 'ATIVO CIRCULANTE', '', '', '', ''],
  ['1.1.1', 'DISPONÍVEL', '', '', '', ''],
  ['1.1.1.01', 'Caixa', '1.000,00D', '50.000,00', '45.000,00', '6.000,00D'],
  ['1.1.1.02', 'Banco Itaú', '9.000,00D', '20.000,00', '15.200,00', '13.800,00D'],
  ['1.1.2.01', 'Clientes', '20.000,00D', '30.000,00', '25.000,00', '25.000,00D'],
  ['1.1.3.01', 'Estoque de mercadorias', '30.000,00D', '12.000,00', '14.000,00', '28.000,00D'],
  ['1.2', 'ATIVO NÃO CIRCULANTE', '', '', '', ''],
  ['1.2.3', 'IMOBILIZADO', '', '', '', ''],
  ['1.2.3.01', 'Veículos', '40.000,00D', '0,00', '0,00', '40.000,00D'],
  ['1.2.3.99', '(-) Depreciação acumulada', '8.000,00C', '0,00', '1.000,00', '9.000,00C'],
  ['2', 'PASSIVO', '', '', '', ''],
  ['2.1', 'PASSIVO CIRCULANTE', '', '', '', ''],
  ['2.1.1.01', 'Fornecedores', '25.000,00C', '15.000,00', '12.000,00', '22.000,00C'],
  ['2.1.2.01', 'Salários a pagar', '5.000,00C', '5.000,00', '6.000,00', '6.000,00C'],
  ['2.1.3.01', 'Simples Nacional a recolher', '2.000,00C', '2.000,00', '2.400,00', '2.400,00C'],
  ['2.3', 'PATRIMÔNIO LÍQUIDO', '', '', '', ''],
  ['2.3.1.01', 'Capital social', '50.000,00C', '0,00', '0,00', '50.000,00C'],
  ['2.3.2.01', 'Lucros acumulados', '10.000,00C', '0,00', '0,00', '10.000,00C'],
  ['3', 'RECEITAS', '', '', '', ''],
  ['3.1.1.01', 'Receita de vendas de mercadorias', '0,00', '0,00', '40.000,00', '40.000,00C'],
  ['3.2.1.01', 'Simples Nacional', '0,00', '2.400,00', '0,00', '2.400,00D'],
  ['4', 'CUSTOS E DESPESAS', '', '', '', ''],
  ['4.1.1.01', 'Custo das mercadorias vendidas', '0,00', '14.000,00', '0,00', '14.000,00D'],
  ['4.2.1.01', 'Salários', '0,00', '6.000,00', '0,00', '6.000,00D'],
  ['4.2.2.01', 'Aluguel', '0,00', '3.000,00', '0,00', '3.000,00D'],
  ['4.2.2.02', 'Depreciação', '0,00', '1.000,00', '0,00', '1.000,00D'],
  ['4.3.1.01', 'Tarifas bancárias', '0,00', '200,00', '0,00', '200,00D'],
]

function base(tipo: Base['tipo'], celulas: (string | number | null)[][], id: string): Base {
  const l = lerArquivoGerencial(celulas)
  return { id, tipo, nome: id, ini: l.ini, fim: l.fim, importado: '', balancete: l.balancete, dre: l.dre, razao: l.razao }
}

describe('leitura', () => {
  it('reconhece tipo e período', () => {
    expect(tipoDoArquivo(balJan)).toBe('balancete')
    expect(periodoDoCabecalho('Período: 01/01/2026 a 31/03/2026')).toEqual({ ini: '2026-01-01', fim: '2026-03-31' })
    expect(periodoDoCabecalho('Competência 02/2026 a 04/2026')).toEqual({ ini: '2026-02-01', fim: '2026-04-30' })
  })
  it('lê o balancete com saldos D/C', () => {
    const l = lerArquivoGerencial(balJan)
    expect(l.ini).toBe('2026-01-01')
    const caixa = l.balancete!.find((k) => k.cls === '1.1.1.01')!
    expect(caixa).toMatchObject({ ant: 1000, d: 50000, c: 45000, atual: 6000 })
    expect(l.balancete!.find((k) => k.cls === '2.1.1.01')!.atual).toBe(-22000)
  })
})

describe('classificação', () => {
  it('classifica pelos nomes da conta e das contas mãe', () => {
    expect(classificar('1.1.1.02', 'Banco Itaú', ['ATIVO', 'ATIVO CIRCULANTE', 'DISPONÍVEL']).grupo).toBe('disponivel')
    expect(classificar('2.1.3.01', 'Simples Nacional a recolher', ['PASSIVO', 'PASSIVO CIRCULANTE']).grupo).toBe('tributarias')
    expect(classificar('3.2.1.01', 'Simples Nacional', ['RECEITAS']).grupo).toBe('deducoes')
    expect(classificar('4.2.1.01', 'Salários', ['CUSTOS E DESPESAS']).grupo).toBe('pessoal')
    expect(classificar('4.3.1.01', 'Tarifas bancárias', ['CUSTOS E DESPESAS']).grupo).toBe('desp_financeiras')
    expect(classificar('1.2.3.99', '(-) Depreciação acumulada', ['ATIVO', 'ATIVO NÃO CIRCULANTE', 'IMOBILIZADO']).grupo).toBe('imobilizado')
  })
})

describe('análise do período', () => {
  const dados: DadosGer = { ...dadosGerVazios(), bases: [base('balancete', balJan, 'jan')] }
  const a = analisar(dados, periodo('mes', 2026, 1))

  it('monta a DRE gerencial pelo movimento do balancete', () => {
    expect(a.dre).toMatchObject({ receitaBruta: 40000, deducoes: 2400, receitaLiquida: 37600, custos: 14000, lucroBruto: 23600, pessoal: 6000, depreciacao: 1000, despFinanceiras: 200 })
    expect(a.dre!.lucroLiquido).toBe(13400)
    expect(a.dre!.ebitda).toBe(14600)
  })

  it('monta o balanço que fecha (com o resultado do exercício em aberto)', () => {
    expect(a.bal).toMatchObject({ ativoCirculante: 72800, ativoNaoCirculante: 31000, passivoCirculante: 30400, resultadoAberto: 13400 })
    expect(a.bal!.diferenca).toBe(0)
    expect(a.balIni!.diferenca).toBe(0)
  })

  it('indicadores, fluxo de caixa e textos', () => {
    const lc = a.ind.find((i) => i.id === 'lc')!
    expect(lc.valor).toBeCloseTo(72800 / 30400)
    expect(lc.situacao).toBe('bom')
    expect(a.fluxo!.variacaoReal).toBe(9800)
    expect(a.fluxo!.diferenca).toBe(0)
    expect(resumoSimples(a)[0]).toContain('lucro de R$')
    expect(alertas(a).some((x) => x.titulo === 'Empresa lucrativa')).toBe(true)
  })

  it('período sem dados avisa em vez de inventar', () => {
    const b = analisar(dados, periodo('mes', 2026, 3))
    expect(b.dre).toBeNull()
    expect(b.avisos.length).toBeGreaterThan(0)
  })
})

describe('composição de períodos e DRE importada', () => {
  const jan = base('balancete', balJan, 'jan')
  const fev: Base = { ...jan, id: 'fev', ini: '2026-02-01', fim: '2026-02-28' }
  const dados: DadosGer = { ...dadosGerVazios(), bases: [jan, fev] }

  it('soma balancetes mensais para o bimestre e não inventa o trimestre', () => {
    const b = analisar(dados, periodo('bimestre', 2026, 1))
    expect(b.dre!.receitaBruta).toBe(80000)
    expect(b.mensal.map((m) => m.dre?.receitaBruta)).toEqual([40000, 40000])
    expect(b.anterior?.dre).toBeNull() // só o balanço de 31/12 existe (saldo anterior de janeiro)
    expect(analisar(dados, periodo('trimestre', 2026, 1)).dre).toBeNull()
  })

  it('usa a DRE importada quando não há balancete e confere com o balancete quando há', () => {
    const dre = lerArquivoGerencial([
      ['DEMONSTRAÇÃO DO RESULTADO DO EXERCÍCIO'],
      ['Período: 01/01/2026 a 31/01/2026'],
      ['Descrição', 'Saldo'],
      ['RECEITA BRUTA', '40.000,00'],
      ['(-) DEDUÇÕES DA RECEITA', '(2.400,00)'],
      ['RECEITA LÍQUIDA', '37.600,00'],
      ['(-) CUSTO DAS MERCADORIAS VENDIDAS', '(14.000,00)'],
      ['LUCRO BRUTO', '23.600,00'],
      ['(-) DESPESAS OPERACIONAIS', '(10.000,00)'],
      ['(-) DESPESAS FINANCEIRAS', '(200,00)'],
      ['LUCRO LÍQUIDO DO EXERCÍCIO', '13.400,00'],
    ])
    expect(dre.tipo).toBe('dre')
    const so: DadosGer = { ...dadosGerVazios(), bases: [{ id: 'd', tipo: 'dre', nome: 'dre', ini: dre.ini, fim: dre.fim, importado: '', dre: dre.dre }] }
    const a = analisar(so, periodo('mes', 2026, 1))
    expect(a.dre).toMatchObject({ receitaBruta: 40000, deducoes: 2400, custos: 14000, lucroLiquido: 13400, detalhada: false })
    const ambos = analisar({ ...dados, bases: [...dados.bases, so.bases[0]] }, periodo('mes', 2026, 1))
    expect(ambos.dre!.detalhada).toBe(true)
    expect(ambos.avisos.some((x) => x.includes('difere'))).toBe(false)
  })
})

describe('balancete e DRE em PDF (linhas de texto)', () => {
  // layout do sistema: Conta · S/A · Cód. · Histórico · Saldo Anterior · Débito · Crédito · Saldo Atual (dados fictícios)
  const linhasBal = [
    'BALANCETE ANALÍTICO',
    'Empresa: EMPRESA FICTÍCIA LTDA - CNPJ: 00000000000000',
    'Cidade: Belo Horizonte - MG Período: 01/10/2026 a 31/10/2026',
    'Conta S/A Cód. Histórico Saldo Anterior Débito Crédito Saldo Atual',
    '1.0.0.00.000 S 1 A T I V O 1.000,00 D 600,00 100,00 1.500,00 D',
    '1.1.0.00.000 S 2 ATIVO CIRCULANTE 1.000,00 D 600,00 100,00 1.500,00 D',
    '1.1.2.04.000 S 6 BANCOS CONTA MOVIMENTO 1.000,00 D 600,00 100,00 1.500,00 D',
    '1.1.2.04.009 A 45 Banco Alfa 1.000,00 D 600,00 100,00 1.500,00 D',
    'Página: 1 de 2',
    '2.0.0.00.000 S 117 P A S S I V O 1.000,00 C 0,00 0,00 1.000,00 C',
    '2.3.1.01.001 A 170 Capital social subscrito e integra 1.000,00 C 0,00 0,00 1.000,00 C',
    '3.0.0.00.000 S 187 R E C E I T A S 0,00 C 0,00 600,00 600,00 C',
    '3.1.1.01.001 A 299 Vendas a prazo 0,00 C 0,00 600,00 600,00 C',
    '3.1.2.04.000 S 192 RECEITA DE SERVIÇOS PRESTADOS 0,00 C 0,00 0,00 0,00 C',
    '3.1.2.04.002 A 428 Serviços prestados a prazo 0,00 C 0,00 0,00 0,00 C',
    '4.1.4.02.015 A 86 Serviços tomados de terceiros 0,00 D 100,00 0,00 100,00 D',
  ]
  it('lê o balancete, limpa a classificação e junta letras espaçadas', async () => {
    const { lerLinhasPdf } = await import('./pdf')
    const l = lerLinhasPdf(linhasBal)
    expect(l).toMatchObject({ tipo: 'balancete', ini: '2026-10-01', fim: '2026-10-31' })
    expect(l.balancete!.map((k) => k.cls)).toEqual(['1', '1.1', '1.1.2.04', '1.1.2.04.009', '2', '2.3.1.01.001', '3', '3.1.1.01.001', '3.1.2.04', '3.1.2.04.002', '4.1.4.02.015'])
    expect(l.balancete!.find((k) => k.cls === '1')).toMatchObject({ nome: 'ATIVO', ant: 1000, d: 600, c: 100, atual: 1500, sint: true })
    expect(l.balancete!.find((k) => k.cls === '2.3.1.01.001')!.atual).toBe(-1000)
    const a = analisar({ ...dadosGerVazios(), bases: [{ id: 'b', tipo: 'balancete', nome: 'b', ini: l.ini, fim: l.fim, importado: '', balancete: l.balancete }] }, periodo('mes', 2026, 10))
    expect(a.plano.find((c) => c.cls === '3.1.2.04.002')!.grupo).toBe('receita')
    expect(a.dre!.lucroLiquido).toBe(500)
    expect(a.bal!.diferenca).toBe(0)
  })

  it('lê a DRE com a coluna de % e o resultado com letras separadas', async () => {
    const { lerLinhasPdf } = await import('./pdf')
    const l = lerLinhasPdf([
      'Demonstração de Resultado de Exercício',
      'CNPJ: 00000000000000 - Período: 01/10/2026 a 31/10/2026',
      'Histórico Saldo Atual % Vr.',
      'RECEITA OPERACIONAL BRUTA 1.069,26 106,9260',
      'RECEITA DE VENDAS 1.000,00 100,0000',
      '(-) DEDUÇÕES DA RECEITA BRUTA 100,00 10,0000',
      'RECEITA LÍQUIDA 900,00 90,0000',
      'CUSTOS 400,00 40,0000',
      'DESPESAS 300,00 30,0000',
      'DESPESAS COMERCIAIS GERAIS 200,00 20,0000',
      'DESPESAS ADMINISTRATIVAS 100,00 10,0000',
      'RECEITAS FINANCEIRAS 69,26 6,9260',
      'R E S U L T A D O do E X E R C Í C I O 269,26 26,9260',
      'RESULT ADO LÍQUIDO DO EXERCÍCIO 269,26 26,9260',
      'Página: 1 de 3',
    ])
    expect(l.tipo).toBe('dre')
    const d = dreDoArquivo(l.dre!, 'pdf')
    expect(d).toMatchObject({ receitaBruta: 1000, deducoes: 100, custos: 400, vendas: 200, administrativas: 100, recFinanceiras: 69.26, lucroLiquido: 269.26, outrasReceitas: 0, outrasDespesas: 0 })
  })
})

describe('razão em Excel com uma conta por aba', () => {
  // abas com colunas em posições diferentes, datas como número do Excel, linha de saldo inicial e de totais (dados fictícios)
  const aba1 = [
    [null, null, 'Razão Analítico Conta Completa'],
    [null, 'Empresa: EMPRESA FICTÍCIA LTDA - Período: 01/01/2026 a 31/12/2026'],
    ['Data', null, null, 'N.º Lanc.', 'Historico', 'Conta Completa', 'Conta Red.', 'Débito', null, 'Crédito', null, 'Saldo'],
    [46023, null, null, 0, 'Saldo Inicial', '3.1.1.01.001 ', 299, 0, null, 0, null, 0],
    [46143, null, null, 10, 'Vr. NF de saída nº 1 de Cliente A', '3.1.1.01.001 ', 299, 0, null, 1000, null, -1000],
    [46174, null, null, 11, 'Vr. NF de saída nº 2 de Cliente B', '3.1.1.01.001 ', 299, 0, null, 500, null, -1500],
    ['Totais:', null, null, null, null, null, null, 0, null, 1500],
  ]
  const aba2 = [
    [null, 'Razão Analítico Conta Completa'],
    ['Data', 'N.º Lanc.', null, 'Historico', 'Conta Completa', 'Conta Red.', 'Débito', null, 'Crédito', null, 'Saldo'],
    [46023, 0, null, 'Saldo Inicial', '4.1.4.02.015', 86, 0, null, 0, null, 0],
    [46150, 12, null, 'PGTO. AGÊNCIA XYZ REF. ANÚNCIOS', '4.1.4.02.015', 86, 300, null, 0, null, 300],
    ['Totais:', null, null, null, null, null, 300, null, 0],
  ]
  const aba3 = [
    ['Data', 'N.º Lanc.', 'Historico', 'Conta Completa', 'Conta Red.', 'Débito', 'Crédito', 'Saldo'],
    [46160, 13, 'Vr. NF de saída nº 3 de Cliente C', '3.1.1.01.002', 298, 0, 200, -200],
  ]

  it('lê cada aba com o próprio cabeçalho, separa por mês e guarda o código da conta', async () => {
    const { lerPlanilhasGerencial } = await import('./leitura')
    const l = lerPlanilhasGerencial([
      { nome: 'Sheet1', celulas: aba1 },
      { nome: 'Sheet2', celulas: aba2 },
      { nome: 'Sheet3', celulas: aba3 },
    ])
    expect(l).toMatchObject({ tipo: 'razao', ini: '2026-01-01', fim: '2026-12-31' })
    const rec = l.razao!.find((k) => k.cls === '3.1.1.01.001')!
    expect(rec.meses).toEqual({ '2026-05': { d: 0, c: 1000 }, '2026-06': { d: 0, c: 500 } })
    expect(l.razao!.find((k) => k.cls === '4.1.4.02.015')!.top[0]).toMatchObject({ data: '2026-05-08', d: 300 })
  })

  it('liga ao balancete pelo código e classifica a conta que só existe no razão pela conta mãe', async () => {
    const { lerPlanilhasGerencial } = await import('./leitura')
    const z = lerPlanilhasGerencial([
      { nome: 'Sheet1', celulas: aba1 },
      { nome: 'Sheet2', celulas: aba2 },
      { nome: 'Sheet3', celulas: aba3 },
    ])
    const bal = lerArquivoGerencial([
      ['BALANCETE - Período: 01/10/2026 a 31/10/2026'],
      cab,
      ['3.1.1.01', 'RECEITA DE VENDAS', '0,00', '0,00', '0,00', '0,00'],
      ['3.1.1.01.001', 'Vendas a prazo', '0,00', '0,00', '0,00', '0,00'],
      ['4.1.4.02.015', 'Serviços tomados de terceiros', '0,00', '0,00', '0,00', '0,00'],
    ])
    const dados: DadosGer = {
      ...dadosGerVazios(),
      bases: [
        { id: 'b', tipo: 'balancete', nome: 'b', ini: bal.ini, fim: bal.fim, importado: '', balancete: bal.balancete },
        { id: 'z', tipo: 'razao', nome: 'z', ini: z.ini, fim: z.fim, importado: '', razao: z.razao },
      ],
    }
    const mai = analisar(dados, periodo('mes', 2026, 5))
    expect(mai.dre).toMatchObject({ receitaBruta: 1200, administrativas: 300, lucroLiquido: 900 })
    expect(mai.plano.find((c) => c.cls === '3.1.1.01.002')!.grupo).toBe('receita')
    const sem = analisar(dados, periodo('semestre', 2026, 1))
    expect(sem.mensal.map((m) => m.dre?.receitaBruta)).toEqual([0, 0, 0, 0, 1200, 500])
  })
})
