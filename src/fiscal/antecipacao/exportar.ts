// Excel da Calculadora de Antecipação de ICMS (apuração mensal e projeção).
import { gerarXlsxAbas, type AbaPlanilha } from '../../lib/planilha'
import { BASE_LEGAL, calcularItem, faixaPercentual, fmtNcm, frasePara, memoria, porNota, r2, totalizar, type Item } from './calculo'

const pctBr = (v: number) => `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`

export interface EmpresaExp {
  codigo: number
  razao_social: string
  cnpj: string | null
}

export const mesAno = (c: string) => `${c.slice(5, 7)}/${c.slice(0, 4)}`
export const fmtCnpj = (c: string | null) => (c && c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : (c ?? ''))
export const nomeEmpresa = (e: EmpresaExp) => `${String(e.codigo).padStart(3, '0')} - ${e.razao_social}`

const legal = (): AbaPlanilha => ({
  aba: 'Base legal',
  colunas: [
    { titulo: 'Norma', largura: 50 },
    { titulo: 'O que diz', largura: 110 },
    { titulo: 'Link', largura: 60 },
  ],
  linhas: BASE_LEGAL.map((b) => [b.sigla, b.texto, b.url]),
})

const COMO_CALCULA: [string, string][] = [
  ['O que é', 'Quando a empresa compra mercadoria de outro Estado, o fornecedor destaca o ICMS pela alíquota interestadual (4%, 7% ou 12%). O Estado de destino cobra a diferença até a sua alíquota interna: é a antecipação do ICMS (diferencial de alíquota / recomposição da alíquota).'],
  ['Sem substituição tributária (ST)', 'Antecipação = valor da mercadoria × (alíquota interna − alíquota interestadual). Ex.: R$ 100,00 × (18% − 12%) = R$ 6,00.'],
  ['Com substituição tributária (ST)', 'Primeiro ajusta-se a MVA: MVA ajustada = [(1 + MVA original) × (1 − alíq. interestadual) ÷ (1 − alíq. interna)] − 1. Depois: antecipação = valor × (1 + MVA ajustada) × alíquota interna − valor × alíquota interestadual.'],
  ['% de antecipação', 'Antecipação unitária ÷ valor unitário: quanto se paga de ICMS a cada R$ 100,00 comprados.'],
  ['Alíquota interestadual', '12% em geral; 7% quando a mercadoria sai do Sul/Sudeste (exceto ES) para o Norte, Nordeste, Centro-Oeste ou ES; 4% para produtos importados.'],
]

function colunasItens(comNf: boolean) {
  return [
    ...(comNf ? [{ titulo: 'NF', largura: 12 }] : []),
    { titulo: 'Estado - Origem', largura: 9 },
    { titulo: 'Estado - Destino', largura: 9 },
    { titulo: 'NCM', largura: 12 },
    { titulo: 'Produto', largura: 44 },
    { titulo: 'Valor unitário', tipo: 'moeda' as const, largura: 14 },
    { titulo: 'Quantidade', tipo: 'numero' as const, largura: 11 },
    { titulo: 'Valor total', tipo: 'moeda' as const, largura: 15 },
    { titulo: 'Incide ST?', largura: 9 },
    { titulo: 'MVA-ST original', tipo: 'percentual' as const, largura: 11 },
    { titulo: 'MVA-ST ajustada', tipo: 'percentual' as const, largura: 11 },
    { titulo: 'Alíq. ICMS interestadual', tipo: 'percentual' as const, largura: 12 },
    { titulo: 'ICMS interestadual - unit.', tipo: 'moeda' as const, largura: 14 },
    { titulo: 'ICMS interestadual - total', tipo: 'moeda' as const, largura: 15 },
    { titulo: 'Alíq. ICMS interna (destino)', tipo: 'percentual' as const, largura: 12 },
    { titulo: 'ICMS interno - unit.', tipo: 'moeda' as const, largura: 14 },
    { titulo: 'ICMS interno - total', tipo: 'moeda' as const, largura: 15 },
    { titulo: comNf ? '% antecipação (DIFAL + ST)' : '% antecipação', tipo: 'percentual' as const, largura: 12 },
    { titulo: 'Antecipação - unit.', tipo: 'moeda' as const, largura: 14 },
    { titulo: 'Antecipação - total', tipo: 'moeda' as const, largura: 15 },
    ...(comNf ? [] : [{ titulo: 'Custo unitário com antecipação', tipo: 'moeda' as const, largura: 15 }, { titulo: 'Custo total com antecipação', tipo: 'moeda' as const, largura: 16 }]),
    { titulo: 'Como foi calculado', largura: 90 },
  ]
}

function linhaItem(i: Item, comNf: boolean) {
  const c = calcularItem(i)
  const ok = c.completo
  return [
    ...(comNf ? [i.nf] : []),
    i.ufOrigem,
    i.ufDestino,
    fmtNcm(i.ncm),
    i.produto,
    i.valorUnit,
    i.quantidade,
    i.valorUnit !== null && i.quantidade !== null ? c.valorTotal : null,
    i.st ? 'SIM' : 'NÃO',
    i.st ? i.mva : null,
    c.mvaAjustada,
    i.aliqInter,
    c.icmsInterUnit,
    c.icmsInterTotal,
    i.aliqInterna,
    c.icmsInternoUnit,
    c.icmsInternoTotal,
    c.temPercentual ? c.percentual : null,
    c.temUnitario ? c.antecipacaoUnit : null,
    ok ? c.antecipacaoTotal : null,
    ...(comNf ? [] : [c.temUnitario ? (i.valorUnit ?? 0) + c.antecipacaoUnit : null, ok ? c.valorTotal + c.antecipacaoTotal : null]),
    memoria(c),
  ]
}

export function planilhaApuracao(itens: Item[], empresa: EmpresaExp, competencia: string, obs: string) {
  const calc = itens.map(calcularItem)
  const t = totalizar(calc)
  const notas = porNota(calc)
  const resumo: AbaPlanilha = {
    aba: 'Resumo',
    colunas: [
      { titulo: 'Item', largura: 36 },
      { titulo: 'Informação', largura: 70 },
    ],
    linhas: [
      ['Empresa', nomeEmpresa(empresa)],
      ['CNPJ', fmtCnpj(empresa.cnpj)],
      ['Competência', mesAno(competencia)],
      ['Notas fiscais', String(t.notas)],
      ['Itens calculados', `${t.completos} de ${t.itens}${t.comSt ? ` (${t.comSt} com ST)` : ''}`],
      ['Valor das compras', { valor: t.valorTotal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) }],
      ['ICMS destacado pelos fornecedores (interestadual)', t.icmsInter.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })],
      ['ANTECIPAÇÃO DE ICMS A RECOLHER', { valor: t.antecipacao.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }), destaque: 'negrito' }],
      ['% médio sobre as compras', `${(t.percentualMedio * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`],
      ...(obs.trim() ? [['Observações', obs.trim()]] : []),
      ['Gerado em', new Date().toLocaleString('pt-BR')],
      ['', ''],
      ...COMO_CALCULA,
    ],
  }
  const porNf: AbaPlanilha = {
    aba: 'Por nota fiscal',
    colunas: [
      { titulo: 'NF', largura: 14 },
      { titulo: 'Origem', largura: 8 },
      { titulo: 'Itens', tipo: 'numero', largura: 8 },
      { titulo: 'Valor das mercadorias', tipo: 'moeda', largura: 18 },
      { titulo: 'ICMS interestadual', tipo: 'moeda', largura: 16 },
      { titulo: 'Antecipação', tipo: 'moeda', largura: 16 },
    ],
    linhas: notas.map((g) => [g.nf, [...new Set(g.itens.map((c) => c.item.ufOrigem))].join(', '), g.itens.length, g.totais.valorTotal, g.totais.icmsInter, g.totais.antecipacao]),
    total: ['Total', '', calc.length, t.valorTotal, t.icmsInter, t.antecipacao],
  }
  const soma = (f: (c: (typeof calc)[number]) => number) => r2(calc.filter((c) => c.completo).reduce((s, c) => s + f(c), 0))
  const detalhe: AbaPlanilha = {
    aba: `Cálculo ${mesAno(competencia).replace('/', '.')}`,
    colunas: colunasItens(true),
    linhas: itens.map((i) => linhaItem(i, true)),
    total: ['Total', '', '', '', '', null, null, t.valorTotal, '', null, null, null, null, t.icmsInter, null, null, t.icmsInterno, null, null, soma((c) => c.antecipacaoTotal), ''],
  }
  return gerarXlsxAbas([resumo, porNf, detalhe, legal()])
}

export function planilhaProjecao(itens: Item[], titulo: string, cliente: string, obs: string) {
  const calc = itens.map(calcularItem)
  const t = totalizar(calc)
  const faixa = faixaPercentual(calc)
  const resumo: AbaPlanilha = {
    aba: 'Resumo',
    colunas: [
      { titulo: 'Item', largura: 36 },
      { titulo: 'Informação', largura: 70 },
    ],
    linhas: [
      ['Projeção', titulo || 'Projeção de antecipação de ICMS'],
      ...(cliente ? [['Cliente', cliente]] : []),
      ['Valor da compra', t.valorTotal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })],
      ['ANTECIPAÇÃO DE ICMS ESTIMADA', { valor: t.antecipacao.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }), destaque: 'negrito' }],
      ['Custo da compra com a antecipação', r2(t.valorTotal + t.antecipacao).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })],
      ...(faixa ? [['% de antecipação', t.completos ? `${pctBr(t.percentualMedio)} (média sobre a compra)` : faixa.min === faixa.max ? pctBr(faixa.min) : `${pctBr(faixa.min)} a ${pctBr(faixa.max)}`]] : []),
      ...calc.filter((c) => c.temPercentual).map((c, k) => [`Produto ${k + 1}`, frasePara(c)]),
      ...(obs.trim() ? [['Observações', obs.trim()]] : []),
      ['Gerado em', new Date().toLocaleString('pt-BR')],
      ['Atenção', 'Simulação para apoiar a cotação. O valor definitivo é apurado com as notas fiscais de compra.'],
      ['', ''],
      ...COMO_CALCULA,
    ],
  }
  const soma = (f: (c: (typeof calc)[number]) => number) => r2(calc.filter((c) => c.completo).reduce((s, c) => s + f(c), 0))
  const detalhe: AbaPlanilha = {
    aba: 'Projeção',
    colunas: colunasItens(false),
    linhas: itens.map((i) => linhaItem(i, false)),
    total: ['Total', '', '', '', null, null, t.valorTotal, '', null, null, null, null, t.icmsInter, null, null, t.icmsInterno, null, null, soma((c) => c.antecipacaoTotal), null, r2(t.valorTotal + t.antecipacao), ''],
  }
  return gerarXlsxAbas([resumo, detalhe, legal()])
}
