import { describe, expect, it } from 'vitest'
import {
  fimPeriodo,
  parceiroDoMes,
  honorarioDoMes,
  inadimplentes,
  linhaDoMes,
  resumoDoMes,
  vencimentoDe,
  montarCondicoes,
  primeiroMesDevido,
  resolverCondicao,
  type PlanoParceiro,
  type ClienteHon,
  type ConfigHon,
  type HonorarioBase,
  type Mensal,
  suspensoNoMes,
  segundoMesSeguido,
  mesesForaDaCobranca,
  sugestoesSuspensao,
  ultimoDiaDoMes,
} from './calculo'
import { inconsistencias, lerCsv, lerOfx, nomeNaDescricao, sugerir } from './extrato'

const cfg: ConfigHon = { inicio: '2026-10-01', dia_vencimento: 10, vence_mes_seguinte: false, tarifa_boleto: 0, inadimplencia_desde: '2026-10-01' }
const cli = (o: Partial<ClienteHon> = {}): ClienteHon => ({
  id: 'c1',
  codigo: 10,
  razao_social: 'MARIA STORE COMERCIO LTDA',
  nome_fantasia: 'MARIA STORE',
  cnpj: '65013172000145',
  responsavel: 'MARIA DAS GRACAS SILVA',
  status: 'assinado',
  data_inicio_servicos: null,
  carencia_meses: null,
  sem_honorario: false,
  sem_honorario_motivo: null,
  ...o,
})
const hon = (o: Partial<HonorarioBase> = {}): HonorarioBase => ({
  cliente_id: 'c1',
  valor: 500,
  vigencia_inicio: '2025-01-01',
  vigencia_fim: null,
  dia_vencimento: null,
  ...o,
})

describe('honorário do mês', () => {
  it('pega o vigente mais recente', () => {
    const hs = [hon({ valor: 400, vigencia_fim: '2026-09-30' }), hon({ valor: 500, vigencia_inicio: '2026-10-01' })]
    expect(honorarioDoMes(hs, '2026-09')?.valor).toBe(400)
    expect(honorarioDoMes(hs, '2026-10')?.valor).toBe(500)
    expect(honorarioDoMes(hs, '2024-12')).toBeNull()
  })
  it('parcela do período pago pelo parceiro', () => {
    const p = { id: 'p1', cliente_id: 'c1', parceiro_id: 'w', inicio: '2026-10-01', meses: 6, observacao: null }
    const nomes = new Map([['w', 'Way Group']])
    expect(parceiroDoMes([p], '2026-09', nomes)).toBeNull()
    expect(parceiroDoMes([p], '2026-10', nomes)).toMatchObject({ nome: 'Way Group', parcela: 1, total: 6 })
    expect(parceiroDoMes([p], '2027-01', nomes)?.parcela).toBe(4)
    expect(parceiroDoMes([p], '2027-03', nomes)?.parcela).toBe(6)
    expect(parceiroDoMes([p], '2027-04', nomes)).toBeNull()
    expect(fimPeriodo(p)).toBe('2027-03')
  })
  it('vencimento no próprio mês, limitado ao último dia', () => {
    expect(vencimentoDe('2026-10', 10, false)).toBe('2026-10-10')
    expect(vencimentoDe('2026-02', 31, false)).toBe('2026-02-28')
    expect(vencimentoDe('2026-12', 5, true)).toBe('2027-01-05')
  })
})

describe('linha do mês', () => {
  const hoje = '2026-11-12'
  it('inativo não entra', () => {
    expect(linhaDoMes(cli({ status: 'encerrado' }), [hon()], null, '2026-10', cfg, hoje)).toBeNull()
  })
  it('sem honorário não entra', () => {
    expect(linhaDoMes(cli(), [], null, '2026-10', cfg, hoje)).toBeNull()
  })
  it('vencido, a vencer e recebido', () => {
    expect(linhaDoMes(cli(), [hon()], null, '2026-10', cfg, hoje)?.situacao).toBe('vencido')
    expect(linhaDoMes(cli(), [hon()], null, '2026-12', cfg, hoje)?.situacao).toBe('a_vencer')
    const m = {
      cliente_id: 'c1',
      competencia: '2026-10-01',
      valor_ajustado: null,
      motivo_ajuste: null,
      recebido_em: '2026-10-09',
      valor_recebido: 500,
      origem: 'manual' as const,
      extrato_id: null,
      extrato_descricao: null,
      observacao: null,
    }
    const l = linhaDoMes(cli(), [hon()], m, '2026-10', cfg, hoje)!
    expect(l.situacao).toBe('recebido')
    expect(l.aberto).toBe(0)
  })
  it('valor ajustado e recebimento parcial', () => {
    const m = {
      cliente_id: 'c1',
      competencia: '2026-10-01',
      valor_ajustado: 750,
      motivo_ajuste: 'Serviço extra',
      recebido_em: '2026-10-09',
      valor_recebido: 500,
      origem: 'manual' as const,
      extrato_id: null,
      extrato_descricao: null,
      observacao: null,
    }
    const l = linhaDoMes(cli(), [hon()], m, '2026-10', cfg, hoje)!
    expect(l.valor).toBe(750)
    expect(l.ajustado).toBe(true)
    expect(l.situacao).toBe('parcial')
    expect(l.aberto).toBe(250)
  })
  it('mês pago pelo parceiro não entra nos inadimplentes do cliente', () => {
    const par = { periodoId: 'p1', parceiroId: 'w', nome: 'Way Group', parcela: 1, total: 6 }
    const l = linhaDoMes(cli(), [hon()], null, '2026-10', cfg, hoje, par)!
    expect(l.valor).toBe(500)
    expect(l.situacao).toBe('vencido')
    expect(inadimplentes([l], hoje)).toHaveLength(0)
  })
  it('inadimplentes e resumo', () => {
    const ls = ['2026-10', '2026-11'].map((m) => linhaDoMes(cli(), [hon()], null, m, cfg, hoje)!)
    const ina = inadimplentes(ls, hoje)
    expect(ina).toHaveLength(1)
    expect(ina[0].total).toBe(1000)
    expect(resumoDoMes(ls, '2026-11', hoje)).toMatchObject({ previsto: 500, recebido: 0, atrasado: 500 })
  })
})

describe('extrato', () => {
  it('lê OFX', () => {
    const ofx = `OFXHEADER:100\n<OFX><BANKACCTFROM><ACCTID>1234</ACCTID></BANKACCTFROM><STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261009120000[-3:BRT]<TRNAMT>500.00<FITID>abc1<MEMO>PIX RECEBIDO MARIA STORE COMERCIO</STMTTRN><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261010<TRNAMT>-80,50<FITID>abc2<NAME>TARIFA</STMTTRN></OFX>`
    const l = lerOfx(ofx)
    expect(l).toHaveLength(2)
    expect(l[0]).toMatchObject({ id: 'ofx:1234:abc1', data: '2026-10-09', valor: 500 })
    expect(l[1].valor).toBe(-80.5)
  })
  it('lê CSV com crédito/débito', () => {
    const csv =
      'Extrato conta\nData;Histórico;Documento;Crédito (R$);Débito (R$)\n09/10/2026;PIX RECEBIDO - MARIA STORE;123;1.500,00;\n10/10/2026;TARIFA;;;-12,00'
    const l = lerCsv(csv)
    expect(l[0]).toMatchObject({ data: '2026-10-09', valor: 1500 })
  })
  it('nome na descrição', () => {
    expect(nomeNaDescricao('MARIA STORE COMERCIO LTDA', 'PIX RECEBIDO MARIA STORE')).toBe(true)
    expect(nomeNaDescricao('MARIA STORE COMERCIO LTDA', 'PIX RECEBIDO JOAO STORE')).toBe(false)
    expect(nomeNaDescricao('MARIA DAS GRACAS SILVA', 'PIX MARIA G SILVA', true)).toBe(true)
  })
  it('sugere honorário pelo nome e valor', () => {
    const hoje = '2026-11-12'
    const ls = ['2026-10', '2026-11'].map((m) => linhaDoMes(cli(), [hon()], null, m, cfg, hoje)!)
    const outro = linhaDoMes(
      cli({ id: 'c2', razao_social: 'LT GROUP LTDA', nome_fantasia: null, cnpj: null, responsavel: null }),
      [hon({ cliente_id: 'c2', valor: 320 })],
      null,
      '2026-10',
      cfg,
      hoje,
    )!
    const s = sugerir(
      [
        { id: 'a', data: '2026-10-09', valor: 500, descricao: 'PIX MARIA STORE' },
        { id: 'b', data: '2026-11-09', valor: 500, descricao: 'PIX MARIA STORE' },
        { id: 'c', data: '2026-10-09', valor: 320, descricao: 'PIX FULANO' },
        { id: 'd', data: '2026-10-09', valor: -10, descricao: 'TARIFA' },
      ],
      [...ls, outro],
      new Set(),
    )
    expect(s[0]).toMatchObject({ chave: 'c1|2026-10', confianca: 'alta' })
    expect(s[1]).toMatchObject({ chave: 'c1|2026-11', confianca: 'alta' })
    expect(s[2]).toMatchObject({ chave: 'c2|2026-10', confianca: 'baixa' })
    expect(s[3].chave).toBeNull()
  })
})

describe('cliente inativo', () => {
  it('entra no controle até o mês da baixa, inclusive', () => {
    const c = cli({ status: 'encerrado', data_encerramento: '2026-11-15' })
    const hs = [hon({ vigencia_fim: '2026-11-15' })]
    expect(linhaDoMes(c, hs, null, '2026-10', cfg, '2026-12-23')?.valor).toBe(500)
    expect(linhaDoMes(c, hs, null, '2026-11', cfg, '2026-12-23')?.valor).toBe(500)
    expect(linhaDoMes(c, hs, null, '2026-12', cfg, '2026-12-23')).toBeNull()
    expect(linhaDoMes(cli({ status: 'encerrado', data_encerramento: null }), hs, null, '2026-10', cfg, '2026-12-23')).toBeNull()
  })
})

describe('perda', () => {
  const mensal = (x: Partial<Mensal>): Mensal => ({
    cliente_id: 'c1',
    competencia: '2026-09-01',
    valor_ajustado: null,
    motivo_ajuste: null,
    recebido_em: null,
    valor_recebido: null,
    origem: null,
    extrato_id: null,
    extrato_descricao: null,
    observacao: null,
    ...x,
  })
  it('honorário lançado como perda sai do em aberto e da inadimplência', () => {
    const l = linhaDoMes(cli(), [hon()], mensal({ perda_em: '2026-12-20', perda_motivo: 'encerrou' }), '2026-09', cfg, '2026-12-23')!
    expect(l).toMatchObject({ situacao: 'perda', aberto: 0, perda: 500, recebido: 0 })
    expect(inadimplentes([l], '2026-12-23')).toHaveLength(0)
    const comPerdas = inadimplentes([l], '2026-12-23', undefined, true)
    expect(comPerdas).toHaveLength(1)
    expect(comPerdas[0]).toMatchObject({ total: 500, perda: 500 })
    expect(resumoDoMes([l], '2026-09', '2026-12-23')).toMatchObject({ aberto: 0, atrasado: 0, perda: 500 })
  })
  it('recebido em parte: a perda é só o que faltava', () => {
    const l = linhaDoMes(cli(), [hon()], mensal({ recebido_em: '2026-09-10', valor_recebido: 200, perda_em: '2026-12-20' }), '2026-09', cfg, '2026-12-23')!
    expect(l).toMatchObject({ situacao: 'perda', recebido: 200, perda: 300, aberto: 0 })
  })
  it('recebido inteiro: a marca de perda não tem efeito', () => {
    const l = linhaDoMes(cli(), [hon()], mensal({ recebido_em: '2026-09-10', valor_recebido: 500, perda_em: '2026-12-20' }), '2026-09', cfg, '2026-12-23')!
    expect(l).toMatchObject({ situacao: 'recebido', perda: 0 })
  })
})

describe('início dos serviços', () => {
  it('antes do início dos serviços não há mensalidade (salvo valor ajustado ou recebido)', () => {
    const c = cli({ data_inicio_servicos: '2026-07-01', data_abertura: '2022-10-27' })
    const hs = [hon({ valor: 1080, vigencia_inicio: '2022-11-01' })]
    expect(linhaDoMes(c, hs, null, '2026-06', cfg, '2026-12-23')).toBeNull()
    expect(linhaDoMes(c, hs, null, '2026-07', cfg, '2026-12-23')?.valor).toBe(1080)
  })
})

describe('inconsistências do extrato', () => {
  const hoje = '2026-11-12'
  const nov = linhaDoMes(cli(), [hon()], null, '2026-11', cfg, hoje)!
  const out = linhaDoMes(
    cli(),
    [hon()],
    { cliente_id: 'c1', competencia: '2026-10-01', valor_ajustado: null, motivo_ajuste: null, recebido_em: '2026-10-09', valor_recebido: 500, origem: 'extrato', extrato_id: 'x0', extrato_descricao: 'PIX MARIA STORE', observacao: null },
    '2026-10',
    cfg,
    hoje,
  )!
  const porChave = new Map([['c1|2026-11', nov]])
  const lanc = (id: string, data: string, valor = 500) => ({ id, data, valor, descricao: `PIX MARIA STORE ${id}` })
  const c = { ...cli(), status: 'assinado' }
  it('dois créditos marcados para o mesmo honorário, com empresa, data e lançamento', () => {
    const r = inconsistencias(
      [
        { lancamento: lanc('a', '2026-11-05'), cliente: c, chave: 'c1|2026-11', marcado: true, nivel: 'ok', motivo: 'Cliente e valor conferem' },
        { lancamento: lanc('b', '2026-11-09'), cliente: c, chave: 'c1|2026-11', marcado: true, nivel: 'ok', motivo: 'Escolhido à mão' },
      ],
      { porChave, recebidos: [out] },
    )
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ tipo: 'duplicado', competencia: '2026-11', indices: [0, 1] })
    expect(r[0].cliente?.razao_social).toBe('MARIA STORE COMERCIO LTDA')
    expect(r[0].detalhe).toContain('05/11/2026')
    expect(r[0].detalhe).toContain('09/11/2026')
  })
  it('crédito sem honorário em aberto mostra o outro crédito e o já recebido; já importado mostra onde', () => {
    const r = inconsistencias(
      [
        { lancamento: lanc('a', '2026-11-05'), cliente: c, chave: 'c1|2026-11', marcado: true, nivel: 'ok', motivo: '' },
        { lancamento: lanc('b', '2026-11-09'), cliente: c, chave: '', marcado: false, nivel: 'advertencia', motivo: 'Cliente sem honorário em aberto' },
        { lancamento: lanc('x0', '2026-10-09'), cliente: null, chave: '', marcado: false, nivel: 'info', motivo: 'Já importado antes' },
        { lancamento: lanc('z', '2026-11-09', 77), cliente: null, chave: '', marcado: false, nivel: 'advertencia', motivo: 'Pagador não encontrado na base de clientes' },
      ],
      { porChave, recebidos: [out] },
    )
    expect(r.map((x) => x.tipo)).toEqual(['ja_recebido', 'sem_cliente', 'ja_importado'])
    expect(r[0].detalhe).toMatch(/05\/11\/2026.*honorário de nov\/26/)
    expect(r[0].detalhe).toMatch(/out\/26 em 09\/10\/2026/)
    expect(r[2].detalhe).toMatch(/MARIA STORE COMERCIO LTDA, honorário de out\/26, recebido em 09\/10\/2026/)
  })
})

describe('reajuste', () => {
  it('índice + adicional e arredondamento', async () => {
    const { novoValor, arredondar } = await import('./reajuste')
    const p = { tipo: 'percentual' as const, indice: 4.5, adicional: 2, fixo: null, acrescimo: 0 }
    expect(arredondar(novoValor(360, p), 'centavos')).toBe(383.4)
    expect(arredondar(novoValor(360, p), 'inteiro')).toBe(383)
    expect(arredondar(novoValor(360, p), 'cima')).toBe(384)
    expect(novoValor(360, { ...p, tipo: 'fixo', fixo: 400 })).toBe(400)
    expect(novoValor(360, { ...p, tipo: 'acrescimo', acrescimo: 40 })).toBe(400)
  })
  it('reajuste mantém o valor antigo até a competência anterior', () => {
    const hs = [hon({ valor: 360, vigencia_fim: '2026-12-31' }), hon({ valor: 383.4, vigencia_inicio: '2027-01-01' })]
    expect(honorarioDoMes(hs, '2026-12')?.valor).toBe(360)
    expect(honorarioDoMes(hs, '2027-01')?.valor).toBe(383.4)
  })
})

describe('extrato PDF e conciliação', () => {
  it('lê linhas de extrato em PDF', async () => {
    const { lancamentosDeLinhas } = await import('./extratoPdf')
    const l = lancamentosDeLinhas(
      [
        'EXTRATO DE CONTA CORRENTE - PERÍODO 01/10/2026 A 31/10/2026',
        '09/10 PIX RECEBIDO 500,00 C 1.500,00',
        'MARIA STORE COMERCIO LTDA',
        '10/10 TARIFA BANCARIA 12,90 D 1.487,10',
        '11/10/2026 PIX ENVIADO FULANO 100,00 1.387,10',
        '12/10 TED RECEBIDA LT GROUP 1.990,00',
        'SALDO DO DIA 1.387,10',
      ],
      2025,
    )
    expect(l).toHaveLength(4)
    expect(l[0]).toMatchObject({ data: '2026-10-09', valor: 500 })
    expect(l[0].descricao).toContain('MARIA STORE')
    expect(l[1].valor).toBe(-12.9)
    expect(l[2].valor).toBe(-100)
    expect(l[3]).toMatchObject({ valor: 1990, descricao: 'TED RECEBIDA LT GROUP' })
  })
  it('conciliação aponta cliente inativo e sem honorário', async () => {
    const { sugerir } = await import('./extrato')
    const hoje = '2026-11-12'
    const ls = [linhaDoMes(cli(), [hon()], null, '2026-10', cfg, hoje)!]
    const todos = [
      { id: 'c1', codigo: 10, razao_social: 'MARIA STORE COMERCIO LTDA', nome_fantasia: null, cnpj: null, responsavel: null, status: 'assinado' },
      { id: 'c9', codigo: 99, razao_social: 'VELHA EMPRESA LTDA', nome_fantasia: null, cnpj: null, responsavel: null, status: 'encerrado' },
      { id: 'c8', codigo: 98, razao_social: 'NOVA LOJA BRASIL LTDA', nome_fantasia: null, cnpj: null, responsavel: null, status: 'pendente' },
    ]
    const s = sugerir(
      [
        { id: 'a', data: '2026-10-09', valor: 450, descricao: 'PIX MARIA STORE' },
        { id: 'b', data: '2026-10-09', valor: 300, descricao: 'PIX VELHA EMPRESA' },
        { id: 'c', data: '2026-10-09', valor: 300, descricao: 'PIX NOVA LOJA BRASIL' },
        { id: 'd', data: '2026-10-09', valor: 77, descricao: 'PIX DESCONHECIDO' },
      ],
      ls,
      new Set(),
      todos,
      new Set(['c1', 'c9']),
    )
    expect(s.map((x) => x.nivel)).toEqual(['advertencia', 'erro', 'erro', 'advertencia'])
    expect(s[0].confianca).toBe('media')
    expect(s[3].motivo).toMatch(/não encontrado/)
  })
})

describe('tarifa do boleto', () => {
  it('crédito com a tarifa descontada confere', async () => {
    const { sugerir } = await import('./extrato')
    const hoje = '2026-11-12'
    const ls = [linhaDoMes(cli(), [hon()], null, '2026-10', cfg, hoje)!]
    const s = sugerir([{ id: 'a', data: '2026-10-09', valor: 497.81, descricao: 'BOLETO MARIA STORE' }], ls, new Set(), [], undefined, 2.19)
    expect(s[0]).toMatchObject({ nivel: 'ok', confianca: 'alta', tarifa: 2.19 })
    const sem = sugerir([{ id: 'a', data: '2026-10-09', valor: 497.81, descricao: 'BOLETO MARIA STORE' }], ls, new Set())
    expect(sem[0].nivel).toBe('advertencia')
  })
})

describe('condições de início (regra do dia 20, plano do parceiro e caução)', () => {
  const way: PlanoParceiro = { id: 'p3', parceiro_id: 'way', nome: 'Way 3 meses', meses: 3, ativo: true }
  const nomes = new Map([['way', 'Way Group']])

  it('aberto do dia 20 em diante começa no mês seguinte', () => {
    expect(primeiroMesDevido('2026-12-19')).toBe('2026-12')
    expect(primeiroMesDevido('2026-12-20')).toBe('2027-01')
    expect(primeiroMesDevido('2026-12-31')).toBe('2027-01')
  })

  it('aberto em 23/12/2026 com 3 meses: parceiro paga jan, fev e mar; cliente a partir de abril', () => {
    const r = resolverCondicao({ cliente_id: 'c1', plano_id: 'p3', observacao: null }, way, '2026-12-23')!
    expect(r.primeiroMes).toBe('2027-01')
    expect(fimPeriodo(r.periodo!)).toBe('2027-03')
    expect(r.clientePagaDe).toBe('2027-04')
    const c = cli({ data_abertura: '2026-12-23' })
    const h = [hon({ vigencia_inicio: '2026-12-01' })]
    // dezembro não conta
    expect(linhaDoMes(c, h, null, '2026-12', cfg, '2026-12-15', null, r)).toBeNull()
    const jan = linhaDoMes(c, h, null, '2027-01', cfg, '2027-01-02', parceiroDoMes([r.periodo!], '2027-01', nomes), r)!
    expect(jan.parceiro).toMatchObject({ nome: 'Way Group', parcela: 1, total: 3 })
    expect(parceiroDoMes([r.periodo!], '2027-04', nomes)).toBeNull()
  })

  it('sem cobertura: o caução é a 1ª mensalidade e a cobrança começa no mês seguinte', () => {
    const r = resolverCondicao({ cliente_id: 'c1', plano_id: null, observacao: null }, null, '2027-01-10')!
    expect(r.mesCaucao).toBe('2027-01')
    expect(r.clientePagaDe).toBe('2027-02')
    const c = cli({ data_abertura: '2027-01-10' })
    const h = [hon({ vigencia_inicio: '2027-01-01', valor: 360 })]
    const jan = linhaDoMes(c, h, null, '2027-01', cfg, '2027-02-20', null, r)!
    expect(jan).toMatchObject({ situacao: 'caucao', recebido: 360, aberto: 0 })
    expect(linhaDoMes(c, h, null, '2027-02', cfg, '2027-02-20', null, r)!.situacao).toBe('vencido')
  })

  it('montarCondicoes junta o período cadastrado à mão (prioridade) com o do plano', () => {
    const manual = { id: 'm1', cliente_id: 'c1', parceiro_id: 'way', inicio: '2026-10-01', meses: 2, observacao: null }
    const { porCliente, periodos } = montarCondicoes(
      [
        { id: 'c1', data_abertura: '2026-12-23' },
        { id: 'c2', data_abertura: null },
      ],
      [
        { cliente_id: 'c1', plano_id: 'p3', observacao: null },
        { cliente_id: 'c2', plano_id: null, observacao: null },
      ],
      [way],
      [manual],
    )
    expect(periodos.get('c1')!.map((p) => p.id)).toEqual(['m1', 'cond:c1'])
    // sem data de abertura não dá para aplicar a regra
    expect(porCliente.has('c2')).toBe(false)
  })
})

describe('cliente suspenso', () => {
  it('não cobra a partir do mês da suspensão; reativado (sem data) volta a cobrar tudo', () => {
    const c = { suspenso_em: '2026-07-15' }
    expect(suspensoNoMes(c, '2026-06')).toBe(false)
    expect(suspensoNoMes(c, '2026-07')).toBe(true)
    expect(suspensoNoMes(c, '2026-09')).toBe(true)
    expect(suspensoNoMes({ suspenso_em: null }, '2026-07')).toBe(false)
  })
})

describe('suspensão por inadimplência', () => {
  it('suspenso no último dia do mês: o mês ainda é cobrado', () => {
    const c = { suspenso_em: '2026-11-30' }
    expect(suspensoNoMes(c, '2026-11')).toBe(false)
    expect(suspensoNoMes(c, '2026-12')).toBe(true)
    expect(suspensoNoMes({ suspenso_em: '2026-02-28' }, '2026-02')).toBe(false)
    expect(suspensoNoMes({ suspenso_em: '2026-11-15' }, '2026-11')).toBe(true)
    expect(ultimoDiaDoMes('2028-02')).toBe('2028-02-29')
  })
  it('sugere com 2+ meses seguidos em atraso, sem contar o mês atual', () => {
    const hoje = '2026-12-23'
    const hs = [hon()]
    const linhas = ['2026-11', '2026-12'].map((m) => linhaDoMes(cli(), hs, null, m, { ...cfg, inadimplencia_desde: '2026-11-01' }, hoje)!)
    const inad = inadimplentes(linhas, hoje, '2026-11-01')
    // Só novembro (dezembro é o mês atual): não sugere
    expect(sugestoesSuspensao(inad, [], '2026-12').size).toBe(0)
    // Com outubro da planilha importada: sugere, suspensão em 30/11
    const s = sugestoesSuspensao(inad, [{ cliente_id: 'c1', competencia: null, vencimento: '2026-10-10' }], '2026-12').get('c1')
    expect(s).toMatchObject({ meses: ['2026-10', '2026-11'], segundoMes: '2026-11', data: '2026-11-30' })
    // Só da planilha
    const so = sugestoesSuspensao([], [
      { cliente_id: 'c2', competencia: '2026-08-01', vencimento: null },
      { cliente_id: 'c2', competencia: '2026-09-01', vencimento: null },
    ], '2026-12').get('c2')
    expect(so?.data).toBe('2026-09-30')
  })
  it('data: último dia do segundo mês seguido em aberto', () => {
    const imp = (...ms: string[]) => ms.map((m) => ({ cliente_id: 'c1', competencia: `${m}-01`, vencimento: null }))
    expect(sugestoesSuspensao([], imp('2026-07', '2026-08', '2026-09', '2026-10', '2026-11'), '2026-12').get('c1')?.data).toBe('2026-08-31')
    // Julho isolado: a sequência começa em setembro
    expect(sugestoesSuspensao([], imp('2026-07', '2026-09', '2026-10'), '2026-12').get('c1')?.data).toBe('2026-10-31')
    expect(sugestoesSuspensao([], imp('2026-07', '2026-09'), '2026-12').size).toBe(0)
    expect(segundoMesSeguido(['2027-01', '2026-12'])).toBe('2027-01')
  })
  it('meses que saem da cobrança ao suspender ou inativar', () => {
    const ls = ['2026-09', '2026-10', '2026-11'].map((m) => linhaDoMes(cli(), [hon()], null, m, cfg, '2026-12-23')!)
    const meses = (d: string, a: 'suspender' | 'inativar') => mesesForaDaCobranca(ls, d, a).map((l) => l.competencia)
    expect(meses('2026-10-31', 'suspender')).toEqual(['2026-11'])
    expect(meses('2026-10-15', 'suspender')).toEqual(['2026-10', '2026-11'])
    expect(meses('2026-10-15', 'inativar')).toEqual(['2026-11'])
  })
  it('suspenso com o débito lançado como perda continua nos inadimplentes', () => {
    const perda = { perda_em: '2026-09-30', valor_ajustado: null } as Mensal
    const l = (c: Partial<ClienteHon>) => linhaDoMes({ ...cli(), ...c }, [hon()], perda, '2026-09', cfg, '2026-12-23')!
    expect(inadimplentes([l({})], '2026-12-23')).toHaveLength(0)
    expect(inadimplentes([l({ suspenso_em: '2026-09-30' })], '2026-12-23')[0]).toMatchObject({ total: 500, perda: 500 })
    expect(inadimplentes([l({ suspenso_em: '2026-09-30', status: 'encerrado', data_encerramento: '2026-10-31' })], '2026-12-23')).toHaveLength(0)
  })
  it('inadimplência desconsiderada sai da lista e da contagem, mas o mês segue em aberto', () => {
    const l = linhaDoMes(cli(), [hon()], { inad_desconsiderada_em: '2026-12-20', valor_ajustado: null } as Mensal, '2026-09', cfg, '2026-12-23')!
    expect(l.aberto).toBe(500)
    expect(inadimplentes([l], '2026-12-23')).toHaveLength(0)
  })
})
