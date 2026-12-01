import { describe, expect, it } from 'vitest'
import { lerArquivoGerencial, periodoDoCabecalho, tipoDoArquivo } from './leitura'
import { classificar } from './plano'
import { alertas, analisar, dadosGerVazios, resumoSimples, type Base, type DadosGer } from './calculo'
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
