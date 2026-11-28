import type { OrigemEI } from './calculo'

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
export const nomeMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`
export const mesCurto = (mes: string) => `${mes.slice(5, 7)}/${mes.slice(0, 4)}`
export const somarMes = (mes: string, n: number) => {
  const [a, m] = mes.split('-').map(Number)
  const d = new Date(a, m - 1 + n, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
export const fmtNcm = (n: string) => (/^\d{8}$/.test(n) ? `${n.slice(0, 4)}.${n.slice(4, 6)}.${n.slice(6)}` : n)
export const fmtCnpj = (c: string | null | undefined) =>
  c && c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : c && c.length === 11 ? c.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : (c ?? '')
export const fmtQtd = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 4 })
export const fmtMoeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
export const fmtNum = (v: number, d = 2) => v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })
export const fmtUnit = (v: number, q: number) => (q ? fmtNum(v / q, 4) : '—')

export const ORIGEM_EI: Record<OrigemEI, string> = {
  anterior: 'Estoque final do mês anterior (automático)',
  manual: 'Informado manualmente',
  nenhum: 'Sem estoque inicial (primeira apuração)',
}

export const NOME_REGIME: Record<string, string> = {
  simples: 'Simples Nacional',
  mei: 'MEI',
  presumido: 'Lucro Presumido',
  real: 'Lucro Real',
  outro: 'Outro',
}

const planalto = (c: string) => `https://www.planalto.gov.br/ccivil_03/${c}`

/** Base legal do cálculo (para consulta). */
export const BASE_LEGAL = [
  { sigla: 'Lei 6.404/1976, art. 183, II', texto: 'Estoques avaliados pelo custo de aquisição (ou valor de mercado, se menor).', url: planalto('leis/l6404consol.htm') },
  { sigla: 'Decreto-Lei 1.598/1977, arts. 13 e 14', texto: 'Custo das mercadorias vendidas: custo de aquisição (frete, seguro e tributos não recuperáveis) e avaliação dos estoques.', url: planalto('decreto-lei/del1598.htm') },
  { sigla: 'RIR/2018 (Decreto 9.580/2018), arts. 301 a 308', texto: 'Custo das mercadorias revendidas; impostos recuperáveis não integram o custo; avaliação pelo custo médio ponderado ou PEPS.', url: planalto('_ato2015-2018/2018/decreto/d9580.htm') },
  { sigla: 'NBC TG 16 / CPC 16 (R1) — Estoques, itens 10, 11, 25 e 27', texto: 'Custo de aquisição sem tributos recuperáveis e com descontos deduzidos; critério do custo médio ponderado.', url: 'https://www.cpc.org.br/CPC/Documentos-Emitidos/Pronunciamentos' },
  { sigla: 'LC 123/2006, art. 23', texto: 'Simples Nacional não aproveita créditos de tributos: ICMS, PIS e COFINS da compra ficam no custo.', url: planalto('leis/lcp/lcp123.htm') },
  { sigla: 'LC 87/1996, arts. 19 e 20', texto: 'Não cumulatividade do ICMS: crédito na entrada para contribuintes do regime normal (Presumido e Real).', url: planalto('leis/lcp/lcp87.htm') },
  { sigla: 'Lei 9.718/1998, arts. 2º e 3º', texto: 'PIS/COFINS cumulativos (Lucro Presumido): sem crédito na compra — ficam no custo.', url: planalto('leis/l9718compilada.htm') },
  { sigla: 'Lei 10.637/2002, art. 3º e Lei 10.833/2003, art. 3º', texto: 'PIS/COFINS não cumulativos (Lucro Real): crédito sobre bens adquiridos para revenda — saem do custo.', url: planalto('leis/2002/l10637.htm') },
  { sigla: 'Ajuste SINIEF 07/2001 (Tabela de CFOP)', texto: 'Natureza de cada CFOP: compra, venda, devolução, transferência, remessa e retorno.', url: 'https://www.confaz.fazenda.gov.br/legislacao/ajustes/2001/AJ_007_01' },
]
