// Movimentação Bancária pelo cliente: links por empresa (escritório) e chamadas da página pública do cliente.
import { supabase } from '../../lib/supabase'

// ---------- escritório ----------

export interface LinkCliente {
  id: string
  cliente_id: string
  token: string
  descricao: string
  expira_em: string
  revogado_em: string | null
  ultimo_acesso: string | null
  acessos: number
  created_at: string
  adm_clientes: { codigo: number; razao_social: string } | null
  /** Movimentos que vieram por este link e quantos já têm resposta do cliente. */
  importados?: number
  respondidos?: number
}

export const urlDoLink = (token: string) => `${window.location.origin}/movimentacao/${token}`

export function situacaoLink(l: Pick<LinkCliente, 'expira_em' | 'revogado_em'>, agora = new Date()) {
  if (l.revogado_em) return 'cancelado' as const
  if (new Date(l.expira_em) < agora) return 'vencido' as const
  return 'ativo' as const
}

export async function carregarLinks(): Promise<LinkCliente[]> {
  const { data, error } = await supabase
    .from('cb_links')
    .select('id, cliente_id, token, descricao, expira_em, revogado_em, ultimo_acesso, acessos, created_at, adm_clientes(codigo, razao_social)')
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) throw new Error(error.message)
  const links = (data as unknown as LinkCliente[]) ?? []
  if (!links.length) return links
  // contagem do que veio por cada link
  const ids = links.map((l) => l.id)
  const cont = new Map<string, { importados: number; respondidos: number }>()
  for (let i = 0; i < ids.length; i += 50) {
    for (let de = 0; ; de += 1000) {
      const { data: ms, error: e2 } = await supabase.from('cb_movimentos').select('link_id, obs_cliente').in('link_id', ids.slice(i, i + 50)).range(de, de + 999)
      if (e2) throw new Error(e2.message)
      for (const m of (ms as { link_id: string; obs_cliente: string }[]) ?? []) {
        const c = cont.get(m.link_id) ?? { importados: 0, respondidos: 0 }
        c.importados++
        if (m.obs_cliente) c.respondidos++
        cont.set(m.link_id, c)
      }
      if (!ms || ms.length < 1000) break
    }
  }
  return links.map((l) => ({ ...l, ...(cont.get(l.id) ?? { importados: 0, respondidos: 0 }) }))
}

export async function criarLink(clienteId: string, dias: number, descricao: string) {
  const expira = new Date(Date.now() + dias * 86_400_000)
  expira.setHours(23, 59, 59, 0)
  const { data, error } = await supabase.from('cb_links').insert({ cliente_id: clienteId, descricao: descricao.trim(), expira_em: expira.toISOString() }).select('token').single()
  if (error) throw new Error(error.message)
  return (data as { token: string }).token
}

export async function cancelarLink(id: string) {
  const { error } = await supabase.from('cb_links').update({ revogado_em: new Date().toISOString() }).eq('id', id)
  if (error) throw new Error(error.message)
}

export async function prorrogarLink(id: string, dias: number) {
  const expira = new Date(Date.now() + dias * 86_400_000)
  expira.setHours(23, 59, 59, 0)
  const { error } = await supabase.from('cb_links').update({ expira_em: expira.toISOString(), revogado_em: null }).eq('id', id)
  if (error) throw new Error(error.message)
}

// ---------- página do cliente (sem login: só as funções cbl_*) ----------

export interface ContaDoCliente {
  id: string
  banco_codigo: string
  banco_nome: string
  agencia: string
  conta: string
  apelido: string
}

export interface MovDoCliente {
  id: string
  conta_bancaria_id: string
  data: string
  descricao: string
  valor: number
  natureza: 'C' | 'D'
  obs_cliente: string
}

export interface PaginaCliente {
  empresa: string
  expira_em: string
  contas: ContaDoCliente[]
  movimentos: MovDoCliente[]
}

const msg = (e: { message: string }) => e.message

export async function abrirPagina(token: string): Promise<PaginaCliente> {
  const { data, error } = await supabase.rpc('cbl_abrir', { p_token: token })
  if (error) throw new Error(msg(error))
  const r = data as PaginaCliente
  return { ...r, movimentos: (r.movimentos ?? []).map((m) => ({ ...m, valor: Number(m.valor), obs_cliente: m.obs_cliente ?? '' })), contas: r.contas ?? [] }
}

export async function enviarExtrato(
  token: string,
  conta: { id: string } | { banco_codigo: string; banco_nome: string; agencia: string; conta: string },
  arquivo: string,
  movs: { data: string; descricao: string; documento: string; valor: number; natureza: 'C' | 'D'; chave: string }[],
  saldoInicial: number | null,
  saldoFinal: number | null,
) {
  const { data, error } = await supabase.rpc('cbl_importar', { p_token: token, p_conta: conta, p_arquivo: arquivo, p_movs: movs, p_saldo_inicial: saldoInicial, p_saldo_final: saldoFinal })
  if (error) throw new Error(msg(error))
  return data as { conta_id: string; novos: number; repetidos: number }
}

export async function informar(token: string, id: string, texto: string) {
  const { error } = await supabase.rpc('cbl_informar', { p_token: token, p_id: id, p_texto: texto })
  if (error) throw new Error(msg(error))
}
