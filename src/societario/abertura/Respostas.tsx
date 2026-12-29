// Respostas de um formulário, separadas por cliente (só para quem está em soc_form_leitores).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Copy, Download, FileText, Search, Trash2 } from 'lucide-react'
import { Modal } from '../../components/ui'
import { abrirResposta, excluirResposta, linkDoArquivo, listarRespostas, type ResumoResposta } from './dados'
import { montarBlocos } from './motor'
import { baixarPdf } from './pdf'
import type { Arquivo, Formulario, RespostaCliente } from './tipos'

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e))
const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export function Respostas({ form, onClose }: { form: Formulario; onClose: () => void }) {
  const [lista, setLista] = useState<ResumoResposta[] | null>(null)
  const [aberta, setAberta] = useState<RespostaCliente | null>(null)
  const [busca, setBusca] = useState('')
  const [erro, setErro] = useState('')

  useEffect(() => {
    listarRespostas(form.id).then(setLista, (e) => setErro(msg(e)))
  }, [form.id])

  const abrir = useCallback(async (id: string) => {
    setErro('')
    try {
      const r = await abrirResposta(id)
      setAberta(r)
      setLista((l) => l && l.map((x) => (x.id === id ? { ...x, visto_em: r.visto_em } : x)))
    } catch (e) {
      setErro(msg(e))
    }
  }, [])

  async function excluir(r: RespostaCliente) {
    if (!confirm(`Excluir a resposta de "${r.nome_cliente}" e todos os documentos anexados?\n\nEssa ação não pode ser desfeita.`)) return
    try {
      await excluirResposta(r.id)
      setLista((l) => l && l.filter((x) => x.id !== r.id))
      setAberta(null)
    } catch (e) {
      setErro(msg(e))
    }
  }

  const filtrada = useMemo(() => lista?.filter((r) => semAcento(r.nome_cliente).includes(semAcento(busca.trim()))) ?? [], [lista, busca])

  return (
    <Modal title="Respostas por cliente" subtitulo={form.nome} onClose={onClose} largura="max-w-6xl">
      {erro && <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{erro}</p>}
      {!lista ? (
        !erro && <p className="py-8 text-center text-sm text-slate-500">Carregando…</p>
      ) : !lista.length ? (
        <p className="py-10 text-center text-sm text-slate-500">Nenhum cliente respondeu este formulário ainda.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-[17rem_minmax(0,1fr)]">
          <div className={aberta ? 'hidden md:block' : ''}>
            <label className="relative block">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input pl-9" placeholder="Buscar cliente" value={busca} onChange={(e) => setBusca(e.target.value)} />
            </label>
            <ul className="mt-3 max-h-[60vh] space-y-1.5 overflow-y-auto">
              {filtrada.map((r) => (
                <li key={r.id}>
                  <button
                    className={`w-full cursor-pointer rounded-xl border px-3.5 py-2.5 text-left transition ${aberta?.id === r.id ? 'border-brand-500 bg-brand-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}
                    onClick={() => abrir(r.id)}
                  >
                    <span className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                      <span className="min-w-0 flex-1 truncate">{r.nome_cliente}</span>
                      {!r.visto_em && <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[0.6875rem] font-bold text-amber-800">nova</span>}
                    </span>
                    <span className="text-xs text-slate-500">{quando(r.enviado_em)}</span>
                  </button>
                </li>
              ))}
              {!filtrada.length && <li className="py-4 text-center text-sm text-slate-500">Nenhum cliente com esse nome.</li>}
            </ul>
          </div>
          {aberta ? (
            <Detalhe key={aberta.id} r={aberta} formulario={form.nome} onVoltar={() => setAberta(null)} onExcluir={() => excluir(aberta)} onErro={setErro} />
          ) : (
            <p className="hidden items-center justify-center rounded-2xl border border-dashed border-slate-300 p-10 text-sm text-slate-500 md:flex">Selecione um cliente para ver as respostas.</p>
          )}
        </div>
      )}
    </Modal>
  )
}

function Detalhe({ r, formulario, onVoltar, onExcluir, onErro }: { r: RespostaCliente; formulario: string; onVoltar: () => void; onExcluir: () => void; onErro: (m: string) => void }) {
  const [copiado, setCopiado] = useState('')
  const blocos = useMemo(() => montarBlocos(r.estrutura, r.respostas), [r])

  async function abrirArquivo(a: Arquivo, baixar: boolean) {
    // A aba precisa ser aberta já no clique; depois da espera o navegador a bloquearia
    const aba = baixar ? null : window.open('', '_blank')
    try {
      const url = await linkDoArquivo(r.id, a, baixar)
      if (aba) {
        aba.opener = null
        aba.location.href = url
      } else window.location.href = url
    } catch (e) {
      aba?.close()
      onErro(msg(e))
    }
  }

  async function copiar(chave: string, valor: string) {
    await navigator.clipboard.writeText(valor)
    setCopiado(chave)
    setTimeout(() => setCopiado(''), 1500)
  }

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button className="icon-btn md:hidden" onClick={onVoltar} aria-label="Voltar para a lista">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-extrabold break-words text-slate-900">{r.nome_cliente}</h3>
          <p className="text-xs text-slate-500">
            {r.estrutura.identificacao.rotulo} · enviado em {quando(r.enviado_em)}
          </p>
        </div>
        <button
          className="btn-primary btn-sm"
          onClick={() => baixarPdf({ formulario, cliente: r.nome_cliente, estrutura: r.estrutura, respostas: r.respostas, data: new Date(r.enviado_em) }).catch((e) => onErro(msg(e)))}
        >
          <Download className="h-4 w-4" /> Baixar PDF
        </button>
        <button className="btn-danger btn-sm" onClick={onExcluir}>
          <Trash2 className="h-4 w-4" /> Excluir
        </button>
      </div>
      {blocos.map((b, i) => (
        <section key={i} className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <h4 className="font-bold text-slate-900">{b.titulo}</h4>
          {b.aviso && <p className="mt-0.5 text-xs text-slate-500">{b.aviso}</p>}
          <dl className="mt-3 text-sm">
            {b.linhas.map((l, j) => {
              const chave = `${i}-${j}`
              if (l.grupo)
                return (
                  <dt key={j} className="pt-4 pb-1 font-semibold text-slate-800">
                    {l.rotulo}
                    {l.valor && <span className="font-normal text-slate-500"> ({l.valor})</span>}
                  </dt>
                )
              return (
                <div key={j} className="group items-start gap-3 border-t border-slate-100 py-1.5 sm:grid sm:grid-cols-[14rem_minmax(0,1fr)_2rem]">
                  <dt className="text-slate-500">{l.rotulo}</dt>
                  <dd className="font-medium break-words whitespace-pre-line text-slate-800">
                    {l.arquivos?.length
                      ? l.arquivos.map((a, k) => (
                          <span key={k} className="flex items-center gap-2">
                            <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                            <button className="min-w-0 cursor-pointer truncate text-left font-semibold text-brand-600 hover:underline" onClick={() => abrirArquivo(a, false)}>
                              {a.nome}
                            </button>
                            <button className="icon-btn h-7 w-7" onClick={() => abrirArquivo(a, true)} aria-label={`Baixar ${a.nome}`} title="Baixar">
                              <Download className="h-3.5 w-3.5" />
                            </button>
                          </span>
                        ))
                      : l.valor || <span className="text-slate-400">não informado</span>}
                  </dd>
                  {l.valor && !l.arquivos ? (
                    <button className="icon-btn hidden h-6 w-6 sm:inline-flex" onClick={() => copiar(chave, l.valor)} title={copiado === chave ? 'Copiado' : 'Copiar'} aria-label={`Copiar ${l.rotulo}`}>
                      <Copy className={`h-3.5 w-3.5 ${copiado === chave ? 'text-emerald-600' : 'text-slate-300 group-hover:text-slate-500'}`} />
                    </button>
                  ) : (
                    <span />
                  )}
                </div>
              )
            })}
          </dl>
        </section>
      ))}
    </div>
  )
}
