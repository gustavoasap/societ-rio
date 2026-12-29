import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeftRight,
  BookOpen,
  Box,
  Calculator,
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
  LayoutDashboard,
  LogOut,
  Monitor,
  Moon,
  PanelLeftClose,
  Package,
  PanelLeftOpen,
  Plus,
  Printer,
  Receipt,
  Repeat,
  Scale,
  Search,
  Settings,
  ShoppingCart,
  Store,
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
  { titulo: 'Impressão 3D', curto: 'Impressão 3D', descricao: 'Projetos, compras, estoque, impressões, vendas, precificação e DRE.', icone: Printer, para: '/impressao3d' },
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

/** Telas do módulo Impressão 3D (caminhos dentro do módulo). */
export const I3D_ITENS: { para: string; label: string; icone: LucideIcon; grupo: string; busca?: string }[] = [
  { para: '/', label: 'Painel', icone: LayoutDashboard, grupo: 'Visão geral', busca: '3d resumo retorno investimento' },
  { para: '/relatorios', label: 'Relatórios', icone: FileSpreadsheet, grupo: 'Visão geral', busca: '3d dre lucratividade produto venda retorno payback' },
  { para: '/projetos', label: 'Projetos', icone: Box, grupo: 'Produção', busca: '3d stl 3mf peças modelos' },
  { para: '/impressoes', label: 'Impressões', icone: Printer, grupo: 'Produção', busca: '3d produtos impressos produção falhas' },
  { para: '/estoque', label: 'Estoque', icone: Package, grupo: 'Produção', busca: '3d filamento custo médio kardex cmv' },
  { para: '/compras', label: 'Compras', icone: ShoppingCart, grupo: 'Movimento', busca: '3d filamento impressora equipamento fornecedor' },
  { para: '/vendas', label: 'Vendas', icone: Store, grupo: 'Movimento', busca: '3d marketplace avulsa clientes' },
  { para: '/despesas', label: 'Despesas', icone: Receipt, grupo: 'Movimento', busca: '3d anúncios taxas' },
  { para: '/precificacao', label: 'Precificação', icone: Calculator, grupo: 'Ferramentas', busca: '3d preço margem markup calcular' },
  { para: '/cadastros', label: 'Cadastros', icone: Settings, grupo: 'Ferramentas', busca: '3d materiais fornecedores tipos canais custos energia' },
]

const DESTINOS: Destino[] = [
  { para: '/', label: 'Início do hub', icone: House, grupo: 'Hub', busca: 'hoje' },
  ...FINANCEIRO_ITENS.map((i) => ({ ...i, para: resolver(i.para, '/financeiro'), grupo: 'Financeiro' })),
  ...I3D_ITENS.map((i) => ({ ...i, para: resolver(i.para, '/impressao3d'), grupo: 'Impressão 3D' })),
]

const sair = () => supabase.auth.signOut()
const RAIZES = ['/financeiro', '/impressao3d']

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

export function Marca({ tamanho = 'h-7 w-7' }: { tamanho?: string }) {
  return (
    <span className={`flex ${tamanho} shrink-0 items-center justify-center rounded-md bg-marca text-white`}>
      <Estrelas className="h-[82%] w-[82%]" />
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
  acaoPrincipal,
  acoesBusca,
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
  /** botão principal do topo no computador e ações extras na busca (⌘K) */
  acaoPrincipal?: { label: string; agir: () => void }
  acoesBusca?: { id: string; label: string; icone: LucideIcon; busca?: string; agir: () => void }[]
  children: ReactNode
}) {
  const principal = acaoPrincipal ?? (novoLancamento ? { label: 'Novo lançamento', agir: novoLancamento } : undefined)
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

  // a raiz de um módulo (resumo/painel) só fica ativa nela mesma; as demais telas também nas subpáginas
  const ativo = (p: string) => (p === '/' ? caminho === '/' : RAIZES.includes(p) ? caminho === p : caminho === p || caminho.startsWith(`${p}/`))

  return (
    <div className={`min-h-dvh lg:grid ${recolhido ? 'lg:grid-cols-[3.5rem_minmax(0,1fr)]' : 'lg:grid-cols-[15rem_minmax(0,1fr)]'}`}>
      {/* ------------------------------------------------ menu lateral (computador) */}
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-slate-200 bg-superficie lg:flex" aria-label="Menu">
        <div className={`flex h-14 shrink-0 items-center gap-2.5 ${recolhido ? 'justify-center px-2' : 'px-4'}`}>
          {!recolhido && (
            <Link para="~/" className="flex min-w-0 items-center gap-2.5" title="Início do hub">
              <Marca />
              <span className="truncate text-sm font-semibold text-slate-900">Hub Lamartine</span>
            </Link>
          )}
          <button className={`icon-btn h-8 w-8 ${recolhido ? '' : 'ml-auto'}`} onClick={alternarMenu} aria-label={recolhido ? 'Abrir menu' : 'Recolher menu'} title={recolhido ? 'Abrir menu' : 'Recolher menu'}>
            {recolhido ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        <nav className={`flex min-h-0 flex-1 flex-col gap-px overflow-y-auto pb-3 ${recolhido ? 'px-2' : 'px-3'}`}>
          <ItemMenu para="/" label="Início" icone={House} ativo={caminho === '/'} recolhido={recolhido} />
          <button
            className={`flex items-center gap-2.5 rounded-md py-1.5 text-sm text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 ${recolhido ? 'justify-center px-0' : 'px-2.5'}`}
            onClick={() => setBusca(true)}
            title="Buscar (⌘K)"
          >
            <Search className="h-4 w-4 shrink-0" />
            {!recolhido && (
              <>
                Buscar
                <kbd className="ml-auto font-mono text-xs text-slate-400">⌘K</kbd>
              </>
            )}
          </button>

          <Grupo recolhido={recolhido}>Módulos</Grupo>
          {MODULOS.map((m) =>
            m.para ? (
              <ItemMenu key={m.titulo} para={m.para} label={m.curto} icone={m.icone} ativo={m.para === '/financeiro' ? caminho.startsWith('/financeiro') && !caminho.startsWith('/financeiro/objetivos') : caminho === m.para || caminho.startsWith(`${m.para}/`)} recolhido={recolhido} />
            ) : (
              <span
                key={m.titulo}
                className={`flex items-center gap-2.5 rounded-md py-1.5 text-sm text-slate-400 ${recolhido ? 'justify-center px-0' : 'px-2.5'}`}
                title={`${m.titulo} (em breve)`}
              >
                <m.icone className="h-4 w-4 shrink-0" />
                {!recolhido && (
                  <>
                    <span className="min-w-0 flex-1 truncate">{m.curto}</span>
                    <span className="text-xs whitespace-nowrap">em breve</span>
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

        <div className={`shrink-0 space-y-2 border-t border-slate-200 py-3 ${recolhido ? 'px-2' : 'px-3'}`}>
          <SeletorTema compacto={recolhido} />
          <div className={`flex items-center gap-2 ${recolhido ? 'flex-col' : ''}`}>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-700" title={nomeCompleto}>
              {nomeCompleto.charAt(0)}
            </span>
            {!recolhido && <span className="min-w-0 flex-1 truncate text-sm text-slate-700">{nomeCompleto}</span>}
            <button className="icon-btn h-8 w-8" onClick={sair} title="Sair" aria-label="Sair">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <div className="min-w-0">
        {/* ------------------------------------------------ barra de topo */}
        <header className="safe-top sticky top-0 z-30 border-b border-slate-200 bg-fundo/90 backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-4 sm:px-6 lg:px-8">
            <Link para="~/" className="lg:hidden" aria-label="Início do hub" title="Início do hub">
              <Marca />
            </Link>
            <h1 className="min-w-0 truncate pl-1 text-base font-semibold text-slate-900 lg:hidden">{titulo}</h1>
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
            {principal && (
              <button className="btn-primary hidden lg:inline-flex" onClick={principal.agir}>
                <Plus className="h-4 w-4" /> {principal.label}
              </button>
            )}
          </div>
        </header>

        {children}
      </div>

      {/* ------------------------------------------------ barra inferior (celular e tablet) */}
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-superficie/95 backdrop-blur-md lg:hidden" aria-label="Navegação">
        <div className={`mx-auto grid max-w-lg items-center px-1 pt-1.5 pb-1`} style={{ gridTemplateColumns: `repeat(${barra.length}, minmax(0, 1fr))` }}>
          {barra.map((b) => (
            <BotaoBarra key={b.label} item={b} />
          ))}
        </div>
      </nav>

      {busca && <Comandos onClose={() => setBusca(false)} novoLancamento={novoLancamento} extras={acoesBusca} />}
    </div>
  )
}

function Grupo({ children, recolhido }: { children: ReactNode; recolhido: boolean }) {
  if (recolhido) return <div className="mx-2 my-2 border-t border-slate-200" />
  return <div className="px-2.5 pt-4 pb-1 text-xs font-medium text-slate-400">{children}</div>
}

function ItemMenu({ para, label, icone: I, ativo, recolhido }: { para: string; label: string; icone: LucideIcon; ativo: boolean; recolhido: boolean }) {
  return (
    <Link
      para={`~${para}`}
      className={`flex items-center gap-2.5 rounded-md py-1.5 text-sm transition-colors ${recolhido ? 'justify-center px-0' : 'px-2.5'} ${
        ativo ? 'bg-azul-50 font-medium text-azul-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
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
        <button className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl bg-marca text-white active:scale-95" onClick={b.onClick} aria-label={b.label}>
          <b.icone className="h-6 w-6" />
        </button>
      </div>
    )
  const cls = `flex min-w-0 flex-col items-center gap-0.5 py-1 text-[0.6875rem] font-medium ${b.ativo ? 'text-azul-700' : 'text-slate-500'}`
  const dentro = (
    <>
      <b.icone className="h-[1.375rem] w-[1.375rem]" strokeWidth={b.ativo ? 2.2 : 1.8} />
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

export function SeletorTema({ compacto = false }: { compacto?: boolean }) {
  const { tema, definirTema } = useTema()
  if (compacto) {
    const i = TEMAS.findIndex((t) => t.valor === tema)
    const atual = TEMAS[i]
    const prox = TEMAS[(i + 1) % TEMAS.length]
    return (
      <button className="icon-btn mx-auto flex h-8 w-8" onClick={() => definirTema(prox.valor)} title={`Tema: ${atual.label}`} aria-label={`Tema: ${atual.label}. Trocar para ${prox.label}`}>
        <atual.icone className="h-4 w-4" />
      </button>
    )
  }
  return (
    <div className="flex rounded-lg border border-slate-200 p-0.5" role="radiogroup" aria-label="Tema">
      {TEMAS.map((t) => (
        <button
          key={t.valor}
          role="radio"
          aria-checked={tema === t.valor}
          className={`flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md py-1 text-xs transition-colors ${tema === t.valor ? 'bg-slate-100 font-medium text-slate-900' : 'text-slate-500 hover:text-slate-800'}`}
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

function Comandos({ onClose, novoLancamento, extras }: { onClose: () => void; novoLancamento?: () => void; extras?: { id: string; label: string; icone: LucideIcon; busca?: string; agir: () => void }[] }) {
  const [texto, setTexto] = useState('')
  const [sel, setSel] = useState(0)
  const { definirTema } = useTema()
  const lista = useRef<HTMLDivElement>(null)

  const comandos = useMemo<Comando[]>(() => {
    const c: Comando[] = []
    if (novoLancamento) c.push({ id: 'novo', label: 'Novo lançamento', grupo: 'Ações', icone: Plus, busca: 'despesa receita criar lançar', agir: novoLancamento })
    for (const x of extras ?? []) c.push({ ...x, grupo: 'Ações' })
    for (const d of DESTINOS) c.push({ id: d.para, label: d.label, grupo: d.grupo, icone: d.icone, busca: d.busca, agir: () => navegar(d.para) })
    for (const t of TEMAS) c.push({ id: `tema-${t.valor}`, label: `Tema ${t.valor === 'sistema' ? 'automático (do aparelho)' : t.label.toLowerCase()}`, grupo: 'Preferências', icone: t.icone, busca: 'modo escuro claro aparência', agir: () => definirTema(t.valor) })
    c.push({ id: 'sair', label: 'Sair', grupo: 'Preferências', icone: LogOut, busca: 'logout desconectar', agir: sair })
    return c
  }, [novoLancamento, definirTema, extras])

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
