// Preenchimento do formulário, etapa por etapa. Usado na página do cliente e na pré-visualização do escritório.
import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Download, Info, Loader2, Pencil, Send } from 'lucide-react'
import { Campo, Opcoes } from './Campo'
import { enviarFormulario, type Envio, type FormularioAberto } from './dados'
import { ehLimitada, errosDoPasso, montarBlocos, montarPassos, normalizarPasso, perguntasVisiveis, razaoAutomatica, respostasFinais, tituloPasso } from './motor'
import { baixarPdf, type DadosPdf } from './pdf'
import type { Arquivo, Respostas, Valor } from './tipos'

interface Guardado {
  nome: string
  respostas: Respostas
  passo: number
}

/** O rascunho fica só nesta aba do navegador (some ao fechar) e sem os anexos, que não podem ser guardados. */
function lerRascunho(chave: string | null): Guardado | null {
  if (!chave) return null
  try {
    const g = JSON.parse(sessionStorage.getItem(chave) ?? 'null') as Guardado | null
    return g && typeof g.nome === 'string' && g.respostas ? g : null
  } catch {
    return null
  }
}
const semArquivos = (r: Respostas): Respostas =>
  JSON.parse(JSON.stringify(r, (_, v) => (Array.isArray(v) && v.some((x) => (x as Arquivo | null)?.file instanceof File) ? undefined : v))) as Respostas

export function Preenchimento({ form, token }: { form: FormularioAberto; token: string | null }) {
  const e = form.estrutura
  const chave = token && `formulario-abertura:${token}`
  const [inicial] = useState(() => lerRascunho(chave))
  const [nome, setNome] = useState(inicial?.nome ?? '')
  const [respostas, setRespostas] = useState<Respostas>(inicial?.respostas ?? {})
  // 0 = identificação; 1..n = seções; n+1 = revisão
  const [atual, setAtual] = useState(inicial?.passo ?? 0)
  const [erros, setErros] = useState<Record<string, string>>({})
  const [salvar, setSalvar] = useState('')
  const [enviando, setEnviando] = useState('')
  const [falha, setFalha] = useState('')
  const [fim, setFim] = useState<DadosPdf | null>(null)
  const envio = useRef<Envio>({ enviados: new Map() })
  const topo = useRef<HTMLDivElement>(null)

  const passos = useMemo(() => montarPassos(e, respostas), [e, respostas])
  const n = Math.min(atual, passos.length + 1)
  const passo = n >= 1 && n <= passos.length ? passos[n - 1] : null
  const revisao = n === passos.length + 1

  useEffect(() => {
    if (!chave || fim) return
    try {
      sessionStorage.setItem(chave, JSON.stringify({ nome, respostas: semArquivos(respostas), passo: n } satisfies Guardado))
    } catch {
      // Navegador sem armazenamento: segue sem rascunho
    }
  }, [chave, nome, respostas, n, fim])

  useEffect(() => {
    if (!token || fim) return
    const avisar = (ev: BeforeUnloadEvent) => {
      if (nome.trim()) ev.preventDefault()
    }
    window.addEventListener('beforeunload', avisar)
    return () => window.removeEventListener('beforeunload', avisar)
  }, [token, nome, fim])

  function ir(para: number) {
    setErros({})
    setFalha('')
    setAtual(para)
    topo.current?.scrollIntoView({ block: 'start' })
  }

  function mostrarErros(x: Record<string, string>) {
    setErros(x)
    requestAnimationFrame(() => document.getElementById(`p-${Object.keys(x)[0]}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  const nomeOk = nome.trim().split(/\s+/).filter((x) => x.length > 0).length >= 2
  function errosEm(i: number): Record<string, string> {
    if (i === 0) return nomeOk ? {} : { nome: 'Informe o nome completo (nome e sobrenome).' }
    return errosDoPasso(e, respostas, passos[i - 1])
  }

  function avancar() {
    const prontas = passo ? normalizarPasso(e, respostas, passo) : respostas
    if (passo) setRespostas(prontas)
    const x = passo ? errosDoPasso(e, prontas, passo) : errosEm(0)
    if (Object.keys(x).length) return mostrarErros(x)
    ir(n + 1)
  }

  async function enviar() {
    if (enviando) return
    // Confere tudo de novo: uma resposta mudada depois pode ter aberto outra pergunta
    for (let i = 0; i <= passos.length; i++) {
      const x = errosEm(i)
      if (Object.keys(x).length) {
        ir(i)
        setFalha('Falta conferir as respostas marcadas abaixo.')
        return mostrarErros(x)
      }
    }
    if (!salvar) return setFalha('Responda se deseja salvar as informações enviadas.')
    setFalha('')
    const finais = respostasFinais(e, respostas)
    const pdf: DadosPdf = { formulario: form.nome, cliente: nome.trim(), estrutura: e, respostas: finais, data: new Date() }
    if (token) {
      setEnviando('Enviando…')
      try {
        await enviarFormulario(token, nome.trim(), e, finais, envio.current, setEnviando)
      } catch (err) {
        setEnviando('')
        return setFalha(err instanceof Error ? err.message : String(err))
      }
      setEnviando('')
      if (chave) sessionStorage.removeItem(chave)
    }
    setFim(pdf)
    topo.current?.scrollIntoView({ block: 'start' })
    if (salvar === 'Sim') await baixarPdf(pdf).catch(() => {}) // o botão da tela final permite tentar de novo
  }

  if (fim)
    return (
      <div ref={topo} className="rounded-2xl border border-slate-200/80 bg-white p-8 text-center shadow-sm">
        <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
        <h2 className="mt-3 text-xl font-extrabold text-slate-900">{token ? 'Informações enviadas!' : 'Fim da pré-visualização'}</h2>
        <p className="mt-1 text-sm text-slate-600">{token ? 'A equipe da ASAP recebeu as suas respostas e os documentos e vai entrar em contato.' : 'Nada foi gravado.'}</p>
        {salvar === 'Sim' && (
          <button className="btn-secondary mt-5" onClick={() => baixarPdf(fim).catch(() => alert('Não foi possível gerar o PDF neste navegador.'))}>
            <Download className="h-4 w-4" /> Baixar o PDF das respostas
          </button>
        )}
      </div>
    )

  const titulo = n === 0 ? e.identificacao.titulo || 'Identificação' : passo ? tituloPasso(passo) : 'Revisão e envio'
  return (
    <div ref={topo} className="scroll-mt-4 space-y-4">
      <div>
        <div className="flex items-baseline justify-between gap-3 text-xs font-semibold text-slate-500">
          <span>
            Etapa {n + 1} de {passos.length + 2}
          </span>
          <span className="text-slate-400">* preenchimento obrigatório</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
          <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${((n + 1) / (passos.length + 2)) * 100}%` }} />
        </div>
      </div>

      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-7">
        <h2 className="text-lg font-extrabold text-slate-900">{titulo}</h2>
        {passo?.secao.descricao && <p className="mt-1 text-sm text-slate-600">{passo.secao.descricao}</p>}
        {passo && passo.total > 1 && passo.secao.avisoVarias && (
          <p className="mt-3 flex gap-2 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm font-medium text-amber-900">
            <Info className="mt-0.5 h-4 w-4 shrink-0" /> {passo.secao.avisoVarias}
          </p>
        )}
        {falha && (
          <p role="alert" className="mt-3 flex gap-2 rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-700">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {falha}
          </p>
        )}

        <div className="mt-6 space-y-6">
          {n === 0 && (
            <Campo
              id="p-nome"
              p={{ id: 'nome', tipo: 'texto', rotulo: e.identificacao.rotulo, ajuda: e.identificacao.ajuda, obrigatoria: true }}
              valor={nome}
              onChange={(v) => setNome(String(v ?? ''))}
              erro={erros.nome}
              blocos={{}}
              ltda={false}
              razaoAutomatica={false}
            />
          )}
          {passo &&
            perguntasVisiveis(e, respostas, passo).map((p) => (
              <Campo
                key={`${passo.secao.id}-${passo.indice}-${p.id}`}
                id={`p-${p.id}`}
                p={p}
                valor={respostas[passo.secao.id]?.[passo.indice]?.[p.id]}
                onChange={(v: Valor) => {
                  setRespostas((r) => {
                    const lista = Array.from(r[passo.secao.id] ?? [], (x) => x ?? {})
                    while (lista.length <= passo.indice) lista.push({})
                    lista[passo.indice] = { ...lista[passo.indice], [p.id]: v }
                    return { ...r, [passo.secao.id]: lista }
                  })
                  setErros((x) => Object.fromEntries(Object.entries(x).filter(([id]) => id !== p.id)))
                }}
                erro={erros[p.id]}
                blocos={form.blocos}
                ltda={ehLimitada(e, respostas)}
                razaoAutomatica={razaoAutomatica(e, respostas)}
              />
            ))}
          {revisao && (
            <>
              <p className="text-sm text-slate-600">Confira as respostas antes de enviar. Depois do envio, elas não podem ser alteradas por aqui.</p>
              <Resumo titulo={e.identificacao.titulo || 'Identificação'} linhas={[{ rotulo: e.identificacao.rotulo, valor: nome }]} onEditar={() => ir(0)} />
              {montarBlocos(e, respostasFinais(e, respostas)).map((b, i) => (
                <Resumo key={i} titulo={b.titulo} linhas={b.linhas} onEditar={() => ir(i + 1)} />
              ))}
              <div>
                <p className="text-sm font-semibold text-slate-800">
                  Deseja salvar as informações enviadas? <span className="text-rose-600">*</span>
                </p>
                <p className="mt-0.5 mb-2 text-xs text-slate-500">Se escolher "Sim", ao enviar será baixado um PDF com tudo o que você respondeu.</p>
                <Opcoes nome="salvar" opcoes={['Sim', 'Não']} marcadas={salvar ? [salvar] : []} onMarcar={setSalvar} />
              </div>
            </>
          )}
        </div>
      </section>

      <div className="flex items-center justify-between gap-3">
        {n > 0 ? (
          <button type="button" className="btn-secondary" disabled={!!enviando} onClick={() => ir(n - 1)}>
            <ArrowLeft className="h-4 w-4" /> Voltar
          </button>
        ) : (
          <span />
        )}
        {revisao ? (
          <button type="button" className="btn-primary" disabled={!!enviando} onClick={enviar}>
            {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {enviando || 'Enviar'}
          </button>
        ) : (
          <button type="button" className="btn-primary" onClick={avancar}>
            Próximo <ArrowRight className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  )
}

function Resumo({ titulo, linhas, onEditar }: { titulo: string; linhas: { rotulo: string; valor: string; grupo?: boolean }[]; onEditar: () => void }) {
  return (
    <div className="rounded-xl border border-slate-200">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-slate-50 px-4 py-2 first:rounded-t-xl">
        <h3 className="text-sm font-bold text-slate-800">{titulo}</h3>
        <button type="button" className="btn-ghost btn-sm" onClick={onEditar}>
          <Pencil className="h-3.5 w-3.5" /> Alterar
        </button>
      </div>
      <dl className="space-y-1.5 px-4 py-3 text-sm">
        {linhas.map((l, i) =>
          l.grupo ? (
            <dt key={i} className="pt-2 font-semibold text-slate-800">
              {l.rotulo}
              {l.valor && <span className="font-normal text-slate-500"> ({l.valor})</span>}
            </dt>
          ) : (
            <div key={i} className="sm:grid sm:grid-cols-[14rem_1fr] sm:gap-3">
              <dt className="text-slate-500">{l.rotulo}</dt>
              <dd className="font-medium break-words whitespace-pre-line text-slate-800">{l.valor || '-'}</dd>
            </div>
          ),
        )}
      </dl>
    </div>
  )
}
