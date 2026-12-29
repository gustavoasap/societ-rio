import { describe, expect, it } from 'vitest'
import type { ClienteHon, ConfigHon, HonorarioBase, Mensal, PeriodoParceiro } from './calculo'
import { lerLinhasRelatorio, lerNfseHonorarios, lerRazaoHonorarios, lerRelatorioSistema, mesesDoHistorico, montarEstado, nomeComparavel, novoInicio, planejar } from './anteriores'
import type { ItemXml } from '../../fiscal/mei/xml'

const cfg: ConfigHon = { inicio: '2026-10-01', dia_vencimento: 10, vence_mes_seguinte: false, tarifa_boleto: 2.5, inadimplencia_desde: '2026-11-01' }
const cli = (o: Partial<ClienteHon>): ClienteHon => ({
  id: 'c1',
  codigo: 1,
  razao_social: 'MARIA STORE COMERCIO LTDA',
  nome_fantasia: null,
  cnpj: '65013172000145',
  responsavel: null,
  status: 'assinado',
  data_inicio_servicos: null,
  carencia_meses: null,
  sem_honorario: false,
  sem_honorario_motivo: null,
  ...o,
})
const hon = (cliente_id: string, valor = 500): HonorarioBase => ({ cliente_id, valor, vigencia_inicio: '2025-01-01', vigencia_fim: null, dia_vencimento: null })

const clientes = [
  cli({ id: 'c1' }),
  // Aberta em 22/05/2026: o 1º mês devido é junho (regra do dia 20)
  cli({ id: 'c2', codigo: 2, razao_social: 'JOAO PADARIA LTDA', cnpj: '11222333000181', data_abertura: '2026-05-22' }),
  // Way Group paga de jun a ago/2026
  cli({ id: 'c3', codigo: 3, razao_social: 'BETA SERVICOS LTDA', cnpj: '22333444000190' }),
]
const periodos = new Map<string, PeriodoParceiro[]>([['c3', [{ id: 'p', cliente_id: 'c3', parceiro_id: 'w', inicio: '2026-06-01', meses: 3, observacao: null }]]])
const estado = (mensais = new Map<string, Mensal>()) =>
  montarEstado({
    clientes: new Map(clientes.map((c) => [c.id, c])),
    hons: new Map(clientes.map((c) => [c.id, [hon(c.id)]])),
    mensais,
    periodos,
    condicoes: new Map(),
    nomesParceiros: new Map([['w', 'Way Group']]),
    cfg,
    hoje: '2026-12-23',
  })
const nome = (id: string) => clientes.find((c) => c.id === id)?.razao_social ?? id

describe('estado do mês', () => {
  it('aplica parceiro, regra do dia 20 e mês futuro', () => {
    const e = estado()
    expect(e('c1', '2026-05')).toMatchObject({ motivo: null, base: 500, valor: 500, recebido: 0 })
    expect(e('c2', '2026-05').motivo).toMatch(/dia 20/)
    expect(e('c2', '2026-04').motivo).toMatch(/Antes do 1º mês/)
    expect(e('c2', '2026-06').motivo).toBeNull()
    expect(e('c3', '2026-07').motivo).toMatch(/Way Group \(parcela 2 de 3\)/)
    expect(e('c3', '2026-09').motivo).toBeNull()
    expect(e('c1', '2027-01').motivo).toBe('Mês futuro')
    expect(e('x', '2026-05').motivo).toBe('Cliente não encontrado')
    const comInicio = montarEstado({
      clientes: new Map([['c9', cli({ id: 'c9', data_inicio_servicos: '2026-07-01' })]]),
      hons: new Map([['c9', [hon('c9')]]]),
      mensais: new Map(),
      periodos: new Map(),
      condicoes: new Map(),
      nomesParceiros: new Map(),
      cfg,
      hoje: '2026-12-23',
    })
    expect(comInicio('c9', '2026-06').motivo).toBe('Antes do início dos serviços (jul/26)')
    expect(comInicio('c9', '2026-07').motivo).toBeNull()
  })
})

describe('planejar', () => {
  it('faturado vira o valor do mês e o fora da regra é ignorado', () => {
    const p = planejar({
      faturados: [
        { clienteId: 'c1', mes: '2026-06', valor: 650, ref: 'NFS-e 1' },
        { clienteId: 'c1', mes: '2026-07', valor: 500, ref: 'NFS-e 2' },
        { clienteId: 'c3', mes: '2026-07', valor: 500, ref: 'NFS-e 3' },
        { clienteId: 'c2', mes: '2026-05', valor: 500, ref: 'NFS-e 4' },
      ],
      recebidos: [],
      estado: estado(),
      deMes: '2026-06',
      ateMes: '2026-12',
      nomeCliente: nome,
    })
    expect(p.itens.map((i) => [i.clienteId, i.mes, i.valorAjustado, i.valor])).toEqual([
      ['c1', '2026-06', 650, 650],
      ['c1', '2026-07', null, 500],
    ])
    expect(p.ignorados.map((i) => i.ref)).toEqual(['NFS-e 3', 'NFS-e 4'])
  })

  it('recebimento paga o mais antigo em aberto, com tolerância da tarifa', () => {
    const p = planejar({
      faturados: [],
      recebidos: [
        { clienteId: 'c1', data: '2026-07-10', valor: 1000, ref: 'r1' },
        { clienteId: 'c1', data: '2026-08-10', valor: 497.5, ref: 'r2' },
      ],
      estado: estado(),
      deMes: '2026-06',
      ateMes: '2026-12',
      nomeCliente: nome,
      tolerancia: 2.5,
    })
    expect(p.itens.map((i) => [i.mes, i.valorRecebido, i.recebidoEm])).toEqual([
      ['2026-06', 500, '2026-07-10'],
      ['2026-07', 500, '2026-07-10'],
      ['2026-08', 500, '2026-08-10'],
    ])
    expect(p.ignorados).toEqual([])
  })

  it('não paga mês do parceiro nem mês já recebido; sobra vira ignorado', () => {
    const mensais = new Map<string, Mensal>([
      [
        'c3|2026-09',
        { cliente_id: 'c3', competencia: '2026-09-01', valor_ajustado: null, motivo_ajuste: null, recebido_em: '2026-09-10', valor_recebido: 500, origem: 'manual', extrato_id: null, extrato_descricao: null, observacao: null },
      ],
    ])
    const p = planejar({
      faturados: [],
      recebidos: [{ clienteId: 'c3', data: '2026-09-15', valor: 500, ref: 'r' }],
      estado: estado(mensais),
      deMes: '2026-06',
      ateMes: '2026-09',
      nomeCliente: nome,
    })
    // jun-ago: parceiro; set: já recebido; out: adiantamento
    expect(p.itens.map((i) => [i.mes, i.valorRecebido])).toEqual([['2026-10', 500]])
  })

  it('NFS-e recebida na emissão paga o próprio mês', () => {
    const p = planejar({
      faturados: [{ clienteId: 'c1', mes: '2026-06', valor: 500, ref: 'NFS-e 9' }],
      recebidos: [{ clienteId: 'c1', data: '2026-06-28', valor: 500, ref: 'NFS-e 9', mes: '2026-06' }],
      estado: estado(),
      deMes: '2026-06',
      ateMes: '2026-12',
      nomeCliente: nome,
    })
    expect(p.itens).toHaveLength(1)
    expect(p.itens[0]).toMatchObject({ mes: '2026-06', valorRecebido: 500, recebidoEm: '2026-06-28', refs: ['NFS-e 9'] })
  })
})

describe('fontes', () => {
  const refs = clientes.map((c) => ({ ...c, status: c.status as string }))
  it('razão de clientes: subconta identifica o cliente, D = faturado e C = recebido', () => {
    const r = lerRazaoHonorarios(
      {
        lancs: [
          { data: '2026-06-01', hist: 'Honorários 06/2026', d: 500, c: 0, nf: '', forn: '', parc: '', lote: '', conta: '1.1.2.01.003 JOAO PADARIA LTDA' },
          { data: '2026-06-12', hist: 'Recebimento', d: 0, c: 500, nf: '', forn: '', parc: '', lote: '', conta: '1.1.2.01.003 JOAO PADARIA LTDA' },
          { data: '2026-06-12', hist: 'Recebimento FULANO DESCONHECIDO', d: 0, c: 300, nf: '', forn: '', parc: '', lote: '', conta: '' },
        ],
        saldoAnterior: null,
        saldoFinal: null,
        contas: [],
        avisos: [],
        periodo: null,
      },
      'clientes',
      refs,
    )
    expect(r.faturados).toMatchObject([{ clienteId: 'c2', mes: '2026-06', valor: 500 }])
    expect(r.recebidos).toMatchObject([{ clienteId: 'c2', data: '2026-06-12', valor: 500 }])
    expect(r.ignorados).toHaveLength(1)
  })

  it('NFS-e: tomador pelo CNPJ, canceladas e repetidas ficam de fora', () => {
    const nf = (n: string, doc: string, o: Partial<Extract<ItemXml, { k: 'nfse' }>> = {}): ItemXml => ({
      k: 'nfse',
      arquivo: `${n}.xml`,
      chave: `K${n}`,
      n,
      d: '2026-07-05',
      emit: { cnpj: '1', nome: 'ASAP' },
      tomador: 'NOME QUALQUER',
      tomadorDoc: doc,
      v: 500,
      cancelada: false,
      ...o,
    })
    const r = lerNfseHonorarios([nf('1', '65013172000145'), nf('1', '65013172000145'), nf('2', '99999999000199'), nf('3', '11222333000181', { cancelada: true })], refs, {
      mesDaNota: 'anterior',
      recebidaNaEmissao: true,
    })
    expect(r.faturados).toMatchObject([{ clienteId: 'c1', mes: '2026-06', valor: 500 }])
    expect(r.recebidos).toMatchObject([{ clienteId: 'c1', mes: '2026-06', data: '2026-07-05' }])
    expect(r.ignorados.map((i) => i.motivo)).toEqual(['Tomador não é cliente ativo da Base', 'Nota cancelada'])
  })

  it('novo início quando há mês anterior ao controle', () => {
    expect(novoInicio(['2026-08', '2026-06'], '2026-10-01', '2026-11-01')).toEqual({ inicio: '2026-06-01', inadimplencia_desde: '2026-06-01' })
    expect(novoInicio(['2026-10'], '2026-10-01', '2026-11-01')).toEqual({ inadimplencia_desde: '2026-10-01' })
    expect(novoInicio(['2026-11'], '2026-10-01', '2026-11-01')).toBeNull()
  })
})

describe('relatório do sistema de cobrança', () => {
  const refs = [
    ...clientes.map((c) => ({ ...c, status: c.status as string })),
    { id: 'd1', codigo: 99, razao_social: 'DELTA IMPORTS LTDA', nome_fantasia: null, cnpj: null, responsavel: null, status: 'assinado' },
    { id: 'd2', codigo: 300, razao_social: 'DELTA IMPORTS LTDA', nome_fantasia: null, cnpj: null, responsavel: null, status: 'assinado' },
  ]
  const celulas = [
    [null, 'Relação Analítica Total Geral'],
    [null, null, 'Razão Social', 'Telefone', 'Email', null, 'Histórico', 'Vencimento', 'Data Pagto', 'Rendimento', null, 'Desconto'],
    [null, null, 'MARIA STORE COMERCIO LTDA', '', '', null, 'Honorários ref: 11/2026', 46336, 46330, 500, null, 0],
    [null, null, 'JOAO PADARIA LTDA', '', '', null, 'Honorários ref: 11/2026', 46336, null, 500, null, 0],
    [null, null, '11.222.333 BETA SERVICOS', '', '', null, 'Honorários ', 46336, '05/11/2026', 450, null, 0],
    [null, null, 'DELTA IMPORTS LTDA', '', '', null, 'Honorários ref: 11/2026', 46336, 46330, 360, null, 0],
    [null, null, 'FULANO SEM CADASTRO LTDA', '', '', null, 'Honorários ref: 10 e 11/2026', 46336, 46330, 360, null, 0],
    [null, null, '', null, null, null, null, null, 'Totais:', 2170],
    [null, null, '5 registro(s)', null, null, null, null, null, null, 2170],
  ]

  it('lê nome, histórico, datas e valor e pula os totais', () => {
    const ls = lerLinhasRelatorio(celulas)
    expect(ls).toHaveLength(5)
    expect(ls[0]).toEqual({ nome: 'MARIA STORE COMERCIO LTDA', hist: 'Honorários ref: 11/2026', venc: '2026-11-10', pago: '2026-11-04', valor: 500 })
    expect(ls[2].pago).toBe('2026-11-05')
  })

  it('mês da referência e nome comparável', () => {
    expect(mesesDoHistorico('Honorários ref: 08/2026')).toEqual(['2026-08'])
    expect(mesesDoHistorico('Honorários ref: 07 e 08/2026')).toEqual(['2026-07', '2026-08'])
    expect(mesesDoHistorico('Honorários ')).toEqual([])
    expect(nomeComparavel('23.998.007 DEBORA PAZIN LEAO')).toBe('DEBORA PAZIN LEAO')
    expect(nomeComparavel('BESTCHOICE VENDAS ONLINE LTYDA')).toBe('BESTCHOICE VENDAS ONLINE')
  })

  it('só recebimentos (padrão): paga o mês da referência na data do pagamento', () => {
    const l = lerRelatorioSistema(lerLinhasRelatorio(celulas), refs)
    expect(l.faturados).toEqual([])
    expect(l.recebidos.map((r) => [r.clienteId, r.mes, r.data, r.valor])).toEqual([
      ['c1', '2026-11', '2026-11-04', 500],
      // Sem referência: mês mais comum do relatório
      ['c3', '2026-11', '2026-11-05', 450],
    ])
    // Matriz e filial com o mesmo nome e cliente sem cadastro ficam para vincular
    expect(l.semVinculo.map((s) => [s.nome, s.opcoes.length, s.vinculado])).toEqual([
      ['DELTA IMPORTS LTDA', 2, false],
      ['FULANO SEM CADASTRO LTDA', 0, false],
    ])
  })

  it('vínculo manual e valor do relatório como honorário', () => {
    const l = lerRelatorioSistema(lerLinhasRelatorio(celulas), refs, { usarValor: true, vinculos: { 'DELTA IMPORTS': 'd2' } })
    expect(l.faturados.map((f) => [f.clienteId, f.valor])).toEqual([
      ['c1', 500],
      ['c2', 500],
      ['c3', 450],
      ['d2', 360],
    ])
    expect(l.recebidos.find((r) => r.clienteId === 'd2')?.data).toBe('2026-11-04')
    expect(l.semVinculo.find((s) => s.nome === 'DELTA IMPORTS LTDA')).toMatchObject({ vinculado: true })
    const p = planejar({ faturados: l.faturados, recebidos: l.recebidos, estado: estado(), deMes: '2026-11', ateMes: '2026-12', nomeCliente: nome })
    const maria = p.itens.find((i) => i.clienteId === 'c1')!
    expect([maria.valorRecebido, maria.recebidoEm]).toEqual([500, '2026-11-04'])
    // Way Group paga só até ago: em nov a BETA paga 450 com base 500 → valor ajustado
    expect(p.itens.find((i) => i.clienteId === 'c3')?.valorAjustado).toBe(450)
  })
})
