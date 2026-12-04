// Fluxo de Caixa - Receitas e Despesas: motor de cálculo (sem tela e sem banco).
//
// Junta num só fluxo, por conta e por data de caixa:
//   - realizado: lançamentos manuais, honorários recebidos (Controle de Honorários) e cauções/taxas/certificados (Caução);
//   - previsto: vencimentos das despesas/receitas recorrentes ainda não baixados, honorários a receber
//     (honorário cadastrado × fator de recebimento), DAS do Simples Nacional e ISS fixo, e as simulações.
// Daí saem a projeção mês a mês (agrupável em bimestre, trimestre, semestre e ano), o caixa livre,
// os indicadores, a saúde financeira e os pontos de atenção.
//
// Base legal das provisões (ver BASE_LEGAL no fim do arquivo):
//   - DAS: LC 123/2006, art. 18 (receita do mês × alíquota efetiva pela RBT12), Anexo III para serviços contábeis
//     (art. 18, §5º-B, XIV), vencimento no dia 20 do mês seguinte (art. 21, III).
//   - ISS fixo de escritório contábil no Simples: art. 18, §22-A (valor fixo pela lei municipal, fora do DAS).
//   - Contratação CLT no Anexo III: CPP dentro do DAS (art. 13, VI), sem INSS patronal à parte; FGTS de 8%
//     (Lei 8.036/1990, art. 15); 13º (Lei 4.090/1962); férias + 1/3 (CF, art. 7º, XVII; CLT, arts. 129 a 145).
import { calcular, type Dados as DadosSimples } from '../../fiscal/simples/calculo'
import type { Anexo } from '../../tributario/engine/tabelas'

// ---------------------------------------------------------------------------
// Tipos (espelham as tabelas fc_*)
// ---------------------------------------------------------------------------

export type Periodicidade = 'unica' | 'mensal' | 'bimestral' | 'trimestral' | 'semestral' | 'anual' | 'parcelada'

export const PERIODICIDADES: { value: Periodicidade; label: string; meses: number }[] = [
  { value: 'mensal', label: 'Mensal (recorrente)', meses: 1 },
  { value: 'bimestral', label: 'Bimestral', meses: 2 },
  { value: 'trimestral', label: 'Trimestral', meses: 3 },
  { value: 'semestral', label: 'Semestral', meses: 6 },
  { value: 'anual', label: 'Anual', meses: 12 },
  { value: 'parcelada', label: 'Parcelada (N vezes)', meses: 1 },
  { value: 'unica', label: 'Única', meses: 0 },
]

export interface Conta {
  id: string
  nome: string
  banco: string | null
  finalidade: 'administrativa' | 'operacional'
  descricao: string | null
  saldo_inicial: number
  data_saldo_inicial: string | null
  cor: string | null
  ordem: number
  ativo: boolean
}

export interface Categoria {
  id: string
  nome: string
  tipo: 'receita' | 'despesa'
  grupo: string
  fixa: boolean
  operacional: boolean
  orcamento_mensal: number | null
  chave: string | null
  ordem: number
  ativo: boolean
}

export interface Recorrencia {
  id: string
  tipo: 'receita' | 'despesa'
  descricao: string
  categoria_id: string | null
  conta_id: string | null
  fornecedor: string | null
  valor: number
  periodicidade: Periodicidade
  parcelas: number | null
  primeiro_vencimento: string
  fim: string | null
  reajuste_pct: number
  ativo: boolean
  observacao: string | null
}

export interface Lancamento {
  id: string
  tipo: 'entrada' | 'saida' | 'transferencia'
  conta_id: string
  conta_destino_id: string | null
  data: string
  valor: number
  descricao: string
  categoria_id: string | null
  recorrencia_id: string | null
  ocorrencia: string | null
  competencia: string | null
  origem: 'manual' | 'recorrencia' | 'ajuste_saldo'
  observacao: string | null
}

export interface ConfigFluxo {
  inicio_atividade: string
  anexo: Anexo
  iss_fixo: boolean
  iss_fixo_valor: number
  dia_das: number
  reserva_meses: number
  conta_honorarios_id: string | null
  conta_caucao_id: string | null
  fator_recebimento: number | null
  fator_faturamento: number | null
  cen_pess_receita: number
  cen_pess_despesa: number
  cen_otim_crescimento: number
  horizonte_meses: number
}

export type TipoItemSimulacao = 'contratacao_clt' | 'contratacao_pj' | 'despesa' | 'receita' | 'aporte' | 'retirada' | 'pagamento'

export const TIPOS_SIMULACAO: { value: TipoItemSimulacao; label: string; recorrente: boolean; entrada: boolean }[] = [
  { value: 'contratacao_clt', label: 'Contratação CLT (salário)', recorrente: true, entrada: false },
  { value: 'contratacao_pj', label: 'Contratação PJ / estagiário', recorrente: true, entrada: false },
  { value: 'despesa', label: 'Nova despesa mensal', recorrente: true, entrada: false },
  { value: 'receita', label: 'Nova receita mensal (ex.: novos clientes)', recorrente: true, entrada: true },
  { value: 'pagamento', label: 'Pagamento único (compra, quitação)', recorrente: false, entrada: false },
  { value: 'retirada', label: 'Retirada / distribuição aos sócios', recorrente: false, entrada: false },
  { value: 'aporte', label: 'Aporte dos sócios', recorrente: false, entrada: true },
]

export interface ItemSimulacao {
  id: string
  tipo: TipoItemSimulacao
  descricao: string
  /** Salário (CLT), valor mensal ou valor único. */
  valor: number
  /** Primeiro mês (AAAA-MM). */
  inicio: string
  /** Quantidade de meses (recorrentes); null = sem fim. Itens únicos ignoram. */
  meses: number | null
  /** Benefícios mensais (VT, VR, plano) — só CLT. */
  beneficios?: number
}

export interface Simulacao {
  id: string
  nome: string
  itens: ItemSimulacao[]
  ativa: boolean
}

/** Honorários de um mês (vem do Controle de Honorários). */
export interface HonorarioMes {
  mes: string
  /** Honorário cadastrado (a receber) dos clientes ativos. */
  previsto: number
  recebido: number
  clientes: number
  /** Valor vencido e não recebido (das competências já controladas). */
  vencido: number
}

/** Recebimento de honorário com data (entra como realizado na conta de honorários). */
export interface RecebimentoHon {
  data: string
  valor: number
  competencia: string
  cliente: string
}

/** Movimento de caixa de caução (taxa e certificado como saída). */
export interface MovimentoCaucao {
  id: string
  data: string
  tipo: 'caucao' | 'taxa' | 'certificado'
  valor: number
  descricao: string
}

/** Nota emitida (faturamento). */
export interface NotaFat {
  data_emissao: string
  valor_total: number
  status: string
  cliente_id: string | null
  cnpj: string | null
  cliente_nome: string
}

export interface DadosFluxo {
  hoje: string
  contas: Conta[]
  categorias: Categoria[]
  recorrencias: Recorrencia[]
  lancamentos: Lancamento[]
  honorarios: HonorarioMes[]
  recebimentos: RecebimentoHon[]
  caucoes: MovimentoCaucao[]
  /** Saldo de cauções recebidos que ainda aguardam taxa/certificado (dinheiro dos clientes). */
  caucoesComprometido: number
  notas: NotaFat[]
  config: ConfigFluxo
  /** Competência a partir da qual o Controle de Honorários registra os recebimentos (fatores automáticos). */
  inicioRecebimentos: string
  simulacoes: Simulacao[]
}

export type Origem = 'lancamento' | 'honorarios' | 'caucao' | 'recorrencia' | 'honorarios_previstos' | 'das' | 'iss_fixo' | 'simulacao'

export const ROTULO_ORIGEM: Record<Origem, string> = {
  lancamento: 'Lançamento',
  honorarios: 'Honorários recebidos',
  caucao: 'Caução',
  recorrencia: 'Recorrente',
  honorarios_previstos: 'Honorários a receber',
  das: 'DAS',
  iss_fixo: 'ISS fixo',
  simulacao: 'Simulação',
}

export interface Movimento {
  id: string
  /** Data de caixa (AAAA-MM-DD). */
  data: string
  conta_id: string | null
  /** +1 entra na conta; −1 sai. */
  sinal: 1 | -1
  valor: number
  categoria_id: string | null
  descricao: string
  origem: Origem
  realizado: boolean
  transferencia?: boolean
  /** Previsto com vencimento já passado e ainda não baixado (fica no mês atual). */
  atrasado?: boolean
  vencimento?: string
  recorrencia_id?: string
  competencia?: string
  lancamento_id?: string
}

// ---------------------------------------------------------------------------
// Datas
// ---------------------------------------------------------------------------

export const r2 = (v: number) => Math.round(v * 100) / 100
const soma = (v: number[]) => v.reduce((a, b) => a + b, 0)
export const mesDe = (iso: string) => iso.slice(0, 7)

export function somarMes(mes: string, n: number) {
  const [a, m] = mes.slice(0, 7).split('-').map(Number)
  const d = new Date(Date.UTC(a, m - 1 + n, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export function diferencaMeses(de: string, ate: string) {
  const [a1, m1] = de.slice(0, 7).split('-').map(Number)
  const [a2, m2] = ate.slice(0, 7).split('-').map(Number)
  return (a2 - a1) * 12 + (m2 - m1)
}

export function mesesEntre(de: string, ate: string) {
  const r: string[] = []
  for (let m = de; m <= ate && r.length < 600; m = somarMes(m, 1)) r.push(m)
  return r
}

/** Data no mês com o dia limitado ao último dia (31 → 28/29/30). */
export function diaNoMes(mes: string, dia: number) {
  const [a, m] = mes.split('-').map(Number)
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate()
  return `${mes}-${String(Math.min(Math.max(1, dia), ultimo)).padStart(2, '0')}`
}

export const ultimoDia = (mes: string) => diaNoMes(mes, 31)

// ---------------------------------------------------------------------------
// Recorrências
// ---------------------------------------------------------------------------

export interface Ocorrencia {
  /** Vencimento (AAAA-MM-DD). */
  data: string
  valor: number
  /** Número da ocorrência (1, 2, ...). */
  n: number
  /** Total de parcelas (só parcelada/única). */
  total: number | null
}

/** Vencimentos de uma recorrência até `ate` (inclusive). Reajuste anual a cada 12 meses do primeiro vencimento. */
export function ocorrencias(r: Pick<Recorrencia, 'valor' | 'periodicidade' | 'parcelas' | 'primeiro_vencimento' | 'fim' | 'reajuste_pct'>, ate: string): Ocorrencia[] {
  const passo = PERIODICIDADES.find((p) => p.value === r.periodicidade)?.meses ?? 1
  const dia = Number(r.primeiro_vencimento.slice(8, 10))
  const inicio = mesDe(r.primeiro_vencimento)
  const total = r.periodicidade === 'unica' ? 1 : r.periodicidade === 'parcelada' ? Math.max(1, r.parcelas ?? 1) : null
  const res: Ocorrencia[] = []
  for (let n = 1; n <= 600; n++) {
    if (total !== null && n > total) break
    const mes = somarMes(inicio, (n - 1) * passo)
    const data = diaNoMes(mes, dia)
    if (data > ate) break
    if (r.fim && data > r.fim) break
    const anos = Math.floor(((n - 1) * passo) / 12)
    const fator = r.reajuste_pct ? Math.pow(1 + r.reajuste_pct / 100, anos) : 1
    res.push({ data, valor: r2(r.valor * fator), n, total })
    if (passo === 0) break
  }
  return res
}

/** Valor mensal equivalente (ex.: anual de 1.200 = 100/mês). Única entra como zero. */
export function valorMensalEquivalente(r: Pick<Recorrencia, 'valor' | 'periodicidade'>) {
  const p = PERIODICIDADES.find((x) => x.value === r.periodicidade)?.meses ?? 0
  if (r.periodicidade === 'parcelada') return r.valor
  return p ? r2(r.valor / p) : 0
}

// ---------------------------------------------------------------------------
// Encargos de contratação (Simples Nacional)
// ---------------------------------------------------------------------------

export interface CustoContratacao {
  salario: number
  fgts: number
  decimoTerceiro: number
  ferias: number
  fgtsProvisoes: number
  inssPatronal: number
  beneficios: number
  total: number
  /** Total ÷ salário. */
  fator: number
}

/**
 * Custo mensal de um empregado CLT, com 13º e férias + 1/3 provisionados mês a mês (1/12 cada).
 * No Simples, Anexos I a III e V, a CPP está no DAS (LC 123, art. 13, VI): sem INSS patronal à parte.
 * No Anexo IV a CPP (20%) é recolhida fora do DAS (art. 18, §5º-C); RAT/terceiros não entram aqui.
 */
export function custoClt(salario: number, beneficios = 0, anexo: Anexo = 'III'): CustoContratacao {
  const fgts = salario * 0.08
  const decimoTerceiro = salario / 12
  const ferias = (salario / 12) * (4 / 3)
  const fgtsProvisoes = (decimoTerceiro + ferias) * 0.08
  const inssPatronal = anexo === 'IV' ? (salario + decimoTerceiro + ferias) * 0.2 : 0
  const total = salario + fgts + decimoTerceiro + ferias + fgtsProvisoes + inssPatronal + beneficios
  return {
    salario: r2(salario),
    fgts: r2(fgts),
    decimoTerceiro: r2(decimoTerceiro),
    ferias: r2(ferias),
    fgtsProvisoes: r2(fgtsProvisoes),
    inssPatronal: r2(inssPatronal),
    beneficios: r2(beneficios),
    total: r2(total),
    fator: salario > 0 ? (total - beneficios) / salario : 0,
  }
}

// ---------------------------------------------------------------------------
// Faturamento, fatores e DAS
// ---------------------------------------------------------------------------

export const notaValida = (n: Pick<NotaFat, 'status'>) => /sucesso|emitida|autorizada/i.test(n.status) && !/falha|cancel/i.test(n.status)

/** Faturamento (NFS-e emitidas) por mês. */
export function faturamentoPorMes(notas: NotaFat[]) {
  const m = new Map<string, number>()
  for (const n of notas) if (notaValida(n)) m.set(mesDe(n.data_emissao), r2((m.get(mesDe(n.data_emissao)) ?? 0) + Number(n.valor_total)))
  return m
}

export interface Fatores {
  recebimento: number
  faturamento: number
  recebimentoAuto: number | null
  faturamentoAuto: number | null
  /** Meses usados no cálculo automático. */
  meses: string[]
}

/**
 * Quanto do honorário cadastrado de fato vira nota e vira dinheiro, pelos últimos 3 meses fechados
 * em que o Controle de Honorários já registra os recebimentos. A configuração pode fixar outro valor.
 */
export function calcularFatores(d: Pick<DadosFluxo, 'honorarios' | 'notas' | 'config' | 'hoje' | 'inicioRecebimentos'>): Fatores {
  const atual = mesDe(d.hoje)
  const fat = faturamentoPorMes(d.notas)
  const meses = d.honorarios
    .filter((h) => h.mes < atual && h.mes >= mesDe(d.inicioRecebimentos) && h.previsto > 0)
    .map((h) => h.mes)
    .sort()
    .slice(-3)
  const prev = soma(meses.map((m) => d.honorarios.find((h) => h.mes === m)?.previsto ?? 0))
  const rec = soma(meses.map((m) => d.honorarios.find((h) => h.mes === m)?.recebido ?? 0))
  const fa = soma(meses.map((m) => fat.get(m) ?? 0))
  const recebimentoAuto = prev > 0 ? rec / prev : null
  const faturamentoAuto = prev > 0 && fa > 0 ? fa / prev : null
  return {
    recebimento: d.config.fator_recebimento ?? recebimentoAuto ?? 1,
    faturamento: d.config.fator_faturamento ?? faturamentoAuto ?? recebimentoAuto ?? 1,
    recebimentoAuto,
    faturamentoAuto,
    meses,
  }
}

export interface LinhaDas {
  competencia: string
  vencimento: string
  /** Faturamento usado (NFs emitidas ou projeção). */
  receita: number
  projetada: boolean
  rbt12: number
  aliquota: number
  das: number
  /** Parte do ISS retirada do DAS (ISS fixo). */
  issRetirado: number
}

/**
 * DAS de cada competência: faturamento das NFs (meses passados) ou projeção (honorário previsto × fator de
 * faturamento). No mês atual vale o maior entre as notas já emitidas e a projeção.
 */
export function calcularDas(d: DadosFluxo, ate: string, fatores = calcularFatores(d)): LinhaDas[] {
  const ini = mesDe(d.config.inicio_atividade)
  if (!ini || ate < ini) return []
  const atual = mesDe(d.hoje)
  const fat = faturamentoPorMes(d.notas)
  const prev = new Map(d.honorarios.map((h) => [h.mes, h.previsto]))
  const projetada = new Map<string, boolean>()
  const dados: DadosSimples = { inicio: `${ini}-01`, atividades: [{ id: 'a', anexo: d.config.anexo, descricao: 'Serviços contábeis' }], meses: {} }
  for (const m of mesesEntre(ini, ate)) {
    const real = fat.get(m) ?? 0
    const proj = r2((prev.get(m) ?? 0) * fatores.faturamento)
    const usar = m < atual ? real : m === atual ? Math.max(real, proj) : proj
    projetada.set(m, m > atual || (m === atual && proj > real))
    dados.meses[m] = { receitas: { a: usar } }
  }
  return calcular(dados, ini, ate).map((l) => {
    const iss = d.config.iss_fixo ? r2(l.atividades.reduce((s, a) => s + (a.tributos.ISS ?? 0), 0)) : 0
    return {
      competencia: l.competencia,
      vencimento: diaNoMes(somarMes(l.competencia, 1), d.config.dia_das),
      receita: l.receita,
      projetada: projetada.get(l.competencia) ?? false,
      rbt12: l.rbt12,
      aliquota: l.receita > 0 ? (l.imposto - iss) / l.receita : 0,
      das: r2(l.imposto - iss),
      issRetirado: iss,
    }
  })
}

// ---------------------------------------------------------------------------
// Movimentos
// ---------------------------------------------------------------------------

const catPorChave = (d: Pick<DadosFluxo, 'categorias'>, chave: string) => d.categorias.find((c) => c.chave === chave)?.id ?? null

/** Data a partir da qual cada conta é controlada aqui (o saldo inicial já inclui o que veio antes). */
function baseConta(d: Pick<DadosFluxo, 'contas'>, contaId: string | null) {
  return d.contas.find((c) => c.id === contaId)?.data_saldo_inicial ?? null
}

/** Início do controle: o primeiro saldo inicial informado (antes disso, previstos não baixados são ignorados). */
export function inicioControle(d: Pick<DadosFluxo, 'contas' | 'hoje'>) {
  const datas = d.contas.filter((c) => c.ativo && c.data_saldo_inicial).map((c) => c.data_saldo_inicial as string)
  return datas.length ? datas.sort()[0] : `${mesDe(d.hoje)}-01`
}

/** Tudo que já aconteceu: lançamentos, honorários recebidos e movimentos de caução. */
export function movimentosRealizados(d: DadosFluxo): Movimento[] {
  const r: Movimento[] = []
  for (const l of d.lancamentos) {
    const base = { valor: Number(l.valor), categoria_id: l.categoria_id, descricao: l.descricao, origem: 'lancamento' as const, realizado: true, lancamento_id: l.id }
    if (l.tipo === 'transferencia') {
      r.push({ ...base, id: `${l.id}:s`, data: l.data, conta_id: l.conta_id, sinal: -1, transferencia: true })
      r.push({ ...base, id: `${l.id}:e`, data: l.data, conta_id: l.conta_destino_id, sinal: 1, transferencia: true })
    } else
      r.push({
        ...base,
        id: l.id,
        data: l.data,
        conta_id: l.conta_id,
        sinal: l.tipo === 'entrada' ? 1 : -1,
        recorrencia_id: l.recorrencia_id ?? undefined,
        competencia: l.competencia ?? undefined,
      })
  }
  const contaHon = d.config.conta_honorarios_id
  const catHon = catPorChave(d, 'honorarios')
  d.recebimentos.forEach((h, i) => {
    if (h.valor > 0)
      r.push({
        id: `hon:${i}`,
        data: h.data,
        conta_id: contaHon,
        sinal: 1,
        valor: h.valor,
        categoria_id: catHon,
        descricao: `Honorário ${h.competencia.slice(5, 7)}/${h.competencia.slice(0, 4)} - ${h.cliente}`,
        origem: 'honorarios',
        realizado: true,
        competencia: h.competencia,
      })
  })
  const contaCau = d.config.conta_caucao_id
  for (const c of d.caucoes)
    r.push({
      id: `cau:${c.id}:${c.tipo}`,
      data: c.data,
      conta_id: contaCau,
      sinal: c.tipo === 'caucao' ? 1 : -1,
      valor: Math.abs(c.valor),
      categoria_id: catPorChave(d, c.tipo === 'caucao' ? 'caucao_entrada' : c.tipo === 'taxa' ? 'caucao_taxa' : 'caucao_certificado'),
      descricao: c.descricao,
      origem: 'caucao',
      realizado: true,
    })
  // O que já está no saldo inicial da conta não entra de novo
  return r.filter((m) => {
    const base = baseConta(d, m.conta_id)
    return !base || m.data > base
  })
}

export type Cenario = 'realista' | 'pessimista' | 'otimista'

export interface OpcoesPrevisao {
  ate: string
  cenario?: Cenario
  simulacoes?: Simulacao[]
}

/** Tudo que ainda vai acontecer (até `ate`), já com o cenário aplicado. */
export function movimentosPrevistos(d: DadosFluxo, op: OpcoesPrevisao, fatores = calcularFatores(d)): Movimento[] {
  const hoje = d.hoje
  const atual = mesDe(hoje)
  const inicio = inicioControle(d)
  const ate = op.ate
  const cen = op.cenario ?? 'realista'
  const r: Movimento[] = []
  const quando = (venc: string) => (venc < hoje ? { data: hoje, atrasado: true } : { data: venc, atrasado: false })

  // Recorrências não baixadas
  const baixadas = new Set(d.lancamentos.filter((l) => l.recorrencia_id && l.ocorrencia).map((l) => `${l.recorrencia_id}|${l.ocorrencia}`))
  for (const rec of d.recorrencias) {
    if (!rec.ativo) continue
    for (const o of ocorrencias(rec, ultimoDia(ate))) {
      if (o.data < inicio || baixadas.has(`${rec.id}|${o.data}`)) continue
      const q = quando(o.data)
      r.push({
        id: `rec:${rec.id}:${o.data}`,
        ...q,
        vencimento: o.data,
        conta_id: rec.conta_id,
        sinal: rec.tipo === 'receita' ? 1 : -1,
        valor: o.valor,
        categoria_id: rec.categoria_id,
        descricao: o.total && o.total > 1 ? `${rec.descricao} (${o.n}/${o.total})` : rec.descricao,
        origem: 'recorrencia',
        realizado: false,
        recorrencia_id: rec.id,
      })
    }
  }

  // Honorários a receber: cadastro × fator de recebimento, menos o que já entrou no mês
  const catHon = catPorChave(d, 'honorarios')
  for (const h of d.honorarios) {
    if (h.mes < atual || h.mes > ate) continue
    const esperado = h.previsto * fatores.recebimento
    const falta = r2(Math.max(0, esperado - (h.mes === atual ? h.recebido : 0)))
    if (falta <= 0) continue
    const venc = diaNoMes(h.mes, 10)
    r.push({
      id: `hprev:${h.mes}`,
      data: venc < hoje ? hoje : venc,
      vencimento: venc,
      conta_id: d.config.conta_honorarios_id,
      sinal: 1,
      valor: falta,
      categoria_id: catHon,
      descricao: `Honorários a receber ${h.mes.slice(5, 7)}/${h.mes.slice(0, 4)} (${h.clientes} clientes × ${(fatores.recebimento * 100).toFixed(0)}%)`,
      origem: 'honorarios_previstos',
      realizado: false,
      competencia: h.mes,
    })
  }

  // DAS e ISS fixo não pagos (a conta é a de honorários; troque na baixa se pagar por outra)
  const catDas = catPorChave(d, 'das')
  const pagos = new Set(d.lancamentos.filter((l) => l.categoria_id && l.categoria_id === catDas && l.competencia).map((l) => mesDe(l.competencia as string)))
  for (const l of calcularDas(d, somarMes(ate, -1), fatores)) {
    if (l.das <= 0 || l.vencimento < inicio || l.vencimento > ultimoDia(ate) || pagos.has(l.competencia)) continue
    r.push({
      id: `das:${l.competencia}`,
      ...quando(l.vencimento),
      vencimento: l.vencimento,
      conta_id: d.config.conta_honorarios_id,
      sinal: -1,
      valor: l.das,
      categoria_id: catDas,
      descricao: `DAS ${l.competencia.slice(5, 7)}/${l.competencia.slice(0, 4)}${l.projetada ? ' (projetado)' : ''}`,
      origem: 'das',
      realizado: false,
      competencia: l.competencia,
    })
  }
  if (d.config.iss_fixo && d.config.iss_fixo_valor > 0) {
    const catIss = catPorChave(d, 'iss_fixo')
    const pagosIss = new Set(d.lancamentos.filter((l) => l.categoria_id && l.categoria_id === catIss && l.competencia).map((l) => mesDe(l.competencia as string)))
    for (const comp of mesesEntre(mesDe(inicio), somarMes(ate, -1))) {
      const venc = diaNoMes(somarMes(comp, 1), d.config.dia_das)
      if (venc < inicio || pagosIss.has(comp)) continue
      r.push({
        id: `iss:${comp}`,
        ...quando(venc),
        vencimento: venc,
        conta_id: d.config.conta_honorarios_id,
        sinal: -1,
        valor: d.config.iss_fixo_valor,
        categoria_id: catIss,
        descricao: `ISS fixo ${comp.slice(5, 7)}/${comp.slice(0, 4)}`,
        origem: 'iss_fixo',
        realizado: false,
        competencia: comp,
      })
    }
  }

  // Simulações
  for (const s of op.simulacoes ?? []) r.push(...movimentosSimulacao(s, d, ate))

  // Cenário (só sobre o previsto)
  if (cen !== 'realista') {
    const cat = new Map(d.categorias.map((c) => [c.id, c]))
    for (const m of r) {
      if (m.origem === 'simulacao') continue
      const operacional = m.categoria_id ? (cat.get(m.categoria_id)?.operacional ?? true) : true
      if (!operacional) continue
      if (cen === 'pessimista') m.valor = r2(m.valor * (m.sinal > 0 ? 1 - d.config.cen_pess_receita / 100 : 1 + d.config.cen_pess_despesa / 100))
      else if (m.sinal > 0 && m.origem === 'honorarios_previstos') {
        const k = Math.max(0, diferencaMeses(atual, mesDe(m.vencimento ?? m.data)))
        m.valor = r2(m.valor * Math.pow(1 + d.config.cen_otim_crescimento / 100, k))
      }
    }
  }
  return r.filter((m) => m.data <= ultimoDia(ate))
}

/** Movimentos de uma simulação (contratação, despesa, receita, aporte, retirada, pagamento). */
export function movimentosSimulacao(s: Simulacao, d: Pick<DadosFluxo, 'config' | 'categorias' | 'hoje'>, ate: string): Movimento[] {
  const r: Movimento[] = []
  const cat = (nome: string) => d.categorias.find((c) => c.nome === nome)?.id ?? null
  for (const it of s.itens) {
    const tipo = TIPOS_SIMULACAO.find((t) => t.value === it.tipo)
    if (!tipo || !it.valor || !it.inicio) continue
    const valorMes = it.tipo === 'contratacao_clt' ? custoClt(it.valor, it.beneficios ?? 0, d.config.anexo).total : it.valor
    const fim = tipo.recorrente ? (it.meses ? somarMes(it.inicio, it.meses - 1) : ate) : it.inicio
    const categoria =
      it.tipo === 'contratacao_clt'
        ? cat('Salários')
        : it.tipo === 'contratacao_pj'
          ? cat('Estagiários e prestadores PJ')
          : it.tipo === 'retirada'
            ? cat('Distribuição de lucros')
            : it.tipo === 'aporte'
              ? cat('Aporte dos sócios')
              : it.tipo === 'receita'
                ? cat('Outras receitas')
                : cat('Outras despesas')
    for (const m of mesesEntre(it.inicio, fim < ate ? fim : ate)) {
      const data = diaNoMes(m, 5)
      r.push({
        id: `sim:${s.id}:${it.id}:${m}`,
        data: data < d.hoje ? d.hoje : data,
        conta_id: d.config.conta_honorarios_id,
        sinal: tipo.entrada ? 1 : -1,
        valor: r2(valorMes),
        categoria_id: categoria,
        descricao: `${s.nome}: ${it.descricao || tipo.label}`,
        origem: 'simulacao',
        realizado: false,
      })
    }
  }
  return r
}

// ---------------------------------------------------------------------------
// Saldos e projeção
// ---------------------------------------------------------------------------

/** Saldo de cada conta no fim do dia `data`, só com o realizado. */
export function saldosEm(d: DadosFluxo, data: string, realizados = movimentosRealizados(d)) {
  const m = new Map<string, number>()
  for (const c of d.contas) {
    const base = c.data_saldo_inicial
    m.set(c.id, base && base > data ? 0 : Number(c.saldo_inicial))
  }
  for (const x of realizados) if (x.conta_id && x.data <= data && m.has(x.conta_id)) m.set(x.conta_id, (m.get(x.conta_id) ?? 0) + x.sinal * x.valor)
  for (const [k, v] of m) m.set(k, r2(v))
  return m
}

export interface LinhaProjecao {
  /** Mês (AAAA-MM) ou rótulo do período agrupado. */
  periodo: string
  meses: string[]
  saldoInicial: number
  entradas: number
  saidas: number
  /** Entradas − saídas, sem transferências. */
  resultado: number
  transferencias: number
  saldoFinal: number
  /** Valor por categoria (positivo = entrada, negativo = saída). Chave '' = sem categoria. */
  porCategoria: Map<string, number>
  /** Só realizado / tem realizado e previsto / só previsto. */
  situacao: 'realizado' | 'parcial' | 'previsto'
  previstoEntradas: number
  previstoSaidas: number
  realizadoEntradas: number
  realizadoSaidas: number
}

export interface OpcoesProjecao extends OpcoesPrevisao {
  de: string
  /** Só uma conta (null = empresa toda). */
  contaId?: string | null
}

/** Projeção mês a mês (realizado nos meses passados, realizado + previsto no mês atual, previsto depois). */
export function projetar(d: DadosFluxo, op: OpcoesProjecao): LinhaProjecao[] {
  const fatores = calcularFatores(d)
  const realizados = movimentosRealizados(d)
  const previstos = movimentosPrevistos(d, op, fatores)
  const daConta = (m: Movimento) => !op.contaId || m.conta_id === op.contaId
  const todos = [...realizados, ...previstos].filter(daConta)
  const saldos = saldosEm(d, ultimoDia(somarMes(op.de, -1)), realizados)
  let saldo = r2(op.contaId ? (saldos.get(op.contaId) ?? 0) : soma([...saldos.entries()].filter(([id]) => d.contas.find((c) => c.id === id)?.ativo).map(([, v]) => v)))
  const atual = mesDe(d.hoje)
  const linhas: LinhaProjecao[] = []
  const porMes = new Map<string, Movimento[]>()
  for (const m of todos) porMes.set(mesDe(m.data), [...(porMes.get(mesDe(m.data)) ?? []), m])
  for (const mes of mesesEntre(op.de, op.ate)) {
    const ms = porMes.get(mes) ?? []
    const l: LinhaProjecao = {
      periodo: mes,
      meses: [mes],
      saldoInicial: saldo,
      entradas: 0,
      saidas: 0,
      resultado: 0,
      transferencias: 0,
      saldoFinal: 0,
      porCategoria: new Map(),
      situacao: mes < atual ? 'realizado' : mes === atual ? 'parcial' : 'previsto',
      previstoEntradas: 0,
      previstoSaidas: 0,
      realizadoEntradas: 0,
      realizadoSaidas: 0,
    }
    for (const m of ms) {
      const v = m.sinal * m.valor
      if (m.transferencia) {
        // Na empresa toda as transferências se anulam; numa conta, mudam o saldo
        if (op.contaId) l.transferencias += v
        continue
      }
      if (m.sinal > 0) {
        l.entradas += m.valor
        if (m.realizado) l.realizadoEntradas += m.valor
        else l.previstoEntradas += m.valor
      } else {
        l.saidas += m.valor
        if (m.realizado) l.realizadoSaidas += m.valor
        else l.previstoSaidas += m.valor
      }
      const k = m.categoria_id ?? ''
      l.porCategoria.set(k, r2((l.porCategoria.get(k) ?? 0) + v))
    }
    l.entradas = r2(l.entradas)
    l.saidas = r2(l.saidas)
    l.previstoEntradas = r2(l.previstoEntradas)
    l.previstoSaidas = r2(l.previstoSaidas)
    l.realizadoEntradas = r2(l.realizadoEntradas)
    l.realizadoSaidas = r2(l.realizadoSaidas)
    l.transferencias = r2(l.transferencias)
    l.resultado = r2(l.entradas - l.saidas)
    saldo = r2(saldo + l.resultado + l.transferencias)
    l.saldoFinal = saldo
    linhas.push(l)
  }
  return linhas
}

export type Agrupamento = 'mensal' | 'bimestral' | 'trimestral' | 'semestral' | 'anual'

export const AGRUPAMENTOS: { value: Agrupamento; label: string; meses: number }[] = [
  { value: 'mensal', label: 'Mensal', meses: 1 },
  { value: 'bimestral', label: 'Bimestral', meses: 2 },
  { value: 'trimestral', label: 'Trimestral', meses: 3 },
  { value: 'semestral', label: 'Semestral', meses: 6 },
  { value: 'anual', label: 'Anual', meses: 12 },
]

const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
export const rotuloMes = (m: string) => `${MESES_CURTOS[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`

export function rotuloPeriodo(meses: string[], ag: Agrupamento) {
  const p = meses[0]
  const a = p.slice(0, 4)
  const n = Number(p.slice(5, 7))
  if (ag === 'mensal') return rotuloMes(p)
  if (ag === 'anual') return a
  if (ag === 'bimestral') return `${Math.ceil(n / 2)}º bim/${a.slice(2)}`
  if (ag === 'trimestral') return `${Math.ceil(n / 3)}º tri/${a.slice(2)}`
  return `${Math.ceil(n / 6)}º sem/${a.slice(2)}`
}

/** Junta os meses em períodos do calendário (bimestre jan-fev, trimestre jan-mar, ...). */
export function agrupar(linhas: LinhaProjecao[], ag: Agrupamento): LinhaProjecao[] {
  const tam = AGRUPAMENTOS.find((a) => a.value === ag)?.meses ?? 1
  if (tam === 1) return linhas.map((l) => ({ ...l, periodo: rotuloMes(l.periodo) }))
  const grupos = new Map<string, LinhaProjecao[]>()
  for (const l of linhas) {
    const n = Number(l.periodo.slice(5, 7))
    const k = `${l.periodo.slice(0, 4)}-${Math.ceil(n / tam)}`
    grupos.set(k, [...(grupos.get(k) ?? []), l])
  }
  return [...grupos.values()].map((g) => {
    const porCategoria = new Map<string, number>()
    for (const l of g) for (const [k, v] of l.porCategoria) porCategoria.set(k, r2((porCategoria.get(k) ?? 0) + v))
    const s = (f: (l: LinhaProjecao) => number) => r2(soma(g.map(f)))
    const sits = new Set(g.map((l) => l.situacao))
    return {
      periodo: rotuloPeriodo(g.map((l) => l.periodo), ag),
      meses: g.map((l) => l.periodo),
      saldoInicial: g[0].saldoInicial,
      entradas: s((l) => l.entradas),
      saidas: s((l) => l.saidas),
      resultado: s((l) => l.resultado),
      transferencias: s((l) => l.transferencias),
      saldoFinal: g[g.length - 1].saldoFinal,
      porCategoria,
      situacao: sits.size === 1 ? g[0].situacao : 'parcial',
      previstoEntradas: s((l) => l.previstoEntradas),
      previstoSaidas: s((l) => l.previstoSaidas),
      realizadoEntradas: s((l) => l.realizadoEntradas),
      realizadoSaidas: s((l) => l.realizadoSaidas),
    }
  })
}

// ---------------------------------------------------------------------------
// Orçamento
// ---------------------------------------------------------------------------

export interface LinhaOrcamento {
  categoria: Categoria
  orcado: number
  realizado: number
  previsto: number
  /** Realizado + previsto − orçado (positivo = acima do orçamento na despesa). */
  desvio: number
  /** (Realizado + previsto) ÷ orçado. */
  uso: number | null
}

/** Orçamento × realizado/previsto por categoria no período (meses AAAA-MM). */
export function orcamento(d: DadosFluxo, meses: string[], realizados = movimentosRealizados(d), previstos?: Movimento[]): LinhaOrcamento[] {
  if (!meses.length) return []
  const prevs = previstos ?? movimentosPrevistos(d, { ate: meses[meses.length - 1] })
  const set = new Set(meses)
  const acum = (ms: Movimento[]) => {
    const m = new Map<string, number>()
    for (const x of ms) if (!x.transferencia && x.categoria_id && set.has(mesDe(x.data))) m.set(x.categoria_id, (m.get(x.categoria_id) ?? 0) + x.valor)
    return m
  }
  const real = acum(realizados)
  const prev = acum(prevs)
  return d.categorias
    .filter((c) => c.ativo && (c.orcamento_mensal || real.get(c.id) || prev.get(c.id)))
    .map((c) => {
      const orcado = r2((c.orcamento_mensal ?? 0) * meses.length)
      const realizado = r2(real.get(c.id) ?? 0)
      const previsto = r2(prev.get(c.id) ?? 0)
      const total = realizado + previsto
      return { categoria: c, orcado, realizado, previsto, desvio: r2(c.tipo === 'despesa' ? total - orcado : orcado - total), uso: orcado > 0 ? total / orcado : null }
    })
    .sort((a, b) => (a.categoria.tipo === b.categoria.tipo ? a.categoria.ordem - b.categoria.ordem : a.categoria.tipo === 'receita' ? -1 : 1))
}

// ---------------------------------------------------------------------------
// Indicadores, saúde e pontos de atenção
// ---------------------------------------------------------------------------

export type Nivel = 'ok' | 'atencao' | 'critico'

export interface Indicador {
  id: string
  nome: string
  valor: string
  numero: number | null
  nivel: Nivel | null
  explicacao: string
}

export interface Alerta {
  nivel: 'critico' | 'atencao' | 'info'
  texto: string
}

export interface Analise {
  saldoTotal: number
  saldoPorConta: Map<string, number>
  comprometido: number
  caixaLivre: number
  receitaMensal: number
  custoMensal: number
  custoFixoMensal: number
  resultadoMensal: number
  margem: number | null
  mesesFolego: number | null
  reservaMinima: number
  folga: number
  pontoEquilibrio: number | null
  clientesEquilibrio: number | null
  ticketMedio: number | null
  aliquotaDas: number
  inadimplencia: number
  inadimplenciaPct: number | null
  menorSaldo: { mes: string; valor: number } | null
  primeiroNegativo: string | null
  /** Maior custo mensal novo que mantém o caixa livre ≥ 0 em todo o horizonte. */
  custoMaximo: number
  /** Idem, mantendo a reserva mínima. */
  custoMaximoReserva: number
  salarioMaximoClt: number
  salarioMaximoCltReserva: number
  fatores: Fatores
  indicadores: Indicador[]
  alertas: Alerta[]
  nota: number
  nivel: Nivel
  projecao: LinhaProjecao[]
}

const fmt = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const pctTxt = (v: number) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`

export interface ConcentracaoCliente {
  nome: string
  valor: number
}

/**
 * Análise completa: caixa livre, indicadores com semáforo, nota de 0 a 100 e pontos de atenção.
 * `concentracao` = honorário do mês por cliente (para a concentração da carteira).
 */
export function analisar(d: DadosFluxo, op: { cenario?: Cenario; simulacoes?: Simulacao[]; concentracao?: ConcentracaoCliente[] } = {}): Analise {
  const atual = mesDe(d.hoje)
  const ate = somarMes(atual, Math.max(3, d.config.horizonte_meses) - 1)
  const fatores = calcularFatores(d)
  const realizados = movimentosRealizados(d)
  const saldoPorConta = saldosEm(d, d.hoje, realizados)
  const saldoTotal = r2(soma(d.contas.filter((c) => c.ativo).map((c) => saldoPorConta.get(c.id) ?? 0)))
  const comprometido = r2(Math.max(0, d.caucoesComprometido))
  const caixaLivre = r2(saldoTotal - comprometido)
  const projecao = projetar(d, { de: atual, ate, cenario: op.cenario, simulacoes: op.simulacoes })

  // Médias dos próximos meses, só com o operacional (sem aporte, empréstimo, retirada, investimento e cauções)
  const cat = new Map(d.categorias.map((c) => [c.id, c]))
  const ehCaucao = (id: string) => (cat.get(id)?.chave ?? '').startsWith('caucao_')
  const operacional = (id: string) => (id ? (cat.get(id)?.operacional ?? true) && !ehCaucao(id) : true)
  const prox = projecao.slice(0, Math.min(6, projecao.length))
  // O mês atual pode já estar parcialmente pago: usa realizado + previsto (é o mês inteiro)
  const media = (f: (l: LinhaProjecao) => number) => (prox.length ? soma(prox.map(f)) / prox.length : 0)
  const receitaMensal = r2(media((l) => soma([...l.porCategoria].filter(([k, v]) => v > 0 && operacional(k)).map(([, v]) => v))))
  const custoMensal = r2(media((l) => -soma([...l.porCategoria].filter(([k, v]) => v < 0 && operacional(k)).map(([, v]) => v))))
  const custoFixoMensal = r2(media((l) => -soma([...l.porCategoria].filter(([k, v]) => v < 0 && operacional(k) && cat.get(k)?.fixa).map(([, v]) => v))))
  const resultadoMensal = r2(receitaMensal - custoMensal)
  const margem = receitaMensal > 0 ? resultadoMensal / receitaMensal : null
  const mesesFolego = custoMensal > 0 ? caixaLivre / custoMensal : null
  const reservaMinima = r2(d.config.reserva_meses * custoMensal)
  const folga = r2(caixaLivre - reservaMinima)

  const das = calcularDas(d, atual, fatores)
  const ultimoDas = [...das].reverse().find((l) => l.receita > 0)
  const aliquotaDas = ultimoDas?.aliquota ?? 0
  const variaveis = aliquotaDas
  const pontoEquilibrio = custoFixoMensal > 0 && variaveis < 1 ? r2(custoFixoMensal / (1 - variaveis)) : null
  const hAtual = d.honorarios.find((h) => h.mes === atual)
  const ticketMedio = hAtual && hAtual.clientes ? r2(hAtual.previsto / hAtual.clientes) : null
  const clientesEquilibrio = pontoEquilibrio && ticketMedio ? Math.ceil(pontoEquilibrio / (ticketMedio * fatores.recebimento || ticketMedio)) : null

  const inadimplencia = r2(soma(d.honorarios.map((h) => h.vencido)))
  const fechados = d.honorarios.filter((h) => h.mes < atual && h.mes >= mesDe(d.inicioRecebimentos))
  const prevFechados = soma(fechados.map((h) => h.previsto))
  const inadimplenciaPct = prevFechados > 0 ? inadimplencia / prevFechados : null

  let menorSaldo: { mes: string; valor: number } | null = null
  let primeiroNegativo: string | null = null
  for (const l of projecao) {
    const livre = r2(l.saldoFinal - comprometido)
    if (!menorSaldo || livre < menorSaldo.valor) menorSaldo = { mes: l.periodo, valor: livre }
    if (livre < 0 && !primeiroNegativo) primeiroNegativo = l.periodo
  }

  // Maior custo mensal novo (a partir deste mês) que não deixa o caixa livre negativo / abaixo da reserva em nenhum mês
  const fatorClt = custoClt(1000, 0, d.config.anexo).total / 1000
  const capacidade = (piso: number) => {
    let c = Infinity
    projecao.forEach((l, i) => {
      c = Math.min(c, (l.saldoFinal - comprometido - piso) / (i + 1))
    })
    return projecao.length ? r2(Math.max(0, c)) : 0
  }
  const custoMaximo = capacidade(0)
  const custoMaximoReserva = capacidade(reservaMinima)
  const salarioMaximoClt = r2(custoMaximo / fatorClt)
  const salarioMaximoCltReserva = r2(custoMaximoReserva / fatorClt)

  const top = [...(op.concentracao ?? [])].sort((a, b) => b.valor - a.valor)
  const totalCarteira = soma(top.map((c) => c.valor))
  const top10 = totalCarteira > 0 ? soma(top.slice(0, 10).map((c) => c.valor)) / totalCarteira : null
  const maior = totalCarteira > 0 && top[0] ? top[0].valor / totalCarteira : null

  const nv = (v: number | null, ok: (x: number) => boolean, at: (x: number) => boolean): Nivel | null => (v === null ? null : ok(v) ? 'ok' : at(v) ? 'atencao' : 'critico')
  const indicadores: Indicador[] = [
    {
      id: 'folego',
      nome: 'Meses de fôlego',
      valor: mesesFolego === null ? '—' : `${mesesFolego.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} meses`,
      numero: mesesFolego,
      nivel: nv(mesesFolego, (x) => x >= d.config.reserva_meses, (x) => x >= 1),
      explicacao: `Caixa livre ÷ custo mensal médio (${fmt(custoMensal)}). Quantos meses a empresa paga as contas sem receber nada. Meta: ${d.config.reserva_meses} meses.`,
    },
    {
      id: 'resultado',
      nome: 'Resultado mensal médio (6 meses)',
      valor: fmt(resultadoMensal),
      numero: resultadoMensal,
      nivel: nv(resultadoMensal, (x) => x > 0 && (margem ?? 0) >= 0.1, (x) => x >= 0),
      explicacao: 'Receitas operacionais − despesas operacionais previstas (sem aportes, empréstimos, retiradas, investimentos e cauções).',
    },
    {
      id: 'margem',
      nome: 'Margem de caixa',
      valor: margem === null ? '—' : pctTxt(margem),
      numero: margem,
      nivel: nv(margem, (x) => x >= 0.2, (x) => x >= 0.05),
      explicacao: 'Do que entra, quanto sobra depois de pagar as despesas operacionais. Acima de 20% é saudável para escritório de serviços.',
    },
    {
      id: 'equilibrio',
      nome: 'Ponto de equilíbrio',
      valor: pontoEquilibrio === null ? '—' : `${fmt(pontoEquilibrio)}/mês${clientesEquilibrio ? ` (≈ ${clientesEquilibrio} clientes)` : ''}`,
      numero: pontoEquilibrio,
      nivel: pontoEquilibrio === null ? null : nv(receitaMensal / pontoEquilibrio, (x) => x >= 1.2, (x) => x >= 1),
      explicacao: `Receita mínima para pagar as despesas fixas (${fmt(custoFixoMensal)}) já descontado o DAS (${pctTxt(aliquotaDas)}). Clientes pelo ticket médio${ticketMedio ? ` de ${fmt(ticketMedio)}` : ''} e o fator de recebimento.`,
    },
    {
      id: 'inadimplencia',
      nome: 'Inadimplência',
      valor: `${fmt(inadimplencia)}${inadimplenciaPct === null ? '' : ` (${pctTxt(inadimplenciaPct)})`}`,
      numero: inadimplenciaPct,
      nivel: nv(inadimplenciaPct, (x) => x <= 0.05, (x) => x <= 0.1),
      explicacao: 'Honorários vencidos e não recebidos (Controle de Honorários) ÷ honorário dos meses fechados.',
    },
    {
      id: 'recebimento',
      nome: 'Realização dos honorários',
      valor: fatores.recebimentoAuto === null ? '—' : pctTxt(fatores.recebimentoAuto),
      numero: fatores.recebimentoAuto,
      nivel: nv(fatores.recebimentoAuto, (x) => x >= 0.9, (x) => x >= 0.75),
      explicacao: `Recebido ÷ honorário cadastrado (${fatores.meses.map(rotuloMes).join(', ') || 'sem meses fechados'}). Abaixo de 100%: clientes que não pagam, em carência ou com honorário cadastrado maior que o cobrado.`,
    },
    {
      id: 'concentracao',
      nome: 'Concentração da carteira',
      valor: top10 === null ? '—' : `10 maiores = ${pctTxt(top10)}${maior !== null ? ` · maior = ${pctTxt(maior)}` : ''}`,
      numero: top10,
      nivel: nv(top10, (x) => x <= 0.3, (x) => x <= 0.5),
      explicacao: 'Quanto da receita depende dos 10 maiores clientes. Quanto maior, mais arriscada a perda de um cliente.',
    },
    {
      id: 'ticket',
      nome: 'Ticket médio',
      valor: ticketMedio === null ? '—' : fmt(ticketMedio),
      numero: ticketMedio,
      nivel: null,
      explicacao: `Honorário cadastrado do mês ÷ clientes ativos com honorário (${hAtual?.clientes ?? 0}).`,
    },
    {
      id: 'das',
      nome: 'Alíquota efetiva do DAS',
      valor: pctTxt(aliquotaDas),
      numero: aliquotaDas,
      nivel: null,
      explicacao: `Simples Nacional, Anexo ${d.config.anexo}, pela RBT12${ultimoDas ? ` de ${fmt(ultimoDas.rbt12)} (${rotuloMes(ultimoDas.competencia)})` : ''}${d.config.iss_fixo ? ', sem o ISS (pago em valor fixo)' : ''}.`,
    },
  ]

  const alertas: Alerta[] = []
  if (!d.contas.some((c) => c.data_saldo_inicial))
    alertas.push({ nivel: 'critico', texto: 'Informe o saldo inicial de cada conta (data e valor do extrato). Sem isso o saldo e o caixa livre não são reais.' })
  else for (const c of d.contas.filter((c) => c.ativo && !c.data_saldo_inicial)) alertas.push({ nivel: 'atencao', texto: `Conta ${c.nome} sem saldo inicial informado.` })
  if (primeiroNegativo) alertas.push({ nivel: 'critico', texto: `O caixa livre fica negativo em ${rotuloMes(primeiroNegativo)} (${fmt(menorSaldo?.valor ?? 0)} no pior mês). Corte despesas, antecipe recebimentos ou planeje um aporte.` })
  else if (menorSaldo && menorSaldo.valor < reservaMinima && custoMensal > 0)
    alertas.push({ nivel: 'atencao', texto: `Em ${rotuloMes(menorSaldo.mes)} o caixa livre (${fmt(menorSaldo.valor)}) fica abaixo da reserva mínima de ${d.config.reserva_meses} meses (${fmt(reservaMinima)}).` })
  if (resultadoMensal < 0) alertas.push({ nivel: 'critico', texto: `As despesas operacionais superam as receitas em ${fmt(-resultadoMensal)} por mês, em média, nos próximos meses.` })
  if (comprometido > 0)
    alertas.push({ nivel: 'info', texto: `${fmt(comprometido)} do saldo são cauções de clientes aguardando taxa da junta/certificado: não é caixa da empresa e ficam fora do caixa livre.` })
  if (inadimplenciaPct !== null && inadimplenciaPct > 0.05) alertas.push({ nivel: inadimplenciaPct > 0.1 ? 'critico' : 'atencao', texto: `Inadimplência de ${pctTxt(inadimplenciaPct)} (${fmt(inadimplencia)} vencidos). Veja a lista no Controle de Honorários.` })
  if (fatores.recebimentoAuto !== null && fatores.recebimentoAuto < 0.85 && hAtual)
    alertas.push({
      nivel: 'atencao',
      texto: `Só ${pctTxt(fatores.recebimentoAuto)} do honorário cadastrado foi recebido nos meses fechados (${fmt(hAtual.previsto)} cadastrados neste mês). Confira clientes em carência, sem cobrança ou com valor cadastrado diferente do faturado.`,
    })
  if (fatores.faturamentoAuto !== null && fatores.recebimentoAuto !== null && fatores.faturamentoAuto - fatores.recebimentoAuto > 0.08)
    alertas.push({ nivel: 'atencao', texto: `Faturado (${pctTxt(fatores.faturamentoAuto)}) acima do recebido (${pctTxt(fatores.recebimentoAuto)}): há notas emitidas sem pagamento. O DAS é sobre a nota emitida (regime de competência).` })
  if (top10 !== null && top10 > 0.3) alertas.push({ nivel: top10 > 0.5 ? 'critico' : 'atencao', texto: `Os 10 maiores clientes são ${pctTxt(top10)} da receita.` })
  const atrasados = movimentosPrevistos(d, { ate: atual }, fatores).filter((m) => m.atrasado && m.sinal < 0)
  if (atrasados.length) alertas.push({ nivel: 'atencao', texto: `${atrasados.length} pagamento(s) vencido(s) sem baixa (${fmt(soma(atrasados.map((m) => m.valor)))}): ${atrasados.slice(0, 3).map((m) => m.descricao).join('; ')}${atrasados.length > 3 ? '…' : ''}.` })
  for (const o of orcamento(d, [atual], realizados))
    if (o.categoria.tipo === 'despesa' && o.uso !== null && o.uso > 1.1) alertas.push({ nivel: 'atencao', texto: `${o.categoria.nome}: ${pctTxt(o.uso)} do orçamento do mês.` })
  const limite = das.find((l) => l.rbt12 > 3_600_000)
  if (limite) alertas.push({ nivel: 'atencao', texto: `RBT12 acima do sublimite de R$ 3,6 milhões em ${rotuloMes(limite.competencia)}: ISS passa a ser recolhido fora do DAS (LC 123, arts. 13-A e 19).` })

  const pesos: Record<string, number> = { folego: 25, resultado: 25, margem: 10, equilibrio: 10, inadimplencia: 10, recebimento: 10, concentracao: 10 }
  let nota = 0
  let total = 0
  for (const i of indicadores) {
    const p = pesos[i.id]
    if (!p || !i.nivel) continue
    total += p
    nota += i.nivel === 'ok' ? p : i.nivel === 'atencao' ? p / 2 : 0
  }
  if (primeiroNegativo) nota = Math.min(nota, total * 0.39)
  const final = total ? Math.round((nota / total) * 100) : 0
  return {
    saldoTotal,
    saldoPorConta,
    comprometido,
    caixaLivre,
    receitaMensal,
    custoMensal,
    custoFixoMensal,
    resultadoMensal,
    margem,
    mesesFolego,
    reservaMinima,
    folga,
    pontoEquilibrio,
    clientesEquilibrio,
    ticketMedio,
    aliquotaDas,
    inadimplencia,
    inadimplenciaPct,
    menorSaldo,
    primeiroNegativo,
    custoMaximo,
    custoMaximoReserva,
    salarioMaximoClt,
    salarioMaximoCltReserva,
    fatores,
    indicadores,
    alertas: alertas.sort((a, b) => ['critico', 'atencao', 'info'].indexOf(a.nivel) - ['critico', 'atencao', 'info'].indexOf(b.nivel)),
    nota: final,
    nivel: final >= 70 ? 'ok' : final >= 40 ? 'atencao' : 'critico',
    projecao,
  }
}

// ---------------------------------------------------------------------------
// Base legal (vai na tela)
// ---------------------------------------------------------------------------

const planalto = (p: string) => `https://www.planalto.gov.br/ccivil_03/${p}`

export const BASE_LEGAL = [
  {
    sigla: 'LC 123/2006, art. 18, caput, §§1º e 1º-A',
    texto: 'DAS = receita do mês × alíquota efetiva; alíquota efetiva = (RBT12 × alíquota nominal − parcela a deduzir) ÷ RBT12.',
    url: planalto('leis/lcp/lcp123.htm'),
  },
  {
    sigla: 'LC 123/2006, art. 18, §5º-B, XIV',
    texto: 'Serviços de escritórios contábeis são tributados pelo Anexo III (sem Fator R).',
    url: planalto('leis/lcp/lcp123.htm'),
  },
  {
    sigla: 'LC 123/2006, art. 18, §§22-A a 22-C',
    texto: 'Escritório contábil no Simples recolhe o ISS em valor fixo, na forma da lei municipal (o ISS sai do DAS), e deve prestar os serviços gratuitos ao MEI previstos no §22-B.',
    url: planalto('leis/lcp/lcp123.htm'),
  },
  {
    sigla: 'LC 123/2006, art. 21, III; Res. CGSN 140/2018, art. 40',
    texto: 'O DAS vence no dia 20 do mês seguinte ao da competência.',
    url: planalto('leis/lcp/lcp123.htm'),
  },
  {
    sigla: 'LC 123/2006, art. 18, §3º; Res. CGSN 140/2018, arts. 16 e 22',
    texto: 'A receita do mês é a da competência (nota emitida), salvo opção pelo regime de caixa; início de atividade: RBT12 proporcional nos 12 primeiros meses.',
    url: 'http://normas.receita.fazenda.gov.br/sijut2consulta/link.action?idAto=92278',
  },
  {
    sigla: 'LC 123/2006, art. 13, VI',
    texto: 'Nos Anexos I a III e V a contribuição patronal previdenciária (CPP) está dentro do DAS: na contratação CLT não há INSS patronal de 20% à parte.',
    url: planalto('leis/lcp/lcp123.htm'),
  },
  {
    sigla: 'Lei 8.036/1990, art. 15',
    texto: 'FGTS de 8% sobre a remuneração, inclusive 13º e férias.',
    url: planalto('leis/l8036consol.htm'),
  },
  {
    sigla: 'Lei 4.090/1962; CF, art. 7º, XVII; CLT, arts. 129 a 145',
    texto: '13º salário (1/12 por mês trabalhado) e férias anuais com acréscimo de 1/3 — provisionados mês a mês no custo da contratação.',
    url: planalto('decreto-lei/del5452.htm'),
  },
  {
    sigla: 'Lei 9.249/1995, art. 10; Lei 15.270/2025',
    texto: 'Lucros distribuídos são isentos de IR, mas desde 2026 há retenção de 10% na fonte sobre o que passar de R$ 50 mil por mês para o mesmo sócio. Planeje as retiradas.',
    url: planalto('_ato2023-2026/2025/lei/L15270.htm'),
  },
]
