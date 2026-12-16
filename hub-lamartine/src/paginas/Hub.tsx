import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  CheckSquare,
  Download,
  Ellipsis,
  Flag,
  HeartPulse,
  House,
  LogOut,
  Share,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react'
import { Estrelas } from '../components/Layout'
import { Progresso } from '../components/ui'
import { usePlano } from '../components/usePlano'
import { Contexto, type ContextoApp } from '../contexto'
import { progressoEtapas } from '../lib/calculos'
import { buscarCategorias, buscarContas, buscarObjetivos, buscarPessoas, useDados } from '../lib/dados'
import { moeda } from '../lib/formato'
import { Link } from '../lib/rotas'
import { supabase } from '../lib/supabase'

interface Modulo {
  titulo: string
  /** nome curto para o ícone no celular */
  curto: string
  descricao: string
  icone: LucideIcon
  /** caminho no hub; sem caminho = ainda não existe */
  para?: string
  cor: string
}

const MODULOS: Modulo[] = [
  {
    titulo: 'Assistente financeiro',
    curto: 'Financeiro',
    descricao: 'Resumo do mês, meu plano, DRE, cartões, contas, conciliação, orçamento e metas.',
    icone: Wallet,
    para: '/financeiro',
    cor: 'from-azul-600 to-azul-900',
  },
  { titulo: 'Objetivos de vida', curto: 'Objetivos', descricao: 'O que quero conquistar, dividido em etapas.', icone: Flag, para: '/financeiro/objetivos', cor: 'from-emerald-500 to-emerald-800' },
  { titulo: 'Tarefas', curto: 'Tarefas', descricao: 'O que fazer, prazos e prioridades do dia a dia.', icone: CheckSquare, cor: 'from-violet-500 to-violet-800' },
  { titulo: 'Agenda', curto: 'Agenda', descricao: 'Compromissos e lembretes.', icone: CalendarDays, cor: 'from-sky-500 to-sky-800' },
  { titulo: 'Saúde e treinos', curto: 'Saúde', descricao: 'Exames, consultas, treinos e hábitos.', icone: HeartPulse, cor: 'from-rose-500 to-rose-800' },
  { titulo: 'Notas e documentos', curto: 'Notas', descricao: 'Anotações e documentos pessoais em um lugar só.', icone: BookOpen, cor: 'from-amber-400 to-amber-700' },
]

function saudacao() {
  const h = new Date().getHours()
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'
}

const sair = () => supabase.auth.signOut()

/**
 * Início do Hub Lamartine.
 * Celular (uso principal): cabeçalho compacto, resumo do dia, módulos em ícones e barra de navegação embaixo.
 * Computador: menu lateral com os módulos e o conteúdo em colunas.
 */
export function Hub({ nomeCompleto }: { nomeCompleto: string }) {
  const primeiro = nomeCompleto.split(' ')[0]
  const hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })
  const [mais, setMais] = useState(false)

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      {/* ---------------------------------------------- menu lateral (computador) */}
      <aside className="sticky top-0 hidden h-dvh flex-col gap-1 border-r border-slate-200/70 bg-white px-4 py-5 lg:flex">
        <div className="mb-4 flex items-center gap-2.5 px-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-azul-700 to-azul-900">
            <Estrelas className="h-7 w-7 text-white" />
          </span>
          <span className="leading-tight">
            <span className="block text-sm font-extrabold tracking-tight text-slate-900">Hub Lamartine</span>
            <span className="block text-[0.6875rem] text-slate-500">{nomeCompleto}</span>
          </span>
        </div>
        <span className="flex items-center gap-2.5 rounded-xl bg-azul-100 px-3 py-2 text-sm font-semibold text-azul-800">
          <House className="h-4.5 w-4.5" /> Início
        </span>
        <div className="px-3 pt-3 pb-1 text-[0.6875rem] font-bold tracking-wider text-slate-400 uppercase">Módulos</div>
        {MODULOS.map((m) =>
          m.para ? (
            <Link key={m.titulo} para={m.para} className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900">
              <m.icone className="h-4.5 w-4.5" /> {m.titulo}
            </Link>
          ) : (
            <span key={m.titulo} className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold text-slate-400" title={`${m.titulo} (em breve)`}>
              <m.icone className="h-4.5 w-4.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{m.curto}</span>
              <span className="shrink-0 rounded-full bg-slate-100 px-1.5 text-[0.625rem] font-bold whitespace-nowrap">em breve</span>
            </span>
          ),
        )}
        <div className="mt-auto space-y-2">
          <Instalar compacto />
          <button className="btn-secondary w-full" onClick={sair}>
            <LogOut className="h-4 w-4" /> Sair
          </button>
        </div>
      </aside>

      <div className="min-w-0">
        {/* ---------------------------------------------- cabeçalho */}
        <div className="safe-top relative overflow-hidden bg-gradient-to-br from-azul-950 via-azul-800 to-azul-700 text-white">
          <Estrelas className="pointer-events-none absolute -top-6 right-2 h-36 w-36 text-white/10 sm:right-10 sm:h-48 sm:w-48" />
          <div className="relative mx-auto max-w-6xl px-4 pt-3 pb-6 sm:px-6 lg:px-8 lg:pt-8 lg:pb-8">
            <div className="flex items-center gap-2.5 lg:hidden">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/20">
                <Estrelas className="h-5 w-5 text-white" />
              </span>
              <span className="text-sm font-extrabold tracking-tight">Hub Lamartine</span>
              <button className="ml-auto flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-sm font-bold ring-1 ring-white/20" onClick={() => setMais(true)} aria-label="Menu">
                {primeiro.charAt(0)}
              </button>
            </div>
            <p className="mt-4 text-sm font-medium text-azul-200 first-letter:uppercase lg:mt-0">{hoje}</p>
            <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight sm:text-3xl">
              {saudacao()}, {primeiro}!
            </h1>
          </div>
        </div>

        <main className="mx-auto max-w-6xl space-y-6 px-4 py-5 pb-menu sm:px-6 lg:px-8 lg:py-8 lg:pb-10">
          {/* ---------------------------------------------- resumo do dia */}
          <section>
            <Titulo>Hoje</Titulo>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 lg:gap-5">
              <ResumoFinanceiro />
              <ResumoObjetivos />
            </div>
          </section>

          {/* ---------------------------------------------- módulos */}
          <section>
            <Titulo>Módulos</Titulo>
            {/* celular: ícones como na tela inicial do telefone */}
            <div className="grid grid-cols-3 gap-x-2 gap-y-4 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 sm:grid-cols-6 lg:hidden">
              {MODULOS.map((m) => (
                <IconeModulo key={m.titulo} m={m} />
              ))}
            </div>
            {/* computador: cartões com descrição */}
            <div className="hidden grid-cols-3 gap-5 lg:grid">
              {MODULOS.map((m) => (
                <CartaoModulo key={m.titulo} m={m} />
              ))}
            </div>
          </section>

          <div className="lg:hidden">
            <Instalar />
          </div>
        </main>

        {/* ---------------------------------------------- barra inferior (celular) */}
        <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur lg:hidden" aria-label="Menu">
          <div className="mx-auto grid max-w-lg grid-cols-4 px-2 pt-1.5 pb-1.5">
            <ItemBarra icone={House} rotulo="Início" ativo />
            <ItemBarra icone={Wallet} rotulo="Financeiro" para="/financeiro" />
            <ItemBarra icone={Flag} rotulo="Objetivos" para="/financeiro/objetivos" />
            <button className="flex cursor-pointer flex-col items-center gap-0.5 py-1 text-[0.6875rem] font-semibold text-slate-400" onClick={() => setMais(true)}>
              <Ellipsis className="h-6 w-6" />
              Mais
            </button>
          </div>
        </nav>
      </div>

      {mais && <MenuMais nomeCompleto={nomeCompleto} onClose={() => setMais(false)} />}
    </div>
  )
}

function Titulo({ children }: { children: ReactNode }) {
  return <h2 className="mb-2.5 px-1 text-xs font-bold tracking-wider text-slate-400 uppercase">{children}</h2>
}

function IconeModulo({ m }: { m: Modulo }) {
  const conteudo = (
    <>
      <span className={`relative flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br text-white shadow-md ${m.cor} ${m.para ? '' : 'opacity-45'}`}>
        <m.icone className="h-7 w-7" />
      </span>
      <span className={`text-center text-xs leading-tight font-semibold ${m.para ? 'text-slate-700' : 'text-slate-400'}`}>{m.curto}</span>
      {!m.para && <span className="-mt-1 text-[0.625rem] text-slate-400">em breve</span>}
    </>
  )
  return m.para ? (
    <Link para={m.para} className="flex flex-col items-center gap-1.5 active:scale-95">
      {conteudo}
    </Link>
  ) : (
    <span className="flex flex-col items-center gap-1.5">{conteudo}</span>
  )
}

function CartaoModulo({ m }: { m: Modulo }) {
  const cabeca = (
    <span className="flex items-start gap-3">
      <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br text-white shadow-sm ${m.cor}`}>
        <m.icone className="h-6 w-6" />
      </span>
      <span className="min-w-0">
        <span className="block text-base font-extrabold text-slate-900">{m.titulo}</span>
        <span className="block text-sm text-slate-500">{m.descricao}</span>
      </span>
    </span>
  )
  return m.para ? (
    <Link para={m.para} className="group cartao flex flex-col gap-3 transition hover:-translate-y-0.5 hover:ring-2 hover:ring-azul-300">
      {cabeca}
      <span className="mt-auto inline-flex items-center gap-1 text-sm font-bold text-azul-700">
        Abrir <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
      </span>
    </Link>
  ) : (
    <div className="cartao flex flex-col gap-3 opacity-70">
      {cabeca}
      <span className="mt-auto inline-flex w-fit rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-500">Em breve</span>
    </div>
  )
}

function ItemBarra({ icone: I, rotulo, para, ativo }: { icone: LucideIcon; rotulo: string; para?: string; ativo?: boolean }) {
  const cls = `flex flex-col items-center gap-0.5 py-1 text-[0.6875rem] font-semibold ${ativo ? 'text-azul-700' : 'text-slate-400'}`
  const conteudo = (
    <>
      <I className="h-6 w-6" />
      {rotulo}
    </>
  )
  return para ? (
    <Link para={para} className={cls}>
      {conteudo}
    </Link>
  ) : (
    <span className={cls} aria-current="page">
      {conteudo}
    </span>
  )
}

/** Folha que sobe no celular: todos os módulos, instalar o app e sair. */
function MenuMais({ nomeCompleto, onClose }: { nomeCompleto: string; onClose: () => void }) {
  return (
    <div className="animar-fundo fixed inset-0 z-50 flex items-end bg-azul-950/60 backdrop-blur-sm lg:hidden" onClick={onClose}>
      <div className="animar-modal safe-bottom w-full space-y-4 rounded-t-3xl bg-white p-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <span className="leading-tight">
            <span className="block text-sm font-bold text-slate-800">Hub Lamartine</span>
            <span className="block text-xs text-slate-500">{nomeCompleto}</span>
          </span>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="grid grid-cols-3 gap-x-2 gap-y-4">
          {MODULOS.map((m) => (
            <IconeModulo key={m.titulo} m={m} />
          ))}
        </div>
        <Instalar />
        <button className="btn-secondary w-full" onClick={sair}>
          <LogOut className="h-4 w-4" /> Sair
        </button>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ resumo do dia

/** Quanto ainda posso gastar no mês (do assistente financeiro). */
function ResumoFinanceiro() {
  const contas = useDados(buscarContas, [])
  const categorias = useDados(buscarCategorias, [])
  const pessoas = useDados(buscarPessoas, [])
  const ctx = useMemo<ContextoApp>(
    () => ({ contas: contas.dados ?? [], categorias: categorias.dados ?? [], pessoas: pessoas.dados ?? [], nome: '', abrirLancamento: () => {} }),
    [contas.dados, categorias.dados, pessoas.dados],
  )
  if (contas.carregando || categorias.carregando || pessoas.carregando) return <CartaoResumo titulo="Financeiro" icone={Wallet} para="/financeiro" carregando />
  return (
    <Contexto.Provider value={ctx}>
      <ResumoFinanceiroDados />
    </Contexto.Provider>
  )
}

function ResumoFinanceiroDados() {
  const p = usePlano()
  if (!p.dados) return <CartaoResumo titulo="Financeiro" icone={Wallet} para="/financeiro" carregando={p.carregando} />
  const d = p.dados.disponivel
  const limite = d.renda - d.separar
  const fracao = limite > 0 ? d.gasto / limite : 1
  const semRenda = p.dados.plano.renda.total === 0 && d.renda === 0
  return (
    <CartaoResumo titulo="Financeiro" icone={Wallet} para="/financeiro">
      {semRenda ? (
        <p className="text-sm text-slate-600">Cadastre seu salário em Fixos e salário para ver quanto ainda pode gastar no mês.</p>
      ) : (
        <>
          <div className="text-xs font-semibold text-slate-500">Ainda posso gastar este mês</div>
          <div className={`text-3xl font-extrabold tracking-tight tabular-nums ${d.disponivel < 0 ? 'text-rose-600' : 'text-slate-900'}`}>{moeda(d.disponivel)}</div>
          <div className="text-xs text-slate-500">
            {d.disponivel > 0 ? (
              <>
                cerca de <b>{moeda(d.porDia)}</b> por dia nos próximos {d.diasRestantes} dias
              </>
            ) : (
              'Passou do limite do mês: segure os gastos variáveis.'
            )}
          </div>
          <div className="mt-2">
            <Progresso fracao={fracao} cor={fracao > 0.9 ? 'bg-amber-500' : 'bg-azul-600'} alerta={d.disponivel < 0} />
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2 text-[0.6875rem]">
            <Mini rotulo="Renda do mês" valor={d.renda} cor="text-emerald-700" />
            <Mini rotulo="(−) Separar" valor={d.separar} cor="text-azul-700" />
            <Mini rotulo="(−) Já gasto" valor={d.gasto} cor="text-slate-800" />
          </div>
        </>
      )}
    </CartaoResumo>
  )
}

function Mini({ rotulo, valor, cor }: { rotulo: string; valor: number; cor: string }) {
  return (
    <div className="rounded-lg bg-slate-50 px-2 py-1.5">
      <div className="text-slate-400">{rotulo}</div>
      <div className={`font-bold tabular-nums ${cor}`}>{moeda(valor)}</div>
    </div>
  )
}

/** Objetivos de vida em andamento, com o progresso das etapas. */
function ResumoObjetivos() {
  const o = useDados(buscarObjetivos, [])
  const ativos = (o.dados?.objetivos ?? []).filter((x) => x.status === 'andamento').slice(0, 3)
  return (
    <CartaoResumo titulo="Objetivos em andamento" icone={Flag} para="/financeiro/objetivos" carregando={o.carregando}>
      {ativos.length === 0 ? (
        <p className="text-sm text-slate-500">Nenhum objetivo em andamento. Toque para definir o que quer conquistar.</p>
      ) : (
        <div className="space-y-3">
          {ativos.map((x) => {
            const pr = progressoEtapas((o.dados?.etapas ?? []).filter((e) => e.objetivo_id === x.id))
            return (
              <div key={x.id}>
                <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                  <span className="truncate font-semibold text-slate-800">{x.titulo}</span>
                  <span className="shrink-0 text-xs text-slate-500">{pr.total ? `${pr.feitas}/${pr.total} etapas` : 'sem etapas'}</span>
                </div>
                <Progresso fracao={pr.fracao} cor="bg-emerald-500" />
              </div>
            )
          })}
        </div>
      )}
    </CartaoResumo>
  )
}

function CartaoResumo({ titulo, icone: I, para, carregando, children }: { titulo: string; icone: LucideIcon; para: string; carregando?: boolean; children?: ReactNode }) {
  return (
    <Link para={para} className="block rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 transition hover:ring-azul-300 active:scale-[0.99] sm:p-5">
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
          <I className="h-4 w-4 text-azul-600" /> {titulo}
        </span>
        <ArrowRight className="h-4 w-4 text-slate-300" />
      </div>
      {carregando ? <div className="h-16 animate-pulse rounded-xl bg-slate-100" /> : children}
    </Link>
  )
}

// ------------------------------------------------------------------ instalar como app

interface EventoInstalar extends Event {
  prompt: () => Promise<void>
}

/** Convite para instalar o hub na tela inicial (some quando já está instalado). */
function Instalar({ compacto = false }: { compacto?: boolean }) {
  const [evento, setEvento] = useState<EventoInstalar | null>(null)
  const [fechado, setFechado] = useState(() => {
    try {
      return localStorage.getItem('hub-instalar-fechado') === '1'
    } catch {
      return false
    }
  })
  useEffect(() => {
    const pegar = (e: Event) => {
      e.preventDefault()
      setEvento(e as EventoInstalar)
    }
    window.addEventListener('beforeinstallprompt', pegar)
    return () => window.removeEventListener('beforeinstallprompt', pegar)
  }, [])
  const instalado = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent)
  if (instalado || fechado) return null
  if (compacto && !evento) return null

  function fechar() {
    setFechado(true)
    try {
      localStorage.setItem('hub-instalar-fechado', '1')
    } catch {
      /* navegador sem armazenamento: só não lembra */
    }
  }

  return (
    <div className="relative rounded-2xl bg-azul-50 p-3 pr-9 text-sm text-azul-900 ring-1 ring-azul-100">
      <button className="absolute top-2 right-2 text-azul-400 hover:text-azul-700" onClick={fechar} aria-label="Não mostrar mais">
        <X className="h-4 w-4" />
      </button>
      <div className="flex items-center gap-1.5 font-bold">
        <Download className="h-4 w-4" /> Use como aplicativo
      </div>
      {evento ? (
        <>
          <p className="mt-0.5 text-xs text-azul-800">Instale o hub na tela inicial: abre em tela cheia, como um app.</p>
          <button className="btn-primary btn-sm mt-2" onClick={() => evento.prompt().finally(() => setEvento(null))}>
            Instalar
          </button>
        </>
      ) : ios ? (
        <p className="mt-0.5 text-xs text-azul-800">
          No Safari, toque em <Share className="inline h-3.5 w-3.5" /> <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>.
        </p>
      ) : (
        <p className="mt-0.5 text-xs text-azul-800">No menu do navegador (⋮), toque em <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>.</p>
      )}
    </div>
  )
}
