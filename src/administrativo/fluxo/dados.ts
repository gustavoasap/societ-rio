// Carrega do banco tudo que o Fluxo de Caixa usa e monta os DadosFluxo do motor.
// Honorários: mesma regra do Controle de Honorários (calculo.ts de lá). Cauções: mesma regra do Acompanhamento de Caução.
import { supabase } from '../../lib/supabase'
import { comRetentativa } from '../../lib/retentar'
import {
  chaveMensal,
  emAtraso,
  honorarioDoMes,
  linhaDoMes,
  mesDe as mesHon,
  mesesEntre as mesesHon,
  montarCondicoes,
  parceiroDoMes,
  type CondicaoCliente,
  type PlanoParceiro,
  type ClienteHon,
  type ConfigHon,
  type HonorarioBase,
  type Mensal,
  type PeriodoParceiro,
} from '../honorarios/calculo'
import { movimentos as movimentosCaucao, resumirPeriodo, type Caucao } from '../../societario/caucao/tipos'
import {
  somarMes,
  type Categoria,
  type ConcentracaoCliente,
  type ConfigFluxo,
  type Conta,
  type DadosFluxo,
  type HonorarioMes,
  type Lancamento,
  type MovimentoCaucao,
  type NotaFat,
  type RecebimentoHon,
  type Recorrencia,
  type Simulacao,
} from './calculo'

export interface Nfse extends NotaFat {
  id: string
  chave: string
  numero: string | null
  rps: string | null
  serie: string | null
  descricao: string | null
  valor_base: number
  valor_retencoes: number
}

export interface SaldoConferido {
  id: string
  conta_id: string
  data: string
  saldo: number
  observacao: string | null
}

export interface ClienteBasico {
  id: string
  codigo: number
  razao_social: string
  cnpj: string | null
  status: string
}

export interface Carregado {
  dados: DadosFluxo
  nfse: Nfse[]
  saldosConferidos: SaldoConferido[]
  clientes: ClienteBasico[]
  concentracao: ConcentracaoCliente[]
}

export const CONFIG_PADRAO: ConfigFluxo = {
  inicio_atividade: '2026-06-01',
  anexo: 'III',
  iss_fixo: false,
  iss_fixo_valor: 0,
  dia_das: 20,
  reserva_meses: 3,
  conta_honorarios_id: null,
  conta_caucao_id: null,
  fator_recebimento: null,
  fator_faturamento: null,
  cen_pess_receita: 10,
  cen_pess_despesa: 5,
  cen_otim_crescimento: 2,
  horizonte_meses: 12,
}

const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v))

export function hojeLocal(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export async function carregarFluxo(): Promise<Carregado> {
  const res = await comRetentativa(() =>
    Promise.all([
      supabase.from('fc_config').select('*').eq('id', 1).maybeSingle(),
      supabase.from('fc_contas').select('*').order('ordem'),
      supabase.from('fc_categorias').select('*').order('ordem'),
      supabase.from('fc_recorrencias').select('*').order('descricao'),
      supabase.from('fc_lancamentos').select('*').order('data').range(0, 19999),
      supabase.from('fc_nfse').select('*').order('data_emissao').range(0, 19999),
      supabase.from('fc_simulacoes').select('*').order('created_at'),
      supabase.from('fc_saldos_conferidos').select('*').order('data'),
      supabase.from('adm_hon_config').select('inicio, dia_vencimento, vence_mes_seguinte, tarifa_boleto, inadimplencia_desde').eq('id', 1).maybeSingle(),
      supabase
        .from('adm_clientes')
        .select(
          'id, codigo, razao_social, nome_fantasia, cnpj, responsavel, status, data_encerramento, data_abertura, parceiro_id, data_inicio_servicos, carencia_meses, sem_honorario, sem_honorario_motivo',
        )
        .order('codigo'),
      supabase.from('adm_honorarios').select('cliente_id, valor, vigencia_inicio, vigencia_fim, dia_vencimento'),
      supabase.from('adm_hon_mensal').select('*').range(0, 19999),
      supabase.from('adm_hon_parceiro').select('id, cliente_id, parceiro_id, inicio, meses, observacao'),
      supabase.from('soc_caucoes').select('*').range(0, 9999),
      supabase.from('adm_hon_plano').select('id, parceiro_id, nome, meses, ativo'),
      supabase.from('adm_hon_condicao').select('cliente_id, plano_id, observacao').range(0, 9999),
    ]),
  )
  const falha = res.find((r) => r.error)?.error
  if (falha) throw new Error(falha.message)
  const [cfg, contas, cats, recs, lancs, nfse, sims, saldos, hcfg, cli, hons, mens, pps, caus, planos, conds] = res.map((r) => r.data) as unknown[]

  const config: ConfigFluxo = { ...CONFIG_PADRAO, ...((cfg as Partial<ConfigFluxo>) ?? {}) }
  for (const k of ['iss_fixo_valor', 'reserva_meses', 'cen_pess_receita', 'cen_pess_despesa', 'cen_otim_crescimento'] as const) config[k] = n(config[k])
  for (const k of ['fator_recebimento', 'fator_faturamento'] as const) config[k] = config[k] === null ? null : n(config[k])
  const hoje = hojeLocal()
  const atual = hoje.slice(0, 7)
  const ate = somarMes(atual, Math.max(3, config.horizonte_meses) + 1)

  // Honorários (Controle de Honorários)
  const honCfg: ConfigHon = {
    inicio: '2026-10-01',
    dia_vencimento: 10,
    vence_mes_seguinte: false,
    tarifa_boleto: 0,
    inadimplencia_desde: '2026-11-01',
    ...((hcfg as Partial<ConfigHon>) ?? {}),
  }
  const clientes = (cli as ClienteHon[]) ?? []
  const honsPorCliente = new Map<string, HonorarioBase[]>()
  for (const h of (hons as HonorarioBase[]) ?? []) honsPorCliente.set(h.cliente_id, [...(honsPorCliente.get(h.cliente_id) ?? []), { ...h, valor: n(h.valor) }])
  const mensais = new Map(((mens as Mensal[]) ?? []).map((m) => [chaveMensal(m.cliente_id, mesHon(m.competencia)), m]))
  // Mesma regra do Controle de Honorários: períodos do parceiro (manuais + planos) e condição de início (dia 20, caução)
  const { periodos: periodosPorCliente, porCliente: condPorCliente } = montarCondicoes(
    clientes,
    (conds as CondicaoCliente[]) ?? [],
    (planos as PlanoParceiro[]) ?? [],
    (pps as PeriodoParceiro[]) ?? [],
  )
  const nomes = new Map<string, string>()
  const desde = mesHon(honCfg.inadimplencia_desde ?? honCfg.inicio)
  const honorarios: HonorarioMes[] = []
  const concentracao: ConcentracaoCliente[] = []
  const inicioHon = mesHon(honCfg.inicio) < mesHon(config.inicio_atividade) ? mesHon(honCfg.inicio) : mesHon(config.inicio_atividade)
  for (const mes of mesesHon(inicioHon, ate)) {
    const h: HonorarioMes = { mes, previsto: 0, recebido: 0, clientes: 0, vencido: 0 }
    for (const c of clientes) {
      const l = linhaDoMes(c, honsPorCliente.get(c.id) ?? [], mensais.get(chaveMensal(c.id, mes)) ?? null, mes, honCfg, hoje, parceiroDoMes(periodosPorCliente.get(c.id) ?? [], mes, nomes), condPorCliente.get(c.id))
      if (!l) continue
      h.previsto += l.valor
      h.recebido += l.recebido
      if (l.valor > 0) h.clientes++
      if (mes >= desde && !l.parceiro && emAtraso(l, hoje)) h.vencido += l.aberto
      if (mes === atual && l.valor > 0) concentracao.push({ nome: c.nome_fantasia || c.razao_social, valor: l.valor })
    }
    honorarios.push({ ...h, previsto: Math.round(h.previsto * 100) / 100, recebido: Math.round(h.recebido * 100) / 100, vencido: Math.round(h.vencido * 100) / 100 })
  }
  // Recebimentos com data. Valor bruto do honorário: a tarifa do boleto (quando houver) entra como despesa
  // recorrente em "Tarifas bancárias e boletos", e a conferência do saldo com o extrato pega qualquer diferença.
  const nomeCli = new Map(clientes.map((c) => [c.id, c.nome_fantasia || c.razao_social]))
  const recebimentos: RecebimentoHon[] = []
  for (const m of (mens as Mensal[]) ?? []) {
    if (!m.recebido_em) continue
    const bruto = m.valor_recebido !== null ? n(m.valor_recebido) : m.valor_ajustado !== null ? n(m.valor_ajustado) : n(honorarioDoMes(honsPorCliente.get(m.cliente_id) ?? [], mesHon(m.competencia))?.valor)
    if (bruto <= 0) continue
    recebimentos.push({ data: m.recebido_em, valor: Math.round(bruto * 100) / 100, competencia: m.competencia, cliente: nomeCli.get(m.cliente_id) ?? 'Cliente' })
  }

  // Cauções: o que entra e sai da conta de cauções; o saldo dos que aguardam taxa/certificado é dos clientes
  const caucoes = ((caus as Caucao[]) ?? []).map((c) => ({ ...c, valor_caucao: c.valor_caucao === null ? null : n(c.valor_caucao), taxa_junta: c.taxa_junta === null ? null : n(c.taxa_junta), valor_certificado: c.valor_certificado === null ? null : n(c.valor_certificado) }))
  const movCau: MovimentoCaucao[] = []
  for (const c of caucoes)
    for (const m of movimentosCaucao(c)) if (m.tipo !== 'apropriacao') movCau.push({ id: c.id, data: m.data, tipo: m.tipo, valor: m.valor, descricao: m.historico })
  const comprometido = resumirPeriodo(caucoes, '2000-01-01', hoje).aguardando.saldo

  const listaNfse = ((nfse as Nfse[]) ?? []).map((x) => ({ ...x, valor_total: n(x.valor_total), valor_base: n(x.valor_base), valor_retencoes: n(x.valor_retencoes) }))
  const dados: DadosFluxo = {
    hoje,
    contas: ((contas as Conta[]) ?? []).map((c) => ({ ...c, saldo_inicial: n(c.saldo_inicial) })),
    categorias: ((cats as Categoria[]) ?? []).map((c) => ({ ...c, orcamento_mensal: c.orcamento_mensal === null ? null : n(c.orcamento_mensal) })),
    recorrencias: ((recs as Recorrencia[]) ?? []).map((r) => ({ ...r, valor: n(r.valor), reajuste_pct: n(r.reajuste_pct) })),
    lancamentos: ((lancs as Lancamento[]) ?? []).map((l) => ({ ...l, valor: n(l.valor) })),
    honorarios,
    recebimentos,
    caucoes: movCau,
    caucoesComprometido: comprometido,
    notas: listaNfse,
    config,
    inicioRecebimentos: honCfg.inadimplencia_desde ?? honCfg.inicio,
    simulacoes: ((sims as Simulacao[]) ?? []).map((s) => ({ ...s, itens: Array.isArray(s.itens) ? s.itens : [] })),
  }
  return {
    dados,
    nfse: listaNfse,
    saldosConferidos: ((saldos as SaldoConferido[]) ?? []).map((s) => ({ ...s, saldo: n(s.saldo) })),
    clientes: clientes.map((c) => ({ id: c.id, codigo: c.codigo, razao_social: c.razao_social, cnpj: c.cnpj, status: c.status })),
    concentracao,
  }
}
