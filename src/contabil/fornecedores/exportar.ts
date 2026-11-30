// Planilha Excel da conciliação (mês, ano ou período livre): resumo, composição do saldo, notas conciliadas e não conciliadas,
// todas as notas, pagamentos, pagamentos sem nota, ajustes, pagamentos manuais, evolução mês a mês e movimento do razão.
import { gerarXlsxAbas, type AbaPlanilha } from '../../lib/planilha'
import { SALDO_ANTERIOR, TIPOS_AJUSTE, composicao, diasEntre, mesesEntre, restante, resumir, resumoConciliacao, situacoes, type Dados, type Periodo } from './conciliacao'
import { comoFoi, motivo } from './textos'

const STATUS = { aberto: 'Sem pagamento', parcial: 'Pago em parte', quitado: 'Conciliada', pago_maior: 'Pago a maior' }

export function planilhaConciliacao(dados: Dados, per: Periodo, conta: string, empresa: { codigo: number; razao_social: string; cnpj: string | null }) {
  const r = resumir(dados, per.ini, per.fim, conta)
  const sits = situacoes(dados, per.fim).filter((s) => s.existe || s.pago || s.ajustes)
  const titPorId = new Map(sits.map((s) => [s.t.id, s]))
  const rc = resumoConciliacao(dados, per.ini, per.fim)
  const ref = per.fim < new Date().toISOString().slice(0, 10) ? per.fim : new Date().toISOString().slice(0, 10)

  const resumo: AbaPlanilha = {
    aba: 'Resumo',
    colunas: [
      { titulo: 'Item', largura: 60 },
      { titulo: 'Valor', tipo: 'moeda', largura: 18 },
    ],
    linhas: [
      [`${String(empresa.codigo).padStart(3, '0')} - ${empresa.razao_social}`, null],
      [`Conta: ${conta} · ${per.rotulo}`, null],
      ['Saldo anterior (contábil)', r.saldoAnterior],
      ['(+) Notas registradas (créditos)', r.creditos],
      ['(−) Pagamentos (débitos)', r.debitos],
      [{ valor: '(=) Saldo contábil no fim do período', destaque: 'negrito' }, { valor: r.saldoContabil, destaque: 'negrito' }],
      ['(±) Ajustes a lançar (acumulados até o fim)', r.ajustesAcum],
      [{ valor: '(=) Saldo ajustado', destaque: 'negrito' }, { valor: r.saldoAjustado, destaque: 'negrito' }],
      [{ valor: 'Saldo que deve ficar na conta (notas em aberto)', destaque: 'negrito' }, { valor: r.deveFicar, destaque: 'negrito' }],
      ['Diferença (pagamentos sem nota identificada)', { valor: r.diferenca, destaque: Math.abs(r.diferenca) < 0.005 ? 'positivo' : 'negativo' }],
      [null, null],
      [`Notas lançadas no período: ${rc.notasPeriodo.total} · conciliadas: ${rc.notasPeriodo.conciliadas}`, rc.notasPeriodo.valor],
      [`Notas conciliadas no período (inclui anteriores): ${rc.conciliadas.length}`, rc.conciliadas.reduce((t, s) => t + s.valor, 0)],
      [`Notas em aberto no fim do período: ${rc.naoConciliadas.length}`, rc.naoConciliadas.reduce((t, s) => t + s.aberto, 0)],
      [`Pagamentos do razão no período: ${rc.pagamentosPeriodo.total}`, rc.pagamentosPeriodo.valor],
      [`Pagamentos sem nota no período: ${rc.pagamentosPeriodo.semNota.length}`, rc.pagamentosPeriodo.valorSemNota],
    ],
  }

  const conciliadas: AbaPlanilha = {
    aba: 'Conciliadas',
    colunas: [
      { titulo: 'Data', tipo: 'data' },
      { titulo: 'Fornecedor', largura: 45 },
      { titulo: 'NF' },
      { titulo: 'Valor', tipo: 'moeda', largura: 16 },
      { titulo: 'Pago', tipo: 'moeda', largura: 16 },
      { titulo: 'Ajustes', tipo: 'moeda', largura: 16 },
      { titulo: 'Como foi conciliada', largura: 50 },
    ],
    linhas: rc.conciliadas.map((s) => [s.t.data, s.t.forn, s.t.nf, s.valor, s.pago, s.ajustes, comoFoi(s)]),
  }

  const abertas: AbaPlanilha = {
    aba: 'Não conciliadas',
    colunas: [
      { titulo: 'Data', tipo: 'data' },
      { titulo: 'Fornecedor', largura: 45 },
      { titulo: 'NF' },
      { titulo: 'Valor', tipo: 'moeda', largura: 16 },
      { titulo: 'Pago', tipo: 'moeda', largura: 16 },
      { titulo: 'Saldo', tipo: 'moeda', largura: 16 },
      { titulo: 'Dias em aberto', tipo: 'numero' },
      { titulo: 'O que falta', largura: 40 },
      { titulo: 'Anotações', largura: 50 },
    ],
    linhas: rc.naoConciliadas.map((s) => [s.t.data, s.t.id === SALDO_ANTERIOR ? 'Saldo anterior (não detalhado)' : s.t.forn, s.t.nf, s.valor, s.pago, s.aberto, diasEntre(s.t.data, ref), motivo(s), s.t.obs]),
    total: ['Total', null, null, null, null, rc.naoConciliadas.reduce((t, s) => t + s.aberto, 0), null, null, null],
  }

  const semNota: AbaPlanilha = {
    aba: 'Pagamentos sem nota',
    colunas: [
      { titulo: 'Data', tipo: 'data' },
      { titulo: 'Histórico', largura: 60 },
      { titulo: 'Valor', tipo: 'moeda', largura: 16 },
      { titulo: 'Sem nota', tipo: 'moeda', largura: 16 },
      { titulo: 'Anotação', largura: 40 },
    ],
    linhas: r.pendentes.map((l) => [l.data, l.hist, l.d, restante(l), l.obs ?? '']),
    total: ['Total', null, null, r.pendenteValor, null],
  }

  const manuais: AbaPlanilha = {
    aba: 'Pagamentos manuais',
    colunas: [
      { titulo: 'Data', tipo: 'data' },
      { titulo: 'Histórico', largura: 50 },
      { titulo: 'Valor', tipo: 'moeda', largura: 16 },
      { titulo: 'Pago por', largura: 30 },
      { titulo: 'Anotação', largura: 40 },
    ],
    linhas: dados.lancs.filter((l) => l.manual && l.data >= per.ini && l.data <= per.fim).map((l) => [l.data, l.hist, l.d, l.contra ?? '', l.obs ?? '']),
  }

  let saldoMov = r.saldoAnterior
  const movimento: AbaPlanilha = {
    aba: 'Movimento do razão',
    colunas: [
      { titulo: 'Data', tipo: 'data' },
      { titulo: 'Histórico', largura: 60 },
      { titulo: 'Fornecedor', largura: 35 },
      { titulo: 'NF' },
      { titulo: 'Débito', tipo: 'moeda', largura: 16 },
      { titulo: 'Crédito', tipo: 'moeda', largura: 16 },
      { titulo: 'Saldo', tipo: 'moeda', largura: 16 },
    ],
    linhas: [
      [null, 'Saldo anterior', null, null, null, null, r.saldoAnterior],
      ...dados.lancs
        .filter((l) => !l.manual && l.data >= per.ini && l.data <= per.fim)
        .map((l) => {
          saldoMov = Math.round((saldoMov + l.c - l.d) * 100) / 100
          return [l.data, l.hist, l.forn, l.nf, l.d || null, l.c || null, saldoMov]
        }),
    ],
  }

  const comp: AbaPlanilha = {
    aba: 'Composição do saldo',
    colunas: [
      { titulo: 'Fornecedor', largura: 45 },
      { titulo: 'Data', tipo: 'data' },
      { titulo: 'NF' },
      { titulo: 'Valor da nota', tipo: 'moeda', largura: 16 },
      { titulo: 'Pago', tipo: 'moeda', largura: 16 },
      { titulo: 'Ajustes', tipo: 'moeda', largura: 16 },
      { titulo: 'Em aberto', tipo: 'moeda', largura: 16 },
      { titulo: 'Informações', largura: 50 },
    ],
    linhas: composicao(dados, per.fim).flatMap((g) => g.titulos.map((s) => [g.forn, s.t.data, s.t.nf, s.valor, s.pago, s.ajustes, s.aberto, s.t.obs])),
    total: ['Total', null, null, null, null, null, r.deveFicar, null],
  }

  const notas: AbaPlanilha = {
    aba: 'Notas',
    colunas: [
      { titulo: 'Data', tipo: 'data' },
      { titulo: 'Fornecedor', largura: 45 },
      { titulo: 'NF' },
      { titulo: 'Forma', largura: 14 },
      { titulo: 'Parcelas pagas', tipo: 'numero' },
      { titulo: 'Valor', tipo: 'moeda', largura: 16 },
      { titulo: 'Pago', tipo: 'moeda', largura: 16 },
      { titulo: 'Ajustes', tipo: 'moeda', largura: 16 },
      { titulo: 'Em aberto', tipo: 'moeda', largura: 16 },
      { titulo: 'Situação', largura: 14 },
      { titulo: 'Ajustes / informações', largura: 60 },
    ],
    linhas: sits.map((s) => [
      s.t.data,
      s.t.forn,
      s.t.nf,
      s.t.id === SALDO_ANTERIOR ? 'Saldo anterior' : s.t.forma === 'avista' ? 'À vista' : 'Parcelado',
      s.pagamentos.length,
      s.valor,
      s.pago,
      s.ajustes,
      s.aberto,
      STATUS[s.status],
      [...s.t.ajustes.map((a) => `${TIPOS_AJUSTE[a.tipo].nome} ${a.valor.toFixed(2)}${a.obs ? ` (${a.obs})` : ''}`), s.t.obs].filter(Boolean).join(' | '),
    ]),
  }

  const pagamentos: AbaPlanilha = {
    aba: 'Pagamentos',
    colunas: [
      { titulo: 'Data', tipo: 'data' },
      { titulo: 'Histórico', largura: 60 },
      { titulo: 'Valor', tipo: 'moeda', largura: 16 },
      { titulo: 'Nota vinculada / classificação', largura: 50 },
      { titulo: 'Informações', largura: 40 },
    ],
    linhas: dados.lancs
      .filter((l) => l.d > 0 && l.data >= per.ini && l.data <= per.fim)
      .map((l) => {
        const t = l.tit ? titPorId.get(l.tit) : undefined
        const nome = (id: string) => {
          const x = titPorId.get(id)
          return !x ? '' : x.t.id === SALDO_ANTERIOR ? 'Saldo anterior' : `${x.t.nf ? `NF ${x.t.nf} - ` : ''}${x.t.forn}`
        }
        const v = t
          ? nome(t.t.id)
          : l.rateio?.length
            ? l.rateio.map((r) => `${nome(r.tit)} (${r.valor.toFixed(2)})`).join('; ')
            : l.ajuste
              ? TIPOS_AJUSTE[l.ajuste.tipo].nome
              : 'SEM NOTA'
        return [l.data, l.manual ? `${l.hist} (MANUAL - não está no razão)` : l.hist, l.d, v, l.obs ?? '']
      }),
  }

  const ajustes: AbaPlanilha = {
    aba: 'Ajustes a lançar',
    colunas: [
      { titulo: 'Data', tipo: 'data' },
      { titulo: 'Débito', largura: 40 },
      { titulo: 'Crédito', largura: 40 },
      { titulo: 'Valor', tipo: 'moeda', largura: 16 },
      { titulo: 'Histórico', largura: 60 },
      { titulo: 'Informações', largura: 40 },
    ],
    linhas: r.ajustesPeriodo.map((a) => [a.data, a.debito, a.credito, a.valor, a.descricao, a.obs]),
  }

  const evolucao: AbaPlanilha = {
    aba: 'Evolução mês a mês',
    colunas: [
      { titulo: 'Período' },
      { titulo: 'Saldo anterior', tipo: 'moeda', largura: 16 },
      { titulo: '(+) Notas', tipo: 'moeda', largura: 16 },
      { titulo: '(−) Pagamentos', tipo: 'moeda', largura: 16 },
      { titulo: 'Saldo contábil', tipo: 'moeda', largura: 16 },
      { titulo: 'Ajustes acumulados', tipo: 'moeda', largura: 18 },
      { titulo: 'Deve ficar', tipo: 'moeda', largura: 16 },
      { titulo: 'Diferença', tipo: 'moeda', largura: 16 },
    ],
    linhas: mesesEntre(per.ini, per.fim).map((p) => {
      const x = resumir(dados, p.ini, p.fim, conta)
      return [p.curto, x.saldoAnterior, x.creditos, x.debitos, x.saldoContabil, x.ajustesAcum, x.deveFicar, x.diferenca]
    }),
  }

  return gerarXlsxAbas([resumo, comp, conciliadas, abertas, notas, pagamentos, semNota, ajustes, manuais, evolucao, movimento])
}
