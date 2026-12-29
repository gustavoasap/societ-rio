// Movimentação Bancária (cliente): antes de gerar o link, o escritório vê os movimentos pendentes da empresa no
// período, escreve uma pergunta nos que quiser (o cliente lê e responde) e tira do link os que não quer perguntar
// ("Desconsiderar": continua pendente na conciliação, só não aparece para o cliente).
import { useMemo, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, Check, EyeOff, Loader2, MessageSquareText, Send } from 'lucide-react'
import { salvarMovLink, type AnexoLink, type MovPendente } from './links'
import { AnexosDoItem } from './AnexosEscritorio'

const fmtMoeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dataBr = (d: string) => d.slice(0, 10).split('-').reverse().join('/')
const PAGINA = 300

type Filtro = 'todos' | 'enviar' | 'ocultos' | 'pergunta'

export function RevisaoLink({
  movs,
  contasPendencia,
  carregando,
  anexos,
  onMudar,
  onErro,
}: {
  anexos: AnexoLink[]
  movs: MovPendente[]
  contasPendencia: string[]
  carregando: boolean
  onMudar: (ids: string[], patch: Partial<Pick<MovPendente, 'pergunta' | 'ocultar_cliente'>>) => void
  onErro: (m: string) => void
}) {
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [textos, setTextos] = useState<Record<string, string>>({})
  const [salvando, setSalvando] = useState<Record<string, boolean>>({})
  const [perguntaLote, setPerguntaLote] = useState('')
  const [limite, setLimite] = useState(PAGINA)

  const ocultos = movs.filter((m) => m.ocultar_cliente).length
  const comPergunta = movs.filter((m) => !m.ocultar_cliente && m.pergunta).length
  const lista = useMemo(
    () =>
      movs.filter((m) =>
        filtro === 'enviar' ? !m.ocultar_cliente : filtro === 'ocultos' ? m.ocultar_cliente : filtro === 'pergunta' ? !!m.pergunta : true,
      ),
    [movs, filtro],
  )
  const selecionados = lista.filter((m) => sel.has(m.id)).map((m) => m.id)

  async function gravar(ids: string[], patch: Partial<Pick<MovPendente, 'pergunta' | 'ocultar_cliente'>>) {
    if (!ids.length) return
    const antes = movs.filter((m) => ids.includes(m.id)).map((m) => ({ id: m.id, pergunta: m.pergunta, ocultar_cliente: m.ocultar_cliente }))
    onMudar(ids, patch)
    setSalvando((s) => ({ ...s, ...Object.fromEntries(ids.map((id) => [id, true])) }))
    try {
      await salvarMovLink(ids, patch)
    } catch (e) {
      for (const a of antes) onMudar([a.id], { pergunta: a.pergunta, ocultar_cliente: a.ocultar_cliente })
      onErro(e instanceof Error ? e.message : String(e))
    }
    setSalvando((s) => ({ ...s, ...Object.fromEntries(ids.map((id) => [id, false])) }))
  }

  function salvarPergunta(m: MovPendente) {
    const t = (textos[m.id] ?? m.pergunta).trim().slice(0, 1000)
    if (t !== m.pergunta) gravar([m.id], { pergunta: t })
  }

  function emLote(patch: Partial<Pick<MovPendente, 'pergunta' | 'ocultar_cliente'>>) {
    if ('pergunta' in patch) setTextos((s) => ({ ...s, ...Object.fromEntries(selecionados.map((id) => [id, patch.pergunta ?? ''])) }))
    gravar(selecionados, patch)
    setSel(new Set())
  }

  if (carregando && !movs.length)
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Buscando os movimentos pendentes…
      </div>
    )

  return (
    <div>
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-100 px-5 py-2">
        {(
          [
            ['todos', 'Todos', movs.length],
            ['enviar', 'Vão para o cliente', movs.length - ocultos],
            ['pergunta', 'Com pergunta', comPergunta],
            ['ocultos', 'Desconsiderados', ocultos],
          ] as [Filtro, string, number][]
        ).map(([f, nome, n]) => (
          <button
            key={f}
            className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold ${filtro === f ? 'bg-asap-900 text-white' : 'text-slate-500 hover:bg-slate-100'}`}
            onClick={() => {
              setFiltro(f)
              setLimite(PAGINA)
            }}
          >
            {nome} <span className="opacity-70">{n}</span>
          </button>
        ))}
        {carregando && <Loader2 className="ml-2 h-4 w-4 animate-spin text-slate-400" />}
      </div>

      {selecionados.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-brand-100 bg-brand-50/60 px-5 py-2 text-sm">
          <b className="text-brand-800">{selecionados.length} selecionado(s):</b>
          <button className="btn-secondary btn-sm" onClick={() => emLote({ ocultar_cliente: true })}>
            <EyeOff className="h-4 w-4" /> Desconsiderar
          </button>
          <button className="btn-secondary btn-sm" onClick={() => emLote({ ocultar_cliente: false })}>
            <Send className="h-4 w-4" /> Enviar ao cliente
          </button>
          <input className="input w-72 py-1 text-sm" placeholder="Pergunta para os selecionados" value={perguntaLote} onChange={(e) => setPerguntaLote(e.target.value)} maxLength={1000} />
          <button
            className="btn-secondary btn-sm"
            disabled={!perguntaLote.trim()}
            onClick={() => {
              emLote({ pergunta: perguntaLote.trim(), ocultar_cliente: false })
              setPerguntaLote('')
            }}
          >
            <MessageSquareText className="h-4 w-4" /> Aplicar pergunta
          </button>
          <button className="ml-auto text-xs font-semibold text-slate-500 hover:underline" onClick={() => setSel(new Set())}>
            Limpar seleção
          </button>
        </div>
      )}

      {!lista.length ? (
        <div className="p-6 text-center text-sm text-slate-500">
          {movs.length ? 'Nenhum movimento neste filtro.' : 'Nenhum movimento pendente nesse período (sem conta ou na conta de pendência).'}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
              <tr>
                <th className="w-8 px-3 py-2">
                  <input
                    type="checkbox"
                    className="h-4 w-4 cursor-pointer"
                    checked={lista.length > 0 && selecionados.length === lista.length}
                    onChange={(e) => setSel(e.target.checked ? new Set(lista.map((m) => m.id)) : new Set())}
                    title="Selecionar todos deste filtro"
                  />
                </th>
                <th className="px-2 py-2">Data</th>
                <th className="px-2 py-2">Descrição</th>
                <th className="px-2 py-2 text-right">Valor</th>
                <th className="px-2 py-2">Sua pergunta ao cliente (opcional)</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {lista.slice(0, limite).map((m) => {
                const entrada = m.natureza === 'C'
                const pend = contasPendencia.includes(m.contrapartida)
                const t = textos[m.id] ?? m.pergunta
                return (
                  <tr key={m.id} className={`border-t border-slate-100 align-top ${m.ocultar_cliente ? 'bg-slate-50/80 text-slate-400' : ''} ${sel.has(m.id) ? 'bg-brand-50/60' : ''}`}>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        className="h-4 w-4 cursor-pointer"
                        checked={sel.has(m.id)}
                        onChange={(e) =>
                          setSel((s) => {
                            const n = new Set(s)
                            if (e.target.checked) n.add(m.id)
                            else n.delete(m.id)
                            return n
                          })
                        }
                      />
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap tabular-nums">{dataBr(m.data)}</td>
                    <td className="max-w-[26rem] min-w-[14rem] px-2 py-2">
                      <div className={m.ocultar_cliente ? 'line-through' : 'text-slate-800'}>{m.descricao || <i className="text-slate-400">sem descrição</i>}</div>
                      <div className="mt-0.5 flex flex-wrap gap-1 text-xs">
                        {pend ? (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">Pendência ({m.contrapartida})</span>
                        ) : (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">Sem conta</span>
                        )}
                        {m.ocultar_cliente && <span className="rounded-full bg-slate-200 px-2 py-0.5 font-semibold text-slate-600">Não vai para o cliente</span>}
                      </div>
                      {m.obs_cliente && (
                        <div className="mt-1 rounded-lg bg-sky-50 px-2 py-1 text-xs text-sky-900 ring-1 ring-sky-100">
                          <b>Cliente:</b> {m.obs_cliente}
                        </div>
                      )}
                      <AnexosDoItem lista={anexos.filter((a) => a.movimento_id === m.id)} onErro={onErro} />
                    </td>
                    <td className={`px-2 py-2 text-right font-semibold whitespace-nowrap tabular-nums ${m.ocultar_cliente ? '' : entrada ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {entrada ? <ArrowDownLeft className="mr-0.5 inline h-3.5 w-3.5" /> : <ArrowUpRight className="mr-0.5 inline h-3.5 w-3.5" />}
                      {fmtMoeda(m.valor)}
                    </td>
                    <td className="min-w-[16rem] px-2 py-2">
                      <div className="relative">
                        <input
                          className="input py-1.5 pr-8 text-sm"
                          placeholder={m.ocultar_cliente ? '—' : 'ex.: Quem é este PIX? É venda ou empréstimo?'}
                          disabled={m.ocultar_cliente}
                          value={t}
                          maxLength={1000}
                          onChange={(e) => setTextos((s) => ({ ...s, [m.id]: e.target.value }))}
                          onBlur={() => salvarPergunta(m)}
                          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                        />
                        <span className="absolute top-2 right-2">
                          {salvando[m.id] ? (
                            <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
                          ) : m.pergunta && m.pergunta === t.trim() ? (
                            <Check className="h-4 w-4 text-emerald-600" />
                          ) : null}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <button
                        className={`btn-sm ${m.ocultar_cliente ? 'btn-secondary' : 'btn-ghost text-slate-600 hover:text-rose-700'}`}
                        title={m.ocultar_cliente ? 'Voltar a enviar ao cliente' : 'Não perguntar ao cliente (continua pendente na sua conciliação)'}
                        onClick={() => gravar([m.id], { ocultar_cliente: !m.ocultar_cliente })}
                      >
                        {m.ocultar_cliente ? (
                          <>
                            <Send className="h-4 w-4" /> Enviar
                          </>
                        ) : (
                          <>
                            <EyeOff className="h-4 w-4" /> Desconsiderar
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {lista.length > limite && (
            <div className="border-t border-slate-100 p-3 text-center">
              <button className="btn-secondary btn-sm" onClick={() => setLimite((l) => l + PAGINA)}>
                Mostrar mais ({lista.length - limite} restantes)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
