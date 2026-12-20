import { describe, expect, it } from 'vitest'
import { fornecedorDoHistorico, lerRazao, nfDoHistorico, numeroDe } from './razao'
import {
  chavePeriodo,
  composicao,
  dadosVazios,
  importar,
  lerChavePeriodo,
  periodo,
  periodoDaData,
  ratear,
  planoGrupo,
  conciliarEmGrupo,
  livre,
  restante,
  adicionarPagamentoManual,
  definirParte,
  editarPagamentoManual,
  removerLancamentos,
  removerArquivo,
  resumir,
  resumoConciliacao,
  tirarDoRateio,
  situacoes,
  sugerirVinculos,
  vincular,
  type Dados,
  type Lanc,
} from './conciliacao'

const razaoSimples = [
  ['ESCRITÓRIO X - RAZÃO'],
  ['Conta: 2.1.1.01.0001 - FORNECEDORES A PAGAR'],
  ['Data', 'Lote', 'Histórico', 'Débito', 'Crédito', 'Saldo'],
  [null, null, 'SALDO ANTERIOR', null, null, '1.000,00C'],
  ['05/01/2026', '10', 'VLR REF NF 1234 ALFA DISTRIBUIDORA LTDA', null, '500,00', '1.500,00C'],
  ['06/01/2026', '11', 'VLR REF NF 777 BETA COMERCIO DE PECAS ME', null, 900, '2.400,00C'],
  ['10/01/2026', '12', 'PAGTO NF 1234 ALFA DISTRIBUIDORA', '500,00', null, '1.900,00C'],
  ['15/01/2026', '13', 'PAGTO DUPL 777/1 BETA COMERCIO', 300, null, '1.600,00C'],
  ['20/01/2026', '14', 'PAGAMENTO FORNECEDOR', 200, null, '1.400,00C'],
  ['', '', 'complemento do histórico', '', '', ''],
  ['15/02/2026', '15', 'PAGTO DUPL 777/2 BETA COMERCIO', 300, null, '1.100,00C'],
  [null, null, 'SALDO ATUAL', null, null, '1.100,00C'],
]

describe('leitura do razão', () => {
  it('números em pt-BR, com D/C e negativos', () => {
    expect(numeroDe('1.234,56')).toBe(1234.56)
    expect(numeroDe('1234.56')).toBe(1234.56)
    expect(numeroDe('1.234')).toBe(1234)
    expect(numeroDe('1.234,56 D')).toBe(1234.56)
    expect(numeroDe('(10,00)')).toBe(-10)
    expect(numeroDe('abc')).toBeNull()
  })

  it('NF, parcela e fornecedor do histórico', () => {
    expect(nfDoHistorico('VLR REF NF 001234 ALFA LTDA')).toEqual({ nf: '1234', parc: '' })
    expect(nfDoHistorico('PAGTO DUPL 777/2 BETA')).toEqual({ nf: '777', parc: '2' })
    expect(nfDoHistorico('PAGTO NF-E Nº 4.321 PARC 2/3')).toEqual({ nf: '4321', parc: '2/3' })
    expect(fornecedorDoHistorico('VLR REF NF 1234 ALFA DISTRIBUIDORA LTDA')).toBe('ALFA DISTRIBUIDORA LTDA')
    expect(fornecedorDoHistorico('PAGTO NF 1234 - GAMA SERVICOS')).toBe('GAMA SERVICOS')
    expect(fornecedorDoHistorico('PAGAMENTO A DELTA LTDA REF NF 99')).toBe('DELTA LTDA')
  })

  it('razão com colunas de débito e crédito, saldo anterior, continuação e saldo final', () => {
    const r = lerRazao(razaoSimples)
    expect(r.saldoAnterior).toBe(1000)
    expect(r.saldoFinal).toBe(1100)
    expect(r.avisos).toEqual([])
    expect(r.lancs).toHaveLength(6)
    expect(r.lancs[0]).toMatchObject({ data: '2026-01-05', c: 500, d: 0, nf: '1234', forn: 'ALFA DISTRIBUIDORA LTDA' })
    expect(r.lancs[3]).toMatchObject({ d: 300, nf: '777', parc: '1' })
    expect(r.lancs[4].hist).toBe('PAGAMENTO FORNECEDOR complemento do histórico')
  })

  it('razão analítico: uma subconta por fornecedor', () => {
    const r = lerRazao([
      ['Data', 'Histórico', 'Débito', 'Crédito', 'Saldo'],
      ['Conta: 2110005 - ALFA LTDA'],
      [null, 'Saldo anterior', null, null, '100,00 C'],
      ['02/03/2026', 'NF 10', null, 50, '150,00 C'],
      ['Conta: 2110006 - BETA SA'],
      [null, 'Saldo anterior', null, null, '0,00'],
      ['03/03/2026', 'PAGAMENTO', 20, null, '20,00 D'],
    ])
    expect(r.contas).toEqual(['ALFA LTDA', 'BETA SA'])
    expect(r.saldoAnterior).toBe(100)
    expect(r.lancs.map((l) => l.forn)).toEqual(['ALFA LTDA', 'BETA SA'])
  })

  it('coluna única de valor com D/C', () => {
    const r = lerRazao([
      ['Data', 'Histórico', 'Valor', 'D/C', 'Saldo'],
      ['01/04/2026', 'NF 5 XPTO', '80,00', 'C', '80,00'],
      ['02/04/2026', 'PAGTO NF 5 XPTO', '80,00', 'D', '0,00'],
    ])
    expect(r.lancs.map((l) => [l.d, l.c])).toEqual([
      [0, 80],
      [80, 0],
    ])
  })

  it('valor sem lado: deduz pela variação do saldo', () => {
    const r = lerRazao([
      ['Data', 'Histórico', 'Valor', 'Saldo'],
      [null, 'Saldo anterior', null, '100,00'],
      ['01/04/2026', 'NF 5 XPTO', '80,00', '180,00'],
      ['02/04/2026', 'PAGTO', '30,00', '150,00'],
    ])
    expect(r.lancs.map((l) => [l.d, l.c])).toEqual([
      [0, 80],
      [30, 0],
    ])
  })
})

function carregar(): Dados {
  const r = lerRazao(razaoSimples)
  return importar(dadosVazios(), r.lancs, { nome: 'razao.xlsx', saldoAnterior: r.saldoAnterior }).dados
}

describe('períodos', () => {
  it('limites e chave no endereço', () => {
    expect(periodo('bimestre', 2026, 2)).toMatchObject({ ini: '2026-03-01', fim: '2026-04-30' })
    expect(periodo('trimestre', 2026, 1)).toMatchObject({ ini: '2026-01-01', fim: '2026-03-31' })
    expect(periodo('semestre', 2026, 2)).toMatchObject({ ini: '2026-07-01', fim: '2026-12-31' })
    expect(periodo('mes', 2028, 2).fim).toBe('2028-02-29')
    expect(periodoDaData('trimestre', '2026-08-15').n).toBe(3)
    const p = periodo('mes', 2026, 3)
    expect(chavePeriodo(p)).toBe('2026-M03')
    expect(lerChavePeriodo('2026-M03')).toMatchObject({ tipo: 'mes', n: 3 })
    expect(lerChavePeriodo('2026-A')).toMatchObject({ tipo: 'ano', n: 1 })
    expect(lerChavePeriodo('2026-T5')).toBeNull()
  })
})

describe('conciliação', () => {
  it('importa sem duplicar e cria um título por NF', () => {
    const d = carregar()
    expect(d.lancs).toHaveLength(6)
    expect(d.titulos).toHaveLength(2)
    expect(d.saldoInicial).toEqual({ data: '2025-12-31', valor: 1000 })
    const r = lerRazao(razaoSimples)
    const de_novo = importar(d, r.lancs, { nome: 'razao.xlsx', saldoAnterior: r.saldoAnterior })
    expect(de_novo.novos).toBe(0)
    expect(de_novo.repetidos).toBe(6)
    expect(removerArquivo(d, d.arquivos[0].id).lancs).toHaveLength(0)
  })

  it('sugere à vista e parcelas pela NF + valor; não sugere o pagamento genérico', () => {
    let d = carregar()
    const sug = sugerirVinculos(d)
    expect(sug).toHaveLength(3)
    expect(sug.every((s) => s.forte)).toBe(true)
    for (const s of sug) d = vincular(d, s.lanc, s.tit)
    const beta = situacoes(d).find((s) => s.t.nf === '777')!
    expect(beta.t.forma).toBe('parcelado')
    expect(beta.pagamentos).toHaveLength(2)
    expect(beta.aberto).toBe(300)
    const alfa = situacoes(d).find((s) => s.t.nf === '1234')!
    expect(alfa.status).toBe('quitado')
  })

  it('ponte: saldo contábil + ajustes = deve ficar − pagamentos não identificados', () => {
    let d = carregar()
    for (const s of sugerirVinculos(d)) d = vincular(d, s.lanc, s.tit)
    // pagamento genérico de 200 vai para o saldo anterior
    const generico = d.lancs.find((l) => l.hist.startsWith('PAGAMENTO FORNECEDOR'))!
    let r = resumir(d, '2026-01-01', '2026-01-31')
    expect(r.saldoContabil).toBe(1400)
    expect(r.pendenteValor).toBe(200)
    expect(r.deveFicar).toBe(1600)
    expect(r.diferenca).toBe(-200)
    d = vincular(d, generico.id, 'saldo-anterior')
    // a NF da Beta (restam 300 em fevereiro... já pagos) e uma baixa por pagamento no cartão do sócio na Alfa
    const beta = d.titulos.find((t) => t.nf === '777')!
    d = { ...d, titulos: d.titulos.map((t) => (t.id === beta.id ? { ...t, ajustes: [] } : t)) }
    const saAjuste = { id: 'a1', tipo: 'socio_pf' as const, valor: 800, data: '2026-02-20', contra: '', obs: 'Despesa paga no cartão PF do sócio' }
    d = { ...d, titulos: [...d.titulos, { id: 'saldo-anterior', forn: '', nf: '', data: '2025-12-31', forma: 'parcelado', ajustes: [saAjuste], obs: '' }] }
    r = resumir(d, '2026-02-01', '2026-02-28')
    expect(r.saldoContabil).toBe(1100)
    expect(r.ajustesAcum).toBe(-800)
    expect(r.saldoAjustado).toBe(300)
    expect(r.deveFicar).toBe(300)
    expect(r.diferenca).toBe(0)
    expect(r.ajustesPeriodo[0]).toMatchObject({ debito: 'Fornecedores a pagar', credito: 'Conta corrente de sócios (passivo)', valor: 800 })
    const comp = composicao(d, '2026-02-28')
    expect(comp).toHaveLength(1)
    expect(comp[0].aberto).toBe(300)
  })

  it('débito sem nota classificado como adiantamento entra nos ajustes', () => {
    let d = carregar()
    const generico = d.lancs.find((l) => l.hist.startsWith('PAGAMENTO FORNECEDOR'))!
    d = {
      ...d,
      lancs: d.lancs.map((l): Lanc => (l.id === generico.id ? { ...l, ajuste: { id: 'x', tipo: 'adiantamento', valor: 200, data: l.data, contra: '', obs: '' } } : l)),
    }
    const r = resumir(d, '2026-01-01', '2026-01-31')
    expect(r.pendentes).toHaveLength(2) // os dois pagamentos da Beta e Alfa ainda não vinculados
    expect(r.ajustesAcum).toBe(200)
    expect(r.ajustesPeriodo[0]).toMatchObject({ debito: 'Adiantamento a fornecedores (ativo)', credito: 'Fornecedores a pagar' })
  })
})

describe('um pagamento para várias notas (rateio) e resumo do período', () => {
  it('rateia um pagamento entre duas notas e desfaz uma delas', () => {
    let d = carregar()
    const [alfa, beta] = situacoes(d).filter((s) => s.t.nf).map((s) => s.t.id)
    const generico = d.lancs.find((l) => l.hist.startsWith('PAGAMENTO FORNECEDOR'))! // 200
    d = ratear(d, generico.id, [
      { tit: alfa, valor: 150 },
      { tit: beta, valor: 50 },
    ])
    const sA = situacoes(d).find((s) => s.t.id === alfa)!
    expect(sA.pago).toBe(150)
    expect(sA.pagamentos[0].parteDe).toBe(200)
    expect(situacoes(d).find((s) => s.t.id === beta)!.pago).toBe(50)
    expect(resumir(d, '2026-01-01', '2026-01-31').pendentes.map((l) => l.id)).not.toContain(generico.id)
    d = tirarDoRateio(d, generico.id, beta)
    const l = d.lancs.find((x) => x.id === generico.id)!
    expect(l.rateio).toEqual([{ tit: alfa, valor: 150 }])
    // os 50 que eram da Beta voltam a ficar sem nota
    expect(restante(l)).toBe(50)
  })

  it('separa conciliadas e não conciliadas no período', () => {
    let d = carregar()
    for (const s of sugerirVinculos(d)) d = vincular(d, s.lanc, s.tit)
    const r = resumoConciliacao(d, '2026-01-01', '2026-01-31')
    expect(r.conciliadas.map((s) => s.t.nf)).toEqual(['1234'])
    expect(r.naoConciliadas.map((s) => s.t.nf)).toEqual(['', '777']) // saldo anterior e Beta parcial
    expect(r.notasPeriodo).toMatchObject({ total: 2, conciliadas: 1 })
    expect(r.pagamentosPeriodo).toMatchObject({ total: 3, vinculados: 2, valorSemNota: 200 })
  })
})

describe('pagamento manual, valor da parte e reimportação', () => {
  it('pagamento manual baixa a parcela e vira ajuste a lançar, sem mexer no saldo do razão', () => {
    let d = carregar()
    const beta = d.titulos.find((t) => t.nf === '777')!
    d = adicionarPagamentoManual(d, { data: '2026-01-31', valor: 900, hist: 'Parcela paga no cartão', contra: 'Cartão empresa', obs: '', tit: beta.id })
    const r = resumir(d, '2026-01-01', '2026-01-31')
    expect(r.saldoContabil).toBe(1400) // o manual não está no razão
    expect(situacoes(d, '2026-01-31').find((s) => s.t.id === beta.id)!.aberto).toBe(0)
    expect(r.ajustesPeriodo.find((a) => a.tipo === 'pagamento_manual')).toMatchObject({ debito: 'Fornecedores a pagar', credito: 'Cartão empresa', valor: 900 })
    // a ponte continua fechando: diferença = só os pagamentos do razão sem nota
    expect(r.diferenca).toBe(-r.pendenteValor)
    const man = d.lancs.find((l) => l.manual)!
    d = editarPagamentoManual(d, man.id, { data: '2026-01-31', valor: 600, hist: 'Parcela 1', contra: 'Cartão empresa', obs: '' })
    expect(situacoes(d, '2026-01-31').find((s) => s.t.id === beta.id)!.aberto).toBe(300)
  })

  it('informa só uma parte do pagamento para a nota e edita depois', () => {
    let d = carregar()
    const alfa = d.titulos.find((t) => t.nf === '1234')!
    const pag = d.lancs.find((l) => l.hist.startsWith('PAGTO NF 1234'))! // 500
    d = vincular(d, pag.id, alfa.id, 200)
    expect(restante(d.lancs.find((l) => l.id === pag.id)!)).toBe(300)
    d = definirParte(d, pag.id, alfa.id, 500)
    const l = d.lancs.find((x) => x.id === pag.id)!
    expect(l.tit).toBe(alfa.id)
    expect(restante(l)).toBe(0)
  })

  it('reimportar o mesmo período só acrescenta o novo e aponta o que saiu do razão', () => {
    const d = carregar()
    const r = lerRazao(razaoSimples)
    const semUm = r.lancs.filter((l) => !l.hist.startsWith('PAGAMENTO FORNECEDOR'))
    const novo = { ...r.lancs[0], hist: 'VLR REF NF 999 OMEGA LTDA', c: 70, nf: '999', forn: 'OMEGA LTDA' }
    const res = importar(d, [...semUm, novo], { nome: 'razao2.xlsx', saldoAnterior: r.saldoAnterior })
    expect(res.novos).toBe(1)
    expect(res.repetidos).toBe(5)
    expect(res.ausentes).toHaveLength(1)
    const ausente = d.lancs.find((l) => l.id === res.ausentes[0])!
    expect(ausente.hist).toContain('PAGAMENTO FORNECEDOR')
    expect(removerLancamentos(res.dados, res.ausentes).lancs).toHaveLength(6)
  })
})

describe('vários pagamentos para várias notas (conciliação em grupo)', () => {
  it('distribui dois pagamentos entre duas notas, notas mais antigas primeiro', () => {
    let d = carregar()
    // pagamentos de 500 (Alfa) e 300 (Beta 1ª) juntos para as notas Alfa (500) e Beta (900)
    const p1 = d.lancs.find((l) => l.hist.startsWith('PAGTO NF 1234'))!
    const p2 = d.lancs.find((l) => l.hist.startsWith('PAGTO DUPL 777/1'))!
    const alfa = d.titulos.find((t) => t.nf === '1234')!
    const beta = d.titulos.find((t) => t.nf === '777')!
    const g = planoGrupo(d, [p2.id, p1.id], [beta.id, alfa.id])
    expect(g).toMatchObject({ totalPagamentos: 800, totalNotas: 1400, usado: 800, sobraPagamentos: 0, faltaNotas: 600 })
    expect(g.partes).toEqual([
      { lanc: p1.id, tit: alfa.id, valor: 500 },
      { lanc: p2.id, tit: beta.id, valor: 300 },
    ])
    d = conciliarEmGrupo(d, g.partes)
    expect(situacoes(d).find((s) => s.t.id === alfa.id)!.status).toBe('quitado')
    expect(situacoes(d).find((s) => s.t.id === beta.id)!.aberto).toBe(600)
  })

  it('usa primeiro o pagamento mais antigo; o que sobra continua sem nota', () => {
    let d = carregar()
    const generico = d.lancs.find((l) => l.hist.startsWith('PAGAMENTO FORNECEDOR'))! // 200
    const p1 = d.lancs.find((l) => l.hist.startsWith('PAGTO NF 1234'))! // 500
    const alfa = d.titulos.find((t) => t.nf === '1234')!
    const g = planoGrupo(d, [generico.id, p1.id], [alfa.id])
    expect(g).toMatchObject({ totalPagamentos: 700, totalNotas: 500, sobraPagamentos: 200, faltaNotas: 0 })
    d = conciliarEmGrupo(d, g.partes)
    expect(situacoes(d).find((s) => s.t.id === alfa.id)!.status).toBe('quitado')
    expect(d.lancs.filter((l) => livre(l)).map((l) => l.id)).toContain(generico.id)
    expect(livre(d.lancs.find((l) => l.id === p1.id)!)).toBe(false)
  })
})

describe('conciliação em grupo com valor a abater por nota (parcela)', () => {
  it('abate só a parcela informada e deixa o resto do pagamento para a próxima nota', () => {
    const d = carregar()
    const p1 = d.lancs.find((l) => l.hist.startsWith('PAGTO NF 1234'))! // 500
    const p2 = d.lancs.find((l) => l.hist.startsWith('PAGTO DUPL 777/1'))! // 300
    const alfa = d.titulos.find((t) => t.nf === '1234')! // 500 em aberto
    const beta = d.titulos.find((t) => t.nf === '777')! // 900 em aberto
    const g = planoGrupo(d, [p1.id, p2.id], [alfa.id, beta.id], { [alfa.id]: 200, [beta.id]: 5000 })
    expect(g).toMatchObject({ totalNotas: 1100, usado: 800, sobraPagamentos: 0, faltaNotas: 300 })
    expect(g.partes).toEqual([
      { lanc: p1.id, tit: alfa.id, valor: 200 },
      { lanc: p1.id, tit: beta.id, valor: 300 },
      { lanc: p2.id, tit: beta.id, valor: 300 },
    ])
  })
})

describe('reimportação: lançamento que mudou de data fora do intervalo dos lançamentos', () => {
  // já salvo: pagamento de 01/07 (vindo de um razão anterior); o razão novo de julho traz a mesma baixa em 16/07
  const antigo = [
    ['Período: 01/04/2026 a 31/08/2026'],
    ['Data', 'Histórico', 'Débito', 'Crédito', 'Saldo'],
    ['01/07/2026', 'Pagamento de boleto FORNECEDOR X - NF 290', '3.753,36', '', ''],
  ]
  const julho = (comCabecalho: boolean) => [
    comCabecalho ? ['Período: 01/07/2026 a 31/07/2026'] : ['RAZÃO'],
    ['Data', 'Histórico', 'Débito', 'Crédito', 'Saldo'],
    ['03/07/2026', 'Pix FORNECEDOR X - NF 290', '3.753,37', '', ''],
    ['16/07/2026', 'Pagamento de boleto FORNECEDOR X - NF 290', '3.753,36', '', ''],
  ]

  it('usa o período do cabeçalho para apontar o que saiu do razão', () => {
    const a = lerRazao(antigo)
    expect(a.periodo).toEqual({ ini: '2026-04-01', fim: '2026-08-31' })
    const d = importar(dadosVazios(), a.lancs, { nome: 'abril.xlsx', saldoAnterior: null, periodo: a.periodo }).dados
    const j = lerRazao(julho(true))
    const res = importar(d, j.lancs, { nome: 'julho.xlsx', saldoAnterior: null, periodo: j.periodo })
    expect(res.faixa).toEqual({ ini: '2026-07-01', fim: '2026-07-31' })
    expect(res.ausentes).toHaveLength(1)
    expect(d.lancs.find((l) => l.id === res.ausentes[0])!.data).toBe('2026-07-01')
  })

  it('sem período no cabeçalho, considera os meses inteiros dos lançamentos', () => {
    const a = lerRazao(antigo)
    const d = importar(dadosVazios(), a.lancs, { nome: 'abril.xlsx', saldoAnterior: null, periodo: a.periodo }).dados
    const j = lerRazao(julho(false))
    expect(j.periodo).toBeNull()
    const res = importar(d, j.lancs, { nome: 'julho.xlsx', saldoAnterior: null, periodo: j.periodo })
    expect(res.faixa).toEqual({ ini: '2026-07-01', fim: '2026-07-31' })
    expect(res.ausentes).toHaveLength(1)
  })
})
