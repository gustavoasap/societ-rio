import { useState, type ReactNode } from 'react'
import { Compass, Ellipsis, House, LayoutGrid, LogOut, Plus, ArrowLeftRight, X } from 'lucide-react'
import { useApp } from '../contexto'
import { BotaoGuia } from './Guia'
import { Casca, FINANCEIRO_ITENS, SeletorTema } from './Casca'
import { Link, useRota } from '../lib/rotas'
import { supabase } from '../lib/supabase'

export { Estrelas } from './Casca'

const BASE = '/financeiro'
const abs = (p: string) => (p === '/' ? BASE : `${BASE}${p}`)
// "Objetivos" já aparece em Módulos no menu lateral
const SECAO = FINANCEIRO_ITENS.filter((i) => i.para !== '/objetivos').map((i) => ({ ...i, para: abs(i.para) }))
const ANALISE = ['/plano', '/dashboard', '/dre']

function saudacao() {
  const h = new Date().getHours()
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'
}

/** Estrutura das telas do assistente financeiro. */
export function Layout({ nome, primeiroNome, children }: { nome: string; primeiroNome: string; children: ReactNode }) {
  const rota = useRota()
  const { abrirLancamento } = useApp()
  const [mais, setMais] = useState(false)
  const hojeTexto = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })
  const ativo = (p: string) => (p === '/' ? rota === '/' : rota.startsWith(p))
  const atual = FINANCEIRO_ITENS.filter((i) => ativo(i.para)).sort((a, b) => b.para.length - a.para.length)[0]

  return (
    <Casca
      nomeCompleto={nome}
      trilha={atual && atual.para !== '/' ? ['Financeiro', atual.label] : ['Financeiro']}
      titulo={atual && atual.para !== '/' ? atual.label : 'Financeiro'}
      acoes={<BotaoGuia rota={rota} />}
      secao={{ titulo: 'Financeiro', itens: SECAO }}
      novoLancamento={() => abrirLancamento()}
      saudacao={rota === '/' ? { data: hojeTexto, titulo: `${saudacao()}, ${primeiroNome}` } : undefined}
      barra={[
        { label: 'Resumo', icone: House, para: BASE, ativo: rota === '/' },
        { label: 'Lançamentos', icone: ArrowLeftRight, para: abs('/lancamentos'), ativo: ativo('/lancamentos') },
        { label: 'Novo lançamento', icone: Plus, principal: true, onClick: () => abrirLancamento() },
        { label: 'Plano', icone: Compass, para: abs('/plano'), ativo: ANALISE.some(ativo) },
        { label: 'Mais', icone: Ellipsis, onClick: () => setMais(true), ativo: rota !== '/' && !ativo('/lancamentos') && !ANALISE.some(ativo) },
      ]}
    >
      <div className="mx-auto max-w-7xl px-4 pt-5 pb-menu sm:px-6 lg:px-8 lg:pt-7 lg:pb-12">
        {rota === '/' && (
          <div className="mb-6 hidden lg:block">
            <p className="text-sm text-slate-500 first-letter:uppercase">{hojeTexto}</p>
            <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-slate-900">
              {saudacao()}, {primeiroNome}
            </h1>
          </div>
        )}
        <main className="min-w-0">{children}</main>
      </div>

      {mais && (
        <div className="animar-fundo fixed inset-0 z-50 flex items-end bg-black/40 lg:hidden" onClick={() => setMais(false)}>
          <div className="animar-modal safe-bottom max-h-[88dvh] w-full overflow-y-auto rounded-t-2xl bg-superficie" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto mt-2 h-1 w-9 rounded-full bg-slate-300" />
            <div className="flex items-center justify-between px-4 pt-2 pb-1">
              <span className="text-base font-semibold text-slate-900">Financeiro</span>
              <button className="icon-btn" onClick={() => setMais(false)} aria-label="Fechar">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="px-2 pb-3">
              <Link para="~/" onClick={() => setMais(false)} className="flex items-center gap-3 rounded-lg px-2 py-2.5 text-[0.9375rem] text-slate-800 active:bg-slate-100">
                <LayoutGrid className="h-5 w-5 text-slate-500" /> Início do hub
              </Link>
              {FINANCEIRO_ITENS.map((it, i) => (
                <div key={it.para}>
                  {FINANCEIRO_ITENS[i - 1]?.grupo !== it.grupo && <div className="px-2 pt-3 pb-1 text-xs font-medium text-slate-400">{it.grupo}</div>}
                  <Link
                    para={it.para}
                    onClick={() => setMais(false)}
                    className={`flex items-center gap-3 rounded-lg px-2 py-2.5 text-[0.9375rem] active:bg-slate-100 ${ativo(it.para) ? 'bg-azul-50 font-medium text-azul-700' : 'text-slate-800'}`}
                    aria-current={ativo(it.para) ? 'page' : undefined}
                  >
                    <it.icone className={`h-5 w-5 ${ativo(it.para) ? '' : 'text-slate-500'}`} />
                    {it.label}
                  </Link>
                </div>
              ))}
              <div className="mt-3 space-y-2 border-t border-slate-200 px-2 pt-3">
                <SeletorTema />
                <button className="btn-secondary w-full" onClick={() => supabase.auth.signOut()}>
                  <LogOut className="h-4 w-4" /> Sair
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </Casca>
  )
}
