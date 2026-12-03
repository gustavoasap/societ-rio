// Baixa de notas por um movimento do extrato: sugestão automática + busca por razão social, CNPJ, NF ou valor.
import { useMemo, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, Ban, Loader2, Search, Undo2 } from 'lucide-react'
import { Modal } from '../../components/ui'
import { fmtMoeda } from '../cmv/util'
import { r2, zero } from '../fornecedores/conciliacao'
import { CampoCodigo } from './CampoCodigo'
import type { Catalogo } from './catalogo'
import { buscarDocs, CURTO_TIPO_NOTA, desfazerBaixa, distribuir, montarBaixa, NOMES_TIPO_NOTA, tiposDoMovimento, type Baixa, type Documento, type SugestaoNota } from './documentos'
import { numeroBR } from './extrato'
import { complementoFinal, dataBr } from './lancamentos'
import type { Movimento, TipoNota } from './tipos'

const CAIXA = 'h-5 w-5 shrink-0 cursor-pointer accent-brand-600'
const fmtCnpj = (c: string) =>
  c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : c.length === 11 ? c.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : c

export function ModalBaixa({
  m,
  docs,
  sugestao,
  catalogo,
  contaDoTipo,
  onClose,
  onBaixar,
  onExcecao,
  onAbrirNotas,
}: {
  m: Movimento
  docs: Documento[]
  sugestao: SugestaoNota | undefined
  catalogo: Catalogo
  contaDoTipo: (t: TipoNota) => { conta: string; historico: string }
  onClose: () => void
  onBaixar: (b: Baixa, msg: string) => Promise<void>
  onExcecao: (texto: string) => Promise<void>
  onAbrirNotas: () => void
}) {
  const entrada = m.natureza === 'C'
  const tipos = useMemo(() => tiposDoMovimento(m.natureza), [m.natureza])
  const [termo, setTermo] = useState('')
  const [outrosTipos, setOutrosTipos] = useState(false)
  const [sel, setSel] = useState<Map<string, number>>(() => new Map((sugestao?.partes ?? []).map((p) => [p.doc.chave, p.valor])))
  const [contaManual, setContaManual] = useState<string | null>(null)
  const [histManual, setHistManual] = useState<string | null>(null)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [excecao, setExcecao] = useState<string | null>(null)

  const porChave = useMemo(() => new Map(docs.map((d) => [d.chave, d])), [docs])
  // as sugeridas ficam no topo (sem reordenar ao marcar)
  const [primeiro] = useState(() => new Set((sugestao?.partes ?? []).map((p) => p.doc.chave)))
  const lista = useMemo(() => {
    const achados = buscarDocs(docs, termo, outrosTipos ? undefined : tipos)
    return [...achados.filter((d) => primeiro.has(d.chave)), ...achados.filter((d) => !primeiro.has(d.chave))]
  }, [docs, termo, outrosTipos, tipos, primeiro])
  const escolhidos = [...sel.keys()].map((k) => porChave.get(k)).filter((d): d is Documento => !!d)
  const total = r2([...sel.values()].reduce((s, v) => s + v, 0))
  const dif = r2(m.valor - total)
  const tipoBase = escolhidos[0]?.tipo ?? tipos[0]
  const padrao = contaDoTipo(tipoBase)
  const conta = contaManual ?? padrao.conta
  const historico = histManual ?? padrao.historico
  const cp = catalogo.conta(conta)
  const hist = catalogo.historico(historico || m.historico)
  const partes = escolhidos.map((doc) => ({ doc, valor: sel.get(doc.chave) ?? 0 }))
  const previa = escolhidos.length ? montarBaixa(m, partes, conta, historico) : null

  function alternar(d: Documento, v: boolean) {
    const docsSel = v ? [...escolhidos, d] : escolhidos.filter((x) => x.chave !== d.chave)
    setSel(new Map(distribuir(m.valor, docsSel).map((p) => [p.doc.chave, p.valor])))
  }

  async function baixar() {
    if (!previa) return
    setErro(null)
    if (!conta) return setErro('Informe a conta da contrapartida (ex.: Fornecedores a pagar).')
    if (!zero(dif)) return setErro(`O total baixado (${fmtMoeda(total)}) precisa ser igual ao valor do movimento (${fmtMoeda(m.valor)}).`)
    setGravando(true)
    try {
      await onBaixar(previa, `Baixa lançada: ${previa.vinculos.length} nota(s) de ${previa.vinculos.map((v) => v.nome).filter((x, i, a) => a.indexOf(x) === i).join(', ')}.`)
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
      setGravando(false)
    }
  }

  return (
    <Modal
      title={entrada ? 'Baixar recebimento em notas' : 'Baixar pagamento em notas'}
      subtitulo="Escolha a(s) nota(s) que este movimento paga/recebe. O lançamento vai contra a conta do tipo da nota (ex.: Fornecedores a pagar)."
      onClose={onClose}
      largura="max-w-6xl"
      footer={
        <div className="flex w-full flex-wrap items-center gap-3">
          {!excecao ? (
            <button className="btn-ghost btn-sm text-slate-500" onClick={() => setExcecao((m.descricao.match(/[A-Za-zÀ-ú]{4,}/g) ?? []).slice(-1)[0]?.toUpperCase() ?? '')} title="Este tipo de movimento nunca terá nota">
              <Ban className="h-4 w-4" /> Nunca procurar nota para…
            </button>
          ) : (
            <span className="flex items-center gap-2">
              <input className="input w-48 py-1.5 text-sm" value={excecao} onChange={(e) => setExcecao(e.target.value)} autoFocus />
              <button className="btn-secondary btn-sm" onClick={() => excecao.trim().length >= 3 && onExcecao(excecao)}>
                Incluir exceção (todas as empresas)
              </button>
            </span>
          )}
          <span className="ml-auto" />
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" disabled={!previa || gravando} onClick={baixar}>
            {gravando && <Loader2 className="h-4 w-4 animate-spin" />} Lançar baixa
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-xl bg-slate-50 px-4 py-3 text-sm">
          <span className="tabular-nums text-slate-600">{dataBr(m.data)}</span>
          <span className="min-w-0 flex-1 font-medium text-slate-800">{m.descricao}</span>
          <span className={`inline-flex items-center gap-1 font-bold tabular-nums ${entrada ? 'text-emerald-700' : 'text-rose-700'}`}>
            {entrada ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />} {fmtMoeda(m.valor)}
          </span>
        </div>

        {m.vinculos.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <span className="flex-1">
              Já baixou: {m.vinculos.map((v) => `NF ${v.nf || '—'} ${v.nome} (${fmtMoeda(v.valor)})`).join(' · ')}
            </span>
            <button
              className="btn-secondary btn-sm"
              onClick={async () => {
                setGravando(true)
                try {
                  await onBaixar(desfazerBaixa(m), 'Baixa desfeita: a(s) nota(s) voltaram a ficar em aberto.')
                } catch (e) {
                  setErro(e instanceof Error ? e.message : String(e))
                  setGravando(false)
                }
              }}
            >
              <Undo2 className="h-4 w-4" /> Desfazer baixa
            </button>
          </div>
        )}

        {sugestao && (
          <p className="rounded-xl bg-brand-50 px-4 py-2 text-sm text-brand-800">
            <b>Sugestão:</b> {sugestao.partes.map((p) => `NF ${p.doc.numero || '—'} ${p.doc.nome}`).join(' + ')} — {sugestao.motivo}.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative max-w-md flex-1">
            <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input py-2.5 pl-9 text-base" placeholder="Razão social, CNPJ, nº da NF ou valor (ex.: 1.250,00)" value={termo} onChange={(e) => setTermo(e.target.value)} autoFocus />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" className={CAIXA} checked={outrosTipos} onChange={(e) => setOutrosTipos(e.target.checked)} />
            Mostrar também {entrada ? 'notas de compra e serviços tomados' : 'notas de venda e serviços prestados'}
          </label>
          <span className="text-xs text-slate-400">{lista.length} nota(s) em aberto</span>
        </div>

        {!docs.length ? (
          <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
            Esta empresa ainda não tem notas em aberto. Importe o relatório de {tipos.map((t) => NOMES_TIPO_NOTA[t].toLowerCase()).join(' ou ')}
            {!entrada && ' (ou o razão na Conciliação de Fornecedores)'}.{' '}
            <button className="font-semibold text-brand-600 hover:underline" onClick={onAbrirNotas}>
              Importar relatório de notas
            </button>
          </div>
        ) : (
          <div className="max-h-[22rem] overflow-y-auto rounded-xl ring-1 ring-slate-200">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="w-10 px-3 py-2" />
                  <th className="px-2 py-2">Tipo</th>
                  <th className="px-2 py-2">NF</th>
                  <th className="px-2 py-2">Emissão / venc.</th>
                  <th className="px-2 py-2">Fornecedor / cliente</th>
                  <th className="px-2 py-2 text-right">Valor</th>
                  <th className="px-2 py-2 text-right">Em aberto</th>
                  <th className="w-36 px-2 py-2 text-right">Baixar</th>
                </tr>
              </thead>
              <tbody>
                {lista.slice(0, 200).map((d) => {
                  const marcado = sel.has(d.chave)
                  return (
                    <tr key={d.chave} className={`cursor-pointer border-t border-slate-100 ${marcado ? 'bg-brand-50/70' : 'hover:bg-slate-50'}`} onClick={() => alternar(d, !marcado)}>
                      <td className="px-3 py-2">
                        <input type="checkbox" className={CAIXA} checked={marcado} readOnly />
                      </td>
                      <td className="px-2 py-2 text-xs whitespace-nowrap text-slate-500" title={d.fonte}>
                        {CURTO_TIPO_NOTA[d.tipo]}
                        {d.origem === 'forn' && <span className="ml-1 rounded bg-slate-100 px-1 text-[0.625rem] font-semibold text-slate-500">CF</span>}
                      </td>
                      <td className="px-2 py-2 font-semibold whitespace-nowrap text-slate-700">{d.numero || '—'}</td>
                      <td className="px-2 py-2 text-xs whitespace-nowrap text-slate-600 tabular-nums">
                        {dataBr(d.data)}
                        {d.vencimento && <div className="text-slate-400">venc. {dataBr(d.vencimento)}</div>}
                      </td>
                      <td className="px-2 py-2">
                        <div className="text-slate-800">{d.nome || '—'}</div>
                        {d.cnpj && <div className="text-xs text-slate-400 tabular-nums">{fmtCnpj(d.cnpj)}</div>}
                      </td>
                      <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums text-slate-600">
                        {fmtMoeda(d.valor)}
                        {d.devido !== d.valor && <div className="text-xs text-slate-400">líq. {fmtMoeda(d.devido)}</div>}
                      </td>
                      <td className="px-2 py-2 text-right font-semibold whitespace-nowrap tabular-nums text-amber-700">
                        {fmtMoeda(d.aberto)}
                        {d.parcela !== null && <div className="text-xs font-normal text-slate-400">parcela {fmtMoeda(d.parcela)}</div>}
                      </td>
                      <td className="px-2 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                        {marcado && (
                          <input
                            className="input py-1 text-right text-sm tabular-nums"
                            defaultValue={(sel.get(d.chave) ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                            key={sel.get(d.chave)}
                            onBlur={(e) => {
                              const v = numeroBR(e.target.value)
                              if (v !== null && v >= 0) setSel(new Map(sel).set(d.chave, r2(v)))
                            }}
                          />
                        )}
                      </td>
                    </tr>
                  )
                })}
                {!lista.length && (
                  <tr>
                    <td colSpan={8} className="px-3 py-8 text-center text-slate-400">
                      Nenhuma nota em aberto com essa busca.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {previa && (
          <div className="grid gap-3 rounded-2xl border border-slate-200 p-4 md:grid-cols-[1fr_1fr_1.4fr]">
            <div>
              <span className="mb-1 block text-xs font-semibold text-slate-600">Conta ({entrada ? 'crédito' : 'débito'})</span>
              <CampoCodigo valor={conta} onChange={setContaManual} buscar={catalogo.buscarConta} resolver={catalogo.resolverConta} placeholder="Conta" className={`input py-2 ${!conta ? 'border-amber-300 bg-amber-50/50' : ''}`} />
              <div className="mt-0.5 truncate text-xs text-slate-500">{cp ? cp.descricao : 'configure em Notas › Conta de cada tipo'}</div>
            </div>
            <div>
              <span className="mb-1 block text-xs font-semibold text-slate-600">Histórico padrão</span>
              <CampoCodigo valor={historico || m.historico} onChange={setHistManual} buscar={catalogo.buscarHistorico} resolver={catalogo.resolverHistorico} placeholder="Histórico" className="input py-2" />
              <div className="mt-0.5 truncate text-xs text-slate-500">{hist?.descricao ?? ' '}</div>
            </div>
            <div className="text-sm">
              <span className="mb-1 block text-xs font-semibold text-slate-600">Complemento</span>
              <div className="rounded-lg bg-slate-50 px-3 py-2 text-slate-700">{complementoFinal(previa)}</div>
              <div className={`mt-1 text-xs ${zero(dif) ? 'text-emerald-700' : 'text-rose-600'}`}>
                Baixando {fmtMoeda(total)} de {fmtMoeda(m.valor)}
                {!zero(dif) && ` — faltam ${fmtMoeda(dif)}`}
                {zero(dif) && partes.some((p) => p.valor > p.doc.aberto + 0.005) && ' — acima do aberto (juros/multa?): ajuste depois na Conciliação de Fornecedores ou na contabilidade'}
              </div>
            </div>
          </div>
        )}
        {erro && <p className="rounded-xl bg-rose-50 px-4 py-2 text-sm text-rose-600">{erro}</p>}
      </div>
    </Modal>
  )
}

/** Revisão das sugestões antes de baixar em lote: as fortes vêm marcadas. */
export function ModalSugestoes({
  movs,
  sugestoes,
  contaDoTipo,
  catalogo,
  onClose,
  onBaixar,
}: {
  movs: Movimento[]
  sugestoes: Map<string, SugestaoNota>
  contaDoTipo: (t: TipoNota) => { conta: string; historico: string }
  catalogo: Catalogo
  onClose: () => void
  onBaixar: (itens: Baixa[], msg: string) => Promise<void>
}) {
  const linhas = useMemo(() => movs.filter((m) => sugestoes.has(m.id)).map((m) => ({ m, s: sugestoes.get(m.id)! })), [movs, sugestoes])
  const [sel, setSel] = useState(() => new Set(linhas.filter((l) => l.s.forte).map((l) => l.m.id)))
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  async function baixar() {
    setErro(null)
    const itens: Baixa[] = []
    const semConta = new Set<string>()
    for (const { m, s } of linhas) {
      if (!sel.has(m.id)) continue
      const c = contaDoTipo(s.partes[0].doc.tipo)
      if (!c.conta) semConta.add(NOMES_TIPO_NOTA[s.partes[0].doc.tipo])
      itens.push(montarBaixa(m, s.partes, c.conta, c.historico))
    }
    if (semConta.size) return setErro(`Configure a conta de: ${[...semConta].join(', ')} (Notas › Conta de cada tipo).`)
    setGravando(true)
    try {
      await onBaixar(itens, `${itens.length} movimento(s) baixados nas notas sugeridas.`)
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
      setGravando(false)
    }
  }

  return (
    <Modal
      title="Baixar notas sugeridas"
      subtitulo="Marcadas: identificação (CNPJ, nome ou NF) e valor batendo. Confira antes de lançar."
      onClose={onClose}
      largura="max-w-6xl"
      footer={
        <div className="flex w-full items-center gap-3">
          <span className="text-sm text-slate-600">
            {sel.size} de {linhas.length} marcado(s)
          </span>
          <span className="ml-auto" />
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" disabled={!sel.size || gravando} onClick={baixar}>
            {gravando && <Loader2 className="h-4 w-4 animate-spin" />} Lançar {sel.size} baixa(s)
          </button>
        </div>
      }
    >
      {erro && <p className="mb-3 rounded-xl bg-rose-50 px-4 py-2 text-sm text-rose-600">{erro}</p>}
      <div className="max-h-[60vh] overflow-y-auto rounded-xl ring-1 ring-slate-200">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="w-10 px-3 py-2">
                <input type="checkbox" className={CAIXA} checked={sel.size === linhas.length && linhas.length > 0} onChange={(e) => setSel(e.target.checked ? new Set(linhas.map((l) => l.m.id)) : new Set())} />
              </th>
              <th className="px-2 py-2">Data</th>
              <th className="px-2 py-2">Extrato</th>
              <th className="px-2 py-2 text-right">Valor</th>
              <th className="px-2 py-2">Nota(s)</th>
              <th className="px-2 py-2">Por quê</th>
              <th className="px-2 py-2">Conta</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map(({ m, s }) => {
              const c = contaDoTipo(s.partes[0].doc.tipo)
              return (
                <tr
                  key={m.id}
                  className={`cursor-pointer border-t border-slate-100 align-top ${sel.has(m.id) ? 'bg-brand-50/60' : ''}`}
                  onClick={() => {
                    const n = new Set(sel)
                    if (n.has(m.id)) n.delete(m.id)
                    else n.add(m.id)
                    setSel(n)
                  }}
                >
                  <td className="px-3 py-2">
                    <input type="checkbox" className={CAIXA} checked={sel.has(m.id)} readOnly />
                  </td>
                  <td className="px-2 py-2 whitespace-nowrap tabular-nums text-slate-600">{dataBr(m.data)}</td>
                  <td className="max-w-[18rem] px-2 py-2 text-slate-800">{m.descricao}</td>
                  <td className={`px-2 py-2 text-right font-semibold whitespace-nowrap tabular-nums ${m.natureza === 'C' ? 'text-emerald-700' : 'text-rose-700'}`}>{fmtMoeda(m.valor)}</td>
                  <td className="px-2 py-2">
                    {s.partes.map((p) => (
                      <div key={p.doc.chave} className="text-slate-700">
                        <b>NF {p.doc.numero || '—'}</b> {p.doc.nome} <span className="text-xs text-slate-400">({CURTO_TIPO_NOTA[p.doc.tipo]}, aberto {fmtMoeda(p.doc.aberto)})</span>
                      </div>
                    ))}
                  </td>
                  <td className={`px-2 py-2 text-xs ${s.forte ? 'text-emerald-700' : 'text-amber-700'}`}>{s.motivo}</td>
                  <td className="px-2 py-2 text-xs whitespace-nowrap text-slate-600" title={catalogo.conta(c.conta)?.descricao}>
                    {c.conta || <span className="text-rose-600">sem conta</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}
