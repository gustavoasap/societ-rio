import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ChevronRight, Download, Ellipsis, Flag, House, LogOut, Share, Wallet, X, type LucideIcon } from 'lucide-react'
import { Casca, MODULOS, SeletorTema } from '../components/Casca'
import { Progresso } from '../components/ui'
import { usePlano } from '../components/usePlano'
import { Contexto, type ContextoApp } from '../contexto'
import { progressoEtapas } from '../lib/calculos'
import { buscarCategorias, buscarContas, buscarObjetivos, buscarPessoas, useDados } from '../lib/dados'
import { moeda } from '../lib/formato'
import { Link } from '../lib/rotas'
import { supabase } from '../lib/supabase'

function saudacao() {
  const h = new Date().getHours()
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'
}

const sair = () => supabase.auth.signOut()

/**
 * Início do Hub Lamartine.
 * Celular (uso principal): resumo do dia, módulos em lista e barra de navegação embaixo.
 * Computador: menu lateral com os módulos e o conteúdo em colunas.
 */
export function Hub({ nomeCompleto }: { nomeCompleto: string }) {
  const primeiro = nomeCompleto.split(' ')[0]
  const hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })
  const [mais, setMais] = useState(false)

  return (
    <Casca
      nomeCompleto={nomeCompleto}
      trilha={['Início']}
      titulo="Hub Lamartine"
      saudacao={{ data: hoje, titulo: `${saudacao()}, ${primeiro}` }}
      barra={[
        { label: 'Início', icone: House, para: '/', ativo: true },
        { label: 'Financeiro', icone: Wallet, para: '/financeiro' },
        { label: 'Objetivos', icone: Flag, para: '/financeiro/objetivos' },
        { label: 'Mais', icone: Ellipsis, onClick: () => setMais(true) },
      ]}
    >
      <main className="mx-auto max-w-7xl space-y-8 px-4 pt-5 pb-menu sm:px-6 lg:px-8 lg:pt-7 lg:pb-12">
        <div className="hidden lg:block">
          <p className="text-sm text-slate-500 first-letter:uppercase">{hoje}</p>
          <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-slate-900">
            {saudacao()}, {primeiro}
          </h1>
        </div>

        {/* ---------------------------------------------- resumo do dia */}
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <ResumoFinanceiro />
          </div>
          <div className="lg:col-span-5">
            <ResumoObjetivos />
          </div>
        </section>

        {/* ---------------------------------------------- módulos */}
        <section>
          <h2 className="mb-2 text-sm font-medium text-slate-500">Módulos</h2>
          <div className="grid grid-cols-1 overflow-hidden rounded-2xl border border-slate-200/80 bg-superficie shadow-cartao md:grid-cols-2">
            {MODULOS.map((m, i) => (
              <LinhaModulo key={m.titulo} m={m} i={i} />
            ))}
          </div>
        </section>

        <div className="lg:hidden">
          <Instalar />
        </div>
        <div className="hidden max-w-md lg:block">
          <Instalar compacto />
        </div>
      </main>

      {mais && <MenuMais nomeCompleto={nomeCompleto} onClose={() => setMais(false)} />}
    </Casca>
  )
}

function LinhaModulo({ m, i }: { m: (typeof MODULOS)[number]; i: number }) {
  const dentro = (
    <>
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${m.para ? 'bg-azul-50 text-azul-700 ring-1 ring-azul-100' : 'bg-slate-50 text-slate-400 ring-1 ring-slate-200/70'}`}>
        <m.icone className="h-[1.125rem] w-[1.125rem]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block text-[0.9375rem] font-medium ${m.para ? 'text-slate-900' : 'text-slate-500'}`}>{m.titulo}</span>
        <span className="block truncate text-sm text-slate-500">{m.descricao}</span>
      </span>
      {m.para ? <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" /> : <span className="shrink-0 text-xs text-slate-400">em breve</span>}
    </>
  )
  // divisórias: entre linhas e, no computador, entre as duas colunas
  const borda = `${i > 0 ? 'border-t' : ''} ${i === 1 ? 'md:border-t-0' : ''} ${i % 2 === 1 ? 'md:border-l' : ''} border-slate-200`
  return m.para ? (
    <Link para={m.para} className={`flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-slate-50 ${borda}`}>
      {dentro}
    </Link>
  ) : (
    <div className={`flex items-center gap-3 px-4 py-3.5 ${borda}`}>{dentro}</div>
  )
}

/** Folha que sobe no celular: todos os módulos, tema, instalar o app e sair. */
function MenuMais({ nomeCompleto, onClose }: { nomeCompleto: string; onClose: () => void }) {
  return (
    <div className="animar-fundo fixed inset-0 z-50 flex items-end bg-black/40 lg:hidden" onClick={onClose}>
      <div className="animar-modal safe-bottom max-h-[88dvh] w-full space-y-3 overflow-y-auto rounded-t-2xl bg-superficie px-4 pb-4" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mt-2 h-1 w-9 rounded-full bg-slate-300" />
        <div className="flex items-center justify-between">
          <span className="leading-tight">
            <span className="block text-base font-semibold text-slate-900">Hub Lamartine</span>
            <span className="block text-sm text-slate-500">{nomeCompleto}</span>
          </span>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-hidden rounded-xl border border-slate-200">
          {MODULOS.map((m, i) => (
            <div key={m.titulo} onClick={m.para ? onClose : undefined} className={i > 0 ? 'border-t border-slate-200' : ''}>
              <LinhaModulo m={m} i={0} />
            </div>
          ))}
        </div>
        <SeletorTema />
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
  if (contas.carregando || categorias.carregando || pessoas.carregando) return <CartaoResumo azul titulo="Financeiro" icone={Wallet} para="/financeiro" carregando />
  return (
    <Contexto.Provider value={ctx}>
      <ResumoFinanceiroDados />
    </Contexto.Provider>
  )
}

function ResumoFinanceiroDados() {
  const p = usePlano()
  if (!p.dados) return <CartaoResumo azul titulo="Financeiro" icone={Wallet} para="/financeiro" carregando={p.carregando} />
  const d = p.dados.disponivel
  const limite = d.renda - d.separar
  const fracao = limite > 0 ? d.gasto / limite : 1
  const semRenda = p.dados.plano.renda.total === 0 && d.renda === 0
  return (
    <CartaoResumo azul titulo="Financeiro" icone={Wallet} para="/financeiro">
      {semRenda ? (
        <p className="text-sm text-white/85">Cadastre seu salário em Fixos e salário para ver quanto ainda pode gastar no mês.</p>
      ) : (
        <>
          <div className="text-sm text-white/70">Ainda posso gastar este mês</div>
          <div className={`mt-1 text-4xl font-semibold tracking-tight sm:text-5xl ${d.disponivel < 0 ? 'text-rose-200' : 'text-white'}`}>{moeda(d.disponivel)}</div>
          <div className="mt-1 text-sm text-white/75">
            {d.disponivel > 0 ? (
              <>
                cerca de <span className="font-semibold text-white">{moeda(d.porDia)}</span> por dia nos próximos {d.diasRestantes} dias
              </>
            ) : (
              'Passou do limite do mês: segure os gastos variáveis.'
            )}
          </div>
          <div className="mt-5">
            <Progresso fracao={fracao} sobreAzul cor={fracao > 0.9 ? 'bg-amber-300' : 'bg-white'} alerta={d.disponivel < 0} />
          </div>
          <div className="mt-5 grid grid-cols-3 divide-x divide-white/15 rounded-xl bg-white/10">
            <Mini rotulo="Renda do mês" valor={d.renda} />
            <Mini rotulo="(−) Separar" valor={d.separar} />
            <Mini rotulo="(−) Já gasto" valor={d.gasto} />
          </div>
        </>
      )}
    </CartaoResumo>
  )
}

function Mini({ rotulo, valor }: { rotulo: string; valor: number }) {
  return (
    <div className="min-w-0 px-3 py-2.5">
      <div className="truncate text-xs text-white/60">{rotulo}</div>
      <div className="truncate text-sm font-semibold text-white">{moeda(valor)}</div>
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
                  <span className="truncate font-medium text-slate-900">{x.titulo}</span>
                  <span className="shrink-0 text-xs text-slate-500">{pr.total ? `${pr.feitas}/${pr.total} etapas` : 'sem etapas'}</span>
                </div>
                <Progresso fracao={pr.fracao} cor="bg-azul-600" />
              </div>
            )
          })}
        </div>
      )}
    </CartaoResumo>
  )
}

function CartaoResumo({ titulo, icone: I, para, carregando, azul = false, children }: { titulo: string; icone: LucideIcon; para: string; carregando?: boolean; azul?: boolean; children?: ReactNode }) {
  const osso = azul ? 'bg-white/15' : 'bg-slate-100'
  return (
    <Link para={para} className={azul ? 'destaque block h-full transition-[filter] hover:brightness-110 sm:p-6' : 'cartao block h-full transition-colors hover:border-slate-300'}>
      <div className="mb-3 flex items-center justify-between">
        <span className={`flex items-center gap-2 text-sm font-medium ${azul ? 'text-white/80' : 'text-slate-900'}`}>
          <I className={`h-4 w-4 ${azul ? '' : 'text-azul-600'}`} /> {titulo}
        </span>
        <ChevronRight className={`h-4 w-4 ${azul ? 'text-white/60' : 'text-slate-400'}`} />
      </div>
      {carregando ? (
        <div className="space-y-2.5">
          <div className={`h-3 w-32 animate-pulse rounded ${osso}`} />
          <div className={`h-9 w-48 animate-pulse rounded ${osso}`} />
          <div className={`h-2 w-full animate-pulse rounded ${osso}`} />
        </div>
      ) : (
        children
      )}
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
    <div className="relative rounded-xl border border-slate-200 bg-superficie p-3 pr-9 text-sm text-slate-800">
      <button className="absolute top-2 right-2 text-slate-400 hover:text-slate-700" onClick={fechar} aria-label="Não mostrar mais">
        <X className="h-4 w-4" />
      </button>
      <div className="flex items-center gap-1.5 font-medium text-slate-900">
        <Download className="h-4 w-4" /> Use como aplicativo
      </div>
      {evento ? (
        <>
          <p className="mt-0.5 text-xs text-slate-500">Instale o hub na tela inicial: abre em tela cheia, como um app.</p>
          <button className="btn-primary btn-sm mt-2" onClick={() => evento.prompt().finally(() => setEvento(null))}>
            Instalar
          </button>
        </>
      ) : ios ? (
        <p className="mt-0.5 text-xs text-slate-500">
          No Safari, toque em <Share className="inline h-3.5 w-3.5" /> <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>.
        </p>
      ) : (
        <p className="mt-0.5 text-xs text-slate-500">No menu do navegador (⋮), toque em <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>.</p>
      )}
    </div>
  )
}
