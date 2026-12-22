import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { ClipboardList, Copy, CopyPlus, ExternalLink, House, Inbox, Link2, Lock, LogOut, Pencil, Plus, Power, Trash2, UserCheck } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Link } from '../../lib/rotas'
import { Badge, Modal } from '../../components/ui'
import {
  ativarFormulario,
  carregarBlocos,
  carregarFormularios,
  carregarLeitores,
  contarRespostas,
  excluirFormulario,
  limparIncompletos,
  mudarLeitor,
  possoLer,
  salvarFormulario,
  urlDoFormulario,
  type BlocoSalvo,
  type Pessoa,
} from './dados'
import { Editor } from './Editor'
import { Respostas } from './Respostas'
import { estruturaVazia, type Formulario } from './tipos'
import { NomeFerramenta } from '../../portal/NomeFerramenta'

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function FormulariosAbertura({ session }: { session: Session }) {
  const [forms, setForms] = useState<Formulario[]>([])
  const [blocos, setBlocos] = useState<BlocoSalvo[]>([])
  const [leitor, setLeitor] = useState(false)
  const [contagem, setContagem] = useState(new Map<string, { total: number; novas: number }>())
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [editando, setEditando] = useState<Pick<Formulario, 'nome' | 'descricao' | 'estrutura'> & { id?: string } | null>(null)
  const [vendo, setVendo] = useState<Formulario | null>(null)
  const [acessos, setAcessos] = useState(false)

  const carregar = useCallback(async () => {
    try {
      const [f, b, l] = await Promise.all([carregarFormularios(), carregarBlocos(), possoLer()])
      setForms(f)
      setBlocos(b)
      setLeitor(l)
      if (l) setContagem(await contarRespostas())
      setErro('')
    } catch (e) {
      setErro(msg(e))
    }
    setCarregando(false)
  }, [])
  useEffect(() => {
    carregar()
  }, [carregar])
  useEffect(() => {
    if (leitor) limparIncompletos().catch(() => {})
  }, [leitor])
  useEffect(() => {
    if (!aviso) return
    const t = setTimeout(() => setAviso(''), 5000)
    return () => clearTimeout(t)
  }, [aviso])

  async function fazer(acao: () => Promise<unknown>, pronto: string) {
    setErro('')
    try {
      await acao()
      setAviso(pronto)
      await carregar()
    } catch (e) {
      setErro(msg(e))
    }
  }

  const fecharRespostas = useCallback(() => {
    setVendo(null)
    carregar()
  }, [carregar])

  return (
    <div className="min-h-screen">
      <div className="bg-gradient-to-br from-asap-950 via-asap-900 to-asap-700 pb-8 text-white">
        <header className="flex w-full items-center gap-4 px-3 py-4 sm:px-4 md:px-6 lg:px-8">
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
        <div className="flex w-full flex-wrap items-end justify-between gap-4 px-3 pt-4 sm:px-4 md:px-6 lg:px-8">
          <div>
            <p className="text-sm font-medium text-cyan-300">
              <Link para="/" className="hover:underline">
                Página inicial
              </Link>{' '}
              ›{' '}
              <Link para="/d/societario" className="hover:underline">
                Societário
              </Link>
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl"><NomeFerramenta padrao="Formulário - Abertura de Empresa" /></h1>
            <p className="mt-1 text-sm text-white/70">Cada formulário tem um link único, igual para todos os clientes. Um cliente nunca vê a resposta do outro.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {leitor && (
              <button className="btn bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20" onClick={() => setAcessos(true)}>
                <UserCheck className="h-4 w-4" /> Quem vê as respostas
              </button>
            )}
            <button className="btn-primary" onClick={() => setEditando({ nome: '', descricao: '', estrutura: estruturaVazia() })}>
              <Plus className="h-4 w-4" /> Novo formulário
            </button>
          </div>
        </div>
      </div>

      <main className="w-full space-y-4 px-3 py-6 sm:px-4 md:px-6 lg:px-8">
        {erro && <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{erro}</p>}
        {aviso && <p role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">{aviso}</p>}
        {!carregando && !leitor && (
          <p className="flex items-center gap-2 rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-600">
            <Lock className="h-4 w-4 shrink-0" /> Você pode montar os formulários e copiar os links. As respostas são restritas a quem foi autorizado.
          </p>
        )}
        {carregando ? (
          <p className="py-10 text-center text-sm text-slate-500">Carregando…</p>
        ) : !forms.length ? (
          <p className="rounded-2xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">Nenhum formulário cadastrado. Clique em "Novo formulário" para começar.</p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {forms.map((f) => {
              const c = contagem.get(f.id)
              const perguntas = f.estrutura.secoes.reduce((t, s) => t + s.perguntas.length, 1)
              return (
                <article key={f.id} className="flex flex-col rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                  <div className="flex items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-600">
                      <ClipboardList className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h2 className="font-bold text-slate-900">{f.nome}</h2>
                      <p className="text-xs text-slate-500">
                        {f.estrutura.secoes.length + 1} seções · {perguntas} perguntas
                      </p>
                    </div>
                    <Badge cor={f.ativo ? 'ok' : 'neutro'}>{f.ativo ? 'Link ativo' : 'Link desativado'}</Badge>
                  </div>
                  <div className="mt-4 flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs">
                    <Link2 className="h-4 w-4 shrink-0 text-slate-400" />
                    <span className="min-w-0 flex-1 truncate font-mono text-slate-600">{urlDoFormulario(f.token)}</span>
                    <button className="btn-ghost btn-sm" onClick={() => fazer(() => navigator.clipboard.writeText(urlDoFormulario(f.token)), 'Link copiado. Pode enviar para quantos clientes quiser.')}>
                      <Copy className="h-3.5 w-3.5" /> Copiar link
                    </button>
                    <a className="icon-btn" href={urlDoFormulario(f.token)} target="_blank" rel="noreferrer" title="Abrir como o cliente vê">
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <button className="btn-primary btn-sm" disabled={!leitor} onClick={() => setVendo(f)} title={leitor ? undefined : 'Respostas restritas'}>
                      {leitor ? <Inbox className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                      Respostas{leitor && ` (${c?.total ?? 0})`}
                    </button>
                    {!!c?.novas && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">{c.novas} {c.novas === 1 ? 'nova' : 'novas'}</span>}
                    <span className="flex-1" />
                    <button className="btn-secondary btn-sm" onClick={() => setEditando(f)}>
                      <Pencil className="h-3.5 w-3.5" /> Editar
                    </button>
                    <button className="btn-secondary btn-sm" onClick={() => setEditando({ nome: `${f.nome} (cópia)`, descricao: f.descricao, estrutura: structuredClone(f.estrutura) })}>
                      <CopyPlus className="h-3.5 w-3.5" /> Duplicar
                    </button>
                    <button
                      className="icon-btn"
                      title={f.ativo ? 'Desativar o link (ninguém mais consegue responder)' : 'Ativar o link'}
                      aria-label={f.ativo ? 'Desativar o link' : 'Ativar o link'}
                      onClick={() => {
                        if (!f.ativo || confirm(`Desativar o link de "${f.nome}"?\n\nQuem abrir o link não vai conseguir responder até você ativar de novo.`))
                          fazer(() => ativarFormulario(f.id, !f.ativo), f.ativo ? 'Link desativado.' : 'Link ativado.')
                      }}
                    >
                      <Power className={`h-4 w-4 ${f.ativo ? 'text-emerald-600' : ''}`} />
                    </button>
                    <button
                      className="icon-btn hover:text-rose-600"
                      title="Excluir formulário"
                      aria-label="Excluir formulário"
                      onClick={() => confirm(`Excluir o formulário "${f.nome}"?\n\nO link deixa de funcionar. Essa ação não pode ser desfeita.`) && fazer(() => excluirFormulario(f.id), 'Formulário excluído.')}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </main>

      {editando && (
        <Editor
          inicial={editando}
          blocos={blocos}
          onClose={() => setEditando(null)}
          onSalvar={async (d) => {
            await salvarFormulario({ ...d, id: editando.id })
            setEditando(null)
            setAviso('Formulário salvo.')
            await carregar()
          }}
        />
      )}
      {vendo && <Respostas form={vendo} onClose={fecharRespostas} />}
      {acessos && <Acessos meuId={session.user.id} onClose={() => setAcessos(false)} />}
    </div>
  )
}

function Acessos({ meuId, onClose }: { meuId: string; onClose: () => void }) {
  const [dados, setDados] = useState<{ pessoas: Pessoa[]; leitores: Set<string> } | null>(null)
  const [erro, setErro] = useState('')
  const carregar = useCallback(() => carregarLeitores().then(setDados, (e) => setErro(msg(e))), [])
  useEffect(() => {
    carregar()
  }, [carregar])

  let corpo: ReactNode = <p className="text-sm text-slate-500">Carregando…</p>
  if (dados)
    corpo = (
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
        {dados.pessoas.map((p) => (
          <li key={p.user_id}>
            <label className="flex cursor-pointer items-center gap-3 px-4 py-3 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 accent-brand-600"
                disabled={p.user_id === meuId}
                checked={dados.leitores.has(p.user_id)}
                onChange={async (e) => {
                  setErro('')
                  await mudarLeitor(p.user_id, e.target.checked).catch((x) => setErro(msg(x)))
                  carregar()
                }}
              />
              <span className="font-medium text-slate-800">{p.nome || p.email}</span>
              {p.nome && <span className="text-slate-500">{p.email}</span>}
              {p.user_id === meuId && <span className="ml-auto text-xs text-slate-400">você</span>}
            </label>
          </li>
        ))}
      </ul>
    )
  return (
    <Modal title="Quem vê as respostas" onClose={onClose} largura="max-w-xl">
      <p className="text-sm text-slate-600">Só as pessoas marcadas leem as respostas e os documentos dos clientes. Quem for liberado também precisa ter acesso ao departamento Societário.</p>
      {erro && <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{erro}</p>}
      {corpo}
    </Modal>
  )
}
