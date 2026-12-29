// Página pública do cliente (Movimentação Bancária): anexos (em cada movimento/nota ou gerais) e as notas de
// fornecedor que o escritório escolheu. Só usa as funções cbl_* com o token do link.
import { useRef, useState } from 'react'
import { Check, FileText, Loader2, Paperclip, Upload, X } from 'lucide-react'
import { fmtMoeda } from '../cmv/util'
import { Composicao } from './RevisaoNotas'
import { enviarAnexo, LIMITE_ANEXO, removerAnexoCliente, responderNota, tamanhoArquivo, type AnexoDoCliente, type NotaDoCliente } from './links'

export interface CtxAnexos {
  token: string
  linkId: string
  anexos: AnexoDoCliente[]
  setAnexos: (f: (a: AnexoDoCliente[]) => AnexoDoCliente[]) => void
  onErro: (m: string) => void
}

const dataBr = (d: string | null) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '—')

async function enviarVarios(ctx: CtxAnexos, arquivos: File[], ref: { movimento?: string; nota?: string }) {
  for (const f of arquivos) {
    if (f.size > LIMITE_ANEXO) {
      ctx.onErro(`${f.name}: o arquivo passa de 25 MB.`)
      continue
    }
    try {
      const a = await enviarAnexo(ctx.token, ctx.linkId, f, ref)
      ctx.setAnexos((l) => [...l, a])
    } catch (e) {
      ctx.onErro(e instanceof Error ? e.message : String(e))
    }
  }
}

function ListaAnexos({ ctx, lista }: { ctx: CtxAnexos; lista: AnexoDoCliente[] }) {
  if (!lista.length) return null
  async function remover(a: AnexoDoCliente) {
    try {
      await removerAnexoCliente(ctx.token, a.id)
      ctx.setAnexos((l) => l.filter((x) => x.id !== a.id))
    } catch (e) {
      ctx.onErro(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {lista.map((a) => (
        <span key={a.id} className="inline-flex max-w-full items-center gap-1 rounded-lg bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
          <FileText className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          <span className="truncate">{a.nome}</span>
          <span className="shrink-0 text-slate-400">{tamanhoArquivo(a.tamanho)}</span>
          <button className="ml-0.5 cursor-pointer text-slate-400 hover:text-rose-600" title="Tirar este anexo" onClick={() => remover(a)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </span>
      ))}
    </div>
  )
}

/** Botão "Anexar" de um movimento ou nota, com os arquivos já enviados. */
export function AnexoItem({ ctx, movimento, nota }: { ctx: CtxAnexos; movimento?: string; nota?: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [enviando, setEnviando] = useState(false)
  const lista = ctx.anexos.filter((a) => (movimento ? a.movimento_id === movimento : a.nota_id === nota))
  return (
    <div>
      <input
        ref={input}
        type="file"
        multiple
        className="hidden"
        onChange={async (e) => {
          const fs = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (!fs.length) return
          setEnviando(true)
          await enviarVarios(ctx, fs, { movimento, nota })
          setEnviando(false)
        }}
      />
      <button className="mt-1 inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-brand-700 hover:underline disabled:opacity-60" disabled={enviando} onClick={() => input.current?.click()}>
        {enviando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Paperclip className="h-3.5 w-3.5" />} {enviando ? 'Enviando…' : 'Anexar comprovante / documento'}
      </button>
      <ListaAnexos ctx={ctx} lista={lista} />
    </div>
  )
}

/** Documentos gerais (planilhas, relatórios…) que explicam várias respostas de uma vez. */
export function AnexosGerais({ ctx }: { ctx: CtxAnexos }) {
  const input = useRef<HTMLInputElement>(null)
  const [enviando, setEnviando] = useState(false)
  const [sobre, setSobre] = useState(false)
  const lista = ctx.anexos.filter((a) => !a.movimento_id && !a.nota_id)

  async function enviar(fs: File[]) {
    if (!fs.length) return
    setEnviando(true)
    await enviarVarios(ctx, fs, {})
    setEnviando(false)
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-bold text-slate-800">Documentos</h2>
      <p className="mt-1 text-sm text-slate-500">Se for mais fácil, envie uma planilha, extrato, relatório, PDF ou foto que explique os movimentos e as notas. Até 25 MB por arquivo.</p>
      <input
        ref={input}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const fs = Array.from(e.target.files ?? [])
          e.target.value = ''
          enviar(fs)
        }}
      />
      <div
        className={`mt-3 flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-4 py-6 text-center text-sm transition ${sobre ? 'border-brand-500 bg-brand-50' : 'border-slate-200 hover:border-brand-300'}`}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault()
          setSobre(true)
        }}
        onDragLeave={() => setSobre(false)}
        onDrop={(e) => {
          e.preventDefault()
          setSobre(false)
          enviar(Array.from(e.dataTransfer.files))
        }}
      >
        {enviando ? <Loader2 className="h-6 w-6 animate-spin text-brand-600" /> : <Upload className="h-6 w-6 text-brand-600" />}
        <span className="font-semibold text-slate-700">{enviando ? 'Enviando…' : 'Clique ou arraste os arquivos aqui'}</span>
      </div>
      <ListaAnexos ctx={ctx} lista={lista} />
    </section>
  )
}

/** Notas de fornecedor em aberto que o escritório escolheu: o cliente responde (pagou? quando? como?). */
export function NotasCliente({ ctx, notas }: { ctx: CtxAnexos; notas: NotaDoCliente[] }) {
  const [textos, setTextos] = useState<Record<string, string>>(() => Object.fromEntries(notas.map((n) => [n.id, n.resposta])))
  const [salvos, setSalvos] = useState<Record<string, string>>(() => Object.fromEntries(notas.map((n) => [n.id, n.resposta])))
  const [salvando, setSalvando] = useState<Record<string, boolean>>({})
  const respondidas = notas.filter((n) => (salvos[n.id] ?? '').trim()).length

  async function salvar(n: NotaDoCliente, texto: string) {
    if ((salvos[n.id] ?? '') === texto.trim()) return
    setSalvando((s) => ({ ...s, [n.id]: true }))
    try {
      await responderNota(ctx.token, n.id, texto)
      setSalvos((s) => ({ ...s, [n.id]: texto.trim() }))
    } catch (e) {
      ctx.onErro(e instanceof Error ? e.message : String(e))
    }
    setSalvando((s) => ({ ...s, [n.id]: false }))
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-5">
        <div className="flex-1">
          <h2 className="text-lg font-bold text-slate-800">Notas de fornecedores em aberto</h2>
          <p className="mt-1 text-sm text-slate-500">Na contabilidade estas notas ainda estão em aberto (sem pagamento ou pagas só em parte). Conte se já foram pagas (quando, por qual banco ou em dinheiro) ou se ainda estão em aberto.</p>
        </div>
        <div className="text-right">
          <div className="text-2xl font-bold text-slate-800 tabular-nums">
            {respondidas} <span className="text-base font-medium text-slate-400">de {notas.length}</span>
          </div>
          <div className="text-xs text-slate-500">respondidas</div>
        </div>
      </div>
      <ul className="divide-y divide-slate-100">
        {notas.map((n) => {
          const t = textos[n.id] ?? ''
          return (
            <li key={n.id} className="grid gap-2 px-5 py-3 md:grid-cols-[7rem_minmax(0,1fr)_9rem_minmax(0,22rem)] md:items-start">
              <div className="text-sm text-slate-600 tabular-nums">{dataBr(n.data)}</div>
              <div className="text-sm text-slate-800">
                {n.fornecedor || <i className="text-slate-400">fornecedor não informado</i>}
                <div className="text-xs text-slate-400">NF {n.nf || '—'}</div>
                {n.composicao.length > 0 && (
                  <div className="mt-2 rounded-lg bg-slate-50 px-3 py-2">
                    <div className="text-xs font-semibold text-slate-600">Pagamentos já registrados na contabilidade</div>
                    <Composicao nota={n} />
                  </div>
                )}
              </div>
              <div className="text-sm font-semibold text-slate-800 tabular-nums md:text-right">
                {fmtMoeda(n.aberto)}
                {Math.abs(n.aberto - n.valor) > 0.005 && <div className="text-[0.6875rem] font-medium text-slate-400">em aberto, de {fmtMoeda(n.valor)}</div>}
              </div>

              <div>
                {n.pergunta && (
                  <div className="mb-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900 ring-1 ring-amber-100">
                    <b>Observação do escritório:</b> {n.pergunta}
                  </div>
                )}
                <div className="relative">
                  <input
                    className="input py-1.5 pr-8 text-sm"
                    placeholder="ex.: paga em 10/11 pelo Itaú / ainda não paga"
                    value={t}
                    maxLength={1000}
                    onChange={(e) => setTextos((s) => ({ ...s, [n.id]: e.target.value }))}
                    onBlur={(e) => salvar(n, e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                  />
                  <span className="absolute top-2 right-2">
                    {salvando[n.id] ? (
                      <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
                    ) : (salvos[n.id] ?? '').trim() && salvos[n.id] === t.trim() ? (
                      <Check className="h-4 w-4 text-emerald-600" />
                    ) : null}
                  </span>
                </div>
                <AnexoItem ctx={ctx} nota={n.id} />
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
