// Solicitações de melhoria do portal: só administradores enviam, acompanham e mudam o status.
// O Claude lê a lista (tabela portal_melhorias) nas próximas sessões e atende o que estiver aprovado.
import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Bot, CheckCircle2, Clock, House, ImagePlus, Lightbulb, LogOut, Paperclip, Pencil, Plus, Search, ShieldAlert, Trash2, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { Link } from '../lib/rotas'
import { comRetentativa } from '../lib/retentar'
import { formatarData } from '../lib/format'
import { Field, Modal, Select } from '../components/ui'
import { NomeFerramenta } from '../portal/NomeFerramenta'

const BUCKET = 'melhorias'

type Status = 'nova' | 'aprovada' | 'em_andamento' | 'concluida' | 'recusada'
type Tipo = 'ajuste' | 'erro' | 'nova_funcao' | 'novo_modulo'
type Prioridade = 'baixa' | 'media' | 'alta' | 'urgente'
type Anexo = { caminho: string; nome: string }

type Solicitacao = {
  id: string
  titulo: string
  modulo: string
  tipo: Tipo
  prioridade: Prioridade
  descricao: string
  status: Status
  resposta: string | null
  anexos: Anexo[]
  solicitante_email: string | null
  created_at: string
  concluida_em: string | null
}

const STATUS: { value: Status; label: string; cor: string }[] = [
  { value: 'nova', label: 'Nova', cor: 'bg-sky-100 text-sky-800' },
  { value: 'aprovada', label: 'Aprovada', cor: 'bg-violet-100 text-violet-800' },
  { value: 'em_andamento', label: 'Em andamento', cor: 'bg-amber-100 text-amber-800' },
  { value: 'concluida', label: 'Concluída', cor: 'bg-emerald-100 text-emerald-800' },
  { value: 'recusada', label: 'Recusada', cor: 'bg-slate-200 text-slate-600' },
]
const TIPOS: { value: Tipo; label: string }[] = [
  { value: 'ajuste', label: 'Ajuste / melhoria' },
  { value: 'erro', label: 'Erro (algo não funciona)' },
  { value: 'nova_funcao', label: 'Nova função num módulo' },
  { value: 'novo_modulo', label: 'Novo módulo' },
]
const PRIORIDADES: { value: Prioridade; label: string; cor: string }[] = [
  { value: 'baixa', label: 'Baixa', cor: 'text-slate-500' },
  { value: 'media', label: 'Média', cor: 'text-sky-700' },
  { value: 'alta', label: 'Alta', cor: 'text-amber-700' },
  { value: 'urgente', label: 'Urgente', cor: 'text-rose-700' },
]
const ORDEM_PRIORIDADE: Record<Prioridade, number> = { urgente: 0, alta: 1, media: 2, baixa: 3 }
const MODULOS_FIXOS = ['Portal (geral)', 'Novo módulo']

const rotulo = <T extends string>(lista: { value: T; label: string }[], v: T) => lista.find((x) => x.value === v)?.label ?? v

type Rascunho = { titulo: string; modulo: string; tipo: Tipo; prioridade: Prioridade; descricao: string }
const vazio: Rascunho = { titulo: '', modulo: '', tipo: 'ajuste', prioridade: 'media', descricao: '' }

function nomeSeguro(nome: string) {
  const base = nome.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_')
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${base}`
}

async function enviarAnexos(arquivos: File[]): Promise<Anexo[]> {
  const out: Anexo[] = []
  for (const f of arquivos) {
    const nome = f.name || `print-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`
    const caminho = `${new Date().toISOString().slice(0, 7)}/${nomeSeguro(nome)}`
    const { error } = await supabase.storage.from(BUCKET).upload(caminho, f, { contentType: f.type || undefined })
    if (error) throw new Error(`${nome}: ${error.message}`)
    out.push({ caminho, nome })
  }
  return out
}

/** Texto pronto para colar numa sessão do Claude. */
function textoParaClaude(lista: Solicitacao[]) {
  const linhas = [
    'Solicitações de melhoria do Portal ASAP (tabela portal_melhorias no Supabase). Atenda na ordem e, ao terminar cada uma, marque como concluída com a resposta:',
    '',
  ]
  lista.forEach((s, i) => {
    linhas.push(`${i + 1}. [${rotulo(PRIORIDADES, s.prioridade)}] ${s.titulo} — ${s.modulo} (${rotulo(TIPOS, s.tipo)}) · id ${s.id}`)
    linhas.push(...s.descricao.split('\n').map((l) => `   ${l}`))
    if (s.anexos.length) linhas.push(`   Anexos (bucket ${BUCKET}): ${s.anexos.map((a) => a.caminho).join(', ')}`)
    linhas.push('')
  })
  return linhas.join('\n')
}

function Campos({ r, set, modulos }: { r: Rascunho; set: (r: Rascunho) => void; modulos: string[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Field label="Módulo">
        <Select value={r.modulo} onChange={(v) => set({ ...r, modulo: v })} opcoes={[...new Set([...MODULOS_FIXOS, ...modulos, ...(r.modulo ? [r.modulo] : [])])]} vazio="Escolha..." />
      </Field>
      <Field label="Tipo">
        <Select value={r.tipo} onChange={(v) => set({ ...r, tipo: v as Tipo })} opcoes={TIPOS} />
      </Field>
      <Field label="Prioridade">
        <Select value={r.prioridade} onChange={(v) => set({ ...r, prioridade: v as Prioridade })} opcoes={PRIORIDADES} />
      </Field>
      <Field label="Título" className="sm:col-span-3">
        <input className="input" value={r.titulo} onChange={(e) => set({ ...r, titulo: e.target.value })} placeholder="Ex.: Fluxo de Caixa - mostrar saldo por banco no topo" required />
      </Field>
      <Field label="O que precisa (quanto mais detalhe, melhor)" className="sm:col-span-3">
        <textarea
          className="input min-h-32 resize-y"
          value={r.descricao}
          onChange={(e) => set({ ...r, descricao: e.target.value })}
          placeholder={'O que acontece hoje, o que deveria acontecer, onde (tela/aba/botão) e um exemplo.\nPode colar prints aqui com Ctrl+V.'}
          required
        />
      </Field>
    </div>
  )
}

export function Solicitacoes({ session }: { session: Session }) {
  const [admin, setAdmin] = useState<boolean | null>(null)
  const [lista, setLista] = useState<Solicitacao[]>([])
  const [modulos, setModulos] = useState<string[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [nova, setNova] = useState<Rascunho>(vazio)
  const [arquivos, setArquivos] = useState<File[]>([])
  const [salvando, setSalvando] = useState(false)
  const [editando, setEditando] = useState<Solicitacao | null>(null)
  const [filtro, setFiltro] = useState<'abertas' | Status | 'todas'>('abertas')
  const [filtroModulo, setFiltroModulo] = useState('')
  const [busca, setBusca] = useState('')
  const input = useRef<HTMLInputElement>(null)

  const carregar = useCallback(async () => {
    const [{ data, error }, { data: mods }] = await comRetentativa(() =>
      Promise.all([
        supabase.from('portal_melhorias').select('*').order('created_at', { ascending: false }),
        supabase.from('portal_modulos').select('nome').order('nome'),
      ]),
    )
    setErro(error?.message ?? null)
    setLista((data as Solicitacao[]) ?? [])
    setModulos([...new Set(((mods as { nome: string }[]) ?? []).map((m) => m.nome))])
    setCarregando(false)
  }, [])

  useEffect(() => {
    supabase.rpc('portal_is_admin').then(({ data }) => {
      const ok = data === true
      setAdmin(ok)
      if (ok) carregar()
      else setCarregando(false)
    })
  }, [carregar])

  function anexarDoColar(e: ClipboardEvent) {
    const imagens = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'))
    if (imagens.length) {
      e.preventDefault()
      setArquivos((a) => [...a, ...imagens])
    }
  }

  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (!nova.titulo.trim() || !nova.descricao.trim() || !nova.modulo) return
    setSalvando(true)
    try {
      const anexos = await enviarAnexos(arquivos)
      const { error } = await supabase.from('portal_melhorias').insert({ ...nova, titulo: nova.titulo.trim(), descricao: nova.descricao.trim(), anexos })
      if (error) throw new Error(error.message)
      setNova(vazio)
      setArquivos([])
      if (input.current) input.current.value = ''
      setAviso('Solicitação registrada.')
      carregar()
    } catch (err) {
      setErro(err instanceof Error ? err.message : String(err))
    } finally {
      setSalvando(false)
    }
  }

  async function mudarStatus(s: Solicitacao, status: Status) {
    const mudancas = { status, concluida_em: status === 'concluida' ? new Date().toISOString() : null, updated_at: new Date().toISOString() }
    setLista((l) => l.map((x) => (x.id === s.id ? { ...x, ...mudancas } : x)))
    const { error } = await supabase.from('portal_melhorias').update(mudancas).eq('id', s.id)
    if (error) {
      setErro(error.message)
      carregar()
    }
  }

  async function salvarEdicao(e: FormEvent) {
    e.preventDefault()
    if (!editando) return
    const { id, titulo, modulo, tipo, prioridade, descricao, resposta } = editando
    const { error } = await supabase
      .from('portal_melhorias')
      .update({ titulo: titulo.trim(), modulo, tipo, prioridade, descricao: descricao.trim(), resposta: resposta?.trim() || null, updated_at: new Date().toISOString() })
      .eq('id', id)
    if (error) return setErro(error.message)
    setEditando(null)
    carregar()
  }

  async function excluir(s: Solicitacao) {
    if (!confirm(`Excluir a solicitação "${s.titulo}"?`)) return
    if (s.anexos.length) await supabase.storage.from(BUCKET).remove(s.anexos.map((a) => a.caminho))
    const { error } = await supabase.from('portal_melhorias').delete().eq('id', s.id)
    if (error) return setErro(error.message)
    carregar()
  }

  async function abrirAnexo(a: Anexo) {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(a.caminho, 120)
    if (error || !data) return setErro(error?.message ?? 'Não foi possível abrir o anexo.')
    window.open(data.signedUrl, '_blank', 'noopener')
  }

  const visiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return lista
      .filter((s) => (filtro === 'todas' ? true : filtro === 'abertas' ? ['nova', 'aprovada', 'em_andamento'].includes(s.status) : s.status === filtro))
      .filter((s) => !filtroModulo || s.modulo === filtroModulo)
      .filter((s) => !termo || `${s.titulo} ${s.descricao} ${s.modulo} ${s.resposta ?? ''}`.toLowerCase().includes(termo))
      .sort((a, b) => ORDEM_PRIORIDADE[a.prioridade] - ORDEM_PRIORIDADE[b.prioridade] || b.created_at.localeCompare(a.created_at))
  }, [lista, filtro, filtroModulo, busca])

  const conta = (st: Status[]) => lista.filter((s) => st.includes(s.status)).length
  const paraClaude = useMemo(
    () => lista.filter((s) => s.status === 'aprovada').sort((a, b) => ORDEM_PRIORIDADE[a.prioridade] - ORDEM_PRIORIDADE[b.prioridade] || a.created_at.localeCompare(b.created_at)),
    [lista],
  )

  async function copiarParaClaude() {
    await navigator.clipboard.writeText(textoParaClaude(paraClaude))
    setAviso(`${paraClaude.length} solicitação(ões) aprovada(s) copiada(s). Cole na conversa com o Claude.`)
  }

  const cabecalho = (
    <div className="relative overflow-hidden bg-gradient-to-br from-asap-950 via-asap-900 to-asap-700 pb-20 text-white">
      <div className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-brand-500/25 blur-3xl" />
      <header className="relative flex w-full max-w-none items-center gap-4 px-3 py-4 sm:px-4 md:px-6 lg:px-8">
        <Link para="/" aria-label="Ir para a página inicial do portal">
          <img src="/logo-asap.png" alt="ASAP Assessoria Contábil" className="h-9 w-auto sm:h-10" />
        </Link>
        <Link para="/" className="btn btn-sm bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20">
          <House className="h-4 w-4" />
          <span className="hidden sm:inline">Página inicial</span>
        </Link>
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden text-sm text-white/70 md:inline">{session.user.email}</span>
          <button className="btn btn-sm bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20" onClick={() => supabase.auth.signOut()} title="Sair">
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>
      <div className="relative w-full max-w-none px-3 pt-4 sm:px-4 md:px-6 lg:px-8">
        <p className="text-sm font-medium text-cyan-300">
          <Link para="/" className="hover:underline">
            Página inicial
          </Link>{' '}
          ›{' '}
          <Link para="/d/administrativo" className="hover:underline">
            Administrativo
          </Link>{' '}
          · <NomeFerramenta padrao="Solicitações de melhoria" />
        </p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl"><NomeFerramenta padrao="Solicitações de melhoria" /></h1>
        <p className="mt-1 text-sm text-white/60">Peça ajustes, correções e novos módulos do portal. Aprove o que vale fazer e o Claude atende na próxima sessão.</p>
      </div>
    </div>
  )

  if (admin === false) {
    return (
      <div className="min-h-screen">
        {cabecalho}
        <main className="relative -mt-12 w-full max-w-none px-3 sm:px-4 md:px-6 lg:px-8">
          <div className="flex items-center gap-3 rounded-2xl bg-white p-6 text-slate-700 shadow-sm ring-1 ring-slate-200/70">
            <ShieldAlert className="h-6 w-6 text-rose-500" />
            Só administradores do portal podem enviar e acompanhar solicitações de melhoria.
          </div>
        </main>
      </div>
    )
  }

  return (
    <div className="min-h-screen" onPaste={anexarDoColar}>
      {cabecalho}
      <main className="relative -mt-12 w-full max-w-none space-y-5 px-3 pb-10 sm:px-4 md:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {[
            { n: conta(['nova']), t: 'Nova(s), aguardando aprovação', icone: Lightbulb, cor: 'from-sky-400 to-brand-600' },
            { n: conta(['aprovada', 'em_andamento']), t: 'Aprovada(s) ou em andamento', icone: Clock, cor: 'from-violet-500 to-indigo-600' },
            { n: conta(['concluida']), t: 'Concluída(s)', icone: CheckCircle2, cor: 'from-emerald-400 to-teal-600' },
          ].map((k) => (
            <div key={k.t} className="rounded-2xl bg-white p-5 shadow-lg shadow-asap-900/5 ring-1 ring-slate-200/70">
              <span className={`flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br ${k.cor} text-white shadow-lg`}>
                <k.icone className="h-5 w-5" />
              </span>
              <div className="mt-4 text-3xl font-extrabold text-slate-900">{k.n}</div>
              <div className="text-sm font-medium text-slate-500">{k.t}</div>
            </div>
          ))}
        </div>

        <form onSubmit={enviar} className="space-y-3 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
          <h2 className="text-sm font-bold text-slate-800">Nova solicitação</h2>
          <Campos r={nova} set={setNova} modulos={modulos} />
          <div className="flex flex-wrap items-center gap-2">
            <label className="btn-secondary cursor-pointer">
              <ImagePlus className="h-4 w-4" />
              Anexar prints/arquivos
              <input
                ref={input}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  const fs = [...(e.target.files ?? [])]
                  setArquivos((a) => [...a, ...fs])
                  e.target.value = ''
                }}
              />
            </label>
            <span className="text-xs text-slate-400">ou cole uma imagem com Ctrl+V</span>
            {arquivos.map((f, i) => (
              <span key={i} className="flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700">
                <Paperclip className="h-3 w-3" />
                {f.name || 'print colado'}
                <button type="button" className="cursor-pointer text-slate-400 hover:text-rose-600" onClick={() => setArquivos((a) => a.filter((_, j) => j !== i))} aria-label="Remover anexo">
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            <button className="btn-primary ml-auto" disabled={salvando || !nova.titulo.trim() || !nova.descricao.trim() || !nova.modulo}>
              <Plus className="h-4 w-4" />
              {salvando ? 'Enviando...' : 'Enviar solicitação'}
            </button>
          </div>
        </form>

        {erro && (
          <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
            <span className="flex-1">{erro}</span>
            <button className="cursor-pointer" onClick={() => setErro(null)} aria-label="Fechar">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        {aviso && (
          <div className="flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
            <span className="flex-1">{aviso}</span>
            <button className="cursor-pointer" onClick={() => setAviso(null)} aria-label="Fechar">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/70">
          <Select
            value={filtro}
            onChange={(v) => setFiltro(v as typeof filtro)}
            opcoes={[{ value: 'abertas', label: 'Em aberto' }, ...STATUS.map((s) => ({ value: s.value, label: s.label })), { value: 'todas', label: 'Todas' }]}
            className="input w-auto"
          />
          <Select value={filtroModulo} onChange={setFiltroModulo} opcoes={[...new Set(lista.map((s) => s.modulo))].sort()} vazio="Todos os módulos" className="input w-auto" />
          <div className="relative min-w-60 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-10" placeholder="Buscar..." value={busca} onChange={(e) => setBusca(e.target.value)} />
          </div>
          <button className="btn-secondary" onClick={copiarParaClaude} disabled={!paraClaude.length} title="Copia as aprovadas num texto pronto para colar na conversa com o Claude">
            <Bot className="h-4 w-4" />
            Copiar aprovadas para o Claude ({paraClaude.length})
          </button>
        </div>

        {carregando || admin === null ? (
          <p className="py-16 text-center text-sm text-slate-400">Carregando...</p>
        ) : visiveis.length === 0 ? (
          <p className="rounded-2xl bg-white py-16 text-center text-sm text-slate-500 ring-1 ring-slate-200/70">
            {lista.length === 0 ? 'Nenhuma solicitação ainda. Use o quadro acima para registrar a primeira.' : 'Nenhuma solicitação neste filtro.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {visiveis.map((s) => {
              const st = STATUS.find((x) => x.value === s.status)!
              const pr = PRIORIDADES.find((x) => x.value === s.prioridade)!
              return (
                <div key={s.id} className="flex flex-col rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`rounded-full px-2.5 py-1 font-bold ${st.cor}`}>{st.label}</span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-600">{s.modulo}</span>
                    <span className="text-slate-500">{rotulo(TIPOS, s.tipo)}</span>
                    <span className={`ml-auto font-bold ${pr.cor}`}>Prioridade {pr.label.toLowerCase()}</span>
                  </div>
                  <h3 className="mt-3 font-bold break-words text-slate-800">{s.titulo}</h3>
                  <p className="mt-1 text-sm whitespace-pre-line break-words text-slate-600">{s.descricao}</p>
                  {s.anexos.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {s.anexos.map((a) => (
                        <button key={a.caminho} className="flex cursor-pointer items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-brand-700 hover:bg-slate-200" onClick={() => abrirAnexo(a)}>
                          <Paperclip className="h-3 w-3" />
                          {a.nome}
                        </button>
                      ))}
                    </div>
                  )}
                  {s.resposta && (
                    <div className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm whitespace-pre-line text-emerald-900 ring-1 ring-emerald-100">
                      <b>Retorno:</b> {s.resposta}
                    </div>
                  )}
                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                    <Select value={s.status} onChange={(v) => mudarStatus(s, v as Status)} opcoes={STATUS.map((x) => ({ value: x.value, label: x.label }))} className="input w-auto py-1.5 text-sm" />
                    <span className="text-xs text-slate-400">
                      {s.solicitante_email ? `${s.solicitante_email} · ` : ''}
                      {formatarData(s.created_at)}
                      {s.concluida_em ? ` · concluída em ${formatarData(s.concluida_em)}` : ''}
                    </span>
                    <div className="ml-auto flex gap-1">
                      <button className="icon-btn" onClick={() => setEditando(s)} title="Editar / responder">
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button className="icon-btn hover:text-rose-600" onClick={() => excluir(s)} title="Excluir">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </main>

      {editando && (
        <Modal
          title="Editar solicitação"
          largura="max-w-2xl"
          onClose={() => setEditando(null)}
          footer={
            <>
              <button className="btn-secondary" onClick={() => setEditando(null)}>
                Cancelar
              </button>
              <button className="btn-primary" form="editar-solicitacao" disabled={!editando.titulo.trim() || !editando.descricao.trim()}>
                Salvar
              </button>
            </>
          }
        >
          <form id="editar-solicitacao" onSubmit={salvarEdicao} className="space-y-3">
            <Campos r={editando} set={(r) => setEditando({ ...editando, ...r })} modulos={modulos} />
            <Field label="Retorno (o que foi feito, link do PR ou motivo da recusa)">
              <textarea className="input min-h-20 resize-y" value={editando.resposta ?? ''} onChange={(e) => setEditando({ ...editando, resposta: e.target.value })} />
            </Field>
          </form>
        </Modal>
      )}
    </div>
  )
}
