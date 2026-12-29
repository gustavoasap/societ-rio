import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { ShieldX } from 'lucide-react'
import { Contexto, type ContextoApp, type InicialLancamento } from './contexto'
import { Layout } from './components/Layout'
import { LancamentoForm } from './components/LancamentoForm'
import { Login } from './components/Login'
import { ProtecaoErro } from './components/ProtecaoErro'
import { Carregando } from './components/ui'
import { buscarCategorias, buscarContas, buscarPessoas, gerarRecorrencias, useDados } from './lib/dados'
import { BaseModulo, Link, useCaminho, useRota } from './lib/rotas'
import { supabase, supabaseConfigurado } from './lib/supabase'
import { Ajustes } from './paginas/Ajustes'
import { Cartoes } from './paginas/Cartoes'
import { Conciliacao } from './paginas/Conciliacao'
import { Dashboard } from './paginas/Dashboard'
import { DrePagina } from './paginas/Dre'
import { Recorrentes } from './paginas/Recorrentes'
import { Terceiros } from './paginas/Terceiros'
import { Contas } from './paginas/Contas'
import { Inicio } from './paginas/Inicio'
import { Lancamentos } from './paginas/Lancamentos'
import { Metas } from './paginas/Metas'
import { Objetivos } from './paginas/Objetivos'
import { Orcamento } from './paginas/Orcamento'
import { Plano } from './paginas/Plano'
import { Hub } from './paginas/Hub'
import { AreaImpressao3D, BASE_I3D } from './i3d/Modulo'

function NovaSenha({ onDone }: { onDone: () => void }) {
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState<string | null>(null)

  async function salvar(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.auth.updateUser({ password: senha })
    if (error) setErro(error.message)
    else onDone()
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-fundo p-4">
      <form onSubmit={salvar} className="w-full max-w-sm space-y-4 rounded-xl border border-slate-200 bg-superficie p-7">
        <h1 className="text-xl font-semibold text-slate-900">Definir nova senha</h1>
        <input className="input" type="password" minLength={8} value={senha} onChange={(e) => setSenha(e.target.value)} placeholder="Nova senha (mín. 8 caracteres)" required />
        {erro && <p className="text-sm text-red-600">{erro}</p>}
        <button className="btn-primary w-full">Salvar senha</button>
      </form>
    </div>
  )
}

function SemAcesso() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-fundo p-4">
      <div className="w-full max-w-sm space-y-4 rounded-3xl bg-superficie p-7 text-center shadow-2xl">
        <ShieldX className="mx-auto h-12 w-12 text-rose-500" />
        <h1 className="text-xl font-semibold text-slate-900">Acesso restrito</h1>
        <p className="text-sm text-slate-500">Este assistente é pessoal e já tem dono. Seu usuário não tem acesso.</p>
        <button className="btn-secondary w-full" onClick={() => supabase.auth.signOut()}>
          Sair
        </button>
      </div>
    </div>
  )
}

function nomeCompletoDe(meta: { nome?: string; name?: string } | undefined, email: string) {
  const bruto = (meta?.nome || meta?.name || email.split('@')[0].split(/[._-]/)[0]).trim()
  return bruto
    .split(/\s+/)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ')
}

/** Endereço do módulo financeiro dentro do hub. */
const FINANCEIRO = '/financeiro'
// telas do financeiro que antes ficavam na raiz: links antigos e favoritos continuam funcionando
const ROTAS_ANTIGAS = ['/plano', '/dashboard', '/dre', '/lancamentos', '/fixos', '/cartoes', '/terceiros', '/contas', '/conciliacao', '/orcamento', '/metas', '/objetivos', '/ajustes']

/** Depois do login: o hub (início) ou o módulo aberto. */
function AreaDoDono({ session }: { session: Session }) {
  const caminho = useCaminho()
  // nome vem do cadastro (Ajustes → "Como quer ser chamado"); busca o mais recente no servidor
  const [meta, setMeta] = useState(session.user.user_metadata as { nome?: string; name?: string } | undefined)
  useEffect(() => {
    setMeta(session.user.user_metadata)
    supabase.auth.getUser().then(({ data }) => data.user && setMeta(data.user.user_metadata))
  }, [session])
  const nomeCompleto = nomeCompletoDe(meta, session.user.email ?? '')

  const antiga = ROTAS_ANTIGAS.find((r) => caminho === r || caminho.startsWith(`${r}/`))
  useEffect(() => {
    if (antiga) window.history.replaceState(null, '', `${FINANCEIRO}${caminho}`)
  }, [antiga, caminho])

  if (antiga || caminho === FINANCEIRO || caminho.startsWith(`${FINANCEIRO}/`)) {
    return (
      <BaseModulo.Provider value={FINANCEIRO}>
        <AreaFinanceira session={session} nomeCompleto={nomeCompleto} rotaInicial={antiga ? caminho : undefined} />
      </BaseModulo.Provider>
    )
  }
  if (caminho === BASE_I3D || caminho.startsWith(`${BASE_I3D}/`)) {
    return (
      <BaseModulo.Provider value={BASE_I3D}>
        <AreaImpressao3D nomeCompleto={nomeCompleto} />
      </BaseModulo.Provider>
    )
  }
  return <Hub nomeCompleto={nomeCompleto} />
}

/** Módulo Assistente financeiro (as telas de antes, agora em /financeiro). */
function AreaFinanceira({ session, nomeCompleto, rotaInicial }: { session: Session; nomeCompleto: string; rotaInicial?: string }) {
  const rotaAtual = useRota()
  // enquanto o endereço antigo é trocado pelo novo, já mostra a tela certa
  const rota = rotaInicial ?? rotaAtual
  const contas = useDados(buscarContas, [])
  const categorias = useDados(buscarCategorias, [])
  const pessoas = useDados(buscarPessoas, [])
  const [form, setForm] = useState<InicialLancamento | null>(null)
  const nome = nomeCompleto.split(' ')[0]

  // lança sozinho os meses das recorrências (salário, aluguel, assinaturas...)
  useEffect(() => {
    gerarRecorrencias().catch(() => {})
  }, [])

  const ctx = useMemo<ContextoApp>(
    () => ({
      contas: contas.dados ?? [],
      categorias: categorias.dados ?? [],
      pessoas: pessoas.dados ?? [],
      nome,
      abrirLancamento: (l) => setForm(l ?? { tipo: 'despesa' }),
    }),
    [contas.dados, categorias.dados, pessoas.dados, nome],
  )

  const PAGINAS: Record<string, () => ReactNode> = {
    '/': () => <Inicio />,
    '/plano': () => <Plano />,
    '/dashboard': () => <Dashboard />,
    '/dre': () => <DrePagina />,
    '/lancamentos': () => <Lancamentos />,
    '/fixos': () => <Recorrentes />,
    '/cartoes': () => <Cartoes />,
    '/terceiros': () => <Terceiros />,
    '/contas': () => <Contas />,
    '/conciliacao': () => <Conciliacao />,
    '/orcamento': () => <Orcamento />,
    '/metas': () => <Metas />,
    '/objetivos': () => <Objetivos />,
    '/ajustes': () => <Ajustes email={session.user.email ?? ''} />,
  }

  let pagina
  if (contas.carregando || categorias.carregando || pessoas.carregando) pagina = <Carregando />
  else if (PAGINAS[rota]) pagina = PAGINAS[rota]()
  else
    pagina = (
      <div className="py-16 text-center text-sm text-slate-500">
        Página não encontrada.{' '}
        <Link para="/" className="font-semibold text-azul-600 hover:underline">
          Voltar ao início
        </Link>
      </div>
    )

  const erro = contas.erro || categorias.erro || pessoas.erro
  return (
    <Contexto.Provider value={ctx}>
      <Layout nome={nomeCompleto} primeiroNome={nome}>
        {erro && (
          <p className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {erro.includes('schema cache')
              ? 'O banco de dados ainda não tem as tabelas desta versão do app. Rode o SQL da atualização (arquivo 20260929100000_cartao_recorrencias_dre.sql) no SQL Editor do Supabase, projeto “Gustavo - Pessoal”.'
              : `Não foi possível carregar os dados: ${erro}`}
          </p>
        )}
        <ProtecaoErro key={rota}>{pagina}</ProtecaoErro>
      </Layout>
      {form && (
        <ProtecaoErro onFechar={() => setForm(null)}>
          <LancamentoForm key={'id' in form ? form.id : 'novo'} inicial={form} onClose={() => setForm(null)} />
        </ProtecaoErro>
      )}
    </Contexto.Provider>
  )
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [pronto, setPronto] = useState(false)
  const [recuperando, setRecuperando] = useState(false)
  const [dono, setDono] = useState<boolean | null>(null)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setPronto(true)
    })
    const { data } = supabase.auth.onAuthStateChange((evento, s) => {
      setSession(s)
      if (evento === 'PASSWORD_RECOVERY') setRecuperando(true)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  // O primeiro login vira o dono; os demais só entram se forem o dono.
  const userId = session?.user.id
  useEffect(() => {
    setDono(null)
    if (!userId) return
    supabase.rpc('pes_reivindicar').then(({ data, error }) => setDono(!error && data === true))
  }, [userId])

  if (!supabaseConfigurado) {
    return (
      <div className="mx-auto max-w-lg p-8 text-sm">
        <h1 className="mb-2 text-lg font-semibold">Configuração pendente</h1>
        <p>
          Defina as variáveis <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code> (arquivo <code>.env</code> local ou Environment Variables na Vercel).
        </p>
      </div>
    )
  }

  if (!pronto) return null
  if (recuperando && session) return <NovaSenha onDone={() => setRecuperando(false)} />
  if (!session) return <Login />
  if (dono === null) return <Carregando />
  if (!dono) return <SemAcesso />
  return (
    <ProtecaoErro>
      <AreaDoDono session={session} />
    </ProtecaoErro>
  )
}
