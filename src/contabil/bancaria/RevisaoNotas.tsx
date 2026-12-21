// Movimentação Bancária (cliente): notas em aberto da Conciliação de Fornecedores. O escritório escolhe quais vão para
// o link, escreve uma observação em cada uma e o cliente responde (pagou? quando? como?).
import { useMemo, useState } from 'react'
import { Check, ChevronDown, ChevronRight, ListChecks, Loader2, MessageSquareText, Send, X } from 'lucide-react'
import { salvarNotasLink, type AnexoLink, type NotaAberta } from './links'
import { AnexosDoItem } from './AnexosEscritorio'

const fmtMoeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dataBr = (d: string | null) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '—')
const chave = (n: NotaAberta) => `${n.conc_id}|${n.titulo_id}`
const PAGINA = 300

type Filtro = 'todas' | 'enviar' | 'resposta'
type Patch = { enviar?: boolean; pergunta?: string; mostrar_composicao?: boolean }

export function RevisaoNotas({
  clienteId,
  notas,
  carregando,
  anexos,
  onMudar,
  onErro,
}: {
  anexos: AnexoLink[]
  clienteId: string
  notas: NotaAberta[]
  carregando: boolean
  onMudar: (chaves: string[], patch: Partial<NotaAberta>) => void
  onErro: (m: string) => void
}) {
  const [filtro, setFiltro] = useState<Filtro>('todas')
  const [busca, setBusca] = useState('')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [textos, setTextos] = useState<Record<string, string>>({})
  const [salvando, setSalvando] = useState<Record<string, boolean>>({})
  const [obsLote, setObsLote] = useState('')
  const [limite, setLimite] = useState(PAGINA)
  const [abertas, setAbertas] = useState<Set<string>>(new Set())

  const variasContas = new Set(notas.map((n) => n.conta)).size > 1
  const escolhidas = notas.filter((n) => n.enviar).length
  const respondidas = notas.filter((n) => n.resposta).length
  const lista = useMemo(() => {
    const q = busca.trim().toLowerCase()
    return notas.filter(
      (n) =>
        (filtro === 'enviar' ? n.enviar : filtro === 'resposta' ? !!n.resposta : true) &&
        (!q || `${n.fornecedor} ${n.nf} ${n.pergunta} ${n.resposta}`.toLowerCase().includes(q)),
    )
  }, [notas, filtro, busca])
  const selecionadas = lista.filter((n) => sel.has(chave(n)))

  async function gravar(alvo: NotaAberta[], patch: Patch) {
    if (!alvo.length) return
    const ks = alvo.map(chave)
    const antes = alvo.map((n) => ({ k: chave(n), enviar: n.enviar, pergunta: n.pergunta, mostrar_composicao: n.mostrar_composicao }))
    onMudar(ks, patch)
    setSalvando((s) => ({ ...s, ...Object.fromEntries(ks.map((k) => [k, true])) }))
    try {
      const ids = await salvarNotasLink(clienteId, alvo, patch)
      for (const [k, id] of ids) onMudar([k], { id })
    } catch (e) {
      for (const a of antes) onMudar([a.k], { enviar: a.enviar, pergunta: a.pergunta, mostrar_composicao: a.mostrar_composicao })
      onErro(e instanceof Error ? e.message : String(e))
    }
    setSalvando((s) => ({ ...s, ...Object.fromEntries(ks.map((k) => [k, false])) }))
  }

  function salvarObs(n: NotaAberta) {
    const t = (textos[chave(n)] ?? n.pergunta).trim().slice(0, 1000)
    // escrever uma observação já escolhe a nota para o cliente
    if (t !== n.pergunta) gravar([n], t ? { pergunta: t, enviar: true } : { pergunta: t })
  }

  function emLote(patch: Patch) {
    if (patch.pergunta !== undefined) setTextos((s) => ({ ...s, ...Object.fromEntries(selecionadas.map((n) => [chave(n), patch.pergunta ?? ''])) }))
    gravar(selecionadas, patch)
    setSel(new Set())
  }

  if (carregando && !notas.length)
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Lendo a Conciliação de Fornecedores…
      </div>
    )

  return (
    <div>
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-100 px-5 py-2">
        {(
          [
            ['todas', 'Em aberto', notas.length],
            ['enviar', 'Vão para o cliente', escolhidas],
            ['resposta', 'Com resposta', respondidas],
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
        <input className="input ml-auto w-64 py-1 text-sm" placeholder="Buscar fornecedor ou NF" value={busca} onChange={(e) => setBusca(e.target.value)} />
        {carregando && <Loader2 className="ml-2 h-4 w-4 animate-spin text-slate-400" />}
      </div>

      {selecionadas.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-brand-100 bg-brand-50/60 px-5 py-2 text-sm">
          <b className="text-brand-800">{selecionadas.length} selecionada(s):</b>
          <button className="btn-secondary btn-sm" onClick={() => emLote({ enviar: true })}>
            <Send className="h-4 w-4" /> Enviar ao cliente
          </button>
          <button className="btn-secondary btn-sm" onClick={() => emLote({ enviar: false })}>
            <X className="h-4 w-4" /> Tirar do link
          </button>
          <input className="input w-72 py-1 text-sm" placeholder="Observação para as selecionadas" value={obsLote} onChange={(e) => setObsLote(e.target.value)} maxLength={1000} />
          <button
            className="btn-secondary btn-sm"
            disabled={!obsLote.trim()}
            onClick={() => {
              emLote({ pergunta: obsLote.trim(), enviar: true })
              setObsLote('')
            }}
          >
            <MessageSquareText className="h-4 w-4" /> Aplicar observação
          </button>
          <button className="btn-secondary btn-sm" onClick={() => emLote({ mostrar_composicao: true, enviar: true })} title="O cliente vê os pagamentos e ajustes já registrados de cada nota">
            <ListChecks className="h-4 w-4" /> Mostrar baixas
          </button>
          <button className="btn-secondary btn-sm" onClick={() => emLote({ mostrar_composicao: false })}>
            Ocultar baixas
          </button>
          <button className="ml-auto text-xs font-semibold text-slate-500 hover:underline" onClick={() => setSel(new Set())}>
            Limpar seleção
          </button>
        </div>
      )}

      {!lista.length ? (
        <div className="p-6 text-center text-sm text-slate-500">
          {notas.length ? 'Nenhuma nota neste filtro.' : 'Nenhuma nota em aberto na Conciliação de Fornecedores desta empresa.'}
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
                    checked={lista.length > 0 && selecionadas.length === lista.length}
                    onChange={(e) => setSel(e.target.checked ? new Set(lista.map(chave)) : new Set())}
                    title="Selecionar todas deste filtro"
                  />
                </th>
                <th className="px-2 py-2">Enviar</th>
                <th className="px-2 py-2">Data</th>
                <th className="px-2 py-2">Fornecedor / NF</th>
                <th className="px-2 py-2 text-right">Valor</th>
                <th className="px-2 py-2 text-right">Em aberto</th>
                <th className="px-2 py-2">Sua observação ao cliente</th>
              </tr>
            </thead>
            <tbody>
              {lista.slice(0, limite).map((n) => {
                const k = chave(n)
                const t = textos[k] ?? n.pergunta
                return (
                  <tr key={k} className={`border-t border-slate-100 align-top ${sel.has(k) ? 'bg-brand-50/60' : n.enviar ? '' : 'text-slate-500'}`}>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        className="h-4 w-4 cursor-pointer"
                        checked={sel.has(k)}
                        onChange={(e) =>
                          setSel((s) => {
                            const x = new Set(s)
                            if (e.target.checked) x.add(k)
                            else x.delete(k)
                            return x
                          })
                        }
                      />
                    </td>
                    <td className="px-2 py-2">
                      <button
                        className={`cursor-pointer rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${n.enviar ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
                        title={n.enviar ? 'Vai para o cliente. Clique para tirar do link' : 'Clique para enviar ao cliente'}
                        disabled={n.quitada}
                        onClick={() => gravar([n], { enviar: !n.enviar })}
                      >
                        {n.quitada ? 'Quitada' : n.enviar ? 'Vai' : 'Não vai'}
                      </button>
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap tabular-nums">{dataBr(n.data)}</td>
                    <td className="max-w-[24rem] min-w-[14rem] px-2 py-2">
                      <div className={n.enviar ? 'font-medium text-slate-800' : ''}>{n.fornecedor || <i>sem fornecedor</i>}</div>
                      <div className="text-xs text-slate-400">
                        NF {n.nf || '—'}
                        {variasContas && n.conta && <> · {n.conta}</>}
                        {n.pago > 0 && <> · pago {fmtMoeda(n.pago)}</>}
                      </div>
                      {n.composicao.length > 0 && (
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                          <button
                            className="inline-flex cursor-pointer items-center gap-0.5 font-semibold text-slate-500 hover:text-slate-800"
                            onClick={() =>
                              setAbertas((a) => {
                                const x = new Set(a)
                                if (x.has(k)) x.delete(k)
                                else x.add(k)
                                return x
                              })
                            }
                          >
                            {abertas.has(k) ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />} {n.composicao.length} baixa(s)
                          </button>
                          <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700" title="O cliente vê o valor da nota, cada pagamento/ajuste e o saldo em aberto">
                            <input
                              type="checkbox"
                              className="h-3.5 w-3.5 cursor-pointer"
                              checked={n.mostrar_composicao}
                              disabled={n.quitada}
                              onChange={(e) => gravar([n], e.target.checked ? { mostrar_composicao: true, enviar: true } : { mostrar_composicao: false })}
                            />
                            Mostrar baixas ao cliente
                          </label>
                        </div>
                      )}
                      {abertas.has(k) && <Composicao nota={n} />}
                      {n.resposta && (
                        <div className="mt-1 rounded-lg bg-sky-50 px-2 py-1 text-xs text-sky-900 ring-1 ring-sky-100" title={n.resposta_em ? `Respondido em ${new Date(n.resposta_em).toLocaleString('pt-BR')}` : ''}>
                          <b>Cliente:</b> {n.resposta}
                        </div>
                      )}
                      {n.id && <AnexosDoItem lista={anexos.filter((a) => a.nota_id === n.id)} onErro={onErro} />}
                    </td>
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{fmtMoeda(n.valor)}</td>
                    <td className="px-2 py-2 text-right font-semibold whitespace-nowrap text-rose-700 tabular-nums">{fmtMoeda(n.aberto)}</td>
                    <td className="min-w-[16rem] px-2 py-2">
                      <div className="relative">
                        <input
                          className="input py-1.5 pr-8 text-sm"
                          placeholder="ex.: Esta nota foi paga? Quando e por qual banco?"
                          value={t}
                          maxLength={1000}
                          disabled={n.quitada}
                          onChange={(e) => setTextos((s) => ({ ...s, [k]: e.target.value }))}
                          onBlur={() => salvarObs(n)}
                          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                        />
                        <span className="absolute top-2 right-2">
                          {salvando[k] ? <Loader2 className="h-4 w-4 animate-spin text-slate-400" /> : n.pergunta && n.pergunta === t.trim() ? <Check className="h-4 w-4 text-emerald-600" /> : null}
                        </span>
                      </div>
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

/** Valor da nota, baixas registradas e saldo em aberto (o mesmo que o cliente vê quando "Mostrar baixas" está ligado). */
export function Composicao({ nota }: { nota: Pick<NotaAberta, 'valor' | 'aberto' | 'composicao'> }) {
  return (
    <table className="mt-1.5 w-full max-w-xl text-xs">
      <tbody>
        <tr className="text-slate-700">
          <td className="py-0.5 pr-2" colSpan={2}>
            Valor da nota
          </td>
          <td className="py-0.5 text-right tabular-nums">{fmtMoeda(nota.valor)}</td>
        </tr>
        {nota.composicao.map((c, i) => (
          <tr key={i} className="text-slate-500">
            <td className="py-0.5 pr-2 whitespace-nowrap tabular-nums">{dataBr(c.data)}</td>
            <td className="max-w-[18rem] truncate py-0.5 pr-2" title={c.descricao}>
              {c.descricao}
            </td>
            <td className={`py-0.5 text-right whitespace-nowrap tabular-nums ${c.valor < 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{fmtMoeda(c.valor)}</td>
          </tr>
        ))}
        <tr className="border-t border-slate-200 font-semibold text-slate-800">
          <td className="pt-1 pr-2" colSpan={2}>
            Em aberto
          </td>
          <td className="pt-1 text-right tabular-nums">{fmtMoeda(nota.aberto)}</td>
        </tr>
      </tbody>
    </table>
  )
}
