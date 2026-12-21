import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { BookOpen, CheckCircle2, ChevronDown, CircleX, ClipboardCopy, Clock3, Paperclip, FolderOpen, House, LogOut, Pencil, Plus, Search, Timer, Trash2, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Link } from '../../lib/rotas'
import { comRetentativa } from '../../lib/retentar'
import { diasDesde, formatarData, mascaraCnpj } from '../../lib/format'
import { Select } from '../../components/ui'
import { AlteracaoMeiForm } from './AlteracaoMeiForm'
import { carregarTabelaCnae } from './tabelaCnae'
import { DocumentosMei } from './DocumentosMei'
import { BUCKET_MEI } from './documentosMei'
import {
  BASE_LEGAL,
  ETAPAS_MEI,
  ITENS_ALTERACAO,
  STATUS_ALTERACAO,
  etapaExigida,
  faseAtual,
  labelDe,
  progresso,
  resumoTexto,
  statusAutomatico,
  type AlteracaoMei as Registro,
  type CampoEtapaMei,
  type ClienteMei,
  type StatusAlteracaoMei,
} from './tipos'

const CORES_SELECT: Record<string, string> = {
  pendente: 'border-amber-200 bg-amber-50 text-amber-700 hover:border-amber-300',
  andamento: 'border-brand-200 bg-brand-50 text-brand-700 hover:border-brand-300',
  concluido: 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:border-emerald-300',
  desistiu: 'border-slate-300 bg-slate-100 text-slate-600 hover:border-slate-400',
  ok: 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:border-emerald-300',
  indeferido: 'border-rose-200 bg-rose-50 text-rose-700 hover:border-rose-300',
  neutro: 'border-slate-200 bg-slate-50 text-slate-500',
  andamento_etapa: 'border-sky-200 bg-sky-50 text-sky-700 hover:border-sky-300',
}
const classeSelect = (cor: string) => `w-full rounded-full border py-1 pl-2.5 text-[0.8125rem] font-semibold outline-none transition ${CORES_SELECT[cor] ?? CORES_SELECT.neutro}`

function corEtapa(e: (typeof ETAPAS_MEI)[number], valor: string) {
  if (valor === 'nao_se_aplica') return 'neutro'
  if (e.concluido.includes(valor)) return 'ok'
  if (valor === 'indeferido' || valor === 'pendencia') return 'indeferido'
  if (valor === 'pendente') return 'pendente'
  return 'andamento_etapa'
}

const CARTOES: { status: StatusAlteracaoMei; icone: typeof Clock3; gradiente: string }[] = [
  { status: 'pendente', icone: Clock3, gradiente: 'from-amber-400 to-orange-500' },
  { status: 'andamento', icone: Timer, gradiente: 'from-brand-500 to-indigo-600' },
  { status: 'concluido', icone: CheckCircle2, gradiente: 'from-emerald-400 to-teal-500' },
  { status: 'desistiu', icone: CircleX, gradiente: 'from-slate-400 to-slate-600' },
]

type Visao = 'abertos' | 'concluidos' | 'desistencias'
const VISAO_DO_STATUS: Partial<Record<StatusAlteracaoMei, Visao>> = { concluido: 'concluidos', desistiu: 'desistencias' }

const rotuloItem = (i: string) => ITENS_ALTERACAO.find((x) => x.value === i)?.label.replace(/ \(.*\)$/, '') ?? i

export function AlteracaoMei({ session }: { session: Session }) {
  const [registros, setRegistros] = useState<Registro[]>([])
  const [clientes, setClientes] = useState<ClienteMei[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [busca, setBusca] = useState('')
  const [visao, setVisao] = useState<Visao>('abertos')
  const [filtroStatus, setFiltroStatus] = useState<'' | StatusAlteracaoMei>('')
  const [editando, setEditando] = useState<Registro | 'novo' | null>(null)
  const [expandidos, setExpandidos] = useState<Set<string>>(new Set())
  const [mostrarLei, setMostrarLei] = useState(false)
  const [qtdDocs, setQtdDocs] = useState<Map<string, number>>(new Map())

  const carregar = useCallback(async () => {
    const [cli, reg, docs] = await comRetentativa(() =>
      Promise.all([
        supabase.from('adm_clientes').select('id, codigo, cnpj, razao_social, nome_fantasia, status, regime_tributario, endereco, email, telefone').order('codigo'),
        supabase.from('soc_alteracoes_mei').select('*').order('data_inicio').order('created_at'),
        supabase.rpc('soc_alteracoes_mei_qtd_docs'),
      ]),
    )
    setQtdDocs(new Map(((docs.data as { alteracao_id: string; qtd: number }[]) ?? []).map((d) => [d.alteracao_id, Number(d.qtd)])))
    setErro(cli.error?.message ?? reg.error?.message ?? null)
    setClientes((cli.data as ClienteMei[]) ?? [])
    setRegistros((reg.data as Registro[]) ?? [])
    setCarregando(false)
  }, [])

  useEffect(() => {
    carregar()
  }, [carregar])

  useEffect(() => {
    if (!aviso) return
    const t = setTimeout(() => setAviso(null), 6000)
    return () => clearTimeout(t)
  }, [aviso])

  const clienteDe = useCallback((id: string) => clientes.find((c) => c.id === id), [clientes])

  const contagem = useMemo(() => {
    const c: Record<StatusAlteracaoMei, number> = { pendente: 0, andamento: 0, concluido: 0, desistiu: 0 }
    registros.forEach((r) => c[r.status]++)
    return c
  }, [registros])

  const daVisao = useMemo(() => registros.filter((r) => (VISAO_DO_STATUS[r.status] ?? 'abertos') === visao), [registros, visao])

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    const dig = termo.replace(/\D/g, '')
    const lista = daVisao.filter((r) => {
      if (filtroStatus && r.status !== filtroStatus) return false
      if (!termo) return true
      const c = clienteDe(r.cliente_id)
      const texto = [c?.razao_social, c?.nome_fantasia, String(c?.codigo ?? ''), r.nova_razao_social, r.novo_nome_fantasia, ...r.itens.map(rotuloItem)]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return texto.includes(termo) || (dig.length >= 3 && (c?.cnpj ?? '').replace(/\D/g, '').includes(dig))
    })
    return visao === 'abertos' ? lista : [...lista].reverse()
  }, [daVisao, visao, busca, filtroStatus, clienteDe])

  function mudarVisao(v: Visao) {
    setVisao(v)
    setFiltroStatus('')
    setExpandidos(new Set())
  }

  async function atualizar(r: Registro, campo: CampoEtapaMei | 'status', valor: string) {
    const mudancas: Partial<Registro> = { [campo]: valor }
    const novo = campo === 'status' ? (valor as StatusAlteracaoMei) : statusAutomatico({ ...r, ...mudancas })
    if (novo !== r.status) {
      mudancas.status = novo
      if (novo === 'concluido' && !r.data_conclusao) mudancas.data_conclusao = new Date().toISOString().slice(0, 10)
      const nome = clienteDe(r.cliente_id)?.razao_social ?? 'Alteração'
      if (VISAO_DO_STATUS[novo]) setAviso(`"${nome}" foi para a aba ${novo === 'desistiu' ? 'Desistências' : 'Concluídas'}.`)
      else if (campo !== 'status') setAviso(`"${nome}" passou para ${labelDe(STATUS_ALTERACAO, novo)}.`)
    }
    setRegistros((l) => l.map((x) => (x.id === r.id ? { ...x, ...mudancas } : x)))
    const { error } = await supabase.from('soc_alteracoes_mei').update(mudancas).eq('id', r.id)
    if (error) {
      setErro(error.message)
      carregar()
    }
  }

  async function excluir(r: Registro) {
    const nome = clienteDe(r.cliente_id)?.razao_social ?? ''
    if (!confirm(`Excluir a alteração de MEI de "${nome}"?\n\nEssa ação não pode ser desfeita.`)) return
    const { error } = await supabase.from('soc_alteracoes_mei').delete().eq('id', r.id)
    if (error) return setErro(error.message)
    // Apaga também os documentos anexados
    const { data: arqs } = await supabase.storage.from(BUCKET_MEI).list(r.id, { limit: 1000 })
    if (arqs?.length) await supabase.storage.from(BUCKET_MEI).remove(arqs.map((f) => `${r.id}/${f.name}`))
    setRegistros((l) => l.filter((x) => x.id !== r.id))
  }

  async function copiar(r: Registro) {
    const c = clienteDe(r.cliente_id)
    if (!c) return
    const tabela = await carregarTabelaCnae()
    await navigator.clipboard.writeText(resumoTexto(r, c, (x) => tabela.get(x.replace(/\D/g, ''))))
    setAviso('Resumo copiado.')
  }

  function alternar(id: string) {
    setExpandidos((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }

  return (
    <div className="min-h-screen">
      <div className="relative overflow-hidden bg-gradient-to-br from-asap-950 via-asap-900 to-asap-700 pb-20 text-white">
        <div className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-brand-500/25 blur-3xl" />
        <header className="relative flex w-full max-w-none items-center gap-4 py-4 px-3 sm:px-4 md:px-6 lg:px-8">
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
        <div className="relative flex w-full max-w-none flex-wrap items-end justify-between gap-4 pt-4 px-3 sm:px-4 md:px-6 lg:px-8">
          <div>
            <p className="text-sm font-medium text-cyan-300">
              <Link para="/" className="hover:underline">
                Página inicial
              </Link>{' '}
              ›{' '}
              <Link para="/d/societario" className="hover:underline">
                Societário
              </Link>{' '}
              · Alteração de MEI
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">Alteração de MEI</h1>
            <p className="mt-1 text-sm text-white/60">Nome, nome fantasia, CNAEs, objeto, endereço e forma de atuação dos MEIs da Base de Clientes.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20" onClick={() => setMostrarLei((v) => !v)}>
              <BookOpen className="h-4 w-4" />
              Base legal
            </button>
            <button className="btn-primary from-brand-500 to-cyan-500 shadow-cyan-500/30" onClick={() => setEditando('novo')}>
              <Plus className="h-4 w-4" />
              Nova alteração
            </button>
          </div>
        </div>
      </div>

      <main className="relative -mt-12 w-full max-w-none space-y-5 pb-10 px-3 sm:px-4 md:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {CARTOES.map(({ status, icone: I, gradiente }) => {
            const aba = VISAO_DO_STATUS[status]
            const ativo = aba ? visao === aba : visao === 'abertos' && filtroStatus === status
            return (
              <button
                key={status}
                onClick={() => {
                  if (aba) return mudarVisao(ativo ? 'abertos' : aba)
                  if (visao !== 'abertos') mudarVisao('abertos')
                  setFiltroStatus(ativo ? '' : status)
                }}
                className={`group cursor-pointer rounded-2xl bg-white p-5 text-left shadow-lg shadow-asap-900/5 ring-1 transition hover:-translate-y-0.5 hover:shadow-xl ${ativo ? 'ring-2 ring-brand-500' : 'ring-slate-200/70'}`}
              >
                <div className="flex items-start justify-between">
                  <span className={`flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br ${gradiente} text-white shadow-lg`}>
                    <I className="h-5 w-5" />
                  </span>
                  <span className={`rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold ${ativo ? 'bg-brand-500 text-white' : 'bg-slate-100 text-slate-500 group-hover:bg-slate-200'}`}>
                    {aba ? (ativo ? 'vendo' : 'ver tela') : ativo ? 'filtrando' : 'filtrar'}
                  </span>
                </div>
                <div className="mt-4 text-3xl font-extrabold text-slate-900">{contagem[status]}</div>
                <div className="text-sm font-medium text-slate-500">{labelDe(STATUS_ALTERACAO, status)}</div>
              </button>
            )
          })}
          <div className="rounded-2xl bg-gradient-to-br from-brand-600 via-indigo-600 to-violet-600 p-5 text-white shadow-lg shadow-indigo-500/30">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/20">
              <FolderOpen className="h-5 w-5" />
            </span>
            <div className="mt-4 text-3xl font-extrabold">{daVisao.length}</div>
            <div className="text-sm font-medium text-white/80">
              {visao === 'concluidos' ? 'Alterações concluídas' : visao === 'desistencias' ? 'Desistências' : 'Alterações em aberto'}
            </div>
          </div>
        </div>

        {mostrarLei && (
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-800">
                <BookOpen className="h-4 w-4 text-brand-600" />
                Base legal para consulta
              </h2>
              <button className="icon-btn" onClick={() => setMostrarLei(false)} aria-label="Fechar">
                <X className="h-4 w-4" />
              </button>
            </div>
            <ul className="space-y-2 text-sm">
              {BASE_LEGAL.map((l) => (
                <li key={l.titulo}>
                  <a href={l.url} target="_blank" rel="noreferrer" className="font-semibold text-brand-700 hover:underline">
                    {l.titulo}
                  </a>
                  <span className="text-slate-500"> — {l.trecho}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-slate-400">Confira sempre a redação vigente no site oficial antes de aplicar.</p>
          </div>
        )}

        <div className="flex flex-wrap items-end gap-1 border-b border-slate-200">
          {(
            [
              ['abertos', 'Em aberto'],
              ['concluidos', 'Concluídas'],
              ['desistencias', 'Desistências'],
            ] as [Visao, string][]
          ).map(([v, t]) => (
            <button
              key={v}
              onClick={() => mudarVisao(v)}
              className={`-mb-px cursor-pointer border-b-2 px-4 py-2 text-sm font-semibold transition ${visao === v ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/70">
          <div className="relative min-w-60 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-10" placeholder="Buscar por empresa, CNPJ, código, novo nome ou tipo de alteração..." value={busca} onChange={(e) => setBusca(e.target.value)} />
          </div>
          {filtroStatus && (
            <button className="btn-ghost btn-sm" onClick={() => setFiltroStatus('')}>
              <X className="h-3.5 w-3.5" />
              Limpar filtro
            </button>
          )}
        </div>

        {aviso && <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">{aviso}</p>}
        {erro && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600">{erro}</p>}

        <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
          <table className="w-full min-w-[56rem] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold tracking-wide text-slate-500 uppercase">
              <tr>
                <th className="w-8 px-3 py-3" />
                <th className="px-3 py-3">Empresa</th>
                <th className="px-3 py-3">O que altera</th>
                <th className="px-3 py-3">Fase atual</th>
                <th className="px-3 py-3">Início</th>
                <th className="w-52 px-3 py-3">Status</th>
                <th className="w-28 px-3 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {carregando && (
                <tr>
                  <td colSpan={7} className="px-3 py-10 text-center text-slate-400">
                    Carregando...
                  </td>
                </tr>
              )}
              {!carregando && !filtrados.length && (
                <tr>
                  <td colSpan={7} className="px-3 py-10 text-center text-slate-400">
                    Nenhuma alteração de MEI {visao === 'abertos' ? 'em aberto' : 'nesta aba'}. Use “Nova alteração” para começar.
                  </td>
                </tr>
              )}
              {filtrados.map((r) => {
                const c = clienteDe(r.cliente_id)
                const fase = faseAtual(r)
                const aberto = expandidos.has(r.id)
                const dias = r.status === 'concluido' || r.status === 'desistiu' ? null : diasDesde(r.data_inicio)
                return (
                  <Fragment key={r.id}>
                    <tr className="align-top hover:bg-slate-50/60">
                      <td className="px-3 py-3">
                        <button className="icon-btn h-7 w-7" onClick={() => alternar(r.id)} aria-label={aberto ? 'Recolher etapas' : 'Ver etapas'}>
                          <ChevronDown className={`h-4 w-4 transition ${aberto ? 'rotate-180' : ''}`} />
                        </button>
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-semibold text-slate-800">
                          <span className="mr-1 font-mono text-xs text-slate-400">{String(c?.codigo ?? '').padStart(3, '0')}</span>
                          {c?.razao_social ?? 'Empresa removida'}
                        </div>
                        <div className="text-xs text-slate-500">{c?.cnpj ? mascaraCnpj(c.cnpj) : 'CNPJ não informado'}</div>
                        {(qtdDocs.get(r.id) ?? 0) > 0 && (
                          <button
                            className="mt-1 inline-flex cursor-pointer items-center gap-1 rounded-md bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700 ring-1 ring-sky-200 ring-inset hover:bg-sky-100"
                            onClick={() => alternar(r.id)}
                            title="Ver os documentos anexados"
                          >
                            <Paperclip className="h-3 w-3" />
                            {qtdDocs.get(r.id)} documento(s)
                          </button>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap gap-1">
                          {r.itens.map((i) => (
                            <span key={i} className="rounded-md bg-violet-50 px-2 py-0.5 text-xs font-semibold text-violet-700 ring-1 ring-violet-200 ring-inset">
                              {rotuloItem(i)}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        {fase ? (
                          <div className="leading-tight">
                            <div className="text-sm font-bold text-slate-800">{fase.label}</div>
                            <div className="text-xs text-slate-500">
                              {labelDe(fase.opcoes, r[fase.campo])} · {progresso(r)}/{ETAPAS_MEI.length} etapas
                            </div>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 ring-inset">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Etapas concluídas
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {formatarData(r.data_inicio)}
                        {dias !== null && dias >= 0 && (
                          <span
                            className={`mt-1 block w-fit rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${dias > 15 ? 'bg-rose-50 text-rose-700 ring-rose-200' : dias > 7 ? 'bg-amber-50 text-amber-700 ring-amber-200' : 'bg-slate-100 text-slate-600 ring-slate-200'}`}
                          >
                            {dias === 0 ? 'Aberto hoje' : `${dias} ${dias === 1 ? 'dia' : 'dias'} em aberto`}
                          </span>
                        )}
                        {r.status === 'concluido' && r.data_conclusao && <span className="block text-xs text-emerald-700">concluída {formatarData(r.data_conclusao)}</span>}
                      </td>
                      <td className="px-3 py-3">
                        <Select value={r.status} onChange={(v) => atualizar(r, 'status', v)} opcoes={STATUS_ALTERACAO} className={classeSelect(r.status)} />
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex justify-end gap-1">
                          <button className="icon-btn" title="Copiar resumo" onClick={() => copiar(r)}>
                            <ClipboardCopy className="h-4 w-4" />
                          </button>
                          <button className="icon-btn" title="Editar" onClick={() => setEditando(r)}>
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button className="icon-btn hover:text-rose-600" title="Excluir" onClick={() => excluir(r)}>
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    {aberto && (
                      <tr className="bg-slate-50/60">
                        <td />
                        <td colSpan={6} className="px-3 pt-1 pb-4">
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            {ETAPAS_MEI.map((e) => (
                              <label key={e.campo} className="block">
                                <span className="mb-1 block text-xs font-semibold text-slate-600">
                                  {e.label}
                                  {!etapaExigida(e, r.itens) && <span className="font-normal text-slate-400"> (opcional)</span>}
                                </span>
                                <Select value={r[e.campo]} onChange={(v) => atualizar(r, e.campo, v)} opcoes={e.opcoes} className={classeSelect(corEtapa(e, r[e.campo]))} />
                              </label>
                            ))}
                          </div>
                          {r.observacoes && <p className="mt-3 text-xs whitespace-pre-line text-slate-600">Obs.: {r.observacoes}</p>}
                          <div className="mt-4">
                            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                              <Paperclip className="h-3.5 w-3.5" />
                              Documentos do processo
                            </div>
                            <DocumentosMei
                              alteracaoId={r.id}
                              nomeEmpresa={c?.razao_social}
                              onMudou={(n) => setQtdDocs((m) => (m.get(r.id) === n ? m : new Map(m).set(r.id, n)))}
                            />
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      </main>

      {editando && (
        <AlteracaoMeiForm
          inicial={editando === 'novo' ? null : editando}
          clientes={clientes}
          onClose={() => setEditando(null)}
          onSalvo={() => {
            setEditando(null)
            carregar()
          }}
        />
      )}
    </div>
  )
}
