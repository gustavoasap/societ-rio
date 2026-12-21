// Excel detalhado do acompanhamento do limite do MEI (uma empresa ou todas as acompanhadas).
import { gerarXlsxAbas, type AbaPlanilha, type ValorCelula } from '../../lib/planilha'
import { BASE_LEGAL, MESES, METODO, cancelada, fonteLimite, orientacao, r2, type DadosMei, type ResultadoMei } from './calculo'

export interface EmpresaRel {
  codigo: number
  razao_social: string
  cnpj: string | null
  /** Início de atividade considerado (AAAA-MM-DD) ou vazio. */
  inicio: string
  dados: DadosMei
  calc: ResultadoMei
}

export const RODAPE_ASAP = 'CNPJ: 63.843.813/0001-63 | gustavo.lamartine@asapcont.com | (31) 98230-6053'
export const br = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '')
export const fmtCnpj = (c: string | null) => (c && c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : (c ?? ''))
export const nomeEmpresa = (e: { codigo: number; razao_social: string }) => `${String(e.codigo).padStart(3, '0')} - ${e.razao_social}`
const inicioNoAno = (e: EmpresaRel) => Number(e.inicio.slice(0, 4)) === e.calc.ano && e.calc.inicioMes > 1

/** Notas do ano, em ordem de data, com a marca de cancelada. */
export function notasDoAno(e: EmpresaRel, canceladas: Record<string, unknown>) {
  return Object.entries(e.dados.notas)
    .filter(([, n]) => Number(n.d.slice(0, 4)) === e.calc.ano)
    .map(([chave, n]) => ({ chave, ...n, cancelada: cancelada(chave, canceladas) }))
    .sort((a, b) => a.d.localeCompare(b.d) || a.n.localeCompare(b.n, 'pt-BR', { numeric: true }))
}

export function planilhaMei(empresas: EmpresaRel[], ano: number, canceladas: Record<string, unknown>) {
  const pctV = (v: number) => r2(v * 10000) / 10000
  const resumo: AbaPlanilha = {
    aba: 'Resumo',
    colunas: [
      { titulo: 'Empresa', largura: 44 },
      { titulo: 'CNPJ', largura: 20 },
      { titulo: 'Início de atividade', largura: 14 },
      { titulo: 'Meses no ano', tipo: 'numero', largura: 9 },
      { titulo: 'Limite do ano', tipo: 'moeda', largura: 16 },
      { titulo: 'Faturamento', tipo: 'moeda', largura: 16 },
      { titulo: 'Falta para o limite', tipo: 'moeda', largura: 18 },
      { titulo: '% usado', tipo: 'percentual', largura: 10 },
      { titulo: 'Projeção do ano', tipo: 'moeda', largura: 16 },
      { titulo: 'Pode faturar por mês', tipo: 'moeda', largura: 18 },
      { titulo: 'Situação', largura: 22 },
      { titulo: 'Orientação', largura: 90 },
    ],
    linhas: empresas.map((e) => {
      const o = orientacao(e.calc, inicioNoAno(e))
      const destaque = e.calc.status.k >= 3 ? 'negativo' : undefined
      return [
        nomeEmpresa(e),
        fmtCnpj(e.cnpj),
        br(e.inicio),
        e.calc.mesesAtivos,
        e.calc.limite,
        e.calc.total,
        { valor: e.calc.saldo, destaque: e.calc.saldo < 0 ? 'negativo' : 'positivo' },
        pctV(e.calc.p),
        e.calc.projecao,
        e.calc.porMes,
        { valor: e.calc.status.t, destaque },
        o ? `${o.titulo}. ${o.texto} (${o.base})` : '',
      ] as ValorCelula[]
    }),
    total: ['Total', '', '', null, r2(empresas.reduce((t, e) => t + e.calc.limite, 0)), r2(empresas.reduce((t, e) => t + e.calc.total, 0)), r2(empresas.reduce((t, e) => t + e.calc.saldo, 0))],
  }

  const matriz: AbaPlanilha = {
    aba: 'Mês a mês',
    colunas: [{ titulo: 'Empresa', largura: 44 }, ...MESES.map((m) => ({ titulo: `${m}/${ano}`, tipo: 'moeda' as const, largura: 13 })), { titulo: 'Total', tipo: 'moeda', largura: 15 }, { titulo: 'Limite', tipo: 'moeda', largura: 15 }],
    linhas: empresas.map((e) => [nomeEmpresa(e), ...e.calc.meses.map((l) => (l.ativo || l.total ? l.total : null)), e.calc.total, e.calc.limite]),
    total: ['Total', ...MESES.map((_, i) => r2(empresas.reduce((t, e) => t + e.calc.meses[i].total, 0))), r2(empresas.reduce((t, e) => t + e.calc.total, 0)), null],
  }

  const detalhe: AbaPlanilha = {
    aba: 'Detalhe mensal',
    colunas: [
      { titulo: 'Empresa', largura: 40 },
      { titulo: 'Mês', largura: 10 },
      { titulo: 'Notas', tipo: 'numero', largura: 8 },
      { titulo: 'Mercadorias (NF-e/NFC-e)', tipo: 'moeda', largura: 18 },
      { titulo: 'Serviços (NFS-e)', tipo: 'moeda', largura: 16 },
      { titulo: 'Devoluções', tipo: 'moeda', largura: 14 },
      { titulo: 'Receita sem nota', tipo: 'moeda', largura: 15 },
      { titulo: 'Total do mês', tipo: 'moeda', largura: 15 },
      { titulo: 'Acumulado', tipo: 'moeda', largura: 15 },
      { titulo: 'Limite', tipo: 'moeda', largura: 15 },
      { titulo: 'Falta para o limite', tipo: 'moeda', largura: 17 },
      { titulo: '% usado', tipo: 'percentual', largura: 10 },
    ],
    linhas: empresas.flatMap((e) =>
      e.calc.meses.map(
        (l) =>
          [
            nomeEmpresa(e),
            `${MESES[l.mes - 1]}/${ano}${l.ativo ? '' : ' (antes do início)'}`,
            l.qtd,
            l.mercadorias,
            l.servicos,
            l.devolucoes ? -l.devolucoes : 0,
            l.semNota,
            l.total,
            l.acumulado,
            e.calc.limite,
            { valor: l.saldo, destaque: l.saldo < 0 ? 'negativo' : undefined },
            e.calc.limite ? pctV(l.acumulado / e.calc.limite) : null,
          ] as ValorCelula[],
      ),
    ),
  }

  const notas: AbaPlanilha = {
    aba: 'Notas',
    colunas: [
      { titulo: 'Empresa', largura: 40 },
      { titulo: 'Data', tipo: 'data', largura: 12 },
      { titulo: 'Tipo', largura: 9 },
      { titulo: 'Número', largura: 10 },
      { titulo: 'Destinatário / tomador', largura: 36 },
      { titulo: 'CFOP', largura: 12 },
      { titulo: 'Valor considerado', tipo: 'moeda', largura: 16 },
      { titulo: 'Situação', largura: 14 },
      { titulo: 'Chave de acesso', largura: 50 },
    ],
    linhas: empresas.flatMap((e) =>
      notasDoAno(e, canceladas).map(
        (n) =>
          [
            nomeEmpresa(e),
            n.d,
            n.t === 'DEV' ? 'Devolução' : n.t,
            n.n,
            n.c ?? '',
            n.cfop ?? '',
            n.cancelada ? 0 : n.t === 'DEV' ? -n.v : n.v,
            { valor: n.cancelada ? 'Cancelada' : n.t === 'DEV' ? 'Abate a receita' : 'Considerada', destaque: n.cancelada ? 'negativo' : undefined },
            n.chave.replace(/-D$/, ''),
          ] as ValorCelula[],
      ),
    ),
  }

  const anual = empresas[0]?.calc.anual
  const limites = [[`Limite anual de ${ano}`, `${anual ? anual.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : ''} — ${fonteLimite(ano)}`]]
  const base: AbaPlanilha = {
    aba: 'Base legal',
    colunas: [
      { titulo: 'Item', largura: 44 },
      { titulo: 'Descrição', largura: 120 },
    ],
    linhas: [
      ...limites,
      ['', ''],
      ['Como é calculado', ''],
      ...METODO.map((m, i) => [`${i + 1}.`, m]),
      ['', ''],
      ['Legislação', ''],
      ...BASE_LEGAL.map((b) => [b.sigla, `${b.texto} ${b.url}`]),
      ['', ''],
      ['Gerado em', new Date().toLocaleString('pt-BR')],
      ['ASAP Assessoria Contábil', RODAPE_ASAP],
    ],
  }

  return gerarXlsxAbas([resumo, matriz, detalhe, notas, base])
}
