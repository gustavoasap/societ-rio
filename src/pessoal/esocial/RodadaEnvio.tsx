// Pop-up da rodada de envio: processa as empresas selecionadas (até 3 ao mesmo tempo), cada uma com a sequência
// completa (S-1000 → S-1005 → S-1299 de todos os meses que faltam), e mostra o resultado separado por situação,
// com reenvio de todas, de uma ou das selecionadas.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { AlertTriangle, CheckCircle2, Clock, Loader2, RotateCcw, Search, Send, ShieldAlert, TimerOff } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { formatarData, mascaraCnpj } from '../../lib/format'
import { Badge, Modal } from '../../components/ui'
import { MENSAGEM_PROCURACAO, prazoS1299, type Verificacao } from './eventos'
import { linhaDaRodada, precisaReenviar, type EventoRodada, type ItemRodada, type LinhaRelatorio, type ResultadoProcessamento } from './relatorio'

type EventoComEmpresa = EventoRodada & { cliente_id: string }

const competenciaBR = (c: string) => `${c.slice(5, 7)}/${c.slice(0, 4)}`
const SIMULTANEAS = 3

async function chamarProcessar(session: Session, clienteId: string, ambiente: number): Promise<ResultadoProcessamento> {
  const r = await fetch('/api/esocial-processar', {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ clienteId, ambiente }),
  })
  const d = await r.json().catch(() => ({ erro: `O servidor respondeu ${r.status}.` }))
  if (!r.ok) throw new Error(d.erro ?? `O servidor respondeu ${r.status}.`)
  return d.resultados?.[0] ?? { cliente_id: clienteId, acao: 'falha', mensagem: 'Sem resposta do servidor.', ok: false }
}

function Secao({ titulo, icone: I, cor, qtd, children, acao }: { titulo: string; icone: typeof Send; cor: string; qtd: number; children: React.ReactNode; acao?: React.ReactNode }) {
  if (!qtd) return null
  return (
    <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className={`flex h-8 w-8 items-center justify-center rounded-lg text-white ${cor}`}><I className="h-4 w-4" /></span>
        <h3 className="text-sm font-bold text-slate-800">{titulo}</h3>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">{qtd}</span>
        {acao && <div className="ml-auto">{acao}</div>}
      </div>
      {children}
    </section>
  )
}

export function RodadaEnvio({ session, idsIniciais, liberarNaPrimeira = false, modo = 'enviar', verificarAntes = true, usarDctfweb = false, jaTemTabelas, nomes, eventos, ambiente, atualizar, onClose, onVerAtrasos }: {
  session: Session
  idsIniciais: string[]
  /** Libera as recusas antigas antes da primeira rodada (botão "Reenviar" da lista) */
  liberarNaPrimeira?: boolean
  /** 'verificar': só pesquisa no eSocial/DCTFWeb o que já existe, sem enviar */
  modo?: 'enviar' | 'verificar'
  /** Pesquisa no eSocial/DCTFWeb antes de enviar (S-1000/S-1005 existentes e meses já fechados) */
  verificarAntes?: boolean
  /** Usar a DCTFWeb (Integra Contador, pago) para o que o eSocial não responder */
  usarDctfweb?: boolean
  /** Empresas marcadas como "já tem S-1000 e S-1005 no eSocial" */
  jaTemTabelas: Set<string>
  nomes: Map<string, { razao_social: string; cnpj: string | null }>
  /** Eventos do ambiente atual, sempre os mais recentes (o pai recarrega) */
  eventos: EventoComEmpresa[]
  ambiente: number
  /** Recarrega os dados e devolve os eventos do ambiente atual */
  atualizar: () => Promise<EventoComEmpresa[]>
  onClose: () => void
  onVerAtrasos: () => void
}) {
  const [itens, setItens] = useState<Record<string, ItemRodada>>({})
  const [ordem, setOrdem] = useState<string[]>(idsIniciais)
  const [rodando, setRodando] = useState(false)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const parar = useRef(false)
  const iniciou = useRef(false)

  const nome = (id: string) => nomes.get(id)?.razao_social ?? '—'
  const cnpj = (id: string) => mascaraCnpj(nomes.get(id)?.cnpj ?? '')

  const atualizarItem = (id: string, p: Partial<ItemRodada>) => setItens((m) => ({ ...m, [id]: { ...m[id], ...p } }))

  /** Sequência completa de uma empresa: continua enquanto houver lote em processamento ou próximo passo. */
  async function cadeia(id: string): Promise<ResultadoProcessamento> {
    let r: ResultadoProcessamento = { cliente_id: id, acao: 'falha', mensagem: 'Não processado.', ok: false }
    for (let i = 0; i < 20 && !parar.current; i++) {
      try {
        r = await chamarProcessar(session, id, ambiente)
      } catch (e) {
        return { cliente_id: id, acao: 'falha', mensagem: e instanceof Error ? e.message : String(e), ok: false }
      }
      if (!['enviado', 'aguardar'].includes(r.acao)) break
      await new Promise((ok) => setTimeout(ok, 6000))
    }
    return r
  }

  const [modoAtual, setModoAtual] = useState<'enviar' | 'verificar'>(modo)
  const [verificacoes, setVerificacoes] = useState<Record<string, Verificacao | { erro: string }>>({})

  async function verificar(id: string) {
    try {
      const r = await fetch('/api/esocial-verificar', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ clienteId: id, ambiente, dctfweb: usarDctfweb }),
      })
      const d = await r.json().catch(() => ({ erro: `O servidor respondeu ${r.status}.` }))
      setVerificacoes((m) => ({ ...m, [id]: r.ok ? (d.verificacao as Verificacao) : { erro: d.erro ?? `O servidor respondeu ${r.status}.` } }))
    } catch (e) {
      setVerificacoes((m) => ({ ...m, [id]: { erro: e instanceof Error ? e.message : String(e) } }))
    }
  }

  async function rodar(ids: string[], liberarErros: boolean, opcoes: { modo?: 'enviar' | 'verificar'; verificar?: boolean } = {}) {
    if (!ids.length) return
    const modoRodada = opcoes.modo ?? 'enviar'
    const verificarRodada = opcoes.verificar ?? verificarAntes
    setModoAtual(modoRodada)
    parar.current = false
    setRodando(true)
    setSel(new Set())
    // Reenvio: libera os erros já lidos dessas empresas (falta de procuração, recusas) para tentar de novo
    if (liberarErros) {
      await supabase.from('esoc_eventos').update({ resolvido: true }).in('cliente_id', ids).eq('ambiente', ambiente).eq('status', 'erro').eq('resolvido', false)
    }
    const atuais = await atualizar()
    const novos: Record<string, ItemRodada> = {}
    for (const id of ids) {
      const evs = atuais.filter((e) => e.cliente_id === id)
      const proc = (t: string) => jaTemTabelas.has(id) || evs.some((e) => e.tipo === t && e.status === 'processado')
      novos[id] = { clienteId: id, idsAntes: evs.map((e) => e.id), tinhaTabelas: proc('S-1000') && proc('S-1005'), estado: 'fila', resultado: null }
    }
    setItens((m) => ({ ...m, ...novos }))
    setOrdem((o) => [...o, ...ids.filter((id) => !o.includes(id))])

    const fila = [...ids]
    const trabalhador = async () => {
      while (fila.length && !parar.current) {
        const id = fila.shift()!
        atualizarItem(id, { estado: 'rodando' })
        // Antes de enviar: o que já existe no eSocial/DCTFWeb vira "já existente" e o envio pula esses passos
        if (modoRodada === 'verificar' || verificarRodada) await verificar(id)
        const resultado =
          modoRodada === 'verificar' ? { cliente_id: id, acao: 'verificado', mensagem: 'Verificado.', ok: true } : await cadeia(id)
        atualizarItem(id, { estado: 'pronto', resultado })
        await atualizar()
      }
    }
    await Promise.all(Array.from({ length: Math.min(SIMULTANEAS, ids.length) }, trabalhador))
    // Interrompidas: voltam a "pronto" sem resultado novo (aparecem como pendentes para reenviar)
    setItens((m) => {
      const n = { ...m }
      for (const id of ids) if (n[id]?.estado !== 'pronto') n[id] = { ...n[id], estado: 'pronto', resultado: { cliente_id: id, acao: 'parado', mensagem: 'Envio interrompido antes de chegar nesta empresa.', ok: false } }
      return n
    })
    await atualizar()
    setRodando(false)
  }

  useEffect(() => {
    if (iniciou.current) return
    iniciou.current = true
    rodar(idsIniciais, liberarNaPrimeira, { modo })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const linhas = useMemo<LinhaRelatorio[]>(
    () => ordem.filter((id) => itens[id]).map((id) => linhaDaRodada(itens[id], eventos.filter((e) => e.cliente_id === id))),
    [ordem, itens, eventos],
  )

  const prontas = linhas.filter((l) => l.situacao !== 'fila' && l.situacao !== 'rodando').length
  const emAndamento = linhas.filter((l) => l.situacao === 'fila' || l.situacao === 'rodando')
  const tinham = linhas.filter((l) => l.tinhaTabelas)
  const tabelasAgora = linhas.filter((l) => l.tabelasAgora.length)
  const com1299 = linhas.filter((l) => l.meses.length)
  const procuracao = linhas.filter((l) => l.situacao === 'procuracao')
  const outros = linhas.filter((l) => l.situacao === 'problema' || l.situacao === 'aguardando')
  const atrasos = linhas.flatMap((l) => l.meses.filter((m) => m.dias > 0).map((m) => ({ ...m, clienteId: l.clienteId })))
  const emDiaSemEnvio = modoAtual === 'verificar' ? [] : linhas.filter((l) => l.situacao === 'ok' && !l.meses.length && !l.tabelasAgora.length)
  const pendentes = linhas.filter(precisaReenviar).map((l) => l.clienteId)
  const totalMeses = com1299.reduce((s, l) => s + l.meses.length, 0)

  const alternar = (id: string) => setSel((s) => {
    const n = new Set(s)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    return n
  })

  const LinhaPendente = ({ l, texto }: { l: LinhaRelatorio; texto: string | null }) => (
    <li className="flex flex-wrap items-start gap-3 py-2">
      <input type="checkbox" className="mt-1" checked={sel.has(l.clienteId)} onChange={() => alternar(l.clienteId)} disabled={rodando} aria-label={`Selecionar ${nome(l.clienteId)}`} />
      <div className="min-w-0 flex-1">
        <div className="font-semibold text-slate-800">{nome(l.clienteId)} <span className="text-xs font-normal text-slate-500 tabular-nums">{cnpj(l.clienteId)}</span></div>
        {texto && <div className="text-xs text-rose-700">{texto}</div>}
      </div>
      <button className="btn-secondary btn-sm" disabled={rodando} onClick={() => rodar([l.clienteId], true)}><RotateCcw className="h-4 w-4" />Reenviar</button>
    </li>
  )

  return (
    <Modal
      title={modoAtual === 'verificar' ? 'Verificação no eSocial / DCTFWeb' : 'Envio ao eSocial'}
      subtitulo={`${ordem.length} empresa(s) · ${ambiente === 1 ? 'PRODUÇÃO' : 'Produção restrita (testes)'}`}
      onClose={() => {
        parar.current = true
        onClose()
      }}
      largura="max-w-5xl"
      footer={
        <>
          {rodando ? (
            <button className="btn-danger" onClick={() => (parar.current = true)}>Parar depois das que estão em andamento</button>
          ) : (
            <>
              {modoAtual === 'verificar' ? (
                <button className="btn-primary" disabled={!ordem.length} onClick={() => rodar(ordem, false, { modo: 'enviar', verificar: false })}>
                  <Send className="h-4 w-4" />
                  Enviar agora só o que falta ({ordem.length})
                </button>
              ) : (
                <>
                  <button className="btn-secondary" disabled={!sel.size} onClick={() => rodar([...sel], true)}><RotateCcw className="h-4 w-4" />Reenviar selecionadas ({sel.size})</button>
                  <button className="btn-primary" disabled={!pendentes.length} onClick={() => rodar(pendentes, true)}><RotateCcw className="h-4 w-4" />Reenviar todas ({pendentes.length})</button>
                </>
              )}
            </>
          )}
          <button className="btn-ghost" onClick={() => { parar.current = true; onClose() }}>Fechar</button>
        </>
      }
    >
      <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {rodando ? <Loader2 className="h-5 w-5 animate-spin text-brand-600" /> : <CheckCircle2 className="h-5 w-5 text-emerald-600" />}
          <span className="font-semibold">{rodando ? `${modoAtual === 'verificar' ? 'Verificando' : 'Enviando'}... ${prontas} de ${linhas.length} concluída(s)` : `Concluído: ${linhas.length} empresa(s)`}</span>
          <span className="text-slate-500">· {totalMeses} mês(es) de S-1299 enviados · {procuracao.length} sem procuração · {atrasos.length} competência(s) em atraso · {outros.length} com outro problema</span>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
          <div className="h-full rounded-full bg-gradient-to-r from-brand-600 to-brand-400 transition-all" style={{ width: `${linhas.length ? (prontas / linhas.length) * 100 : 0}%` }} />
        </div>
        {emAndamento.length > 0 && (
          <ul className="mt-3 space-y-1 text-xs text-slate-600">
            {emAndamento.map((l) => (
              <li key={l.clienteId}>{l.situacao === 'rodando' ? '⏳ Enviando' : '• Na fila'}: {nome(l.clienteId)}</li>
            ))}
          </ul>
        )}
      </div>

      <Secao titulo="Verificação no eSocial / DCTFWeb (o que já existia)" icone={Search} cor="bg-indigo-600" qtd={Object.keys(verificacoes).length}>
        <ul className="divide-y divide-slate-100">
          {ordem.filter((id) => verificacoes[id]).map((id) => {
            const v = verificacoes[id]
            const marca = (x: boolean | null) => (x === true ? '✓ já existe' : x === false ? '✗ não existe' : '? não verificado')
            return (
              <li key={id} className="space-y-1 py-2 text-sm">
                <div className="font-semibold text-slate-800">{nome(id)} <span className="text-xs font-normal text-slate-500 tabular-nums">{cnpj(id)}</span></div>
                {'erro' in v ? (
                  <div className="text-xs text-rose-700">{v.erro}</div>
                ) : (
                  <>
                    <div className="text-xs text-slate-600">S-1000: <b>{marca(v.s1000)}</b> · S-1005: <b>{marca(v.s1005)}</b></div>
                    {v.fechados.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 text-xs">
                        <span className="text-slate-500">Já fechados:</span>
                        {v.fechados.map((m) => (
                          <span key={m} className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-600 tabular-nums" title={v.fonte[m] === 'dctfweb' ? 'DCTFWeb transmitida' : v.fonte[m] === 'esocial' ? 'S-1299 no eSocial' : 'Enviado pelo portal'}>
                            {competenciaBR(m)}
                          </span>
                        ))}
                      </div>
                    )}
                    {v.abertos.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 text-xs">
                        <span className="text-slate-500">Em aberto (serão enviados):</span>
                        {v.abertos.map((m) => <span key={m} className="rounded-full bg-sky-50 px-2 py-0.5 font-semibold text-sky-700 ring-1 ring-sky-200 tabular-nums">{competenciaBR(m)}</span>)}
                      </div>
                    )}
                    {v.naoVerificados.length > 0 && (
                      <div className="text-xs text-amber-700">Não verificados: {v.naoVerificados.map(competenciaBR).join(', ')} (o envio tenta esses meses; se o eSocial disser que já estão fechados, o portal reconhece)</div>
                    )}
                    {v.avisos.map((a, i) => <div key={i} className="text-xs text-amber-700">{a}</div>)}
                  </>
                )}
              </li>
            )
          })}
        </ul>
      </Secao>

      <Secao titulo="Não enviadas por falta de procuração" icone={ShieldAlert} cor="bg-rose-600" qtd={procuracao.length}>
        <p className="mb-2 text-xs text-slate-600">{MENSAGEM_PROCURACAO}</p>
        <ul className="divide-y divide-slate-100">{procuracao.map((l) => <LinhaPendente key={l.clienteId} l={l} texto={null} />)}</ul>
      </Secao>

      <Secao titulo="Outros problemas / aguardando o eSocial" icone={AlertTriangle} cor="bg-amber-500" qtd={outros.length}>
        <ul className="divide-y divide-slate-100">{outros.map((l) => <LinhaPendente key={l.clienteId} l={l} texto={l.mensagem} />)}</ul>
      </Secao>

      <Secao titulo="S-1299 enviados (mês a mês)" icone={Send} cor="bg-brand-600" qtd={com1299.length}>
        <ul className="divide-y divide-slate-100">
          {com1299.map((l) => (
            <li key={l.clienteId} className="py-2">
              <div className="font-semibold text-slate-800">{nome(l.clienteId)} <span className="text-xs font-normal text-slate-500 tabular-nums">{cnpj(l.clienteId)}</span></div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {l.meses.map((m) => (
                  <span key={m.competencia} className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset tabular-nums ${m.dias ? 'bg-rose-50 text-rose-700 ring-rose-200' : 'bg-emerald-50 text-emerald-700 ring-emerald-200'}`}>
                    {competenciaBR(m.competencia)}{m.dias ? ` · ${m.dias}d atraso` : ''}
                  </span>
                ))}
              </div>
            </li>
          ))}
        </ul>
      </Secao>

      <Secao
        titulo="Enviadas em atraso (gerar MAED)"
        icone={TimerOff}
        cor="bg-orange-500"
        qtd={atrasos.length}
        acao={<button className="btn-ghost btn-sm" onClick={onVerAtrasos}>Ver todas na aba MAED</button>}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs font-semibold text-slate-500">
              <tr><th className="py-1 pr-3">Empresa</th><th className="py-1 pr-3">Competência</th><th className="py-1 pr-3">Prazo</th><th className="py-1 pr-3 text-right">Dias de atraso</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {atrasos.map((a) => (
                <tr key={`${a.clienteId}-${a.competencia}`}>
                  <td className="py-1.5 pr-3">{nome(a.clienteId)}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{competenciaBR(a.competencia)}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{formatarData(prazoS1299(a.competencia))}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{a.dias}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Secao>

      <Secao titulo="S-1000 / S-1005 enviados agora" icone={CheckCircle2} cor="bg-emerald-600" qtd={tabelasAgora.length}>
        <ul className="divide-y divide-slate-100">
          {tabelasAgora.map((l) => (
            <li key={l.clienteId} className="flex flex-wrap items-center gap-2 py-2">
              <span className="font-semibold text-slate-800">{nome(l.clienteId)}</span>
              {l.tabelasAgora.map((t) => <Badge key={t} cor="ok">{t}</Badge>)}
            </li>
          ))}
        </ul>
      </Secao>

      <Secao titulo="Já tinham S-1000 e S-1005 enviados" icone={Clock} cor="bg-slate-500" qtd={tinham.length}>
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {tinham.map((l) => <li key={l.clienteId} className="truncate">{nome(l.clienteId)} <span className="text-xs text-slate-500 tabular-nums">{cnpj(l.clienteId)}</span></li>)}
        </ul>
      </Secao>

      <Secao titulo="Já estavam em dia (nada a enviar)" icone={CheckCircle2} cor="bg-teal-600" qtd={emDiaSemEnvio.length}>
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {emDiaSemEnvio.map((l) => <li key={l.clienteId} className="truncate">{nome(l.clienteId)}</li>)}
        </ul>
      </Secao>
    </Modal>
  )
}
