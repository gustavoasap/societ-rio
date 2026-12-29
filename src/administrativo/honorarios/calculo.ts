// Controle de Honorários: o valor de cada mês vem do honorário vigente na Base de Clientes.
// Exceções do mês (valor ajustado) e recebimentos ficam em adm_hon_mensal.

export interface ClienteHon {
  id: string
  codigo: number
  razao_social: string
  nome_fantasia: string | null
  cnpj: string | null
  responsavel: string | null
  status: 'pendente' | 'assinado' | 'encerrado'
  data_inicio_servicos: string | null
  carencia_meses: number | null
  data_abertura?: string | null
  /** Parceiro que indicou o cliente (Base de Clientes) */
  parceiro_id?: string | null
  sem_honorario: boolean
  sem_honorario_motivo: string | null
  /** Data da baixa (inativo): o cliente entra no controle até esse mês, inclusive */
  data_encerramento?: string | null
  /** Cliente suspenso (Base de Clientes): continua no controle, mas em aba separada */
  suspenso_em?: string | null
  suspenso_motivo?: string | null
}

export interface HonorarioBase {
  cliente_id: string
  valor: number
  vigencia_inicio: string
  vigencia_fim: string | null
  dia_vencimento: number | null
}

export interface Mensal {
  cliente_id: string
  competencia: string
  valor_ajustado: number | null
  motivo_ajuste: string | null
  recebido_em: string | null
  valor_recebido: number | null
  origem: 'manual' | 'extrato' | null
  extrato_id: string | null
  extrato_descricao: string | null
  observacao: string | null
  /** Lançado como perda (não será recebido): sai do em aberto e da inadimplência */
  perda_em?: string | null
  perda_motivo?: string | null
}

export interface ConfigHon {
  inicio: string
  dia_vencimento: number
  vence_mes_seguinte: boolean
  /** Tarifa cobrada por boleto (o crédito no extrato vem com o honorário menos a tarifa) */
  tarifa_boleto: number
  /** Inadimplência automática só a partir desta competência (antes: planilha importada do sistema) */
  inadimplencia_desde: string
}

export type Situacao = 'recebido' | 'parcial' | 'vencido' | 'a_vencer' | 'isento' | 'caucao' | 'perda'

export const SITUACOES: Record<Situacao, { label: string; pill: string }> = {
  recebido: { label: 'Recebido', pill: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  parcial: { label: 'Recebido parcial', pill: 'border-orange-200 bg-orange-50 text-orange-700' },
  vencido: { label: 'Vencido', pill: 'border-rose-200 bg-rose-50 text-rose-700' },
  a_vencer: { label: 'A vencer', pill: 'border-amber-200 bg-amber-50 text-amber-700' },
  isento: { label: 'Sem cobrança', pill: 'border-slate-200 bg-slate-100 text-slate-600' },
  caucao: { label: 'Pago pelo caução', pill: 'border-sky-200 bg-sky-50 text-sky-700' },
  perda: { label: 'Perda', pill: 'border-slate-300 bg-slate-200 text-slate-700' },
}

export interface Linha {
  cliente: ClienteHon
  /** AAAA-MM */
  competencia: string
  /** Honorário da base no mês (null = sem honorário cadastrado) */
  base: number | null
  /** Valor a receber no mês (ajustado ou o da base) */
  valor: number
  ajustado: boolean
  /** Mês pago pelo parceiro (ex.: Way Group, parcela 2 de 6) */
  parceiro: ParceiroDoMes | null
  vencimento: string
  mensal: Mensal | null
  recebido: number
  aberto: number
  /** Valor lançado como perda (o que faltava receber quando foi marcado) */
  perda: number
  situacao: Situacao
}

export const mesDe = (iso: string) => iso.slice(0, 7)

export const competenciaDe = (mes: string) => `${mes}-01`

/** Último dia do mês (AAAA-MM-DD). */
export function ultimoDiaDoMes(mes: string) {
  const [a, m] = mes.split('-').map(Number)
  return `${mes}-${String(new Date(a, m, 0).getDate()).padStart(2, '0')}`
}

/**
 * 1º mês sem honorário de um cliente suspenso: o mês da suspensão; suspenso no último dia do mês,
 * o mês ainda é cobrado e a suspensão vale a partir do seguinte (ex.: suspenso em 30/11 → para de cobrar em dezembro).
 */
export function mesInicioSuspensao(suspensoEm: string) {
  const mes = mesDe(suspensoEm)
  return suspensoEm.slice(0, 10) === ultimoDiaDoMes(mes) ? somarMes(mes, 1) : mes
}

/** Cliente suspenso não gera honorário a partir do mês da suspensão; ao reativar, esses meses voltam a ser cobrados. */
export const suspensoNoMes = (c: Pick<ClienteHon, 'suspenso_em'>, mes: string) => !!c.suspenso_em && mes >= mesInicioSuspensao(c.suspenso_em)
export const chaveMensal = (clienteId: string, mes: string) => `${clienteId}|${mes}`

export function somarMes(mes: string, n: number) {
  const [a, m] = mes.split('-').map(Number)
  const d = new Date(a, m - 1 + n, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function mesHoje(hoje = new Date()) {
  return `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`
}

export function hojeIso(hoje = new Date()) {
  return `${mesHoje(hoje)}-${String(hoje.getDate()).padStart(2, '0')}`
}

/** Meses de `de` até `ate` (inclusive), AAAA-MM. */
export function mesesEntre(de: string, ate: string) {
  const r: string[] = []
  for (let m = de; m <= ate && r.length < 600; m = somarMes(m, 1)) r.push(m)
  return r
}

/** Honorário vigente no mês (o mais recente que já começou e ainda não terminou). */
export function honorarioDoMes(hons: HonorarioBase[], mes: string) {
  let atual: HonorarioBase | null = null
  for (const h of hons) {
    if (mesDe(h.vigencia_inicio) > mes) continue
    if (h.vigencia_fim && mesDe(h.vigencia_fim) < mes) continue
    if (!atual || h.vigencia_inicio > atual.vigencia_inicio) atual = h
  }
  return atual
}

/** Período em que o parceiro paga a mensalidade do cliente. */
export interface PeriodoParceiro {
  id: string
  cliente_id: string
  parceiro_id: string
  /** Primeiro dia da primeira competência */
  inicio: string
  meses: number
  observacao: string | null
}

export interface ParceiroDoMes {
  periodoId: string
  parceiroId: string
  nome: string
  parcela: number
  total: number
}

/** Último mês (AAAA-MM) do período pago pelo parceiro. */
export const fimPeriodo = (p: Pick<PeriodoParceiro, 'inicio' | 'meses'>) => somarMes(mesDe(p.inicio), p.meses - 1)

/** Parceiro responsável pela mensalidade no mês, com a parcela (ex.: 2 de 6). */
export function parceiroDoMes(periodos: PeriodoParceiro[], mes: string, nomes: Map<string, string>): ParceiroDoMes | null {
  for (const p of periodos) {
    const ini = mesDe(p.inicio)
    if (mes < ini || mes > fimPeriodo(p)) continue
    const [a1, m1] = ini.split('-').map(Number)
    const [a2, m2] = mes.split('-').map(Number)
    return { periodoId: p.id, parceiroId: p.parceiro_id, nome: nomes.get(p.parceiro_id) ?? 'Parceiro', parcela: (a2 - a1) * 12 + (m2 - m1) + 1, total: p.meses }
  }
  return null
}

// ---------------------------------------------------------------------------
// Condições de início (planos de isenção do parceiro e caução)
// ---------------------------------------------------------------------------

/** Plano de isenção de um parceiro (ex.: Way Group - 3 meses). Vale só para os clientes daquele parceiro. */
export interface PlanoParceiro {
  id: string
  parceiro_id: string
  nome: string
  meses: number
  ativo: boolean
}

/** Condição de início do cliente: plano do parceiro ou, com plano_id nulo, sem cobertura (caução). */
export interface CondicaoCliente {
  cliente_id: string
  plano_id: string | null
  observacao: string | null
}

/** Aberto deste dia em diante, a mensalidade começa no mês seguinte ao da abertura. */
export const DIA_CORTE = 20

/** 1º mês (AAAA-MM) com mensalidade: o da abertura, ou o seguinte se aberto do dia 20 ao fim do mês. */
export function primeiroMesDevido(dataAbertura: string) {
  const mes = mesDe(dataAbertura)
  return Number(dataAbertura.slice(8, 10)) >= DIA_CORTE ? somarMes(mes, 1) : mes
}

export interface CondicaoResolvida {
  /** 1º mês com mensalidade (AAAA-MM) */
  primeiroMes: string
  plano: PlanoParceiro | null
  /** Período pago pelo parceiro (null = sem cobertura) */
  periodo: PeriodoParceiro | null
  /** Mês pago pelo caução (sem cobertura) */
  mesCaucao: string | null
  /** 1º mês em que o cliente paga */
  clientePagaDe: string
}

/** Aplica a regra do dia 20 e o plano à data de abertura. null = sem data de abertura (não dá para calcular). */
export function resolverCondicao(cond: CondicaoCliente, plano: PlanoParceiro | null, dataAbertura: string | null | undefined): CondicaoResolvida | null {
  if (!dataAbertura) return null
  const primeiroMes = primeiroMesDevido(dataAbertura)
  if (cond.plano_id && plano) {
    const periodo: PeriodoParceiro = {
      id: `cond:${cond.cliente_id}`,
      cliente_id: cond.cliente_id,
      parceiro_id: plano.parceiro_id,
      inicio: competenciaDe(primeiroMes),
      meses: plano.meses,
      observacao: plano.nome,
    }
    return { primeiroMes, plano, periodo, mesCaucao: null, clientePagaDe: somarMes(primeiroMes, plano.meses) }
  }
  return { primeiroMes, plano: null, periodo: null, mesCaucao: primeiroMes, clientePagaDe: somarMes(primeiroMes, 1) }
}

/**
 * Condições de todos os clientes: a condição resolvida de cada um e os períodos do parceiro,
 * já juntando os cadastrados à mão (adm_hon_parceiro) com os que vêm do plano.
 */
export function montarCondicoes(
  clientes: Pick<ClienteHon, 'id' | 'data_abertura'>[],
  condicoes: CondicaoCliente[],
  planos: PlanoParceiro[],
  periodosManuais: PeriodoParceiro[],
) {
  const planoPorId = new Map(planos.map((p) => [p.id, p]))
  const abertura = new Map(clientes.map((c) => [c.id, c.data_abertura ?? null]))
  const porCliente = new Map<string, CondicaoResolvida>()
  const periodos = new Map<string, PeriodoParceiro[]>()
  for (const p of periodosManuais) periodos.set(p.cliente_id, [...(periodos.get(p.cliente_id) ?? []), p])
  for (const c of condicoes) {
    const r = resolverCondicao(c, c.plano_id ? (planoPorId.get(c.plano_id) ?? null) : null, abertura.get(c.cliente_id))
    if (!r) continue
    porCliente.set(c.cliente_id, r)
    // O período cadastrado à mão tem prioridade (vem antes na lista)
    if (r.periodo) periodos.set(c.cliente_id, [...(periodos.get(c.cliente_id) ?? []), r.periodo])
  }
  return { porCliente, periodos }
}

export function vencimentoDe(mes: string, dia: number, mesSeguinte: boolean) {
  const m = mesSeguinte ? somarMes(mes, 1) : mes
  const [a, mm] = m.split('-').map(Number)
  const ultimo = new Date(a, mm, 0).getDate()
  return `${m}-${String(Math.min(Math.max(1, dia), ultimo)).padStart(2, '0')}`
}

const centavos = (v: number) => Math.round(v * 100) / 100

/** Inativo (baixa na Base de Clientes) entra no controle até o mês da baixa, inclusive. */
export const ativoNoMes = (c: Pick<ClienteHon, 'status' | 'data_encerramento'>, mes: string) =>
  c.status !== 'encerrado' || (!!c.data_encerramento && mes <= mesDe(c.data_encerramento))

/** Linha do controle de um cliente num mês (null = sem honorário a controlar). Inativo só até o mês da baixa. */
export function linhaDoMes(
  c: ClienteHon,
  hons: HonorarioBase[],
  mensal: Mensal | null,
  mes: string,
  cfg: ConfigHon,
  hoje: string,
  parceiro: ParceiroDoMes | null = null,
  condicao: CondicaoResolvida | null = null,
): Linha | null {
  if (!ativoNoMes(c, mes)) return null
  const h = honorarioDoMes(hons, mes)
  const ajustado = mensal?.valor_ajustado !== null && mensal?.valor_ajustado !== undefined
  if (!h && !ajustado && !mensal?.recebido_em) return null
  // Antes do 1º mês devido (aberto do dia 20 em diante: o mês de abertura não conta) não há mensalidade
  // Antes do início dos serviços (Base de Clientes) não há mensalidade
  if (c.data_inicio_servicos && mes < mesDe(c.data_inicio_servicos) && !ajustado && !mensal?.recebido_em) return null
  // Sem condição cadastrada, vale a regra do dia 20 sobre a data de abertura
  const primeiro = condicao?.primeiroMes ?? (c.data_abertura ? primeiroMesDevido(c.data_abertura) : null)
  if (primeiro && mes < primeiro && !ajustado && !mensal?.recebido_em) return null
  const base = h ? Number(h.valor) : null
  const valor = centavos(ajustado ? Number(mensal!.valor_ajustado) : (base ?? 0))
  // Sem cobertura: o caução pago na abertura é a 1ª mensalidade
  const peloCaucao = !!condicao?.mesCaucao && condicao.mesCaucao === mes && !mensal?.recebido_em && valor > 0
  const recebido = mensal?.recebido_em ? centavos(mensal.valor_recebido !== null ? Number(mensal.valor_recebido) : valor) : peloCaucao ? valor : 0
  const falta = centavos(Math.max(0, valor - recebido))
  const perda = mensal?.perda_em && falta > 0 ? falta : 0
  const aberto = perda ? 0 : falta
  const vencimento = vencimentoDe(mes, h?.dia_vencimento ?? cfg.dia_vencimento, cfg.vence_mes_seguinte)
  let situacao: Situacao
  if (perda) situacao = 'perda'
  else if (mensal?.recebido_em) situacao = aberto > 0 ? 'parcial' : 'recebido'
  else if (peloCaucao) situacao = 'caucao'
  else if (valor === 0) situacao = 'isento'
  else situacao = vencimento < hoje ? 'vencido' : 'a_vencer'
  return { cliente: c, competencia: mes, base, valor, ajustado, parceiro, vencimento, mensal, recebido, aberto, perda, situacao }
}

/** Em atraso: tem valor em aberto e o vencimento já passou. */
export const emAtraso = (l: Linha, hoje: string) => l.aberto > 0 && l.vencimento < hoje

export function diasEntre(de: string, ate: string) {
  return Math.round((Date.parse(`${ate}T12:00:00`) - Date.parse(`${de}T12:00:00`)) / 86_400_000)
}

export interface Inadimplente {
  cliente: ClienteHon
  linhas: Linha[]
  /** Em aberto + perdas (quando consideradas) */
  total: number
  /** Parte do total lançada como perda */
  perda: number
  maisAntigo: string
  diasAtraso: number
}

/** Valor que conta na inadimplência: o em aberto ou, se lançado como perda, o valor da perda. */
export const valorInad = (l: Linha) => (l.situacao === 'perda' ? l.perda : l.aberto)

/** comPerdas: os meses lançados como perda (vencidos) também entram, com o valor da perda. */
export function inadimplentes(linhas: Linha[], hoje: string, desde?: string, comPerdas = false): Inadimplente[] {
  const porCliente = new Map<string, Linha[]>()
  const de = desde ? mesDe(desde) : ''
  for (const l of linhas) {
    const conta = emAtraso(l, hoje) || (comPerdas && l.situacao === 'perda' && l.vencimento < hoje)
    if (conta && !l.parceiro && l.competencia >= de) porCliente.set(l.cliente.id, [...(porCliente.get(l.cliente.id) ?? []), l])
  }
  return [...porCliente.values()]
    .map((ls) => {
      const ord = [...ls].sort((a, b) => a.competencia.localeCompare(b.competencia))
      return {
        cliente: ord[0].cliente,
        linhas: ord,
        total: centavos(ord.reduce((s, l) => s + valorInad(l), 0)),
        perda: centavos(ord.reduce((s, l) => s + (l.situacao === 'perda' ? l.perda : 0), 0)),
        maisAntigo: ord[0].vencimento,
        diasAtraso: diasEntre(ord[0].vencimento, hoje),
      }
    })
    .sort((a, b) => b.total - a.total)
}

export interface ResumoMes {
  competencia: string
  previsto: number
  recebido: number
  aberto: number
  atrasado: number
  /** Lançado como perda no mês */
  perda: number
}

export function resumoDoMes(linhas: Linha[], mes: string, hoje: string): ResumoMes {
  const r = { competencia: mes, previsto: 0, recebido: 0, aberto: 0, atrasado: 0, perda: 0 }
  for (const l of linhas) {
    if (l.competencia !== mes) continue
    r.previsto += l.valor
    r.recebido += l.recebido
    r.aberto += l.aberto
    r.perda += l.perda
    if (emAtraso(l, hoje)) r.atrasado += l.aberto
  }
  return {
    competencia: mes,
    previsto: centavos(r.previsto),
    recebido: centavos(r.recebido),
    aberto: centavos(r.aberto),
    atrasado: centavos(r.atrasado),
    perda: centavos(r.perda),
  }
}

/** Honorário em aberto importado da planilha do sistema (antes do controle automático). */
export interface InadImportada {
  id: string
  cliente_id: string
  vencimento: string | null
  competencia: string | null
  valor: number
  descricao: string | null
}

/** Meses de atraso mínimos (sem contar o mês atual) para sugerir a suspensão do cliente. */
export const MESES_PARA_SUSPENDER = 2

export interface SugestaoSuspensao {
  clienteId: string
  /** Meses em atraso (AAAA-MM), sem o mês atual: controle automático + planilha importada */
  meses: string[]
  /** Último mês em atraso (sem o atual) */
  ultimoMes: string
  /** Data da suspensão: último dia do último mês em atraso */
  data: string
}

/**
 * Clientes com 2 meses ou mais em atraso, sem contar o mês atual (junta o controle automático e a
 * planilha importada). A suspensão sugerida é o último dia do último mês em atraso: esse mês continua
 * devido e, do mês seguinte em diante, o cliente sai do controle de honorários do mês.
 */
export function sugestoesSuspensao(
  inad: Inadimplente[],
  importadas: Pick<InadImportada, 'cliente_id' | 'competencia' | 'vencimento'>[],
  mesAtual: string,
  minimo = MESES_PARA_SUSPENDER,
): Map<string, SugestaoSuspensao> {
  const meses = new Map<string, Set<string>>()
  const add = (id: string, mes: string) => {
    if (mes >= mesAtual) return
    const s = meses.get(id) ?? new Set<string>()
    s.add(mes)
    meses.set(id, s)
  }
  for (const i of inad) for (const l of i.linhas) add(i.cliente.id, l.competencia)
  for (const x of importadas) {
    const ref = x.competencia ?? x.vencimento
    if (ref) add(x.cliente_id, mesDe(ref))
  }
  const r = new Map<string, SugestaoSuspensao>()
  for (const [id, s] of meses) {
    if (s.size < minimo) continue
    const ms = [...s].sort()
    const ultimoMes = ms[ms.length - 1]
    r.set(id, { clienteId: id, meses: ms, ultimoMes, data: ultimoDiaDoMes(ultimoMes) })
  }
  return r
}
