// Acesso ao banco do Formulário de Abertura de Empresa: telas do escritório e página pública do cliente.
import { supabase } from '../../lib/supabase'
import type { Arquivo, BlocoAtividades, Estrutura, Formulario, RespostaCliente, Respostas } from './tipos'

export const BUCKET_ABERTURA = 'abertura-empresa'
export const urlDoFormulario = (token: string) => `${window.location.origin}/formulario/${token}`

function certo<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data
}

// ---------- escritório ----------

export async function carregarFormularios() {
  return (certo(await supabase.from('soc_formularios').select('*').order('created_at').order('nome')) as Formulario[] | null) ?? []
}

export async function salvarFormulario(f: { id?: string; nome: string; descricao: string; estrutura: Estrutura }) {
  const dados = { nome: f.nome.trim(), descricao: f.descricao.trim(), estrutura: f.estrutura }
  if (!f.id) return void certo(await supabase.from('soc_formularios').insert(dados))
  const r = certo(await supabase.from('soc_formularios').update(dados).eq('id', f.id).select('id'))
  if (!r?.length) throw new Error('Este formulário não existe mais.')
}

export async function ativarFormulario(id: string, ativo: boolean) {
  certo(await supabase.from('soc_formularios').update({ ativo }).eq('id', id))
}

export async function excluirFormulario(id: string) {
  const { error } = await supabase.from('soc_formularios').delete().eq('id', id)
  if (!error) return
  throw new Error(error.code === '23503' ? 'Este formulário já tem respostas (ou envios iniciados) e não pode ser excluído. Desative o link para não receber novas respostas.' : error.message)
}

export interface BlocoSalvo extends BlocoAtividades {
  id: string
}
export async function carregarBlocos(): Promise<BlocoSalvo[]> {
  const [b, o] = await Promise.all([
    supabase.from('soc_blocos_cnae').select('id, nome, cnae_principal, cnaes_secundarios, objeto_social_id').order('nome'),
    supabase.from('soc_objetos_sociais').select('id, texto'),
  ])
  const textos = new Map((certo(o) ?? []).map((x) => [x.id as string, x.texto as string]))
  return (certo(b) ?? []).map((x) => ({ id: x.id, nome: x.nome, cnae_principal: x.cnae_principal, cnaes_secundarios: x.cnaes_secundarios ?? [], objeto: textos.get(x.objeto_social_id) ?? null }))
}

export async function possoLer() {
  return certo(await supabase.rpc('soc_form_pode_ler')) === true
}

/** Quantas respostas (e quantas ainda não vistas) cada formulário tem. */
export async function contarRespostas() {
  const cont = new Map<string, { total: number; novas: number }>()
  for (let de = 0; ; de += 1000) {
    const l = certo(await supabase.from('soc_form_respostas').select('formulario_id, visto_em').not('enviado_em', 'is', null).order('id').range(de, de + 999)) ?? []
    for (const x of l) {
      const c = cont.get(x.formulario_id) ?? { total: 0, novas: 0 }
      c.total++
      if (!x.visto_em) c.novas++
      cont.set(x.formulario_id, c)
    }
    if (l.length < 1000) return cont
  }
}

export type ResumoResposta = Pick<RespostaCliente, 'id' | 'nome_cliente' | 'enviado_em' | 'visto_em'>
export async function listarRespostas(formularioId: string) {
  return (certo(
    await supabase.from('soc_form_respostas').select('id, nome_cliente, enviado_em, visto_em').eq('formulario_id', formularioId).not('enviado_em', 'is', null).order('enviado_em', { ascending: false }).limit(1000),
  ) ?? []) as ResumoResposta[]
}

export async function abrirResposta(id: string) {
  const r = certo(await supabase.from('soc_form_respostas').select('*').eq('id', id).single()) as RespostaCliente
  if (!r.visto_em) {
    r.visto_em = new Date().toISOString()
    await supabase.from('soc_form_respostas').update({ visto_em: r.visto_em }).eq('id', id)
  }
  return r
}

/** Apaga a resposta e os documentos anexados a ela (os arquivos primeiro, para não sobrar documento sem dono). */
export async function excluirResposta(id: string) {
  const arquivos = certo(await supabase.storage.from(BUCKET_ABERTURA).list(id, { limit: 1000 })) ?? []
  if (arquivos.length) certo(await supabase.storage.from(BUCKET_ABERTURA).remove(arquivos.map((a) => `${id}/${a.name}`)))
  certo(await supabase.from('soc_form_respostas').delete().eq('id', id))
}

/** Remove envios iniciados e nunca concluídos (com os anexos), passado o prazo em que o cliente ainda pode terminar. */
export async function limparIncompletos() {
  const limite = new Date(Date.now() - 2 * 86_400_000).toISOString()
  const { data } = await supabase.from('soc_form_respostas').select('id').is('enviado_em', null).lt('created_at', limite).limit(50)
  for (const x of data ?? []) await excluirResposta(x.id)
}

/** Endereço temporário (5 min) do documento; só aceita arquivo da pasta da própria resposta. */
export async function linkDoArquivo(respostaId: string, a: Arquivo, baixar = false) {
  if (!a.caminho?.startsWith(`${respostaId}/`)) throw new Error('Arquivo não encontrado.')
  const r = certo(await supabase.storage.from(BUCKET_ABERTURA).createSignedUrl(a.caminho, 300, baixar ? { download: a.nome } : undefined))
  if (!r) throw new Error('Arquivo não encontrado.')
  return r.signedUrl
}

export interface Pessoa {
  user_id: string
  nome: string | null
  email: string
  admin: boolean
}
export async function carregarLeitores() {
  const [p, l] = await Promise.all([
    supabase.from('portal_perfis').select('user_id, nome, email, admin').eq('ativo', true).order('email'),
    supabase.from('soc_form_leitores').select('user_id'),
  ])
  return { pessoas: (certo(p) ?? []) as Pessoa[], leitores: new Set((certo(l) ?? []).map((x) => x.user_id as string)) }
}
export async function mudarLeitor(userId: string, liberar: boolean) {
  const t = supabase.from('soc_form_leitores')
  certo(liberar ? await t.insert({ user_id: userId }) : await t.delete().eq('user_id', userId))
}

// ---------- página do cliente (sem login) ----------

export interface FormularioAberto {
  nome: string
  descricao: string
  estrutura: Estrutura
  blocos: Record<string, BlocoAtividades>
}

export async function abrirFormulario(token: string) {
  return certo(await supabase.rpc('soc_form_abrir', { p_token: token })) as FormularioAberto
}

const EXTENSAO: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }

/** Situação do envio, guardada entre tentativas para não repetir anexos já enviados. */
export interface Envio {
  id?: string
  enviados: Map<File, string>
}

export async function enviarFormulario(token: string, nome: string, estrutura: Estrutura, respostas: Respostas, envio: Envio, progresso: (t: string) => void) {
  envio.id ??= certo(await supabase.rpc('soc_form_iniciar', { p_token: token })) as string
  const total = Object.values(respostas)
    .flat()
    .flatMap((d) => Object.values(d))
    .flatMap((v) => (Array.isArray(v) ? (v as unknown[]).filter((a) => !!(a as Arquivo)?.file) : [])).length
  let n = 0
  const prontas: Respostas = {}
  for (const [secao, itens] of Object.entries(respostas)) {
    prontas[secao] = []
    for (const dados of itens) {
      const novo: (typeof itens)[number] = {}
      for (const [id, v] of Object.entries(dados)) {
        if (!Array.isArray(v) || !v.length || typeof v[0] === 'string') {
          novo[id] = v
          continue
        }
        const lista: Arquivo[] = []
        for (const a of v as Arquivo[]) {
          if (!a.file) continue
          progresso(`Enviando documento ${++n} de ${total}…`)
          let caminho = envio.enviados.get(a.file)
          if (!caminho) {
            caminho = `${envio.id}/${crypto.randomUUID()}.${EXTENSAO[a.tipo] ?? 'pdf'}`
            const { error } = await supabase.storage.from(BUCKET_ABERTURA).upload(caminho, a.file, { contentType: a.tipo })
            if (error) throw new Error(`Não foi possível enviar "${a.nome}". Confira a internet e tente de novo.`)
            envio.enviados.set(a.file, caminho)
          }
          lista.push({ nome: a.nome, tamanho: a.tamanho, tipo: a.tipo, caminho })
        }
        novo[id] = lista
      }
      prontas[secao].push(novo)
    }
  }
  progresso('Gravando as respostas…')
  const { error } = await supabase.rpc('soc_form_enviar', { p_token: token, p_id: envio.id, p_nome: nome, p_estrutura: estrutura, p_respostas: prontas })
  if (error) {
    // Envio vencido: a próxima tentativa começa outro, mandando os anexos de novo
    if (/expirou/i.test(error.message)) {
      envio.id = undefined
      envio.enviados.clear()
    }
    throw new Error(error.message)
  }
}
