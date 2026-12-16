import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeftRight,
  BookOpen,
  CalendarDays,
  ChartColumn,
  ChartPie,
  CheckSquare,
  Compass,
  CreditCard,
  FileSpreadsheet,
  Flag,
  HeartPulse,
  House,
  Landmark,
  LogOut,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Repeat,
  Scale,
  Search,
  Settings,
  Sun,
  Target,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react'
import { Link, navegar, resolver, useCaminho } from '../lib/rotas'
import { supabase } from '../lib/supabase'
import { useTema, type Tema } from '../lib/tema'

// ------------------------------------------------------------------ mapa do hub

export interface Destino {
  /** caminho absoluto no hub */
  para: string
  label: string
  icone: LucideIcon
  grupo: string
  /** palavras extras para a busca */
  busca?: string
}

/** Módulos do hub. Sem caminho = ainda não existe. */
export const MODULOS: { titulo: string; curto: string; descricao: string; icone: LucideIcon; para?: string }[] = [
  { titulo: 'Assistente financeiro', curto: 'Financeiro', descricao: 'Resumo do mês, meu plano, DRE, cartões, contas, conciliação, orçamento e metas.', icone: Wallet, para: '/financeiro' },
  { titulo: 'Objetivos de vida', curto: 'Objetivos', descricao: 'O que quero conquistar, dividido em etapas.', icone: Flag, para: '/financeiro/objetivos' },
  { titulo: 'Tarefas', curto: 'Tarefas', descricao: 'O que fazer, prazos e prioridades do dia a dia.', icone: CheckSquare },
  { titulo: 'Agenda', curto: 'Agenda', descricao: 'Compromissos e lembretes.', icone: CalendarDays },
  { titulo: 'Saúde e treinos', curto: 'Saúde', descricao: 'Exames, consultas, treinos e hábitos.', icone: HeartPulse },
  { titulo: 'Notas e documentos', curto: 'Notas', descricao: 'Anotações e documentos pessoais em um lugar só.', icone: BookOpen },
]

/** Telas do assistente financeiro (caminhos dentro do módulo). */
export const FINANCEIRO_ITENS: { para: string; label: string; icone: LucideIcon; grupo: string; busca?: string }[] = [
  { para: '/', label: 'Resumo', icone: House, grupo: 'Visão geral', busca: 'início mês ainda posso gastar' },
  { para: '/plano', label: 'Meu plano', icone: Compass, grupo: 'Visão geral', busca: 'reserva renda ideal custo de vida' },
  { para: '/dashboard', label: 'Dashboard', icone: ChartColumn, grupo: 'Visão geral', busca: 'gráficos períodos' },
  { para: '/dre', label: 'DRE', icone: FileSpreadsheet, grupo: 'Visão geral', busca: 'resultado demonstração' },
  { para: '/lancamentos', label: 'Lançamentos', icone: ArrowLeftRight, grupo: 'Movimento', busca: 'despesas receitas transferências' },
  { para: '/fixos', label: 'Fixos e salário', icone: Repeat, grupo: 'Movimento', busca: 'recorrentes assinaturas salário' },
  { para: '/cartoes', label: 'Cartões', icone: CreditCard, grupo: 'Movimento', busca: 'fatura crédito parcelas' },
  { para: '/terceiros', label: 'A receber de terceiros', icone: Users, grupo: 'Movimento', busca: 'pessoas reembolso' },
  { para: '/contas', label: 'Contas', icone: Landmark, grupo: 'Movimento', busca: 'bancos saldos patrimônio' },
  { para: '/conciliacao', label: 'Conciliação bancária', icone: Scale, grupo: 'Movimento', busca: 'extrato ofx csv' },
  { para: '/orcamento', label: 'Orçamento', icone: ChartPie, grupo: 'Planejamento', busca: 'limites categorias' },
  { para: '/metas', label: 'Metas', icone: Target, grupo: 'Planejamento', busca: 'guardar dinheiro' },
  { para: '/objetivos', label: 'Objetivos', icone: Flag, grupo: 'Planejamento', busca: 'vida etapas' },
  { para: '/ajustes', label: 'Ajustes', icone: Settings, grupo: 'Planejamento', busca: 'categorias nome senha' },
]

const DESTINOS: Destino[] = [
  { para: '/', label: 'Início do hub', icone: House, grupo: 'Hub', busca: 'hoje' },
  ...FINANCEIRO_ITENS.map((i) => ({ ...i, para: resolver(i.para, '/financeiro'), grupo: 'Financeiro' })),
]

const sair = () => supabase.auth.signOut()

function lerRecolhido() {
  try {
    return localStorage.getItem('hub-menu-recolhido') === '1'
  } catch {
    return false
  }
}

// ------------------------------------------------------------------ marca

/** As cinco estrelas do Cruzeiro do Sul, como no escudo. */
export function Estrelas({ className = '' }: { className?: string }) {
  const estrela = (cx: number, cy: number, r: number) => {
    const p = Array.from({ length: 10 }, (_, i) => {
      const a = -Math.PI / 2 + (i * Math.PI) / 5
      const rr = i % 2 ? r * 0.42 : r
      return `${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`
    }).join(' ')
    return <polygon key={`${cx}-${cy}`} points={p} />
  }
  return (
    <svg viewBox="0 0 512 512" className={className} fill="currentColor" aria-hidden>
      {estrela(256, 104, 54)}
      {estrela(256, 410, 58)}
      {estrela(142, 262, 46)}
      {estrela(360, 236, 50)}
      {estrela(304, 322, 30)}
    </svg>
  )
}

export function Marca({ tamanho = 'h-8 w-8', sobreAzul = false }: { tamanho?: string; sobreAzul?: boolean }) {
  return (
    <span className={`flex ${tamanho} shrink-0 items-center justify-center rounded-lg ${sobreAzul ? 'bg-white/12 text-white ring-1 ring-white/20' : 'bg-cruzeiro text-white'}`}>
      <Estrelas className="h-[78%] w-[78%]" />
    </span>
  )
}

// ------------------------------------------------------------------ casca

export interface ItemBarra {
  label: string
  icone: LucideIcon
  /** caminho absoluto */
  para?: string
  ativo?: boolean
  onClick?: () => void
  /** botão principal (+), no centro */
  principal?: boolean
}

/**
 * Estrutura comum de todas as telas do hub:
 * computador = menu lateral recolhível + barra de topo com busca (⌘K);
 * celular = barra de topo compacta + barra de navegação embaixo.
 */
export function Casca({
  nomeCompleto,
  trilha,
  titulo,
  acoes,
  barra,
  secao,
  novoLancamento,
  saudacao,
  children,
}: {
  nomeCompleto: string
  /** caminho mostrado no topo do computador, ex.: ["Financeiro", "Cartões"] */
  trilha: string[]
  /** título curto no topo do celular */
  titulo: string
  acoes?: ReactNode
  barra: ItemBarra[]
  /** itens do módulo aberto, no menu lateral (caminhos absolutos) */
  secao?: { titulo: string; itens: { para: string; label: string; icone: LucideIcon; grupo: string }[] }
  novoLancamento?: () => void
  /** data e saudação: no celular aparecem na faixa azul do topo */
  saudacao?: { data: string; titulo: string }
  children: ReactNode
}) {
  const caminho = useCaminho()
  const [recolhido, setRecolhido] = useState(lerRecolhido)
  const [busca, setBusca] = useState(false)

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement
      const digitando = alvo.closest('input, textarea, select, [contenteditable]')
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !digitando && !document.querySelector('[data-modal]'))) {
        e.preventDefault()
        setBusca((b) => !b)
      }
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [])

  function alternarMenu() {
    setRecolhido((r) => {
      try {
        localStorage.setItem('hub-menu-recolhido', r ? '0' : '1')
      } catch {
        /* sem armazenamento */
      }
      return !r
    })
  }

  const ativo = (p: string) => (p === '/' ? caminho === '/' : p === '/financeiro' ? caminho === p : caminho === p || caminho.startsWith(`${p}/`))

  return (
    <div className={`min-h-dvh lg:grid ${recolhido ? 'lg:grid-cols-[3.5rem_minmax(0,1fr)]' : 'lg:grid-cols-[15rem_minmax(0,1fr)]'}`}>
      {/* ------------------------------------------------ menu lateral (computador) */}
      <aside className="sticky top-0 hidden h-dvh flex-col bg-cruzeiro text-white lg:flex" aria-label="Menu">
        <div className={`flex h-16 shrink-0 items-center gap-2.5 ${recolhido ? 'justify-center px-2' : 'px-4'}`}>
          {!recolhido && (
            <Link para="~/" className="flex min-w-0 items-center gap-2.5" title="Início do hub">
              <Marca sobreAzul />
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-[0.9375rem] font-semibold tracking-tight">Hub Lamartine</span>
                <span className="block truncate text-xs text-white/55">{nomeCompleto}</span>
              </span>
            </Link>
          )}
          <button className={`icon-btn h-8 w-8 text-white/60 hover:bg-white/10 hover:text-white ${recolhido ? '' : 'ml-auto'}`} onClick={alternarMenu} aria-label={recolhido ? 'Abrir menu' : 'Recolher menu'} title={recolhido ? 'Abrir menu' : 'Recolher menu'}>
            {recolhido ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        <nav className={`flex min-h-0 flex-1 flex-col gap-px overflow-y-auto pb-3 ${recolhido ? 'px-2' : 'px-3'}`}>
          <ItemMenu para="/" label="Início" icone={House} ativo={caminho === '/'} recolhido={recolhido} />
          <button
            className={`flex items-center gap-2.5 rounded-lg py-2 text-sm text-white/75 transition-colors hover:bg-white/10 hover:text-white ${recolhido ? 'justify-center px-0' : 'px-2.5'}`}
            onClick={() => setBusca(true)}
            title="Buscar (⌘K)"
          >
            <Search className="h-4 w-4 shrink-0" />
            {!recolhido && (
              <>
                Buscar
                <kbd className="ml-auto rounded bg-white/10 px-1.5 font-mono text-[0.6875rem] text-white/60">⌘K</kbd>
              </>
            )}
          </button>

          <Grupo recolhido={recolhido}>Módulos</Grupo>
          {MODULOS.map((m) =>
            m.para ? (
              <ItemMenu key={m.titulo} para={m.para} label={m.curto} icone={m.icone} ativo={m.para === '/financeiro' ? caminho.startsWith('/financeiro') && !caminho.startsWith('/financeiro/objetivos') : ativo(m.para)} recolhido={recolhido} />
            ) : (
              <span
                key={m.titulo}
                className={`flex items-center gap-2.5 rounded-lg py-2 text-sm text-white/40 ${recolhido ? 'justify-center px-0' : 'px-2.5'}`}
                title={`${m.titulo} (em breve)`}
              >
                <m.icone className="h-4 w-4 shrink-0" />
                {!recolhido && (
                  <>
                    <span className="min-w-0 flex-1 truncate">{m.curto}</span>
                    <span className="text-[0.6875rem] whitespace-nowrap text-white/40">em breve</span>
                  </>
                )}
              </span>
            ),
          )}

          {secao &&
            secao.itens.map((it, i) => (
              <div key={it.para}>
                {secao.itens[i - 1]?.grupo !== it.grupo && <Grupo recolhido={recolhido}>{i === 0 ? `${secao.titulo} · ${it.grupo}` : it.grupo}</Grupo>}
                <ItemMenu para={it.para} label={it.label} icone={it.icone} ativo={ativo(it.para)} recolhido={recolhido} />
              </div>
            ))}
        </nav>

        <div className={`shrink-0 space-y-2 border-t border-white/10 py-3 ${recolhido ? 'px-2' : 'px-3'}`}>
          <SeletorTema compacto={recolhido} sobreAzul />
          <div className={`flex items-center gap-2 ${recolhido ? 'flex-col' : ''}`}>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-xs font-semibold text-cruzeiro" title={nomeCompleto}>
              {nomeCompleto.charAt(0)}
            </span>
            {!recolhido && <span className="min-w-0 flex-1 truncate text-sm text-white/85">{nomeCompleto}</span>}
            <button className="icon-btn h-8 w-8 text-white/60 hover:bg-white/10 hover:text-white" onClick={sair} title="Sair" aria-label="Sair">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <div className="min-w-0">
        {/* ------------------------------------------------ barra de topo */}
        <header className="safe-top sticky top-0 z-30 bg-cruzeiro text-white lg:border-b lg:border-slate-200 lg:bg-fundo/85 lg:text-slate-900 lg:backdrop-blur-md [&_.icon-btn]:text-white/85 [&_.icon-btn:hover]:bg-white/10 [&_.icon-btn:hover]:text-white lg:[&_.icon-btn]:text-slate-500 lg:[&_.icon-btn:hover]:bg-slate-100 lg:[&_.icon-btn:hover]:text-slate-900">
          <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-4 sm:px-6 lg:h-16 lg:px-8">
            <Link para="~/" className="lg:hidden" aria-label="Início do hub" title="Início do hub">
              <Marca sobreAzul />
            </Link>
            <h1 className="min-w-0 truncate pl-1 text-base font-semibold lg:hidden">{titulo}</h1>
            <p className="hidden min-w-0 truncate text-sm text-slate-500 lg:block">
              {['Hub', ...trilha].map((t, i, a) => (
                <span key={i}>
                  {i > 0 && <span className="px-1.5 text-slate-300">/</span>}
                  <span className={i === a.length - 1 ? 'font-medium text-slate-900' : ''}>{t}</span>
                </span>
              ))}
            </p>
            <span className="ml-auto" />
            <button
              className="hidden h-9 w-64 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-superficie px-3 text-sm text-slate-400 transition-colors hover:border-slate-300 lg:flex"
              onClick={() => setBusca(true)}
            >
              <Search className="h-4 w-4" />
              Buscar ou ir para…
              <kbd className="ml-auto rounded border border-slate-200 px-1 font-mono text-xs">⌘K</kbd>
            </button>
            <button className="icon-btn lg:hidden" onClick={() => setBusca(true)} aria-label="Buscar">
              <Search className="h-[1.125rem] w-[1.125rem]" />
            </button>
            {acoes}
            {novoLancamento && (
              <button className="btn-primary hidden lg:inline-flex" onClick={novoLancamento}>
                <Plus className="h-4 w-4" /> Novo lançamento
              </button>
            )}
          </div>
        </header>

        {saudacao && (
          <div className="relative isolate overflow-hidden bg-cruzeiro px-4 pt-1 pb-14 text-white sm:px-6 lg:hidden">
            <p className="text-sm text-white/65 first-letter:uppercase">{saudacao.data}</p>
            <p className="mt-0.5 text-2xl font-semibold tracking-tight">{saudacao.titulo}</p>
          </div>
        )}
        <div className={saudacao ? 'relative -mt-12 lg:mt-0' : ''}>{children}</div>
      </div>

      {/* ------------------------------------------------ barra inferior (celular e tablet) */}
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/80 bg-superficie/90 shadow-[0_-8px_24px_-16px_rgb(13_22_49/0.25)] backdrop-blur-xl lg:hidden" aria-label="Navegação">
        <div className={`mx-auto grid max-w-lg items-center px-1 pt-1.5 pb-1`} style={{ gridTemplateColumns: `repeat(${barra.length}, minmax(0, 1fr))` }}>
          {barra.map((b) => (
            <BotaoBarra key={b.label} item={b} />
          ))}
        </div>
      </nav>

      {busca && <Comandos onClose={() => setBusca(false)} novoLancamento={novoLancamento} />}
    </div>
  )
}

function Grupo({ children, recolhido }: { children: ReactNode; recolhido: boolean }) {
  if (recolhido) return <div className="mx-2 my-2 border-t border-white/10" />
  return <div className="px-2.5 pt-5 pb-1.5 text-[0.6875rem] font-medium tracking-wide text-white/45">{children}</div>
}

function ItemMenu({ para, label, icone: I, ativo, recolhido }: { para: string; label: string; icone: LucideIcon; ativo: boolean; recolhido: boolean }) {
  return (
    <Link
      para={`~${para}`}
      className={`relative flex items-center gap-2.5 rounded-lg py-2 text-sm transition-colors ${recolhido ? 'justify-center px-0' : 'px-2.5'} ${
        ativo ? 'bg-white/15 font-medium text-white' : 'text-white/75 hover:bg-white/10 hover:text-white'
      }`}
      aria-current={ativo ? 'page' : undefined}
      title={recolhido ? label : undefined}
    >
      <I className="h-4 w-4 shrink-0" />
      {!recolhido && <span className="min-w-0 truncate">{label}</span>}
    </Link>
  )
}

function BotaoBarra({ item: b }: { item: ItemBarra }) {
  if (b.principal)
    return (
      <div className="flex justify-center">
        <button className="flex h-12 w-12 cursor-pointer items-center justify-center rounded-2xl bg-cruzeiro text-white shadow-destaque transition-transform active:scale-95" onClick={b.onClick} aria-label={b.label}>
          <b.icone className="h-6 w-6" />
        </button>
      </div>
    )
  const cls = `flex min-w-0 flex-col items-center gap-1 py-0.5 text-[0.6875rem] font-medium ${b.ativo ? 'text-azul-700' : 'text-slate-500'}`
  const dentro = (
    <>
      <span className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors ${b.ativo ? 'bg-azul-100' : ''}`}>
        <b.icone className="h-[1.3rem] w-[1.3rem]" strokeWidth={b.ativo ? 2.2 : 1.8} />
      </span>
      <span className="max-w-full truncate">{b.label}</span>
    </>
  )
  return b.para ? (
    <Link para={`~${b.para}`} className={cls} aria-current={b.ativo ? 'page' : undefined}>
      {dentro}
    </Link>
  ) : (
    <button className={`${cls} cursor-pointer`} onClick={b.onClick}>
      {dentro}
    </button>
  )
}

// ------------------------------------------------------------------ tema

const TEMAS: { valor: Tema; label: string; icone: LucideIcon }[] = [
  { valor: 'claro', label: 'Claro', icone: Sun },
  { valor: 'escuro', label: 'Escuro', icone: Moon },
  { valor: 'sistema', label: 'Auto', icone: Monitor },
]

export function SeletorTema({ compacto = false, sobreAzul = false }: { compacto?: boolean; sobreAzul?: boolean }) {
  const { tema, definirTema } = useTema()
  if (compacto) {
    const i = TEMAS.findIndex((t) => t.valor === tema)
    const atual = TEMAS[i]
    const prox = TEMAS[(i + 1) % TEMAS.length]
    return (
      <button className={`icon-btn mx-auto flex h-8 w-8 ${sobreAzul ? 'text-white/60 hover:bg-white/10 hover:text-white' : ''}`} onClick={() => definirTema(prox.valor)} title={`Tema: ${atual.label}`} aria-label={`Tema: ${atual.label}. Trocar para ${prox.label}`}>
        <atual.icone className="h-4 w-4" />
      </button>
    )
  }
  return (
    <div className={`flex rounded-lg p-0.5 ${sobreAzul ? 'bg-white/10' : 'border border-slate-200'}`} role="radiogroup" aria-label="Tema">
      {TEMAS.map((t) => (
        <button
          key={t.valor}
          role="radio"
          aria-checked={tema === t.valor}
          className={`flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md py-1 text-xs transition-colors ${
            sobreAzul
              ? tema === t.valor
                ? 'bg-white font-medium text-cruzeiro'
                : 'text-white/65 hover:text-white'
              : tema === t.valor
                ? 'bg-slate-100 font-medium text-slate-900'
                : 'text-slate-500 hover:text-slate-800'
          }`}
          onClick={() => definirTema(t.valor)}
          title={t.valor === 'sistema' ? 'Automático: segue o aparelho' : t.label}
        >
          <t.icone className="h-3.5 w-3.5" />
          {t.label}
        </button>
      ))}
    </div>
  )
}

// ------------------------------------------------------------------ busca e comandos (⌘K)

interface Comando {
  id: string
  label: string
  grupo: string
  icone: LucideIcon
  busca?: string
  agir: () => void
}

const normalizar = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')

function Comandos({ onClose, novoLancamento }: { onClose: () => void; novoLancamento?: () => void }) {
  const [texto, setTexto] = useState('')
  const [sel, setSel] = useState(0)
  const { definirTema } = useTema()
  const lista = useRef<HTMLDivElement>(null)

  const comandos = useMemo<Comando[]>(() => {
    const c: Comando[] = []
    if (novoLancamento) c.push({ id: 'novo', label: 'Novo lançamento', grupo: 'Ações', icone: Plus, busca: 'despesa receita criar lançar', agir: novoLancamento })
    for (const d of DESTINOS) c.push({ id: d.para, label: d.label, grupo: d.grupo, icone: d.icone, busca: d.busca, agir: () => navegar(d.para) })
    for (const t of TEMAS) c.push({ id: `tema-${t.valor}`, label: `Tema ${t.valor === 'sistema' ? 'automático (do aparelho)' : t.label.toLowerCase()}`, grupo: 'Preferências', icone: t.icone, busca: 'modo escuro claro aparência', agir: () => definirTema(t.valor) })
    c.push({ id: 'sair', label: 'Sair', grupo: 'Preferências', icone: LogOut, busca: 'logout desconectar', agir: sair })
    return c
  }, [novoLancamento, definirTema])

  const filtrados = useMemo(() => {
    const q = normalizar(texto.trim())
    if (!q) return comandos
    const termos = q.split(/\s+/)
    return comandos.filter((c) => {
      const alvo = normalizar(`${c.label} ${c.grupo} ${c.busca ?? ''}`)
      return termos.every((t) => alvo.includes(t))
    })
  }, [texto, comandos])

  useEffect(() => setSel(0), [texto])
  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
    }
  }, [])
  useEffect(() => {
    lista.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [sel])

  function executar(c: Comando | undefined) {
    if (!c) return
    onClose()
    c.agir()
  }

  return (
    <div className="animar-fundo fixed inset-0 z-[55] flex items-start justify-center bg-black/40 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="animar-modal w-full max-w-xl overflow-hidden rounded-xl border border-slate-200 bg-superficie shadow-2xl" role="dialog" aria-label="Buscar ou ir para">
        <div className="flex items-center gap-2 border-b border-slate-200 px-3">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            autoFocus
            className="h-12 min-w-0 flex-1 bg-transparent text-base text-slate-900 outline-none placeholder:text-slate-400 focus-visible:outline-none sm:text-sm"
            placeholder="Buscar tela ou ação…"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setSel((s) => Math.min(s + 1, filtrados.length - 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setSel((s) => Math.max(s - 1, 0))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                executar(filtrados[sel])
              } else if (e.key === 'Escape') onClose()
            }}
          />
          <button className="icon-btn h-8 w-8" onClick={onClose} aria-label="Fechar">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div ref={lista} className="max-h-[min(60dvh,26rem)] overflow-y-auto p-1.5">
          {filtrados.length === 0 && <p className="px-3 py-8 text-center text-sm text-slate-500">Nada encontrado para “{texto}”.</p>}
          {filtrados.map((c, i) => (
            <div key={c.id}>
              {filtrados[i - 1]?.grupo !== c.grupo && <div className="px-2.5 pt-2 pb-1 text-xs font-medium text-slate-400">{c.grupo}</div>}
              <button
                data-i={i}
                className={`flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm ${i === sel ? 'bg-slate-100 text-slate-900' : 'text-slate-700'}`}
                onMouseMove={() => setSel(i)}
                onClick={() => executar(c)}
              >
                <c.icone className="h-4 w-4 shrink-0 text-slate-500" />
                {c.label}
              </button>
            </div>
          ))}
        </div>
        <div className="hidden items-center gap-3 border-t border-slate-200 px-3 py-2 text-xs text-slate-400 sm:flex">
          <span>
            <kbd className="font-mono">↑↓</kbd> navegar
          </span>
          <span>
            <kbd className="font-mono">Enter</kbd> abrir
          </span>
          <span>
            <kbd className="font-mono">Esc</kbd> fechar
          </span>
        </div>
      </div>
    </div>
  )
}
