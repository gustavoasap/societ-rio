import { describe, expect, it } from 'vitest'
import { lerXlsx } from '../../lib/planilhaSimples'
import { buscarContas, lerHistoricos, lerPlano, novasContas, novosHistoricos, resolverConta, sugerirContaDoBanco } from './plano'
import { fecharSaldo } from './dados'
import { bancoDoExtrato, dataBR, lerLinhasPdf, lerOfx, lerTabela, numeroBR, type LinhaPdf } from './extrato'
import { alcance, classificar, complementoDaRegra, complementoFinal, lerModoComplemento, montarComplemento, deslocar, linhasExportacao, partidas, periodoDe, regraPara, rotuloPeriodo, sugerirTextoRegra } from './lancamentos'
import { gerarArquivoLancamentos } from './exportar'
import type { ContaBancaria, Movimento, Regra } from './tipos'

describe('plano de contas', () => {
  const linhas = [
    ['PLANO DE CONTAS - ASAP'],
    ['Classificação', 'Reduzido', 'Descrição', 'Tipo'],
    ['1', '1', 'ATIVO', 'S'],
    ['1.1.1.01', '4', 'CAIXA', 'S'],
    ['1.1.1.01.001', '5', 'Caixa geral', 'A'],
    ['1.1.1.02.003', '88', 'Banco Itaú S/A', 'A'],
    ['3.1.1.01.001', '126', 'Receita de vendas', 'A'],
  ]
  it('lê o plano pelo cabeçalho', () => {
    const { contas } = lerPlano(linhas)
    expect(contas).toHaveLength(5)
    expect(contas[3]).toEqual({ reduzido: '88', classificacao: '1.1.1.02.003', descricao: 'Banco Itaú S/A', tipo: 'A' })
  })
  it('sem coluna de tipo: sintética é a que tem filhas; sem cabeçalho detecta pelo conteúdo', () => {
    const { contas } = lerPlano(linhas.slice(2).map((l) => [l[1], l[0], l[2]]))
    expect(contas.find((c) => c.reduzido === '4')?.tipo).toBe('S')
    expect(contas.find((c) => c.reduzido === '5')?.tipo).toBe('A')
    expect(contas.find((c) => c.reduzido === '126')?.classificacao).toBe('3.1.1.01.001')
  })
  it('confere código reduzido e completo', () => {
    const { contas } = lerPlano(linhas)
    expect(resolverConta(contas, '126')?.descricao).toBe('Receita de vendas')
    expect(resolverConta(contas, '3.1.1.01.001')?.reduzido).toBe('126')
    expect(resolverConta(contas, '31101001')?.reduzido).toBe('126')
    expect(resolverConta(contas, '126.0')?.reduzido).toBe('126')
    expect(resolverConta(contas, '999')).toBeNull()
    expect(buscarContas(contas, 'itau')[0].reduzido).toBe('88')
    expect(sugerirContaDoBanco(contas, 'Itaú')?.reduzido).toBe('88')
  })
  it('importar de novo só acrescenta as contas e históricos que não existiam', () => {
    const { contas } = lerPlano(linhas)
    const novas = [...contas, { reduzido: '200', classificacao: '4.1.1.01.001', descricao: 'Aluguel', tipo: 'A' as const }]
    expect(novasContas(contas, novas).map((c) => c.reduzido)).toEqual(['200'])
    const { historicos } = lerHistoricos([
      ['Código', 'Histórico'],
      ['294', 'Recebimento de vendas'],
      ['10', 'Pagamento a fornecedor'],
    ])
    expect(novosHistoricos([{ codigo: '294', descricao: 'x' }], historicos).map((h) => h.codigo)).toEqual(['10'])
  })
})

describe('leitura do extrato', () => {
  it('números e datas', () => {
    expect(numeroBR('1.234,56')).toBe(1234.56)
    expect(numeroBR('-1.234,56')).toBe(-1234.56)
    expect(numeroBR('1.234,56 D')).toBe(-1234.56)
    expect(numeroBR('(10,00)')).toBe(-10)
    expect(numeroBR('10,00-')).toBe(-10)
    expect(numeroBR('1234.56')).toBe(1234.56)
    expect(dataBR('05/02/2024')).toBe('2024-02-05')
    expect(dataBR('45327', true)).toBe('2024-02-05')
    expect(dataBR('5 de fevereiro de 2024')).toBe('2024-02-05')
  })

  it('OFX: banco pelo BANKID, agência, conta e sinal', () => {
    const ofx = `OFXHEADER:100
<OFX><BANKACCTFROM><BANKID>0341<BRANCHID>1234<ACCTID>56789-0</BANKACCTFROM>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20240205120000[-3:BRT]<TRNAMT>1500.00<FITID>A1<MEMO>PIX RECEBIDO CLIENTE ABC</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20240206<TRNAMT>-320.50<FITID>A2<MEMO>SISPAG FORNECEDOR XYZ</STMTTRN>
</OFX>`
    const r = lerOfx(ofx)
    expect(r.banco).toEqual({ codigo: '341', nome: 'Itaú' })
    expect(r.agencia).toBe('1234')
    expect(r.conta).toBe('56789-0')
    expect(r.movimentos.map((m) => [m.data, m.natureza, m.valor])).toEqual([
      ['2024-02-05', 'C', 1500],
      ['2024-02-06', 'D', 320.5],
    ])
    expect(r.movimentos[0].chave).toBe('ofx:A1')
  })

  it('CSV com colunas de crédito e débito e linha de saldo', () => {
    const r = lerTabela([
      ['Banco Bradesco - Extrato', '', '', '', ''],
      ['Agência: 1234', 'Conta: 98765-4', '', '', ''],
      ['Data', 'Histórico', 'Docto.', 'Crédito (R$)', 'Débito (R$)', 'Saldo (R$)'],
      ['01/02/2024', 'SALDO ANTERIOR', '', '', '', '1.000,00'],
      ['02/02/2024', 'PIX RECEBIDO FULANO', '123', '500,00', '', '1.500,00'],
      ['03/02/2024', 'PAGTO BOLETO ENERGIA', '456', '', '200,00', '1.300,00'],
    ])
    expect(r.banco?.codigo).toBe('237')
    expect(r.agencia).toBe('1234')
    expect(r.conta).toBe('98765-4')
    expect(r.saldoInicial).toBe(1000)
    expect(r.saldoFinal).toBe(1300)
    expect(r.avisos).toEqual([])
    expect(r.movimentos.map((m) => [m.natureza, m.valor, m.documento])).toEqual([
      ['C', 500, '123'],
      ['D', 200, '456'],
    ])
  })

  it('CSV sem cabeçalho (data; lançamento; valor com sinal)', () => {
    const r = lerTabela([
      ['05/02/2024', 'PIX TRANSF JOAO SILVA', '-150,00'],
      ['06/02/2024', 'PIX RECEBIDO MARIA', '300,00'],
    ])
    expect(r.movimentos.map((m) => [m.data, m.natureza, m.valor, m.descricao])).toEqual([
      ['2024-02-05', 'D', 150, 'PIX TRANSF JOAO SILVA'],
      ['2024-02-06', 'C', 300, 'PIX RECEBIDO MARIA'],
    ])
  })

  it('PDF: natureza pela variação do saldo e data só no primeiro lançamento do dia', () => {
    const L = (...itens: [number, string][]): LinhaPdf => itens.map(([x, t]) => ({ x, t }))
    const linhas = [
      L([10, 'Banco do Brasil']),
      L([10, 'Agência: 1234-5'], [200, 'Conta corrente: 12345-6']),
      L([10, 'Extrato de 01/03/2024 a 31/03/2024']),
      L([10, '01/03/2024'], [80, 'Saldo Anterior'], [500, '1.000,00']),
      L([10, '04/03/2024'], [80, 'Pix - Recebido CLIENTE A'], [400, '250,00'], [500, '1.250,00']),
      L([80, 'Pagamento de Boleto ENERGIA'], [400, '100,00'], [500, '1.150,00']),
      L([80, 'ENERGISA SA']),
      L([10, '05/03/2024'], [80, 'Tarifa pacote'], [400, '50,00 D'], [500, '1.100,00']),
      L([10, 'S A L D O'], [500, '1.100,00']),
    ]
    const r = lerLinhasPdf(linhas, 2024)
    expect(r.banco?.codigo).toBe('001')
    expect(r.saldoInicial).toBe(1000)
    expect(r.saldoFinal).toBe(1100)
    expect(r.avisos).toEqual([])
    expect(r.movimentos.map((m) => [m.data, m.natureza, m.valor, m.descricao])).toEqual([
      ['2024-03-04', 'C', 250, 'Pix - Recebido CLIENTE A'],
      ['2024-03-04', 'D', 100, 'Pagamento de Boleto ENERGIA ENERGISA SA'],
      ['2024-03-05', 'D', 50, 'Tarifa pacote'],
    ])
  })

  it('PDF com colunas Crédito/Débito no cabeçalho', () => {
    const L = (...itens: [number, string][]): LinhaPdf => itens.map(([x, t]) => ({ x, t }))
    const r = lerLinhasPdf(
      [
        L([10, 'Data'], [80, 'Lançamento'], [300, 'Crédito'], [400, 'Débito'], [500, 'Saldo']),
        L([10, '10/04/2024'], [80, 'TED FORNECEDOR'], [402, '80,00']),
        L([10, '11/04/2024'], [80, 'DEPOSITO'], [301, '90,00']),
      ],
      2024,
    )
    expect(r.movimentos.map((m) => [m.natureza, m.valor])).toEqual([
      ['D', 80],
      ['C', 90],
    ])
    expect(r.revisar.size).toBe(0)
  })
})

describe('PDF Nubank', () => {
  it('o período no topo da página não muda o dia: os movimentos seguem no dia do agrupador anterior', () => {
    const L = (...itens: [number, string][]): LinhaPdf => itens.map(([x, t]) => ({ x, t }))
    const r = lerLinhasPdf(
      [
        L([360, 'Nu Pagamentos S.A.']),
        L([20, '01 DE JULHO DE 2026 a 31 DE JULHO DE 2026'], [500, 'VALORES EM R$']),
        L([20, '01 JUL 2026'], [80, 'Total de entradas'], [600, '+0,04']),
        L([80, 'Rendimento líquido'], [600, '0,04']),
        L([80, 'Saldo do dia'], [600, '100,04']),
        L([20, '20 JUL 2026'], [80, 'Total de entradas'], [600, '+1.689,72']),
        L([80, 'Extrato gerado dia 03 de agosto de 2026 às 16:45'], [600, '5 de 9']),
        L([360, '23.998.007 DEBORA PAZIN LEAO']),
        L([20, '01 DE JULHO DE 2026 a 31 DE JULHO DE 2026'], [500, 'VALORES EM R$']),
        L([80, 'Transferência Recebida'], [250, 'AMAZON SERVICOS DE VAREJO DO BRASIL LTDA -'], [600, '717,91']),
        L([250, '15.436.940/0001-03 - Bank of America Merrill']),
        L([80, 'Transferência Recebida'], [250, 'AMAZON SERVICOS DE VAREJO DO BRASIL LTDA -'], [600, '971,81']),
        L([20, '21/07/2026 a 31/07/2026']),
        L([80, 'Transferência Recebida'], [250, 'CLIENTE X'], [600, '-10,00']),
      ],
      2026,
    )
    expect(r.banco?.codigo).toBe('260')
    expect(r.movimentos.map((m) => [m.data, m.valor])).toEqual([
      ['2026-07-01', 0.04],
      ['2026-07-20', 717.91],
      ['2026-07-20', 971.81],
      ['2026-07-20', 10],
    ])
  })
})

describe('PDF: saldo inicial e final', () => {
  it('resumo no topo com "Saldo final do período" antes do "Saldo inicial" (Nubank)', () => {
    const L = (...itens: [number, string][]): LinhaPdf => itens.map(([x, t]) => ({ x, t }))
    const r = lerLinhasPdf(
      [
        L([20, 'Saldo final do período'], [600, 'R$ 1.150,00']),
        L([20, 'Saldo inicial'], [600, 'R$ 1.000,00']),
        L([20, '02 JUL 2026'], [80, 'Total de entradas'], [600, '+250,00']),
        L([80, 'Transferência Recebida CLIENTE'], [600, '250,00'], [700, '1.250,00']),
        L([20, '03 JUL 2026'], [80, 'Total de saídas'], [600, '- 100,00']),
        L([80, 'Transferência enviada pelo Pix FORNECEDOR'], [600, '100,00'], [700, '1.150,00']),
        L([80, 'Saldo do dia'], [600, '1.150,00']),
      ],
      2026,
    )
    expect(r.saldoInicial).toBe(1000)
    expect(r.saldoFinal).toBe(1150)
    expect(r.movimentos.map((m) => [m.natureza, m.valor])).toEqual([
      ['C', 250],
      ['D', 100],
    ])
  })
})

describe('saldo do período (fecharSaldo)', () => {
  it('inicial + entradas − saídas e conferência com o saldo do extrato', () => {
    const base = { conta_bancaria_id: 'c', saldo_inicial: 1000, base_data: '2026-06-30', base_origem: 'extrato' as const, base_arquivo: 'a.pdf', ext_data: '2026-07-15', ext_saldo: 1150, ext_origem: 'extrato' as const }
    const movs = [
      { data: '2026-07-02', valor: 250, natureza: 'C' as const },
      { data: '2026-07-03', valor: 100, natureza: 'D' as const },
      { data: '2026-07-20', valor: 50.5, natureza: 'D' as const },
    ]
    expect(fecharSaldo(base, movs)).toEqual({ inicial: 1000, ent: 250, sai: 150.5, final: 1099.5, calcExt: 1150, diferenca: 0 })
    expect(fecharSaldo({ ...base, ext_saldo: 1160 }, movs).diferenca).toBe(10)
    expect(fecharSaldo(undefined, movs).final).toBeNull()
  })
})

describe('banco do extrato', () => {
  it('Nubank com PIX do Itaú nos movimentos continua Nubank (pelo rodapé)', () => {
    const L = (...itens: [number, string][]): LinhaPdf => itens.map(([x, t]) => ({ x, t }))
    const r = lerLinhasPdf(
      [
        L([360, '23.998.007 DEBORA PAZIN LEAO']),
        L([360, 'CNPJ 23.998.007/0001-40 Agência 0001 Conta 766451239-5']),
        L([20, '01 DE JULHO DE 2026 a 31 DE JULHO DE 2026'], [500, 'VALORES EM R$']),
        L([20, '02 JUL 2026'], [80, 'Total de entradas'], [600, '+500,00']),
        L([80, 'Transferência Recebida'], [250, 'JOAO DA SILVA - ITAÚ UNIBANCO S.A.'], [600, '300,00']),
        L([250, 'ITAÚ UNIBANCO S.A. (0341) Agência: 1234 Conta: 5678-9']),
        L([80, 'Transferência Recebida'], [250, 'MARIA - Itaú'], [600, '200,00']),
        L([80, 'Tem alguma dúvida? Mande uma mensagem para nosso time de atendimento pelo chat do app']),
        L([80, 'disponíveis em nubank.com.br/contatos#ouvidoria . Atendimento das 8h às 18h em dias úteis.']),
      ],
      2026,
    )
    expect(r.banco?.codigo).toBe('260')
    expect(r.movimentos).toHaveLength(2)
  })
  it('Itaú com "Itaúna" no endereço do cliente não vira outro banco, e "Itaúna" sozinha não é Itaú', () => {
    expect(bancoDoExtrato(['Itaú Unibanco - Extrato de conta corrente', 'Rua X, Itaúna MG'])?.codigo).toBe('341')
    expect(bancoDoExtrato(['Cliente: Padaria de Itaúna', 'Banco Inter - Extrato'])?.codigo).toBe('077')
  })
})

describe('PDF com valores alinhados à direita (layout Bradesco)', () => {
  it('cada valor vai para a coluna de centro mais próximo; documento pela coluna Dcto.', () => {
    const L = (...itens: [number, string][]): LinhaPdf => itens.map(([x, t]) => ({ x, t }))
    const r = lerLinhasPdf(
      [
        L([40, 'Bradesco - Extrato Mensal / Por Período']),
        L([40, 'Agência: 3021 | Conta: 0012345-6']),
        L([40, 'Data'], [100, 'Lançamento'], [300, 'Dcto.'], [380, 'Crédito (R$)'], [460, 'Débito (R$)'], [530, 'Saldo (R$)']),
        L([40, '01/12/2026'], [100, 'SALDO ANTERIOR'], [545, '2.000,00']),
        L([40, '02/12/2026'], [100, 'PIX RECEBIDO CLIENTE ABC LTDA'], [300, '1001'], [412, '350,00'], [545, '2.350,00']),
        L([100, 'TRANSFERENCIA PIX REM: JOAO DA SILVA'], [300, '1002'], [412, '120,00'], [545, '2.470,00']),
        L([40, '03/12/2026'], [100, 'PAGTO ELETRON COBRANCA DISTRIBUIDORA XYZ'], [300, '1003'], [487, '600,00'], [545, '1.870,00']),
        L([40, '04/12/2026'], [100, 'TARIFA BANCARIA CESTA'], [492, '35,90'], [545, '1.834,10']),
      ],
      2026,
    )
    expect(r.banco?.codigo).toBe('237')
    expect(r.conta).toBe('0012345-6')
    expect(r.avisos).toEqual([])
    expect(r.saldoFinal).toBe(1834.1)
    expect(r.movimentos.map((m) => [m.data, m.natureza, m.valor, m.documento, m.descricao])).toEqual([
      ['2026-12-02', 'C', 350, '1001', 'PIX RECEBIDO CLIENTE ABC LTDA'],
      ['2026-12-02', 'C', 120, '1002', 'TRANSFERENCIA PIX REM: JOAO DA SILVA'],
      ['2026-12-03', 'D', 600, '1003', 'PAGTO ELETRON COBRANCA DISTRIBUIDORA XYZ'],
      ['2026-12-04', 'D', 35.9, '', 'TARIFA BANCARIA CESTA'],
    ])
  })
})

const regra = (p: Partial<Regra>): Regra => ({ id: 'r', cliente_id: null, clientes: [], nome: '', texto: '', natureza: 'A', conta: '', historico: '', complemento: '', tem_nf: false, ativo: true, ...p })
const cb: ContaBancaria = { id: 'cb', cliente_id: 'c1', banco_codigo: '341', banco_nome: 'Itaú', agencia: '', conta: '', conta_contabil: '88', historico_credito: '294', historico_debito: '10', apelido: '' }

describe('lançamentos padrão e partidas', () => {
  it('regra da empresa vence a geral; natureza e trechos separados por ;', () => {
    const regras = [
      regra({ id: 'geral', texto: 'TARIFA', natureza: 'D', conta: '300' }),
      regra({ id: 'emp', cliente_id: 'c1', texto: 'CLIENTE ABC; 12.345.678/0001-90', natureza: 'C', conta: '126', historico: '294', complemento: 'Recebimento {descricao}' }),
      regra({ id: 'outra', cliente_id: 'c2', texto: 'CLIENTE ABC', conta: '999' }),
    ]
    const mov = { descricao: 'PIX RECEBIDO CLIENTE ABC LTDA', documento: '', natureza: 'C' as const }
    expect(regraPara(regras, mov, 'c1')?.id).toBe('emp')
    expect(regraPara(regras, { ...mov, descricao: 'PIX 12345678000190' }, 'c1')?.id).toBe('emp')
    expect(regraPara(regras, { ...mov, natureza: 'D' }, 'c1')).toBeNull()
    expect(regraPara(regras, { descricao: 'TARIFA BANCARIA', documento: '', natureza: 'D' }, 'c1')?.id).toBe('geral')
    const c = classificar({ chave: 'k', data: '2024-01-01', valor: 1, ...mov }, regras, cb, 'c1')
    expect(c).toMatchObject({ contrapartida: '126', historico: '294', complemento: 'Recebimento PIX RECEBIDO CLIENTE ABC LTDA', regra_id: 'emp' })
    // sem regra: histórico padrão da conta bancária e complemento = descrição
    const s = classificar({ chave: 'k', data: '2024-01-01', valor: 1, descricao: 'COMPRA 05/01 POSTO', documento: '', natureza: 'D' }, regras, cb, 'c1')
    expect(s).toMatchObject({ contrapartida: '', historico: '10', complemento: 'COMPRA POSTO' })
  })

  it('lançamento padrão para empresas escolhidas', () => {
    const regras = [regra({ id: 'todas', texto: 'AMAZON' }), regra({ id: 'escolhidas', texto: 'AMAZON', clientes: ['c1', 'c3'] })]
    const mov = { descricao: 'TRANSF RECEBIDA AMAZON SERVICOS', documento: '', natureza: 'C' as const }
    expect(regraPara(regras, mov, 'c1')?.id).toBe('escolhidas')
    expect(regraPara(regras, mov, 'c2')?.id).toBe('todas')
    expect(alcance(regras[1], 'c2')).toBe(-1)
  })

  it('complemento: descrição do extrato, com texto antes/depois ou só o texto', () => {
    for (const [modo, texto] of [['texto_antes', 'Recebimento'], ['texto_depois', 'ref. vendas'], ['so_texto', 'Tarifa'], ['descricao', '']] as const) {
      const c = montarComplemento(modo, texto)
      expect(lerModoComplemento(c)).toEqual({ modo, texto })
    }
    expect(complementoDaRegra({ complemento: montarComplemento('texto_antes', 'Recebimento') }, 'PIX AMAZON')).toBe('Recebimento PIX AMAZON')
    expect(complementoDaRegra({ complemento: montarComplemento('texto_depois', '- vendas') }, 'PIX AMAZON')).toBe('PIX AMAZON - vendas')
  })

  it('crédito no extrato debita o banco; débito no extrato credita o banco', () => {
    expect(partidas({ natureza: 'C', contrapartida: '126' }, '88')).toEqual({ debito: '88', credito: '126' })
    expect(partidas({ natureza: 'D', contrapartida: '200' }, '88')).toEqual({ debito: '200', credito: '88' })
  })

  it('NF no complemento e sugestão de trecho', () => {
    expect(complementoFinal({ complemento: 'Pagamento Fornecedor X', tem_nf: true, nf_numero: '1234' })).toBe('Pagamento Fornecedor X - NF 1234')
    expect(complementoFinal({ complemento: 'Pagamento', tem_nf: false, nf_numero: '1234' })).toBe('Pagamento')
    expect(sugerirTextoRegra('PIX ENVIADO 05/02 JOSE DA SILVA 123456')).toBe('JOSE SILVA')
  })
})

describe('períodos', () => {
  it('dia, semana, mês, bimestre, trimestre, semestre e ano', () => {
    expect(periodoDe('semana', '2024-02-07')).toMatchObject({ ini: '2024-02-05', fim: '2024-02-11' })
    expect(periodoDe('mes', '2024-02-07')).toMatchObject({ ini: '2024-02-01', fim: '2024-02-29' })
    expect(periodoDe('bimestre', '2024-04-07')).toMatchObject({ ini: '2024-03-01', fim: '2024-04-30' })
    expect(periodoDe('trimestre', '2024-05-07')).toMatchObject({ ini: '2024-04-01', fim: '2024-06-30' })
    expect(periodoDe('semestre', '2024-08-07')).toMatchObject({ ini: '2024-07-01', fim: '2024-12-31' })
    expect(periodoDe('ano', '2024-08-07')).toMatchObject({ ini: '2024-01-01', fim: '2024-12-31' })
    expect(deslocar(periodoDe('mes', '2024-01-15'), -1)).toMatchObject({ ini: '2023-12-01', fim: '2023-12-31' })
    expect(deslocar({ tipo: 'livre', ini: '2024-01-01', fim: '2024-01-10' }, 1)).toMatchObject({ ini: '2024-01-11', fim: '2024-01-20' })
    expect(rotuloPeriodo(periodoDe('trimestre', '2024-05-07'))).toBe('2º trimestre de 2024')
  })
})

describe('exportação', () => {
  it('gera a aba Lancamentos no layout de importação', () => {
    const mov = (p: Partial<Movimento>): Movimento => ({
      id: 'm',
      cliente_id: 'c1',
      conta_bancaria_id: 'cb',
      data: '2020-07-01',
      descricao: '',
      documento: '',
      valor: 0,
      natureza: 'C',
      chave: '',
      contrapartida: '',
      historico: '294',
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
    const linhas = linhasExportacao(
      [
        mov({ complemento: 'Cartão', valor: 16795.72, natureza: 'C', contrapartida: '126' }),
        mov({ data: '2020-07-02', complemento: 'Fornecedor X', valor: 908.62, natureza: 'D', contrapartida: '200', historico: '10', tem_nf: true, nf_numero: '555', descricao: 'PIX 12.345.678/0001-90' }),
      ],
      new Map([['cb', cb]]),
    )
    const lidas = lerXlsx(gerarArquivoLancamentos(linhas).buffer as ArrayBuffer)
    expect(lidas[0]).toEqual(['Data', 'Conta', 'Valor', 'Debito', 'Credito', 'Historico', 'SCP', 'Departamento', 'Documento', 'CNPJ'])
    expect(lidas[1]).toEqual(['44013', 'Cartão', '16795.72', '88', '126', '294'])
    expect(lidas[2]).toEqual(['44014', 'Fornecedor X - NF 555', '908.62', '200', '88', '10'])
  })
})
