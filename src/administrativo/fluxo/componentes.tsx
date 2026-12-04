import type { ComponentType, ReactNode } from 'react'
import type { Categoria, Conta, Nivel } from './calculo'

export const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
export const moedaCurta = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
export const pct = (v: number | null, casas = 1) => (v === null ? '—' : `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: casas })}%`)
export const dataBR = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—')

export function Valor({ v, className = '', sinal = false }: { v: number; className?: string; sinal?: boolean }) {
  return (
    <span className={`whitespace-nowrap tabular-nums ${v > 0.004 ? 'text-emerald-700' : v < -0.004 ? 'text-rose-600' : 'text-slate-400'} ${className}`}>
      {sinal && v > 0.004 ? '+' : ''}
      {moeda(v)}
    </span>
  )
}

export const COR_NIVEL: Record<Nivel, { pill: string; ponto: string; texto: string; rotulo: string }> = {
  ok: { pill: 'bg-emerald-50 text-emerald-700 ring-emerald-200', ponto: 'bg-emerald-500', texto: 'text-emerald-700', rotulo: 'Saudável' },
  atencao: { pill: 'bg-amber-50 text-amber-800 ring-amber-200', ponto: 'bg-amber-500', texto: 'text-amber-700', rotulo: 'Atenção' },
  critico: { pill: 'bg-rose-50 text-rose-700 ring-rose-200', ponto: 'bg-rose-500', texto: 'text-rose-700', rotulo: 'Crítico' },
}

export function Semaforo({ nivel }: { nivel: Nivel | null }) {
  if (!nivel) return null
  const c = COR_NIVEL[nivel]
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[0.6875rem] font-bold ring-1 ${c.pill}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${c.ponto}`} />
      {c.rotulo}
    </span>
  )
}

export function Kpi({ rotulo, valor, detalhe, cor, icone: I }: { rotulo: string; valor: ReactNode; detalhe?: ReactNode; cor?: string; icone?: ComponentType<{ className?: string }> }) {
  return (
    <div className="min-w-0 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 sm:p-5">
      <div className="flex items-center gap-2 text-sm font-medium text-slate-500">
        {I && <I className="h-4 w-4 text-slate-400" />}
        {rotulo}
      </div>
      <div className={`mt-2 truncate text-lg font-extrabold tabular-nums sm:text-2xl ${cor ?? 'text-slate-900'}`}>{valor}</div>
      {detalhe && <div className="mt-1 text-xs text-slate-500">{detalhe}</div>}
    </div>
  )
}

export function Painel({ titulo, children, acoes, className = '' }: { titulo?: ReactNode; children: ReactNode; acoes?: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 sm:p-5 ${className}`}>
      {(titulo || acoes) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {titulo && <h3 className="text-sm font-bold text-slate-800">{titulo}</h3>}
          {acoes && <div className="flex flex-wrap gap-2">{acoes}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

export function PontoConta({ conta }: { conta: Pick<Conta, 'cor'> | undefined }) {
  return <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: conta?.cor ?? '#94a3b8' }} />
}

/** Opções de categoria agrupadas, para <select>. */
export function OpcoesCategoria({ categorias, tipo }: { categorias: Categoria[]; tipo?: 'receita' | 'despesa' }) {
  const lista = categorias.filter((c) => c.ativo && (!tipo || c.tipo === tipo))
  const grupos = [...new Set(lista.map((c) => `${c.tipo}|${c.grupo}`))]
  return (
    <>
      {grupos.map((g) => {
        const [t, nome] = g.split('|')
        return (
          <optgroup key={g} label={`${t === 'receita' ? 'Receita' : 'Despesa'} · ${nome}`}>
            {lista
              .filter((c) => `${c.tipo}|${c.grupo}` === g)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
          </optgroup>
        )
      })}
    </>
  )
}

export function Erro({ texto, fechar }: { texto: string | null; fechar?: () => void }) {
  if (!texto) return null
  return (
    <p className="flex items-center justify-between gap-3 rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600">
      {texto}
      {fechar && (
        <button className="cursor-pointer text-xs underline" onClick={fechar}>
          fechar
        </button>
      )}
    </p>
  )
}
