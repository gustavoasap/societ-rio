import { describe, expect, it } from 'vitest'
import {
  agrupar,
  analisar,
  calcularDas,
  calcularFatores,
  custoClt,
  movimentosPrevistos,
  movimentosRealizados,
  ocorrencias,
  orcamento,
  projetar,
  saldosEm,
  valorMensalEquivalente,
  type Categoria,
  type ConfigFluxo,
  type Conta,
  type DadosFluxo,
  type Lancamento,
  type NotaFat,
  type Recorrencia,
} from './calculo'

const conta = (o: Partial<Conta>): Conta => ({
  id: 'inter',
  nome: 'Inter',
  banco: null,
  finalidade: 'administrativa',
  descricao: null,
  saldo_inicial: 0,
  data_saldo_inicial: null,
  cor: null,
  ordem: 0,
  ativo: true,
  ...o,
})
const cat = (o: Partial<Categoria>): Categoria => ({
  id: 'x',
  nome: 'X',
  tipo: 'despesa',
  grupo: 'G',
  fixa: false,
  operacional: true,
  orcamento_mensal: null,
  chave: null,
  ordem: 0,
  ativo: true,
  ...o,
})
const rec = (o: Partial<Recorrencia>): Recorrencia => ({
  id: 'r1',
  tipo: 'despesa',
  descricao: 'Aluguel',
  categoria_id: 'aluguel',
  conta_id: 'inter',
  fornecedor: null,
  valor: 2000,
  periodicidade: 'mensal',
  parcelas: null,
  primeiro_vencimento: '2026-01-05',
  fim: null,
  reajuste_pct: 0,
  ativo: true,
  observacao: null,
  ...o,
})
const lanc = (o: Partial<Lancamento>): Lancamento => ({
  id: 'l1',
  tipo: 'entrada',
  conta_id: 'inter',
  conta_destino_id: null,
  data: '2026-12-02',
  valor: 500,
  descricao: 'Comissão',
  categoria_id: 'comissoes',
  recorrencia_id: null,
  ocorrencia: null,
  competencia: null,
  origem: 'manual',
  observacao: null,
  ...o,
})
const config: ConfigFluxo = {
  inicio_atividade: '2026-06-01',
  anexo: 'III',
  iss_fixo: false,
  iss_fixo_valor: 0,
  dia_das: 20,
  reserva_meses: 3,
  conta_honorarios_id: 'azul',
  conta_caucao_id: 'c6',
  fator_recebimento: null,
  fator_faturamento: null,
  cen_pess_receita: 10,
  cen_pess_despesa: 5,
  cen_otim_crescimento: 2,
  horizonte_meses: 6,
}
const notas = (meses: string[], valor: number): NotaFat[] =>
  meses.map((m) => ({ data_emissao: `${m}-25`, valor_total: valor, status: 'Emitida com Sucesso', cliente_id: null, cnpj: null, cliente_nome: 'X' }))

function base(o: Partial<DadosFluxo> = {}): DadosFluxo {
  return {
    hoje: '2026-12-04',
    contas: [
      conta({ id: 'inter', nome: 'Inter', saldo_inicial: 10000, data_saldo_inicial: '2026-11-30' }),
      conta({ id: 'azul', nome: 'Conta Azul', saldo_inicial: 5000, data_saldo_inicial: '2026-11-30' }),
      conta({ id: 'c6', nome: 'C6', finalidade: 'operacional', saldo_inicial: 3000, data_saldo_inicial: '2026-11-30' }),
    ],
    categorias: [
      cat({ id: 'hon', nome: 'Honorários contábeis', tipo: 'receita', chave: 'honorarios' }),
      cat({ id: 'comissoes', nome: 'Comissões', tipo: 'receita' }),
      cat({ id: 'aporte', nome: 'Aporte dos sócios', tipo: 'receita', operacional: false }),
      cat({ id: 'aluguel', nome: 'Aluguel e condomínio', fixa: true, orcamento_mensal: 1500 }),
      cat({ id: 'das', nome: 'DAS - Simples Nacional', chave: 'das' }),
      cat({ id: 'iss', nome: 'ISS fixo', chave: 'iss_fixo', fixa: true }),
      cat({ id: 'cauE', nome: 'Cauções recebidos', tipo: 'receita', chave: 'caucao_entrada' }),
      cat({ id: 'cauT', nome: 'Taxas da junta comercial', chave: 'caucao_taxa' }),
      cat({ id: 'sal', nome: 'Salários', fixa: true }),
      cat({ id: 'outras', nome: 'Outras despesas' }),
    ],
    recorrencias: [],
    lancamentos: [],
    honorarios: [],
    recebimentos: [],
    caucoes: [],
    caucoesComprometido: 0,
    notas: [],
    config,
    inicioRecebimentos: '2026-11-01',
    simulacoes: [],
    ...o,
  }
}

describe('recorrências', () => {
  it('mensal no dia 31 respeita o último dia do mês', () => {
    const o = ocorrencias(rec({ primeiro_vencimento: '2026-01-31' }), '2026-04-30')
    expect(o.map((x) => x.data)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'])
  })
  it('anual com reajuste, parcelada, única e data de fim', () => {
    expect(ocorrencias(rec({ periodicidade: 'anual', valor: 1000, reajuste_pct: 10, primeiro_vencimento: '2026-03-10' }), '2028-12-31').map((x) => [x.data, x.valor])).toEqual([
      ['2026-03-10', 1000],
      ['2027-03-10', 1100],
      ['2028-03-10', 1210],
    ])
    const p = ocorrencias(rec({ periodicidade: 'parcelada', parcelas: 3, primeiro_vencimento: '2026-11-15' }), '2027-12-31')
    expect(p.map((x) => `${x.n}/${x.total} ${x.data}`)).toEqual(['1/3 2026-11-15', '2/3 2026-12-15', '3/3 2027-01-15'])
    expect(ocorrencias(rec({ periodicidade: 'unica', primeiro_vencimento: '2026-12-20' }), '2030-01-01')).toHaveLength(1)
    expect(ocorrencias(rec({ periodicidade: 'trimestral', primeiro_vencimento: '2026-01-10', fim: '2026-08-01' }), '2027-12-31').map((x) => x.data)).toEqual([
      '2026-01-10',
      '2026-04-10',
      '2026-07-10',
    ])
  })
  it('valor mensal equivalente', () => {
    expect(valorMensalEquivalente({ valor: 1200, periodicidade: 'anual' })).toBe(100)
    expect(valorMensalEquivalente({ valor: 300, periodicidade: 'trimestral' })).toBe(100)
    expect(valorMensalEquivalente({ valor: 500, periodicidade: 'unica' })).toBe(0)
  })
})

describe('custo de contratação CLT no Simples (Anexo III)', () => {
  it('salário + FGTS + 13º + férias com 1/3, sem INSS patronal', () => {
    const c = custoClt(3000, 400)
    expect(c).toMatchObject({ fgts: 240, decimoTerceiro: 250, ferias: 333.33, fgtsProvisoes: 46.67, inssPatronal: 0, beneficios: 400, total: 4270 })
    expect(c.fator).toBeCloseTo(1.29, 4)
  })
  it('Anexo IV soma a CPP de 20%', () => {
    expect(custoClt(3000, 0, 'IV').inssPatronal).toBe(716.67)
  })
})

describe('realizado e saldos', () => {
  it('saldo inicial + movimentos depois da data; o que é anterior já está no saldo', () => {
    const d = base({
      lancamentos: [lanc({}), lanc({ id: 'l0', data: '2026-11-20', valor: 999 }), lanc({ id: 't', tipo: 'transferencia', conta_destino_id: 'azul', valor: 1000, data: '2026-12-03', categoria_id: null })],
      recebimentos: [
        { data: '2026-11-29', valor: 360, competencia: '2026-11-01', cliente: 'A' },
        { data: '2026-12-03', valor: 300, competencia: '2026-11-01', cliente: 'B' },
      ],
      caucoes: [
        { id: 'k', data: '2026-12-01', tipo: 'caucao', valor: 360, descricao: 'Caução - Z' },
        { id: 'k', data: '2026-12-02', tipo: 'taxa', valor: -200, descricao: 'Taxa - Z' },
      ],
    })
    const s = saldosEm(d, '2026-12-04')
    expect(s.get('inter')).toBe(10000 + 500 - 1000)
    expect(s.get('azul')).toBe(5000 + 300 + 1000)
    expect(s.get('c6')).toBe(3000 + 360 - 200)
    const r = movimentosRealizados(d)
    expect(r.find((m) => m.origem === 'honorarios')).toMatchObject({ conta_id: 'azul', categoria_id: 'hon', valor: 300 })
    expect(r.find((m) => m.origem === 'caucao' && m.sinal < 0)).toMatchObject({ categoria_id: 'cauT', valor: 200 })
  })
})

describe('previsto', () => {
  it('recorrência vencida sem baixa fica no dia de hoje; baixada sai do previsto', () => {
    const d = base({
      recorrencias: [rec({ primeiro_vencimento: '2026-01-01' }), rec({ id: 'r2', descricao: 'Internet', valor: 150, primeiro_vencimento: '2026-01-02' })],
      lancamentos: [lanc({ id: 'b', tipo: 'saida', recorrencia_id: 'r2', ocorrencia: '2026-12-02', valor: 150, categoria_id: 'aluguel' })],
    })
    const p = movimentosPrevistos(d, { ate: '2027-01' })
    const aluguel = p.filter((m) => m.recorrencia_id === 'r1')
    expect(aluguel.map((m) => [m.data, !!m.atrasado])).toEqual([
      ['2026-12-04', true],
      ['2027-01-01', false],
    ])
    // Antes do início do controle (30/11) não aparece; dezembro da internet já foi baixado
    expect(p.filter((m) => m.recorrencia_id === 'r2').map((m) => m.data)).toEqual(['2027-01-02'])
  })

  it('honorários a receber = cadastro × fator, menos o que já entrou no mês', () => {
    const d = base({
      config: { ...config, fator_recebimento: 0.8 },
      honorarios: [
        { mes: '2026-12', previsto: 10000, recebido: 3000, clientes: 30, vencido: 0 },
        { mes: '2027-01', previsto: 10000, recebido: 0, clientes: 30, vencido: 0 },
      ],
    })
    const p = movimentosPrevistos(d, { ate: '2027-01' }).filter((m) => m.origem === 'honorarios_previstos')
    expect(p.map((m) => [m.data, m.valor, m.conta_id])).toEqual([
      ['2026-12-10', 5000, 'azul'],
      ['2027-01-10', 8000, 'azul'],
    ])
  })

  it('fatores automáticos pelos meses fechados com recebimento controlado', () => {
    const d = base({
      honorarios: [
        { mes: '2026-10', previsto: 10000, recebido: 100, clientes: 30, vencido: 0 },
        { mes: '2026-11', previsto: 10000, recebido: 9000, clientes: 30, vencido: 500 },
      ],
      notas: notas(['2026-11'], 9500),
    })
    const f = calcularFatores(d)
    expect(f.meses).toEqual(['2026-11'])
    expect(f.recebimento).toBeCloseTo(0.9)
    expect(f.faturamento).toBeCloseTo(0.95)
  })
})

describe('DAS - Simples Nacional, Anexo III', () => {
  const meses = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']
  it('usa as NFs emitidas e a regra de início de atividade; vence dia 20 do mês seguinte', () => {
    const d = base({ notas: notas(meses, 40000) })
    const nov = calcularDas(d, '2026-11').find((l) => l.competencia === '2026-11')!
    // RBT12 = média de jun-out × 12 = 480.000 → 3ª faixa (13,5%, deduz 17.640): efetiva 9,825%
    expect(nov.rbt12).toBe(480000)
    expect(nov.aliquota).toBeCloseTo(0.09825, 5)
    expect(nov.das).toBe(3930)
    expect(nov.vencimento).toBe('2026-12-20')
    expect(nov.projetada).toBe(false)
  })
  it('ISS fixo tira o ISS do DAS', () => {
    const d = base({ notas: notas(meses, 40000), config: { ...config, iss_fixo: true, iss_fixo_valor: 200 } })
    const nov = calcularDas(d, '2026-11').find((l) => l.competencia === '2026-11')!
    expect(nov.issRetirado).toBeGreaterThan(0)
    expect(nov.das).toBe(3930 - nov.issRetirado)
    const prev = movimentosPrevistos(d, { ate: '2027-01' })
    expect(prev.filter((m) => m.origem === 'iss_fixo').map((m) => m.data)).toEqual(['2026-12-20', '2027-01-20'])
  })
  it('DAS previsto some quando há pagamento com a competência', () => {
    const d = base({ notas: notas(meses, 40000) })
    expect(movimentosPrevistos(d, { ate: '2026-12' }).some((m) => m.id === 'das:2026-11')).toBe(true)
    const pago = base({ notas: notas(meses, 40000), lancamentos: [lanc({ tipo: 'saida', categoria_id: 'das', competencia: '2026-11-01', valor: 3930, data: '2026-12-03' })] })
    expect(movimentosPrevistos(pago, { ate: '2026-12' }).some((m) => m.id === 'das:2026-11')).toBe(false)
  })
})

// Sem DAS (início de atividade no futuro) para isolar a conta
const semDas: ConfigFluxo = { ...config, inicio_atividade: '2030-01-01', fator_recebimento: 1 }

describe('projeção', () => {
  const d = base({
    config: semDas,
    recorrencias: [rec({ primeiro_vencimento: '2026-01-10', conta_id: 'inter' })],
    honorarios: ['2026-12', '2027-01', '2027-02', '2027-03'].map((mes) => ({ mes, previsto: 6000, recebido: 0, clientes: 20, vencido: 0 })),
    lancamentos: [lanc({ id: 't', tipo: 'transferencia', conta_destino_id: 'azul', valor: 1000, data: '2026-12-03', categoria_id: null })],
  })
  it('saldo final = saldo inicial + resultado; transferência não é receita nem despesa', () => {
    const p = projetar(d, { de: '2026-12', ate: '2027-03' })
    expect(p[0].saldoInicial).toBe(18000)
    for (const l of p) expect(l.saldoFinal).toBeCloseTo(l.saldoInicial + l.resultado, 2)
    expect(p[0].entradas).toBe(6000)
    expect(p[0].saidas).toBe(2000)
    expect(p[0].situacao).toBe('parcial')
    expect(p[1].situacao).toBe('previsto')
  })
  it('por conta, a transferência muda o saldo da conta', () => {
    const p = projetar(d, { de: '2026-12', ate: '2026-12', contaId: 'inter' })
    expect(p[0]).toMatchObject({ saldoInicial: 10000, transferencias: -1000, saidas: 2000, saldoFinal: 7000 })
  })
  it('agrupa em trimestres do calendário', () => {
    const g = agrupar(projetar(d, { de: '2026-12', ate: '2027-03' }), 'trimestral')
    expect(g.map((l) => l.periodo)).toEqual(['4º tri/26', '1º tri/27'])
    expect(g[1].entradas).toBe(18000)
    expect(g[1].saldoInicial).toBe(g[0].saldoFinal)
  })
  it('cenário pessimista reduz receita e aumenta despesa operacional', () => {
    const p = projetar(d, { de: '2027-01', ate: '2027-01', cenario: 'pessimista' })
    expect(p[0].entradas).toBe(5400)
    expect(p[0].saidas).toBe(2100)
  })
  it('DAS projetado sobre o honorário previsto (sem NFs)', () => {
    const comDas = base({ ...d, config: { ...config, fator_recebimento: 1 } })
    const p = projetar(comDas, { de: '2027-01', ate: '2027-01' })
    // dez/26: RBT12 zero (meses anteriores sem nota) → 6% sobre 6.000
    expect(p[0].saidas).toBe(2000 + 360)
  })
  it('simulação de contratação CLT entra como saída mensal com encargos', () => {
    const sim = { id: 's', nome: 'Analista', ativa: true, itens: [{ id: 'i', tipo: 'contratacao_clt' as const, descricao: 'Analista', valor: 3000, inicio: '2027-02', meses: null }] }
    const p = projetar(d, { de: '2027-01', ate: '2027-03', simulacoes: [sim] })
    expect(p.map((l) => l.saidas)).toEqual([2000, 2000 + 3870, 2000 + 3870])
  })
})

describe('orçamento e análise', () => {
  it('orçado × realizado + previsto', () => {
    const d = base({ recorrencias: [rec({ primeiro_vencimento: '2026-01-10' })] })
    const o = orcamento(d, ['2026-12'])
    expect(o.find((x) => x.categoria.id === 'aluguel')).toMatchObject({ orcado: 1500, previsto: 2000, desvio: 500 })
  })
  it('caixa livre desconta as cauções dos clientes; alerta quando o caixa fica negativo', () => {
    const d = base({
      caucoesComprometido: 2500,
      recorrencias: [rec({ valor: 9000, primeiro_vencimento: '2026-01-10' })],
      honorarios: [{ mes: '2026-12', previsto: 3000, recebido: 0, clientes: 10, vencido: 0 }],
      config: { ...config, fator_recebimento: 1 },
    })
    const a = analisar(d)
    expect(a.saldoTotal).toBe(18000)
    expect(a.caixaLivre).toBe(15500)
    expect(a.primeiroNegativo).not.toBeNull()
    expect(a.alertas[0].nivel).toBe('critico')
    expect(a.nivel).toBe('critico')
    expect(a.salarioMaximoClt).toBe(0)
  })
  it('empresa saudável: nota alta e capacidade de contratar', () => {
    const d = base({
      config: semDas,
      recorrencias: [rec({ valor: 4000, primeiro_vencimento: '2026-01-10' })],
      honorarios: ['2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05'].map((mes) => ({ mes, previsto: 10000, recebido: mes === '2026-11' ? 10000 : 0, clientes: 25, vencido: 0 })),
      contas: [conta({ id: 'azul', saldo_inicial: 30000, data_saldo_inicial: '2026-11-30' })],
    })
    const a = analisar(d, { concentracao: Array.from({ length: 25 }, (_, i) => ({ nome: `C${i}`, valor: 400 })) })
    expect(a.resultadoMensal).toBe(6000)
    expect(a.mesesFolego).toBeCloseTo(7.5)
    expect(a.nivel).toBe('ok')
    expect(a.salarioMaximoClt).toBeGreaterThan(4000)
    expect(a.salarioMaximoCltReserva).toBeLessThan(a.salarioMaximoClt)
  })
})
