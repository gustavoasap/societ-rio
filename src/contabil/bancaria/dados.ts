// Acesso ao Supabase da Conciliação Bancária (tabelas cb_*).
import { supabase } from '../../lib/supabase'
import { alcance } from './lancamentos'
import type { Baixa, FonteFornecedores, MovVinculado } from './documentos'
import type { NotaLida } from './relatorioNotas'
import type { ContaBancaria, ContaNota, ContaPlano, Excecao, Historico, Movimento, Nota, Regra, TipoNota } from './tipos'

const PAGINA = 1000

/** Lê todas as linhas (o Supabase devolve no máximo 1.000 por vez). */
async function todas<T>(montar: (de: number, ate: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const r: T[] = []
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await montar(de, de + PAGINA - 1)
    if (error) throw new Error(error.message)
    const lote = (data as T[]) ?? []
    r.push(...lote)
    if (lote.length < PAGINA) return r
  }
}

export async function inserirEmLotes(tabela: string, linhas: object[], tamanho = 500) {
  for (let i = 0; i < linhas.length; i += tamanho) {
    const { error } = await supabase.from(tabela).insert(linhas.slice(i, i + tamanho))
    if (error) throw new Error(error.message)
  }
}

export const carregarPlano = () =>
  todas<ContaPlano>((de, ate) => supabase.from('cb_plano_contas').select('id, reduzido, classificacao, descricao, tipo').order('classificacao').order('reduzido').range(de, ate))

export const carregarHistoricos = () => todas<Historico>((de, ate) => supabase.from('cb_historicos').select('id, codigo, descricao').order('codigo').range(de, ate))

export async function carregarContasBancarias(clienteId: string) {
  const { data, error } = await supabase.from('cb_contas_bancarias').select('*').eq('cliente_id', clienteId).order('created_at')
  if (error) throw new Error(error.message)
  return (data as ContaBancaria[]) ?? []
}

export async function carregarRegras(clienteId: string) {
  const { data, error } = await supabase.from('cb_regras').select('*').or(`cliente_id.is.null,cliente_id.eq.${clienteId}`).order('created_at')
  if (error) throw new Error(error.message)
  // só as que valem para esta empresa (dela, das escolhidas ou de todas)
  return ((data as Regra[]) ?? []).map((r) => ({ ...r, clientes: r.clientes ?? [] })).filter((r) => alcance(r, clienteId) >= 0)
}

const normalizarMov = (m: Movimento): Movimento => ({
  ...m,
  valor: Number(m.valor),
  desconsiderado: m.desconsiderado ?? false,
  obs_cliente: m.obs_cliente ?? '',
  obs_cliente_em: m.obs_cliente_em ?? null,
  link_id: m.link_id ?? null,
  descricao: m.descricao ?? '',
  documento: m.documento ?? '',
  contrapartida: m.contrapartida ?? '',
  historico: m.historico ?? '',
  complemento: m.complemento ?? '',
  tem_nf: !!m.tem_nf,
  nf_numero: m.nf_numero ?? '',
  exportado_em: m.exportado_em ?? null,
  vinculos: Array.isArray(m.vinculos) ? m.vinculos : [],
})

const COLS_MOV = 'id, cliente_id, conta_bancaria_id, data, descricao, documento, valor, natureza, chave, contrapartida, historico, complemento, tem_nf, nf_numero, regra_id, arquivo, exportado_em, vinculos, desconsiderado, obs_cliente, obs_cliente_em, link_id'

export async function carregarMovimentos(clienteId: string, ini: string, fim: string) {
  const r = await todas<Movimento>((de, ate) =>
    supabase.from('cb_movimentos').select(COLS_MOV).eq('cliente_id', clienteId).gte('data', ini).lte('data', fim).order('data').order('created_at').order('id').range(de, ate),
  )
  return r.map(normalizarMov)
}

export async function movimentosPendentes(clienteId: string) {
  const r = await todas<Movimento>((de, ate) =>
    supabase.from('cb_movimentos').select(COLS_MOV).eq('cliente_id', clienteId).eq('contrapartida', '').eq('desconsiderado', false).is('exportado_em', null).order('data').range(de, ate),
  )
  return r.map(normalizarMov)
}

export async function chavesExistentes(contaBancariaId: string, ini: string, fim: string) {
  const r = await todas<{ chave: string }>((de, ate) =>
    supabase.from('cb_movimentos').select('chave').eq('conta_bancaria_id', contaBancariaId).gte('data', ini).lte('data', fim).range(de, ate),
  )
  return new Set(r.map((x) => x.chave))
}

/** Datas do primeiro e do último movimento da empresa (para abrir no período certo). */
export async function ultimaData(clienteId: string) {
  const { data } = await supabase.from('cb_movimentos').select('data').eq('cliente_id', clienteId).order('data', { ascending: false }).limit(1)
  return (data as { data: string }[] | null)?.[0]?.data ?? null
}

export async function atualizarMovimentos(ids: string[], patch: Partial<Movimento>) {
  for (let i = 0; i < ids.length; i += 200) {
    const { error } = await supabase.from('cb_movimentos').update(patch).in('id', ids.slice(i, i + 200))
    if (error) throw new Error(error.message)
  }
}

export async function excluirMovimentos(ids: string[], comNotas: Movimento[] = []) {
  // antes de excluir, desfaz as baixas (a nota volta a ficar em aberto)
  if (comNotas.length) await baixarNotas(comNotas.map((m) => ({ id: m.id, contrapartida: '', historico: m.historico, complemento: m.complemento, tem_nf: false, nf_numero: '', vinculos: [] })))
  for (let i = 0; i < ids.length; i += 200) {
    const { error } = await supabase.from('cb_movimentos').delete().in('id', ids.slice(i, i + 200))
    if (error) throw new Error(error.message)
  }
}

export interface Classificacao {
  id: string
  contrapartida: string
  historico: string
  complemento: string
  tem_nf: boolean
  regra_id: string | null
}

/** Grava a classificação de muitos movimentos numa chamada só (em blocos de 500). */
export async function classificarLote(itens: Classificacao[]) {
  let n = 0
  for (let i = 0; i < itens.length; i += 500) {
    const { data, error } = await supabase.rpc('cb_classificar_lote', { p_itens: itens.slice(i, i + 500) })
    if (error) throw new Error(error.message)
    n += Number(data ?? 0)
  }
  return n
}

/** Quantos movimentos sem conta a empresa tem em todos os períodos (e de quando a quando). */
export async function resumoSemConta(clienteId: string) {
  const base = () => supabase.from('cb_movimentos').select('data', { count: 'exact' }).eq('cliente_id', clienteId).eq('contrapartida', '').eq('desconsiderado', false)
  const [a, b] = await Promise.all([base().order('data').limit(1), base().order('data', { ascending: false }).limit(1)])
  if (a.error) throw new Error(a.error.message)
  const ini = (a.data as { data: string }[] | null)?.[0]?.data ?? null
  const fim = (b.data as { data: string }[] | null)?.[0]?.data ?? null
  return { n: a.count ?? 0, ini, fim }
}

// ---------------------------------------------------------------- notas (baixa de pagamentos/recebimentos)

/** Notas da empresa ainda em aberto (relatório importado). */
export async function carregarNotasAbertas(clienteId: string) {
  const r = await todas<Nota>((de, ate) => supabase.from('cb_notas').select('*').eq('cliente_id', clienteId).gt('aberto', 0.004).order('data').order('id').range(de, ate))
  return r.map((n) => ({ ...n, valor: Number(n.valor), valor_liquido: Number(n.valor_liquido), iss: Number(n.iss ?? 0), pago: Number(n.pago), aberto: Number(n.aberto) }))
}

/** Quantas notas a empresa tem de cada tipo (todas e em aberto). */
export async function contarNotas(clienteId: string) {
  const r: Partial<Record<TipoNota, { total: number; abertas: number }>> = {}
  const tipos: TipoNota[] = ['entrada', 'servico_tomado', 'servico_prestado', 'saida']
  await Promise.all(
    tipos.map(async (t) => {
      const [a, b] = await Promise.all([
        supabase.from('cb_notas').select('id', { count: 'exact', head: true }).eq('cliente_id', clienteId).eq('tipo', t),
        supabase.from('cb_notas').select('id', { count: 'exact', head: true }).eq('cliente_id', clienteId).eq('tipo', t).gt('aberto', 0.004),
      ])
      r[t] = { total: a.count ?? 0, abertas: b.count ?? 0 }
    }),
  )
  return r
}

/** Grava as notas do relatório; as que já existem (mesma chave) ficam como estão. Devolve quantas eram novas. */
export async function inserirNotas(clienteId: string, notas: NotaLida[], arquivo: string) {
  const existentes = new Set<string>()
  const chaves = notas.map((n) => n.chave)
  for (let i = 0; i < chaves.length; i += 300) {
    const { data, error } = await supabase.from('cb_notas').select('chave').eq('cliente_id', clienteId).in('chave', chaves.slice(i, i + 300))
    if (error) throw new Error(error.message)
    for (const x of (data as { chave: string }[]) ?? []) existentes.add(x.chave)
  }
  const novas = notas.filter((n) => !existentes.has(n.chave)).map((n) => ({ ...n, cliente_id: clienteId, arquivo }))
  await inserirEmLotes('cb_notas', novas)
  return novas.length
}

export async function excluirNotas(clienteId: string, tipo: TipoNota, soSemBaixa: boolean) {
  let q = supabase.from('cb_notas').delete().eq('cliente_id', clienteId).eq('tipo', tipo)
  if (soSemBaixa) q = q.eq('pago', 0)
  const { error } = await q
  if (error) throw new Error(error.message)
}

/** Notas em aberto da Conciliação de Fornecedores (o razão já importado lá). */
export async function carregarFontesFornecedores(clienteId: string): Promise<FonteFornecedores[]> {
  const { data, error } = await supabase.from('conc_fornecedores').select('id, conta, dados').eq('cliente_id', clienteId)
  if (error) return []
  return (data as FonteFornecedores[]) ?? []
}

/** Movimentos da empresa que já baixaram notas (todos os períodos). */
export async function carregarVinculados(clienteId: string) {
  const r = await todas<MovVinculado>((de, ate) => supabase.from('cb_movimentos').select('id, data, descricao, vinculos').eq('cliente_id', clienteId).neq('vinculos', '[]').order('id').range(de, ate))
  return r.map((m) => ({ ...m, vinculos: Array.isArray(m.vinculos) ? m.vinculos : [] }))
}

/** Grava baixas (ou desfaz) numa chamada só por bloco e recalcula o pago das notas. */
export async function baixarNotas(itens: Baixa[]) {
  let n = 0
  for (let i = 0; i < itens.length; i += 300) {
    const { data, error } = await supabase.rpc('cb_baixar_notas', { p_itens: itens.slice(i, i + 300) })
    if (error) throw new Error(error.message)
    n += Number(data ?? 0)
  }
  return n
}

export async function carregarContasNotas(clienteId: string) {
  const { data, error } = await supabase.from('cb_notas_contas').select('*').or(`cliente_id.is.null,cliente_id.eq.${clienteId}`)
  if (error) return []
  return (data as ContaNota[]) ?? []
}

export async function salvarContaNota(c: ContaNota) {
  const { error } = await supabase.from('cb_notas_contas').upsert({ cliente_id: c.cliente_id, tipo: c.tipo, conta: c.conta, historico: c.historico }, { onConflict: 'cliente_id,tipo' })
  if (error) throw new Error(error.message)
}

export async function excluirContaNota(clienteId: string, tipo: TipoNota) {
  const { error } = await supabase.from('cb_notas_contas').delete().eq('cliente_id', clienteId).eq('tipo', tipo)
  if (error) throw new Error(error.message)
}

export async function carregarExcecoes(clienteId: string) {
  const { data, error } = await supabase.from('cb_excecoes').select('id, cliente_id, texto').or(`cliente_id.is.null,cliente_id.eq.${clienteId}`).order('texto')
  if (error) return []
  return (data as Excecao[]) ?? []
}

export async function incluirExcecao(clienteId: string | null, texto: string) {
  const { data, error } = await supabase.from('cb_excecoes').insert({ cliente_id: clienteId, texto: texto.trim() }).select('id, cliente_id, texto').single()
  if (error) throw new Error(error.message)
  return data as Excecao
}

export async function excluirExcecao(id: string) {
  const { error } = await supabase.from('cb_excecoes').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

// ---------- extratos importados ----------

export interface Extrato {
  conta_bancaria_id: string
  arquivo: string
  /** Dia da importação (AAAA-MM-DD, horário de Brasília). */
  importado: string
  movimentos: number
  ini: string
  fim: string
  exportados: number
  baixas: number
  classificados: number
  entradas: number
  saidas: number
}

/** Extratos importados da empresa, agrupados por conta bancária, arquivo e dia da importação. */
export async function carregarExtratos(clienteId: string): Promise<Extrato[]> {
  const { data, error } = await supabase.rpc('cb_extratos', { p_cliente: clienteId })
  if (error) throw new Error(error.message)
  return ((data as Extrato[]) ?? []).map((e) => ({ ...e, arquivo: e.arquivo ?? '', entradas: Number(e.entradas), saidas: Number(e.saidas) }))
}

/** Exclui um extrato inteiro (desfaz as baixas de notas). Os já exportados só saem com `exportados`. */
export async function excluirExtrato(clienteId: string, e: Extrato, exportados: boolean): Promise<number> {
  const { data, error } = await supabase.rpc('cb_excluir_extrato', {
    p_cliente: clienteId,
    p_conta: e.conta_bancaria_id,
    p_arquivo: e.arquivo,
    p_importado: e.importado,
    p_exportados: exportados,
  })
  if (error) throw new Error(error.message)
  return Number(data) || 0
}

export const chaveExtrato = (e: Extrato) => `${e.conta_bancaria_id}|${e.arquivo}|${e.importado}`

/** Extratos que parecem repetidos: mesmo período, quantidade e totais de outro extrato importado. */
export function extratosRepetidos(lista: Extrato[]): Map<string, Extrato[]> {
  const grupos = new Map<string, Extrato[]>()
  for (const e of lista) {
    const k = `${e.ini}|${e.fim}|${e.movimentos}|${e.entradas.toFixed(2)}|${e.saidas.toFixed(2)}`
    grupos.set(k, [...(grupos.get(k) ?? []), e])
  }
  const r = new Map<string, Extrato[]>()
  for (const g of grupos.values()) if (g.length > 1) for (const e of g) r.set(chaveExtrato(e), g.filter((x) => x !== e))
  return r
}

// ---------- saldos (para fechar com o razão) ----------

export interface SaldoConta {
  conta_bancaria_id: string
  /** Saldo no fim do dia anterior ao início do período (null = nenhum saldo conhecido nessa conta). */
  saldo_inicial: number | null
  base_data: string | null
  base_origem: 'extrato' | 'manual' | null
  base_arquivo: string | null
  /** Último saldo conhecido dentro do período (do extrato ou informado), para conferir. */
  ext_data: string | null
  ext_saldo: number | null
  ext_origem: 'extrato' | 'manual' | null
}

export async function carregarSaldos(clienteId: string, ini: string, fim: string): Promise<SaldoConta[]> {
  const { data, error } = await supabase.rpc('cb_saldos_periodo', { p_cliente: clienteId, p_ini: ini, p_fim: fim })
  if (error) throw new Error(error.message)
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))
  return ((data as SaldoConta[]) ?? []).map((s) => ({ ...s, saldo_inicial: num(s.saldo_inicial), ext_saldo: num(s.ext_saldo) }))
}

/** Grava (ou troca) o saldo no fim do dia `data`. */
export async function salvarSaldo(s: { cliente_id: string; conta_bancaria_id: string; data: string; saldo: number; origem: 'extrato' | 'manual'; arquivo?: string }) {
  const { error } = await supabase
    .from('cb_saldos')
    .upsert({ ...s, saldo: Math.round(s.saldo * 100) / 100, arquivo: s.arquivo ?? '', created_at: new Date().toISOString() }, { onConflict: 'conta_bancaria_id,data,origem' })
  if (error) throw new Error(error.message)
}

export async function excluirSaldoManual(contaId: string, data: string) {
  const { error } = await supabase.from('cb_saldos').delete().eq('conta_bancaria_id', contaId).eq('data', data).eq('origem', 'manual')
  if (error) throw new Error(error.message)
}

/** Dia anterior (AAAA-MM-DD). */
export function diaAnterior(iso: string) {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

/**
 * Saldo de cada conta no período: inicial (do banco) + entradas − saídas = final; e a conferência com o
 * último saldo conhecido dentro do período (saldo do extrato naquele dia × saldo calculado pelos movimentos).
 */
export function fecharSaldo(s: SaldoConta | undefined, movs: Pick<Movimento, 'data' | 'valor' | 'natureza'>[]) {
  let ent = 0
  let sai = 0
  let ateExt = 0
  for (const m of movs) {
    if (m.natureza === 'C') ent += m.valor
    else sai += m.valor
    if (s?.ext_data && m.data <= s.ext_data) ateExt += m.natureza === 'C' ? m.valor : -m.valor
  }
  const r2 = (v: number) => Math.round(v * 100) / 100
  const inicial = s?.saldo_inicial ?? null
  const final = inicial === null ? null : r2(inicial + ent - sai)
  const calcExt = inicial !== null && s?.ext_data ? r2(inicial + ateExt) : null
  const diferenca = calcExt !== null && s?.ext_saldo !== null && s?.ext_saldo !== undefined ? r2(s.ext_saldo - calcExt) : null
  return { inicial, ent: r2(ent), sai: r2(sai), final, calcExt, diferenca }
}

/** Primeiro e último dia com movimento da empresa (para buscar em todos os períodos). */
export async function faixaDeDatas(clienteId: string) {
  const base = () => supabase.from('cb_movimentos').select('data').eq('cliente_id', clienteId)
  const [a, b] = await Promise.all([base().order('data').limit(1), base().order('data', { ascending: false }).limit(1)])
  if (a.error) throw new Error(a.error.message)
  const ini = (a.data as { data: string }[] | null)?.[0]?.data ?? null
  const fim = (b.data as { data: string }[] | null)?.[0]?.data ?? null
  return ini && fim ? { ini, fim } : null
}
