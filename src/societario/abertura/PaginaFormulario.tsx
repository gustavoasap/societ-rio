// Página pública do Formulário de Abertura de Empresa (/formulario/<token>), aberta sem login.
// O mesmo link serve para todos os clientes: a página recebe só as perguntas e envia as respostas;
// não existe chamada que devolva respostas, nem as do próprio cliente.
import { useEffect, useState } from 'react'
import { AlertTriangle, Loader2, ShieldCheck } from 'lucide-react'
import { abrirFormulario, type FormularioAberto } from './dados'
import { Preenchimento } from './Preenchimento'

export default function PaginaFormulario({ token }: { token: string }) {
  const [form, setForm] = useState<FormularioAberto | null>(null)
  const [erro, setErro] = useState('')

  useEffect(() => {
    abrirFormulario(token).then(
      (f) => {
        document.title = f.nome
        setForm(f)
      },
      (e) => setErro(/fetch|network/i.test(String(e?.message)) ? 'Sem conexão. Confira a internet e atualize a página.' : String(e?.message ?? e)),
    )
  }, [token])

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-gradient-to-br from-asap-950 via-asap-900 to-asap-700 text-white">
        <div className="mx-auto max-w-3xl px-4 py-5">
          <img src="/logo-asap.png" alt="ASAP Assessoria Contábil" className="h-9 w-auto" />
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight">{form?.nome ?? 'Formulário'}</h1>
          {form?.descricao && <p className="mt-1 text-sm text-white/70">{form.descricao}</p>}
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-6">
        {erro ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center font-semibold text-amber-900">
            <AlertTriangle className="mx-auto mb-2 h-8 w-8" />
            {erro}
          </div>
        ) : form ? (
          <Preenchimento form={form} token={token} />
        ) : (
          <p className="flex items-center justify-center gap-2 py-16 text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin" /> Abrindo…
          </p>
        )}
        <p className="mt-8 flex items-center justify-center gap-1.5 text-center text-xs text-slate-500">
          <ShieldCheck className="h-4 w-4 shrink-0" /> Seus dados e documentos vão direto para a ASAP e são usados apenas na abertura da empresa.
        </p>
      </main>
    </div>
  )
}
