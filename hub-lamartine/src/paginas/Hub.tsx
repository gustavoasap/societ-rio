import { ArrowRight, BookOpen, CalendarDays, CheckSquare, Flag, HeartPulse, LogOut, Wallet, type LucideIcon } from 'lucide-react'
import { Estrelas } from '../components/Layout'
import { Link } from '../lib/rotas'
import { supabase } from '../lib/supabase'

interface Modulo {
  titulo: string
  descricao: string
  icone: LucideIcon
  /** caminho no hub; sem caminho = ainda não existe */
  para?: string
  cor: string
}

const MODULOS: Modulo[] = [
  {
    titulo: 'Assistente financeiro',
    descricao: 'Resumo do mês, meu plano, DRE, cartões, contas, conciliação bancária, orçamento e metas.',
    icone: Wallet,
    para: '/financeiro',
    cor: 'from-azul-700 to-azul-900',
  },
  {
    titulo: 'Objetivos de vida',
    descricao: 'O que quero conquistar, dividido em etapas.',
    icone: Flag,
    para: '/financeiro/objetivos',
    cor: 'from-emerald-600 to-emerald-800',
  },
  { titulo: 'Tarefas', descricao: 'Organização do dia a dia: o que fazer, prazos e prioridades.', icone: CheckSquare, cor: 'from-violet-600 to-violet-800' },
  { titulo: 'Agenda', descricao: 'Compromissos e lembretes.', icone: CalendarDays, cor: 'from-sky-600 to-sky-800' },
  { titulo: 'Saúde e treinos', descricao: 'Exames, consultas, treinos e hábitos.', icone: HeartPulse, cor: 'from-rose-600 to-rose-800' },
  { titulo: 'Notas e documentos', descricao: 'Anotações e documentos pessoais em um lugar só.', icone: BookOpen, cor: 'from-amber-500 to-amber-700' },
]

function saudacao() {
  const h = new Date().getHours()
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'
}

/** Início do Hub Lamartine: os módulos da vida pessoal. */
export function Hub({ nomeCompleto }: { nomeCompleto: string }) {
  const primeiro = nomeCompleto.split(' ')[0]
  const hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })
  return (
    <div className="min-h-dvh">
      <div className="safe-top relative overflow-hidden bg-gradient-to-br from-azul-950 via-azul-800 to-azul-700 text-white">
        <Estrelas className="pointer-events-none absolute -top-6 right-2 h-40 w-40 text-white/10 sm:right-10 sm:h-52 sm:w-52" />
        <header className="relative mx-auto flex max-w-5xl items-center gap-3 px-4 py-3 sm:px-6 sm:py-4">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/20">
            <Estrelas className="h-6 w-6 text-white" />
          </span>
          <span className="leading-tight">
            <span className="block text-sm font-extrabold tracking-tight">Hub Lamartine</span>
            <span className="block text-[0.6875rem] text-white/60">{nomeCompleto}</span>
          </span>
          <button className="btn btn-sm ml-auto bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20" onClick={() => supabase.auth.signOut()} title="Sair">
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">Sair</span>
          </button>
        </header>
        <div className="relative mx-auto max-w-5xl px-4 pt-1 pb-8 sm:px-6 sm:pb-10">
          <p className="text-sm font-medium text-azul-200 first-letter:uppercase">{hoje}</p>
          <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight sm:text-3xl">
            {saudacao()}, {primeiro}!
          </h1>
          <p className="mt-1 text-sm text-white/70">Sua vida pessoal organizada em um lugar só. Escolha um módulo.</p>
        </div>
      </div>

      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {MODULOS.map((m) =>
            m.para ? (
              <Link key={m.titulo} para={m.para} className="group cartao flex flex-col gap-3 transition hover:-translate-y-0.5 hover:ring-2 hover:ring-azul-300">
                <Cabeca m={m} />
                <span className="mt-auto inline-flex items-center gap-1 text-sm font-bold text-azul-700">
                  Abrir <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                </span>
              </Link>
            ) : (
              <div key={m.titulo} className="cartao flex flex-col gap-3 opacity-70">
                <Cabeca m={m} />
                <span className="mt-auto inline-flex w-fit rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-500">Em breve</span>
              </div>
            ),
          )}
        </div>
      </main>
    </div>
  )
}

function Cabeca({ m }: { m: Modulo }) {
  return (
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
}
