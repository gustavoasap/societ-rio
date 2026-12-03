// Acesso ao Supabase da Conciliação Bancária (tabelas cb_*).
import { supabase } from '../../lib/supabase'
import { alcance } from './lancamentos'
import type { ContaBancaria, ContaPlano, Historico, Movimento, Regra } from './tipos'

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
  descricao: m.descricao ?? '',
  documento: m.documento ?? '',
  contrapartida: m.contrapartida ?? '',
  historico: m.historico ?? '',
  complemento: m.complemento ?? '',
  tem_nf: !!m.tem_nf,
  nf_numero: m.nf_numero ?? '',
  exportado_em: m.exportado_em ?? null,
})

const COLS_MOV = 'id, cliente_id, conta_bancaria_id, data, descricao, documento, valor, natureza, chave, contrapartida, historico, complemento, tem_nf, nf_numero, regra_id, arquivo, exportado_em'

export async function carregarMovimentos(clienteId: string, ini: string, fim: string) {
  const r = await todas<Movimento>((de, ate) =>
    supabase.from('cb_movimentos').select(COLS_MOV).eq('cliente_id', clienteId).gte('data', ini).lte('data', fim).order('data').order('created_at').order('id').range(de, ate),
  )
  return r.map(normalizarMov)
}

export async function movimentosPendentes(clienteId: string) {
  const r = await todas<Movimento>((de, ate) =>
    supabase.from('cb_movimentos').select(COLS_MOV).eq('cliente_id', clienteId).eq('contrapartida', '').is('exportado_em', null).order('data').range(de, ate),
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

export async function excluirMovimentos(ids: string[]) {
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
  const base = () => supabase.from('cb_movimentos').select('data', { count: 'exact' }).eq('cliente_id', clienteId).eq('contrapartida', '')
  const [a, b] = await Promise.all([base().order('data').limit(1), base().order('data', { ascending: false }).limit(1)])
  if (a.error) throw new Error(a.error.message)
  const ini = (a.data as { data: string }[] | null)?.[0]?.data ?? null
  const fim = (b.data as { data: string }[] | null)?.[0]?.data ?? null
  return { n: a.count ?? 0, ini, fim }
}
