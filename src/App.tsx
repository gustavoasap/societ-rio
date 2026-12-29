import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, supabaseConfigurado } from './lib/supabase'
import { Login } from './components/Login'
import { Portal } from './portal/Portal'

// Página do cliente (link da Movimentação Bancária): abre sem login e não carrega o portal
const PaginaCliente = lazy(() => import('./contabil/bancaria/PaginaCliente'))
const TOKEN_CLIENTE = window.location.pathname.match(/^\/movimentacao\/([A-Za-z0-9_-]{20,})\/?$/)?.[1] ?? null

// Formulário de Abertura de Empresa: um link por formulário, igual para todos os clientes, também sem login
const PaginaFormulario = lazy(() => import('./societario/abertura/PaginaFormulario'))
const TOKEN_FORMULARIO = window.location.pathname.match(/^\/formulario\/([A-Za-z0-9_-]{20,})\/?$/)?.[1] ?? null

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
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-asap-950 via-asap-900 to-asap-700 p-4">
      <form onSubmit={salvar} className="w-full max-w-sm space-y-4 rounded-3xl bg-white p-7 shadow-2xl">
        <h1 className="text-xl font-extrabold text-slate-900">Definir nova senha</h1>
        <input className="input" type="password" minLength={6} value={senha} onChange={(e) => setSenha(e.target.value)} placeholder="Nova senha" required />
        {erro && <p className="text-sm text-red-600">{erro}</p>}
        <button className="btn-primary w-full">Salvar senha</button>
      </form>
    </div>
  )
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [pronto, setPronto] = useState(false)
  const [recuperando, setRecuperando] = useState(false)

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

  if (!supabaseConfigurado) {
    return (
      <div className="mx-auto max-w-lg p-8 text-sm">
        <h1 className="mb-2 text-lg font-semibold">Configuração pendente</h1>
        <p>
          Defina as variáveis <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code> (arquivo <code>.env</code> local ou
          Environment Variables na Vercel).
        </p>
      </div>
    )
  }

  if (TOKEN_CLIENTE)
    return (
      <Suspense fallback={null}>
        <PaginaCliente token={TOKEN_CLIENTE} />
      </Suspense>
    )
  if (TOKEN_FORMULARIO)
    return (
      <Suspense fallback={null}>
        <PaginaFormulario token={TOKEN_FORMULARIO} />
      </Suspense>
    )
  if (!pronto) return null
  if (recuperando && session) return <NovaSenha onDone={() => setRecuperando(false)} />
  if (!session) return <Login />
  return <Portal session={session} />
}
