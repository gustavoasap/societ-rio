// Movimentação Bancária pelo cliente: links por empresa (escritório) e chamadas da página pública do cliente.
import { supabase } from '../../lib/supabase'
import { baixasDoBanco, baixasPendentes, type BaixaDoBanco } from './documentos'
import { carregarVinculados } from './dados'
import { nfNum, normalizarDados, situacoes, SALDO_ANTERIOR, tokensForn, TIPOS_AJUSTE, type Dados, type SituacaoTitulo } from '../fornecedores/conciliacao'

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
  /** Período mostrado ao cliente (vazio = todos os pendentes). */
  ini: string | null
  fim: string | null
  /** O cliente pode enviar extrato; se não, só responde o que já está na conciliação. */
  permite_extrato: boolean
  created_at: string
  adm_clientes: { codigo: number; razao_social: string } | null
  /** Movimentos que vieram por este link e quantos já têm resposta do cliente. */
  importados?: number
  respondidos?: number
}

/** "01/10/2026 a 31/10/2026", "a partir de …", "até …" ou "" (sem período). */
export function textoPeriodo(ini: string | null, fim: string | null) {
  const br = (d: string) => d.slice(0, 10).split('-').reverse().join('/')
  if (ini && fim) return `${br(ini)} a ${br(fim)}`
  if (ini) return `a partir de ${br(ini)}`
  if (fim) return `até ${br(fim)}`
  return ''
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
    .select('id, cliente_id, token, descricao, expira_em, revogado_em, ultimo_acesso, acessos, ini, fim, permite_extrato, created_at, adm_clientes(codigo, razao_social)')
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

export async function criarLink(clienteId: string, dias: number, descricao: string, opc: { ini?: string | null; fim?: string | null; permiteExtrato?: boolean } = {}) {
  const expira = new Date(Date.now() + dias * 86_400_000)
  expira.setHours(23, 59, 59, 0)
  const { data, error } = await supabase
    .from('cb_links')
    .insert({
      cliente_id: clienteId,
      descricao: descricao.trim(),
      expira_em: expira.toISOString(),
      ini: opc.ini || null,
      fim: opc.fim || null,
      permite_extrato: opc.permiteExtrato ?? true,
    })
    .select('token')
    .single()
  if (error) throw new Error(error.message)
  return (data as { token: string }).token
}

/** Movimento pendente da empresa, como o escritório vê antes de gerar o link. */
export interface MovPendente {
  id: string
  conta_bancaria_id: string
  data: string
  descricao: string
  valor: number
  natureza: 'C' | 'D'
  contrapartida: string
  pergunta: string
  ocultar_cliente: boolean
  obs_cliente: string
}

/**
 * Movimentos que entram num link desta empresa/período (mesma regra da função cbl_visivel: sem conta e não exportado,
 * ou na conta de pendência), inclusive os que o escritório tirou do link (ocultar_cliente), para poder voltar atrás.
 */
export async function carregarPendentes(clienteId: string, ini: string, fim: string): Promise<{ movs: MovPendente[]; contasPendencia: string[] }> {
  const { data: pc, error: e1 } = await supabase.from('cb_plano_contas').select('reduzido').ilike('descricao', 'pend_ncia%')
  if (e1) throw new Error(e1.message)
  const contasPendencia = ((pc as { reduzido: string }[]) ?? []).map((c) => c.reduzido).filter((r) => /^[\w.-]+$/.test(r))
  const movs: MovPendente[] = []
  for (let de = 0; de < 5000; de += 1000) {
    let q = supabase
      .from('cb_movimentos')
      .select('id, conta_bancaria_id, data, descricao, valor, natureza, contrapartida, pergunta, ocultar_cliente, obs_cliente')
      .eq('cliente_id', clienteId)
      .eq('desconsiderado', false)
      .or(`and(contrapartida.eq."",exportado_em.is.null)${contasPendencia.length ? `,contrapartida.in.(${contasPendencia.join(',')})` : ''}`)
    if (ini) q = q.gte('data', ini)
    if (fim) q = q.lte('data', fim)
    const { data, error } = await q.order('data').order('id').range(de, de + 999)
    if (error) throw new Error(error.message)
    const lote = (data as MovPendente[]) ?? []
    movs.push(...lote.map((m) => ({ ...m, valor: Number(m.valor), pergunta: m.pergunta ?? '', obs_cliente: m.obs_cliente ?? '', ocultar_cliente: !!m.ocultar_cliente })))
    if (lote.length < 1000) break
  }
  return { movs, contasPendencia }
}

/** Pergunta do escritório e/ou tirar do link do cliente. */
export async function salvarMovLink(ids: string[], patch: Partial<Pick<MovPendente, 'pergunta' | 'ocultar_cliente'>>) {
  for (let i = 0; i < ids.length; i += 200) {
    const { error } = await supabase.from('cb_movimentos').update(patch).in('id', ids.slice(i, i + 200))
    if (error) throw new Error(error.message)
  }
}

// ---------- notas da Conciliação de Fornecedores ----------

/** Baixa já registrada na nota (pagamento vinculado ou ajuste), como o cliente pode ver. Valor com sinal: baixa < 0. */
export interface ItemBaixa {
  data: string
  descricao: string
  valor: number
  tipo: 'pagamento' | 'ajuste'
}

/** Pagamentos e ajustes da nota na Conciliação de Fornecedores, em ordem de data. */
export function composicaoDaNota(s: Pick<SituacaoTitulo, 'pagamentos' | 't'>, doBanco: BaixaDoBanco[] = []): ItemBaixa[] {
  const pags: ItemBaixa[] = [
    ...s.pagamentos.map((l) => ({ data: l.data, descricao: l.hist || 'Pagamento', valor: -Math.round(l.d * 100) / 100, tipo: 'pagamento' as const })),
    // baixada na Conciliação Bancária e ainda não no razão
    ...doBanco.map((b) => ({ data: b.data, descricao: b.descricao || 'Pagamento (extrato bancário)', valor: -Math.round(b.valor * 100) / 100, tipo: 'pagamento' as const })),
  ]
  const ajs: ItemBaixa[] = s.t.ajustes.map((a) => ({
    data: a.data,
    descricao: [TIPOS_AJUSTE[a.tipo]?.nome ?? 'Ajuste', a.obs].filter(Boolean).join(' – '),
    valor: Math.round((TIPOS_AJUSTE[a.tipo]?.efeito ?? -1) * a.valor * 100) / 100,
    tipo: 'ajuste',
  }))
  return [...pags, ...ajs].sort((a, b) => a.data.localeCompare(b.data))
}

/** Nota em aberto (Conciliação de Fornecedores) que pode ir para o cliente, com o que já foi escolhido/respondido. */
export interface NotaAberta {
  conc_id: string
  titulo_id: string
  conta: string
  fornecedor: string
  nf: string
  data: string | null
  valor: number
  aberto: number
  pago: number
  /** Registro em cb_link_notas (se já foi escolhida alguma vez). */
  id: string | null
  enviar: boolean
  pergunta: string
  resposta: string
  resposta_em: string | null
  /** O cliente vê os pagamentos/ajustes já registrados (nota paga em parte). */
  mostrar_composicao: boolean
  composicao: ItemBaixa[]
  /** Já foi paga depois de escolhida (sai do link). */
  quitada?: boolean
}

interface LinhaLinkNota {
  id: string
  conc_id: string
  titulo_id: string
  enviar: boolean
  pergunta: string
  resposta: string
  resposta_em: string | null
  mostrar_composicao: boolean
  composicao: ItemBaixa[]
  conta: string
  fornecedor: string
  nf: string
  data: string | null
  valor: number
  aberto: number
}

/**
 * Notas sem pagamento (ou pagas em parte) de todas as contas da Conciliação de Fornecedores da empresa, junto com as
 * já escolhidas para o link. Atualiza a cópia das escolhidas (valor/aberto) e tira do link as que foram quitadas.
 */
export async function carregarNotasAbertas(clienteId: string): Promise<NotaAberta[]> {
  const [{ data: regs, error: e1 }, { data: ln, error: e2 }, vinculados] = await Promise.all([
    supabase.from('conc_fornecedores').select('id, conta, dados').eq('cliente_id', clienteId),
    supabase.from('cb_link_notas').select('id, conc_id, titulo_id, enviar, pergunta, resposta, resposta_em, mostrar_composicao, composicao, conta, fornecedor, nf, data, valor, aberto').eq('cliente_id', clienteId),
    // pagamentos do extrato que baixaram notas da Conciliação de Fornecedores (mesma regra da Conciliação Bancária)
    carregarVinculados(clienteId),
  ])
  const comNf = await movimentosComNf(clienteId)
  if (e1) throw new Error(e1.message)
  if (e2) throw new Error(e2.message)
  const salvas = new Map(((ln as LinhaLinkNota[]) ?? []).map((n) => [`${n.conc_id}|${n.titulo_id}`, n]))
  const out: NotaAberta[] = []
  const vistos = new Set<string>()
  const atualizar: { id: string; aberto: number; valor: number; enviar: boolean; composicao: ItemBaixa[] }[] = []
  const registros = ((regs as { id: string; conta: string; dados: Partial<Dados> }[]) ?? []).map((r) => ({ ...r, sits: situacoes(normalizarDados(r.dados)) }))
  // quantas notas da empresa têm cada número (número repetido exige o nome do fornecedor no histórico)
  const porNumero = new Map<string, number>()
  for (const r of registros) for (const st of r.sits) if (st.existe && st.t.id !== SALDO_ANTERIOR && nfNum(st.t.nf)) porNumero.set(nfNum(st.t.nf), (porNumero.get(nfNum(st.t.nf)) ?? 0) + 1)
  const movUsados = new Set<string>()
  for (const r of registros) {
    const doBanco = baixasDoBanco(r.id, vinculados)
    for (const st of r.sits) {
      if (st.t.id === SALDO_ANTERIOR || !st.existe) continue
      // movimento do extrato com "Tem NF" e o número desta nota (sem a baixa de notas)
      const num = nfNum(st.t.nf)
      const tok = tokensForn(st.t.forn)
      const porNf: BaixaDoBanco[] = []
      for (const m of num ? (comNf.get(num) ?? []) : []) {
        if (movUsados.has(m.id) || m.valor > st.valor + 0.01) continue
        if ((porNumero.get(num) ?? 0) > 1 && !tok.some((t) => tokensForn(m.descricao).includes(t))) continue
        movUsados.add(m.id)
        porNf.push({ data: m.data, valor: m.valor, descricao: m.descricao })
      }
      const pend = baixasPendentes(st.pagamentos, [...(doBanco.get(st.t.id) ?? []), ...porNf])
      const pagoBanco = pend.reduce((t, b) => t + b.valor, 0)
      const s = { ...st, aberto: Math.round((st.aberto - pagoBanco) * 100) / 100, pago: Math.round((st.pago + pagoBanco) * 100) / 100 }
      const k = `${r.id}|${s.t.id}`
      const sv = salvas.get(k)
      const emAberto = s.aberto > 0.005
      if (!emAberto && !sv) continue
      vistos.add(k)
      const quitada = !emAberto
      const comp = composicaoDaNota(s, pend)
      if (sv && (Number(sv.aberto) !== s.aberto || Number(sv.valor) !== s.valor || (quitada && sv.enviar) || JSON.stringify(sv.composicao ?? []) !== JSON.stringify(comp)))
        atualizar.push({ id: sv.id, aberto: s.aberto, valor: s.valor, enviar: quitada ? false : sv.enviar, composicao: comp })
      out.push({
        conc_id: r.id,
        titulo_id: s.t.id,
        conta: r.conta ?? '',
        fornecedor: s.t.forn,
        nf: s.t.nf,
        data: s.t.data || null,
        valor: s.valor,
        aberto: s.aberto,
        pago: s.pago,
        id: sv?.id ?? null,
        enviar: sv ? sv.enviar && !quitada : false,
        pergunta: sv?.pergunta ?? '',
        resposta: sv?.resposta ?? '',
        resposta_em: sv?.resposta_em ?? null,
        mostrar_composicao: sv?.mostrar_composicao ?? false,
        composicao: comp,
        quitada,
      })
    }
  }
  // nota escolhida que sumiu da conciliação (razão reimportado/apagado): sai do link
  for (const [k, sv] of salvas) if (!vistos.has(k) && sv.enviar) atualizar.push({ id: sv.id, aberto: Number(sv.aberto), valor: Number(sv.valor), enviar: false, composicao: sv.composicao ?? [] })
  for (const a of atualizar) await supabase.from('cb_link_notas').update({ aberto: a.aberto, valor: a.valor, enviar: a.enviar, composicao: a.composicao, updated_at: new Date().toISOString() }).eq('id', a.id)
  return out
    .filter((n) => !n.quitada || n.resposta)
    .sort((a, b) => Number(b.enviar) - Number(a.enviar) || (a.data ?? '').localeCompare(b.data ?? '') || a.fornecedor.localeCompare(b.fornecedor))
}

/**
 * Saídas do extrato com "Tem NF" e número informado, sem baixa de notas (vinculos vazio), por número da NF. Contam como
 * pagamento da nota da Conciliação de Fornecedores de mesmo número.
 */
async function movimentosComNf(clienteId: string) {
  const r = new Map<string, { id: string; data: string; descricao: string; valor: number }[]>()
  for (let de = 0; de < 20000; de += 1000) {
    const { data, error } = await supabase
      .from('cb_movimentos')
      .select('id, data, descricao, valor, nf_numero')
      .eq('cliente_id', clienteId)
      .eq('natureza', 'D')
      .eq('tem_nf', true)
      .eq('desconsiderado', false)
      .eq('vinculos', '[]')
      .neq('nf_numero', '')
      .order('id')
      .range(de, de + 999)
    if (error) throw new Error(error.message)
    const lote = (data as { id: string; data: string; descricao: string; valor: number; nf_numero: string }[]) ?? []
    for (const m of lote) {
      const n = nfNum(m.nf_numero)
      if (n) r.set(n, [...(r.get(n) ?? []), { id: m.id, data: m.data, descricao: m.descricao, valor: Number(m.valor) }])
    }
    if (lote.length < 1000) break
  }
  return r
}

/** Escolhe (ou tira) notas do link e/ou grava a observação do escritório. Devolve o id de cada nota. */
export async function salvarNotasLink(clienteId: string, notas: NotaAberta[], patch: { enviar?: boolean; pergunta?: string; mostrar_composicao?: boolean }) {
  const linhas = notas.map((n) => ({
    cliente_id: clienteId,
    conc_id: n.conc_id,
    titulo_id: n.titulo_id,
    conta: n.conta,
    fornecedor: n.fornecedor,
    nf: n.nf,
    data: n.data,
    valor: n.valor,
    aberto: n.aberto,
    enviar: patch.enviar ?? n.enviar,
    pergunta: (patch.pergunta ?? n.pergunta).slice(0, 1000),
    mostrar_composicao: patch.mostrar_composicao ?? n.mostrar_composicao,
    composicao: n.composicao,
    updated_at: new Date().toISOString(),
  }))
  const ids = new Map<string, string>()
  for (let i = 0; i < linhas.length; i += 200) {
    const { data, error } = await supabase.from('cb_link_notas').upsert(linhas.slice(i, i + 200), { onConflict: 'conc_id,titulo_id' }).select('id, conc_id, titulo_id')
    if (error) throw new Error(error.message)
    for (const r of (data as { id: string; conc_id: string; titulo_id: string }[]) ?? []) ids.set(`${r.conc_id}|${r.titulo_id}`, r.id)
  }
  return ids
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

/** Exclui o link. As respostas e anexos do cliente continuam guardados na empresa. */
export async function excluirLink(id: string) {
  const { error } = await supabase.from('cb_links').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

export interface PerguntaMov {
  id: string
  conta_bancaria_id: string
  data: string
  descricao: string
  valor: number
  natureza: 'C' | 'D'
  pergunta: string
  resposta: string
  resposta_em: string | null
}

export interface PerguntaNota {
  id: string
  fornecedor: string
  nf: string
  data: string | null
  valor: number
  aberto: number
  pergunta: string
  resposta: string
  resposta_em: string | null
}

export interface RespostasDoLink {
  movs: PerguntaMov[]
  notas: PerguntaNota[]
  anexos: AnexoLink[]
  contas: Map<string, string>
}

/**
 * O que foi perguntado no link e o que o cliente respondeu: movimentos do período do link com pergunta do escritório
 * ou resposta do cliente, notas enviadas (ou respondidas) e os anexos.
 */
export async function carregarRespostasDoLink(l: Pick<LinkCliente, 'id' | 'cliente_id' | 'ini' | 'fim'>): Promise<RespostasDoLink> {
  const movs: PerguntaMov[] = []
  for (let de = 0; de < 5000; de += 1000) {
    let q = supabase
      .from('cb_movimentos')
      .select('id, conta_bancaria_id, data, descricao, valor, natureza, pergunta, obs_cliente, obs_cliente_em')
      .eq('cliente_id', l.cliente_id)
      .eq('ocultar_cliente', false)
      .or('pergunta.neq."",obs_cliente.neq.""')
    if (l.ini) q = q.gte('data', l.ini)
    if (l.fim) q = q.lte('data', l.fim)
    const { data, error } = await q.order('data').order('id').range(de, de + 999)
    if (error) throw new Error(error.message)
    const lote = (data as (Omit<PerguntaMov, 'resposta' | 'resposta_em'> & { obs_cliente: string | null; obs_cliente_em: string | null })[]) ?? []
    movs.push(
      ...lote.map((m) => ({
        id: m.id,
        conta_bancaria_id: m.conta_bancaria_id,
        data: m.data,
        descricao: m.descricao,
        valor: Number(m.valor),
        natureza: m.natureza,
        pergunta: m.pergunta ?? '',
        resposta: m.obs_cliente ?? '',
        resposta_em: m.obs_cliente_em,
      })),
    )
    if (lote.length < 1000) break
  }
  const [rn, rc, anexos] = await Promise.all([
    supabase
      .from('cb_link_notas')
      .select('id, fornecedor, nf, data, valor, aberto, pergunta, resposta, resposta_em, enviar')
      .eq('cliente_id', l.cliente_id)
      .or('and(enviar.eq.true,pergunta.neq.""),resposta.neq.""')
      .order('fornecedor')
      .limit(2000),
    supabase.from('cb_contas_bancarias').select('id, banco_nome, apelido, conta').eq('cliente_id', l.cliente_id),
    carregarAnexos(l.cliente_id),
  ])
  if (rn.error) throw new Error(rn.error.message)
  const notas = ((rn.data as (PerguntaNota & { enviar: boolean })[]) ?? []).map((n) => ({
    id: n.id,
    fornecedor: n.fornecedor,
    nf: n.nf,
    data: n.data,
    valor: Number(n.valor),
    aberto: Number(n.aberto),
    pergunta: n.pergunta ?? '',
    resposta: n.resposta ?? '',
    resposta_em: n.resposta_em,
  }))
  const contas = new Map<string, string>()
  for (const c of (rc.data as { id: string; banco_nome: string; apelido: string; conta: string }[]) ?? []) contas.set(c.id, c.apelido || [c.banco_nome, c.conta].filter(Boolean).join(' '))
  const daqui = new Set([...movs.map((m) => m.id), ...notas.map((n) => n.id)])
  return {
    movs,
    notas,
    // anexos deste link, ou ligados a um item mostrado aqui
    anexos: anexos.filter((a) => a.link_id === l.id || (a.movimento_id && daqui.has(a.movimento_id)) || (a.nota_id && daqui.has(a.nota_id))),
    contas,
  }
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
  /** Pergunta do escritório sobre o movimento. */
  pergunta: string
}

export interface NotaDoCliente {
  id: string
  fornecedor: string
  nf: string
  data: string | null
  valor: number
  aberto: number
  pergunta: string
  resposta: string
  /** Pagamentos/ajustes já registrados (só quando o escritório escolhe mostrar). */
  composicao: ItemBaixa[]
}

export interface AnexoDoCliente {
  id: string
  nome: string
  tamanho: number
  movimento_id: string | null
  nota_id: string | null
  created_at: string
}

export interface PaginaCliente {
  empresa: string
  expira_em: string
  ini: string | null
  fim: string | null
  permite_extrato: boolean
  contas: ContaDoCliente[]
  movimentos: MovDoCliente[]
  notas: NotaDoCliente[]
  link_id: string
  anexos: AnexoDoCliente[]
}

const msg = (e: { message: string }) => e.message

export async function abrirPagina(token: string): Promise<PaginaCliente> {
  const { data, error } = await supabase.rpc('cbl_abrir', { p_token: token })
  if (error) throw new Error(msg(error))
  const r = data as PaginaCliente
  return { ...r, permite_extrato: r.permite_extrato ?? true, ini: r.ini ?? null, fim: r.fim ?? null, movimentos: (r.movimentos ?? []).map((m) => ({ ...m, valor: Number(m.valor), obs_cliente: m.obs_cliente ?? '', pergunta: m.pergunta ?? '' })), contas: r.contas ?? [], anexos: r.anexos ?? [], notas: (r.notas ?? []).map((n) => ({ ...n, valor: Number(n.valor), aberto: Number(n.aberto), pergunta: n.pergunta ?? '', resposta: n.resposta ?? '', composicao: (n.composicao ?? []).map((c) => ({ ...c, valor: Number(c.valor) })) })) }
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

export async function responderNota(token: string, id: string, texto: string) {
  const { error } = await supabase.rpc('cbl_responder_nota', { p_token: token, p_id: id, p_texto: texto })
  if (error) throw new Error(msg(error))
}

// ---------- anexos (planilha, PDF, foto…) ----------

export const BUCKET_ANEXOS = 'movimentacao-cliente'
export const LIMITE_ANEXO = 25 * 1024 * 1024

export const tamanhoArquivo = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

function nomeSeguro(nome: string) {
  const base = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_').slice(-120)
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${base || 'arquivo'}`
}

/** O cliente envia um arquivo pelo link (pasta = id do link) e registra a que ele se refere. */
export async function enviarAnexo(token: string, linkId: string, arquivo: File, ref: { movimento?: string; nota?: string } = {}) {
  if (arquivo.size > LIMITE_ANEXO) throw new Error(`${arquivo.name}: maior que 25 MB.`)
  const caminho = `${linkId}/${nomeSeguro(arquivo.name)}`
  const { error } = await supabase.storage.from(BUCKET_ANEXOS).upload(caminho, arquivo, { contentType: arquivo.type || undefined, upsert: false })
  if (error) throw new Error(`${arquivo.name}: ${error.message}`)
  const { data, error: e2 } = await supabase.rpc('cbl_anexar', {
    p_token: token,
    p_caminho: caminho,
    p_nome: arquivo.name,
    p_tamanho: arquivo.size,
    p_tipo: arquivo.type,
    p_movimento: ref.movimento ?? null,
    p_nota: ref.nota ?? null,
  })
  if (e2) throw new Error(msg(e2))
  return data as AnexoDoCliente
}

export async function removerAnexoCliente(token: string, id: string) {
  const { error } = await supabase.rpc('cbl_remover_anexo', { p_token: token, p_id: id })
  if (error) throw new Error(msg(error))
}

/** Escritório: anexos enviados pelos clientes. */
export interface AnexoLink extends AnexoDoCliente {
  caminho: string
  link_id: string | null
}

export async function carregarAnexos(clienteId: string): Promise<AnexoLink[]> {
  const { data, error } = await supabase
    .from('cb_link_anexos')
    .select('id, nome, tamanho, movimento_id, nota_id, created_at, caminho, link_id')
    .eq('cliente_id', clienteId)
    .order('created_at')
    .limit(1000)
  if (error) throw new Error(error.message)
  return (data as AnexoLink[]) ?? []
}

export async function baixarAnexo(a: Pick<AnexoLink, 'caminho' | 'nome'>) {
  const { data, error } = await supabase.storage.from(BUCKET_ANEXOS).createSignedUrl(a.caminho, 120, { download: a.nome })
  if (error || !data) throw new Error(error?.message ?? 'Não foi possível baixar o arquivo.')
  window.open(data.signedUrl, '_blank', 'noopener')
}

export async function excluirAnexo(a: Pick<AnexoLink, 'id' | 'caminho'>) {
  const { error } = await supabase.storage.from(BUCKET_ANEXOS).remove([a.caminho])
  if (error) throw new Error(error.message)
  const { error: e2 } = await supabase.from('cb_link_anexos').delete().eq('id', a.id)
  if (e2) throw new Error(e2.message)
}

// ---------- aviso de respostas novas (página inicial) ----------

export interface RespostaNova {
  cliente_id: string
  codigo: number
  razao_social: string
  movimentos: number
  notas: number
  anexos: number
  ultima: string
}

/** Empresas com respostas/anexos do cliente depois da última vez que o Contábil abriu a empresa (vazio para os demais). */
export async function respostasNovas(): Promise<RespostaNova[]> {
  const { data, error } = await supabase.rpc('cb_respostas_novas')
  if (error) return []
  return ((data as RespostaNova[]) ?? []).map((r) => ({ ...r, movimentos: Number(r.movimentos), notas: Number(r.notas), anexos: Number(r.anexos) }))
}

/** O Contábil viu as respostas desta empresa (some do aviso da página inicial). */
export async function marcarVisto(clienteId: string) {
  await supabase.from('cb_links_vistos').upsert({ cliente_id: clienteId, visto_em: new Date().toISOString() }, { onConflict: 'cliente_id' })
}
