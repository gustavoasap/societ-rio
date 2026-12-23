// Calculadora de Antecipação de ICMS (Departamento Fiscal): Apuração mensal por empresa e Projeção para cotações.
// O cálculo é o da planilha do escritório (ver calculo.ts). A alíquota interna (e a MVA-ST) de cada Estado de destino +
// NCM fica numa memória comum às duas abas e preenche os campos automaticamente.
import { useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { BookOpen, Calculator, House, LogOut, Sparkles, Trash2, TrendingUp, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Link } from '../../lib/rotas'
import { BASE_LEGAL, fmtNcm } from './calculo'
import { Apuracao } from './Apuracao'
import { Projecao } from './Projecao'
import { useAliquotas } from './Grade'

type Aba = 'apuracao' | 'projecao'

export function AntecipacaoIcms({ session }: { session: Session }) {
  const [aba, setAba] = useState<Aba>(() => (new URLSearchParams(window.location.search).get('aba') === 'projecao' ? 'projecao' : 'apuracao'))
  const [verMemoria, setVerMemoria] = useState(false)
  const [verLegal, setVerLegal] = useState(false)
  const mem = useAliquotas()

  const abaBtn = (a: Aba, rotulo: string, Icone: typeof Calculator, dica: string) => (
    <button
      onClick={() => setAba(a)}
      title={dica}
      className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${aba === a ? 'bg-white text-asap-900 shadow' : 'text-white/80 hover:bg-white/10 hover:text-white'}`}
    >
      <Icone className="h-4 w-4" /> {rotulo}
    </button>
  )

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
        <div className="relative w-full max-w-none px-3 pt-4 pb-6 sm:px-4 md:px-6 lg:px-8">
          <p className="text-sm font-medium text-cyan-300">
            <Link para="/" className="hover:underline">
              Página inicial
            </Link>{' '}
            ›{' '}
            <Link para="/d/fiscal" className="hover:underline">
              Fiscal
            </Link>{' '}
            · Calculadora de Antecipação de ICMS
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">Calculadora de Antecipação de ICMS</h1>
          <p className="mt-1 text-sm text-white/60">
            Diferença entre a alíquota interna do Estado de destino e a interestadual nas compras de outros Estados — com ou sem substituição tributária (MVA ajustada).
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <div className="flex gap-1 rounded-2xl bg-white/10 p-1 ring-1 ring-white/15">
              {abaBtn('apuracao', 'Apuração mensal', Calculator, 'Apuração do mês por empresa, nota a nota')}
              {abaBtn('projecao', 'Projeção (cotação)', TrendingUp, 'Simulação para o cliente que está cotando uma compra')}
            </div>
            <button className="btn btn-sm ml-auto bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20" onClick={() => setVerMemoria(true)}>
              <Sparkles className="h-4 w-4 text-amber-300" /> Alíquotas lembradas ({mem.mapa.size})
            </button>
            <button className="btn btn-sm bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20" onClick={() => setVerLegal(true)}>
              <BookOpen className="h-4 w-4" /> Base legal
            </button>
          </div>
        </div>
      </div>

      <main className="w-full max-w-none px-3 py-6 sm:px-4 md:px-6 lg:px-8">{aba === 'apuracao' ? <Apuracao mem={mem} /> : <Projecao mem={mem} />}</main>

      {verMemoria && <ModalMemoria mem={mem} onFechar={() => setVerMemoria(false)} />}
      {verLegal && (
        <Modal titulo="Base legal" onFechar={() => setVerLegal(false)}>
          <ul className="space-y-3 text-sm">
            {BASE_LEGAL.map((b) => (
              <li key={b.sigla}>
                <a href={b.url} target="_blank" rel="noreferrer" className="font-semibold text-brand-700 hover:underline">
                  {b.sigla}
                </a>
                <p className="text-slate-600">{b.texto}</p>
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </div>
  )
}

function Modal({ titulo, onFechar, children }: { titulo: string; onFechar: () => void; children: React.ReactNode }) {
  return (
    <div className="animar-fundo fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={onFechar}>
      <div className="animar-modal flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2">
          <h3 className="text-base font-bold text-slate-800">{titulo}</h3>
          <button className="icon-btn ml-auto" onClick={onFechar}>
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-3 overflow-y-auto">{children}</div>
      </div>
    </div>
  )
}

function ModalMemoria({ mem, onFechar }: { mem: ReturnType<typeof useAliquotas>; onFechar: () => void }) {
  const [busca, setBusca] = useState('')
  const linhas = [...mem.mapa.entries()]
    .map(([k, v]) => {
      const [uf, ncm] = k.split('|')
      return { uf, ncm, ...v }
    })
    .filter((l) => !busca.trim() || `${l.uf} ${l.ncm} ${fmtNcm(l.ncm)}`.toLowerCase().includes(busca.trim().toLowerCase()))
    .sort((a, b) => a.uf.localeCompare(b.uf) || a.ncm.localeCompare(b.ncm))
  const pct = (v: number | null) => (v === null ? '—' : `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 4 })}%`)
  return (
    <Modal titulo="Alíquotas lembradas (Estado de destino + NCM)" onFechar={onFechar}>
      <p className="text-sm text-slate-600">
        Ao informar a alíquota interna (ou a MVA-ST) de um NCM, ela fica guardada para o mesmo Estado de destino e é preenchida sozinha nas próximas apurações e projeções. Para trocar,
        basta digitar a nova alíquota no item. Confira sempre a legislação do Estado: alíquotas e MVA mudam.
      </p>
      <input className="input mt-3 py-1.5 text-sm" placeholder="Filtrar por UF ou NCM" value={busca} onChange={(e) => setBusca(e.target.value)} />
      <table className="mt-3 w-full text-sm">
        <thead>
          <tr className="text-left text-[0.68rem] uppercase text-slate-500">
            <th className="py-1">UF</th>
            <th>NCM</th>
            <th className="text-right">Alíq. interna</th>
            <th className="text-right">MVA-ST original</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => (
            <tr key={`${l.uf}${l.ncm}`} className="border-t border-slate-100">
              <td className="py-1">{l.uf}</td>
              <td>{fmtNcm(l.ncm)}</td>
              <td className="text-right tabular-nums">{pct(l.aliquota)}</td>
              <td className="text-right tabular-nums">{pct(l.mva)}</td>
              <td className="text-right">
                <button className="icon-btn text-rose-500" title="Esquecer" onClick={() => confirm(`Esquecer ${l.uf} / ${fmtNcm(l.ncm)}?`) && mem.esquecer(l.uf, l.ncm)}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </td>
            </tr>
          ))}
          {!linhas.length && (
            <tr>
              <td colSpan={5} className="py-3 text-center text-slate-500">
                Nada guardado ainda.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </Modal>
  )
}
