// Projeção de alíquota do Simples Nacional — motor de cálculo (sem dependência de tela ou banco).
//
// Base legal (ver BASE_LEGAL abaixo):
// - RBT12, alíquota efetiva e Anexos I a V: LC 123/2006, art. 18, caput e §§1º e 1º-A (redação da LC 155/2016).
// - Início de atividade: Res. CGSN 140/2018, art. 22, §2º (1º mês: receita do próprio mês × 12;
//   do 2º ao 12º mês: média aritmética dos meses anteriores × 12). A partir do 13º mês, soma dos 12 meses anteriores.
// - Várias atividades: a RBT12 é a da empresa toda (todas as atividades); cada receita é tributada pela tabela do
//   seu anexo (LC 123, art. 18, §§3º, 4º e 4º-A; Res. CGSN 140, arts. 21 e 25).
// - Fator R: folha dos 12 meses ÷ RBT12 ≥ 28% → Anexo III; abaixo → Anexo V (LC 123, art. 18, §§5º-J e 5º-M;
//   Res. CGSN 140, art. 26). Nos primeiros meses, a folha segue a mesma regra de média do início de atividade.
import { faixaSimples } from '../../tributario/engine/apuracao'
import { ANEXOS_SIMPLES, LIMITE_SIMPLES, SUBLIMITE_ICMS_ISS, type Anexo, type TributoDas } from '../../tributario/engine/tabelas'

/** Anexo da atividade. 'III_V' = serviço sujeito ao Fator R (vai para o III ou o V conforme a folha). */
export type AnexoAtividade = Anexo | 'III_V'

export interface Atividade {
  id: string
  anexo: AnexoAtividade
  descricao: string
}

export interface MesDados {
  /** Receita do mês por atividade (chave = id da atividade). */
  receitas: Record<string, number>
  /** Folha de salários do mês (salários, pró-labore e encargos: INSS patronal e FGTS) — só para o Fator R. */
  folha?: number
  obs?: string
}

export interface Dados {
  /** Início de atividade (AAAA-MM-DD). Vem da data de abertura da Base de Clientes e pode ser alterado. */
  inicio: string
  atividades: Atividade[]
  /** Chave = competência 'AAAA-MM'. */
  meses: Record<string, MesDados>
}

export const NOME_ANEXO: Record<AnexoAtividade, string> = {
  I: ANEXOS_SIMPLES.I.nome,
  II: ANEXOS_SIMPLES.II.nome,
  III: ANEXOS_SIMPLES.III.nome,
  IV: ANEXOS_SIMPLES.IV.nome,
  V: ANEXOS_SIMPLES.V.nome,
  III_V: 'Anexo III ou V — Serviços sujeitos ao Fator R',
}
export const CURTO_ANEXO: Record<AnexoAtividade, string> = { I: 'Anexo I', II: 'Anexo II', III: 'Anexo III', IV: 'Anexo IV', V: 'Anexo V', III_V: 'Anexo III/V' }
export const DESCRICAO_PADRAO: Record<AnexoAtividade, string> = {
  I: 'Revenda de mercadorias',
  II: 'Venda de produtos industrializados',
  III: 'Prestação de serviços',
  IV: 'Prestação de serviços (Anexo IV)',
  V: 'Prestação de serviços (Anexo V)',
  III_V: 'Serviços sujeitos ao Fator R',
}
export const ANEXOS_ATIVIDADE: AnexoAtividade[] = ['I', 'II', 'III', 'IV', 'V', 'III_V']
export const FATOR_R_MINIMO = 0.28
export { LIMITE_SIMPLES, SUBLIMITE_ICMS_ISS }

export type Regra = 'inicio' | 'media' | 'rbt12'
export const NOME_REGRA: Record<Regra, string> = {
  inicio: '1º mês: receita do mês × 12',
  media: 'Média dos meses anteriores × 12',
  rbt12: 'Soma dos 12 meses anteriores',
}

export interface LinhaAtividade {
  atividade: Atividade
  anexoAplicado: Anexo
  receita: number
  faixa: number
  nominal: number
  deduzir: number
  efetiva: number
  imposto: number
  /** Valor de cada tributo no DAS (partilha da faixa, com o ISS limitado a 5%). */
  tributos: Partial<Record<TributoDas, number>>
}

export interface LinhaMes {
  competencia: string
  /** Mês de atividade (1 = mês de início). */
  mes: number
  regra: Regra
  receita: number
  informado: boolean
  /** Meses anteriores que formam a RBT12 (para a memória de cálculo). */
  anteriores: { de: string; ate: string; qtd: number; soma: number } | null
  rbt12: number
  folha: number
  folha12: number | null
  fatorR: number | null
  atividades: LinhaAtividade[]
  imposto: number
  /** Imposto ÷ receita do mês. */
  aliquotaMedia: number
  alertas: string[]
}

export const r2 = (v: number) => Math.round(v * 100) / 100
const soma = (v: number[]) => v.reduce((a, b) => a + b, 0)

export function mesesEntre(a: string, b: string) {
  const [ya, ma] = a.slice(0, 7).split('-').map(Number)
  const [yb, mb] = b.slice(0, 7).split('-').map(Number)
  return (yb - ya) * 12 + (mb - ma)
}

export function somarMeses(comp: string, n: number) {
  const [y, m] = comp.slice(0, 7).split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/**
 * Base acumulada (RBT12 ou folha de 12 meses) do mês de índice i (0 = mês de início),
 * a partir da série mensal desde o início.
 */
export function baseAcumulada(valores: number[], i: number): { valor: number; regra: Regra } {
  if (i === 0) return { valor: (valores[0] ?? 0) * 12, regra: 'inicio' }
  if (i < 12) return { valor: (soma(valores.slice(0, i)) / i) * 12, regra: 'media' }
  return { valor: soma(valores.slice(i - 12, i)), regra: 'rbt12' }
}

export const receitaDoMes = (m: MesDados | undefined, atividades: Atividade[]) => r2(soma(atividades.map((a) => m?.receitas[a.id] ?? 0)))

/**
 * Calcula os meses de `de` a `ate` (competências 'AAAA-MM'). Meses sem faturamento informado entram como zero.
 * A alíquota de cada mês depende só dos meses anteriores, então o mês seguinte já sai projetado.
 */
export function calcular(d: Dados, de: string, ate: string): LinhaMes[] {
  const ini = d.inicio.slice(0, 7)
  if (!ini || !d.atividades.length) return []
  const inicio = mesesEntre(ini, de) < 0 ? ini : de.slice(0, 7)
  const n = mesesEntre(ini, ate) + 1
  if (n <= 0) return []
  const comps = Array.from({ length: n }, (_, k) => somarMeses(ini, k))
  const receitas = comps.map((c) => receitaDoMes(d.meses[c], d.atividades))
  const folhas = comps.map((c) => d.meses[c]?.folha ?? 0)
  const informado = comps.map((c) => {
    const m = d.meses[c]
    return !!m && d.atividades.some((a) => m.receitas[a.id] !== undefined)
  })
  const temFatorR = d.atividades.some((a) => a.anexo === 'III_V')

  const linhas: LinhaMes[] = []
  for (let i = mesesEntre(ini, inicio); i < n; i++) {
    const comp = comps[i]
    const m = d.meses[comp]
    const rb = baseAcumulada(receitas, i)
    const rbt12 = r2(rb.valor)
    const folha12 = temFatorR ? r2(baseAcumulada(folhas, i).valor) : null
    const fatorR = temFatorR ? (rbt12 > 0 ? (folha12 ?? 0) / rbt12 : 0) : null
    const alertas: string[] = []

    const atividades = d.atividades.map((a): LinhaAtividade => {
      const aplicado: Anexo = a.anexo === 'III_V' ? ((fatorR ?? 0) >= FATOR_R_MINIMO ? 'III' : 'V') : a.anexo
      // No 1º mês sem receita, a RBT12 é zero: vale a alíquota nominal da 1ª faixa
      const f = faixaSimples(aplicado, rbt12)
      const receita = m?.receitas[a.id] ?? 0
      const imposto = r2(receita * f.efetiva)
      const tributos = Object.fromEntries(Object.entries(f.partilha).filter(([, p]) => p).map(([t, p]) => [t, r2(receita * f.efetiva * (p as number))]))
      return { atividade: a, anexoAplicado: aplicado, receita, faixa: f.faixa, nominal: f.nominal, deduzir: f.deduzir, efetiva: f.efetiva, imposto, tributos }
    })

    if (rbt12 > LIMITE_SIMPLES) alertas.push('RBT12 acima de R$ 4.800.000,00: verificar a exclusão do Simples Nacional (LC 123, art. 3º, II, e art. 30, IV).')
    else if (rbt12 > SUBLIMITE_ICMS_ISS) alertas.push('RBT12 acima do sublimite de R$ 3.600.000,00: ICMS e ISS passam a ser recolhidos fora do DAS (LC 123, arts. 13-A e 19).')
    const janela = informado.slice(Math.max(0, i - 12), i)
    if (i > 0 && janela.some((x) => !x)) alertas.push('Há meses anteriores sem faturamento informado; foram considerados como zero na RBT12.')
    if (d.atividades.some((a) => a.anexo === 'IV') && atividades.some((x) => x.anexoAplicado === 'IV' && x.receita))
      alertas.push('Anexo IV: a CPP (INSS patronal de 20%) não está no DAS e é recolhida à parte, na GPS/DCTFWeb.')

    const imposto = r2(soma(atividades.map((x) => x.imposto)))
    linhas.push({
      competencia: comp,
      mes: i + 1,
      regra: rb.regra,
      receita: receitas[i],
      informado: informado[i],
      anteriores: i === 0 ? null : (() => {
        const k = Math.max(0, i - 12)
        return { de: comps[k], ate: comps[i - 1], qtd: i - k, soma: r2(soma(receitas.slice(k, i))) }
      })(),
      rbt12,
      folha: folhas[i],
      folha12,
      fatorR,
      atividades,
      imposto,
      aliquotaMedia: receitas[i] > 0 ? imposto / receitas[i] : 0,
      alertas,
    })
  }
  return linhas
}

/** Explicação, em texto, de como a RBT12 do mês foi formada (vai na tela, no Excel e no PDF). */
export function memoriaRbt12(l: LinhaMes) {
  const fmt = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  const ma = (c: string) => `${c.slice(5, 7)}/${c.slice(0, 4)}`
  const a = l.anteriores
  if (l.regra === 'inicio' || !a) return `1º mês de atividade: ${fmt(l.receita)} × 12 = ${fmt(l.rbt12)}`
  if (l.regra === 'media') return `${l.mes}º mês: (${fmt(a.soma)} de ${ma(a.de)} a ${ma(a.ate)} ÷ ${a.qtd} ${a.qtd === 1 ? 'mês' : 'meses'}) × 12 = ${fmt(l.rbt12)}`
  return `Soma das receitas de ${ma(a.de)} a ${ma(a.ate)} = ${fmt(l.rbt12)}`
}

export function dadosVazios(inicio = ''): Dados {
  return { inicio, atividades: [], meses: {} }
}

export function normalizarDados(x: Partial<Dados> | null | undefined, inicioPadrao = ''): Dados {
  return {
    inicio: x?.inicio || inicioPadrao,
    atividades: (x?.atividades ?? []).filter((a) => ANEXOS_ATIVIDADE.includes(a.anexo)),
    meses: x?.meses ?? {},
  }
}

const planalto = (c: string) => `https://www.planalto.gov.br/ccivil_03/${c}`

export const BASE_LEGAL = [
  {
    sigla: 'LC 123/2006, art. 18, caput e §1º',
    texto: 'O valor devido mensalmente é a receita do mês × alíquota efetiva; a RBT12 é a receita bruta acumulada nos 12 meses anteriores ao do período de apuração.',
    url: planalto('leis/lcp/lcp123.htm'),
  },
  {
    sigla: 'LC 123/2006, art. 18, §1º-A',
    texto: 'Alíquota efetiva = (RBT12 × alíquota nominal − parcela a deduzir) ÷ RBT12.',
    url: planalto('leis/lcp/lcp123.htm'),
  },
  {
    sigla: 'LC 123/2006, Anexos I a V (redação da LC 155/2016)',
    texto: 'Faixas de receita, alíquotas nominais, parcelas a deduzir e partilha dos tributos de cada anexo.',
    url: planalto('leis/lcp/lcp155.htm'),
  },
  {
    sigla: 'Res. CGSN 140/2018, art. 22, §2º',
    texto: 'Início de atividade: no 1º mês, a receita do próprio mês × 12; nos 11 meses seguintes, a média aritmética da receita dos meses anteriores × 12.',
    url: 'http://normas.receita.fazenda.gov.br/sijut2consulta/link.action?idAto=92278',
  },
  {
    sigla: 'LC 123/2006, art. 18, §§3º, 4º e 4º-A; Res. CGSN 140/2018, arts. 21 e 25',
    texto: 'Receitas segregadas por atividade: cada parcela é tributada pela tabela do seu anexo, com a faixa definida pela RBT12 total da empresa.',
    url: planalto('leis/lcp/lcp123.htm'),
  },
  {
    sigla: 'LC 123/2006, art. 18, §§5º-J e 5º-M; Res. CGSN 140/2018, art. 26',
    texto: 'Fator R: se a folha de salários dos 12 meses (incluídos pró-labore e encargos) for igual ou maior que 28% da RBT12, o serviço vai para o Anexo III; abaixo disso, para o Anexo V.',
    url: planalto('leis/lcp/lcp123.htm'),
  },
  {
    sigla: 'LC 123/2006, arts. 3º, II, 13-A e 19',
    texto: 'Limite de R$ 4.800.000,00 para o Simples Nacional e sublimite de R$ 3.600.000,00 para ICMS e ISS no DAS.',
    url: planalto('leis/lcp/lcp123.htm'),
  },
]
