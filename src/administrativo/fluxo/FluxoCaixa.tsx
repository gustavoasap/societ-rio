import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { ArrowDownUp, CalendarRange, FileText, FlaskConical, House, Landmark, LayoutDashboard, ListChecks, LogOut, Repeat, Settings, Tags, Target } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Link } from '../../lib/rotas'
import { analisar, type Cenario, type Recorrencia, type Simulacao } from './calculo'
import { carregarFluxo, type Carregado } from './dados'
import { Erro } from './componentes'
import { CategoriasForm, ConferirSaldo, ConfigForm, ContasForm, ImportarNfse, LancamentoForm, RecorrenciaForm, SimulacaoForm, type LancamentoInicial } from './Modais'
import { VisaoGeral } from './VisaoGeral'
import { CENARIOS, Projecao } from './Projecao'
import { Movimentos } from './Movimentos'
import { Recorrentes } from './Recorrentes'
import { Orcamento } from './Orcamento'
import { Faturamento } from './Faturamento'
import { Simulador } from './Simulador'
import { Select } from '../../components/ui'
import { NomeFerramenta } from '../../portal/NomeFerramenta'

type Aba = 'geral' | 'projecao' | 'movimentos' | 'recorrentes' | 'orcamento' | 'faturamento' | 'simulador'

const ABAS: { id: Aba; label: string; icone: typeof House }[] = [
  { id: 'geral', label: 'Visão geral', icone: LayoutDashboard },
  { id: 'projecao', label: 'Fluxo e projeção', icone: CalendarRange },
  { id: 'movimentos', label: 'Movimentos', icone: ArrowDownUp },
  { id: 'recorrentes', label: 'Despesas e receitas', icone: Repeat },
  { id: 'orcamento', label: 'Orçamento', icone: Target },
  { id: 'faturamento', label: 'Faturamento e DAS', icone: FileText },
  { id: 'simulador', label: 'Simulador', icone: FlaskConical },
]

const abaInicial = (): Aba => {
  const a = new URLSearchParams(location.search).get('aba') as Aba | null
  return a && ABAS.some((x) => x.id === a) ? a : 'geral'
}

export function FluxoCaixa({ session }: { session: Session }) {
  const [aba, setAbaEstado] = useState<Aba>(abaInicial)
  const [c, setC] = useState<Carregado | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [cenario, setCenario] = useState<Cenario>('realista')
  const [conta, setConta] = useState('')
  const [lancando, setLancando] = useState<LancamentoInicial | null>(null)
  const [recorrencia, setRecorrencia] = useState<Partial<Recorrencia> | null>(null)
  const [simulacao, setSimulacao] = useState<Partial<Simulacao> | null>(null)
  const [conferindo, setConferindo] = useState<string | null>(null)
  const [modal, setModal] = useState<'contas' | 'config' | 'categorias' | 'nfse' | null>(null)

  const setAba = (a: Aba) => {
    setAbaEstado(a)
    const u = new URL(location.href)
    u.searchParams.set('aba', a)
    history.replaceState(history.state, '', u)
  }

  const carregar = useCallback(async () => {
    try {
      setC(await carregarFluxo())
      setErro(null)
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
  }, [])

  useEffect(() => {
    carregar().finally(() => setCarregando(false))
  }, [carregar])

  const analise = useMemo(() => (c ? analisar(c.dados, { cenario, concentracao: c.concentracao }) : null), [c, cenario])

  const salvo = (fechar: () => void) => () => {
    fechar()
    carregar()
  }

  return (
    <div className="min-h-screen">
      <div className="relative overflow-hidden bg-gradient-to-br from-asap-950 via-asap-900 to-asap-700 text-white">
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
        <div className="relative flex w-full max-w-none flex-wrap items-end justify-between gap-4 px-3 pt-4 pb-8 sm:px-4 md:px-6 lg:px-8">
          <div>
            <p className="text-sm font-medium text-cyan-300">
              <Link para="/" className="hover:underline">
                Página inicial
              </Link>{' '}
              ›{' '}
              <Link para="/d/administrativo" className="hover:underline">
                Administrativo
              </Link>{' '}
              · <NomeFerramenta padrao="Fluxo de Caixa - Receitas e Despesas" />
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl"><NomeFerramenta padrao="Fluxo de Caixa - Receitas e Despesas" /></h1>
            <p className="mt-1 text-sm text-white/60">Tudo que entra e sai das contas da ASAP, o caixa livre de verdade e a projeção para decidir contratações, aportes e pagamentos.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Select value={cenario} onChange={(v) => setCenario(v as Cenario)} opcoes={CENARIOS} className="input w-auto border-white/15 bg-white/10 py-2 text-white" />
            <button className="btn btn-sm bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20" onClick={() => setModal('contas')}>
              <Landmark className="h-4 w-4" />
              Contas e saldos
            </button>
            <button className="btn btn-sm bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20" onClick={() => setModal('categorias')}>
              <Tags className="h-4 w-4" />
              Categorias e orçamento
            </button>
            <button className="btn btn-sm bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20" onClick={() => setModal('config')}>
              <Settings className="h-4 w-4" />
              Configurações
            </button>
            <button className="btn-primary from-brand-500 to-cyan-500 shadow-cyan-500/30" onClick={() => setRecorrencia({ tipo: 'despesa' })} disabled={!c}>
              <ListChecks className="h-4 w-4" />
              Nova despesa
            </button>
          </div>
        </div>
      </div>

      <main className="w-full max-w-none space-y-5 px-3 py-6 sm:px-4 md:px-6 lg:px-8">
        <Erro texto={erro} fechar={() => setErro(null)} />

        <div className="flex flex-wrap items-end gap-1 border-b border-slate-200">
          {ABAS.map((t) => (
            <button
              key={t.id}
              onClick={() => setAba(t.id)}
              className={`-mb-px flex cursor-pointer items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-bold transition ${aba === t.id ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            >
              <t.icone className="h-4 w-4" />
              {t.label}
            </button>
          ))}
        </div>

        {carregando || !c || !analise ? (
          <p className="p-10 text-center text-sm text-slate-400">{carregando ? 'Carregando...' : 'Não foi possível carregar.'}</p>
        ) : aba === 'geral' ? (
          <VisaoGeral
            dados={c.dados}
            analise={analise}
            saldosConferidos={c.saldosConferidos}
            onVerConta={(id) => {
              setConta(id)
              setAba('projecao')
            }}
            onConferir={setConferindo}
            onContas={() => setModal('contas')}
          />
        ) : aba === 'projecao' ? (
          <Projecao key={conta} dados={c.dados} comprometido={analise.comprometido} contaInicial={conta} cenario={cenario} setCenario={setCenario} simulacoes={c.dados.simulacoes} />
        ) : aba === 'movimentos' ? (
          <Movimentos dados={c.dados} contaInicial={conta} onLancar={setLancando} />
        ) : aba === 'recorrentes' ? (
          <Recorrentes dados={c.dados} onEditar={setRecorrencia} />
        ) : aba === 'orcamento' ? (
          <Orcamento dados={c.dados} onEditar={() => setModal('categorias')} />
        ) : aba === 'faturamento' ? (
          <Faturamento dados={c.dados} nfse={c.nfse} onImportar={() => setModal('nfse')} onPagarDas={setLancando} />
        ) : (
          <Simulador dados={c.dados} analise={analise} cenario={cenario} onEditar={setSimulacao} onChanged={carregar} />
        )}
      </main>

      {c && lancando && <LancamentoForm inicial={lancando} dados={c.dados} onClose={() => setLancando(null)} onSaved={salvo(() => setLancando(null))} />}
      {c && recorrencia && <RecorrenciaForm inicial={recorrencia} dados={c.dados} onClose={() => setRecorrencia(null)} onSaved={salvo(() => setRecorrencia(null))} />}
      {c && simulacao && <SimulacaoForm inicial={simulacao} dados={c.dados} onClose={() => setSimulacao(null)} onSaved={salvo(() => setSimulacao(null))} />}
      {c && conferindo !== null && <ConferirSaldo dados={c.dados} contaInicial={conferindo || undefined} onClose={() => setConferindo(null)} onSaved={salvo(() => setConferindo(null))} />}
      {c && modal === 'contas' && <ContasForm dados={c.dados} onClose={() => setModal(null)} onSaved={salvo(() => setModal(null))} />}
      {c && modal === 'config' && <ConfigForm dados={c.dados} onClose={() => setModal(null)} onSaved={salvo(() => setModal(null))} />}
      {c && modal === 'categorias' && <CategoriasForm dados={c.dados} onClose={() => setModal(null)} onSaved={salvo(() => setModal(null))} />}
      {c && modal === 'nfse' && <ImportarNfse clientes={c.clientes} onClose={() => setModal(null)} onSaved={salvo(() => setModal(null))} />}
    </div>
  )
}
