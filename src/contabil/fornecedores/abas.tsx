import { Fragment, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Link2, MessageSquareText, Plus, Search, Sparkles, Tag, Trash2, Unlink, X } from 'lucide-react'
import { Modal } from '../../components/ui'
import { lerNumeroBR } from '../../lib/format'
import {
  SALDO_ANTERIOR,
  TIPOS_ACRESCIMO,
  TIPOS_AJUSTE,
  TIPOS_BAIXA,
  composicao,
  contraDe,
  desvincular,
  diasEntre,
  juntarTitulos,
  mesmoFornecedor,
  nfNum,
  novoId,
  periodosDoAno,
  r2,
  removerArquivo,
  resumir,
  situacoes,
  tituloSaldoAnterior,
  vincular,
  zero,
  type Ajuste,
  type Dados,
  type Lanc,
  type Periodo,
  type Resumo,
  type SituacaoTitulo,
  type Sugestao,
  type TipoAjuste,
  type Titulo,
} from './conciliacao'
import { fmtMoeda } from '../cmv/util'

type Mudar = (fn: (d: Dados) => Dados) => void

const br = (iso: string) => (iso ? iso.split('-').reverse().join('/') : '')
const th = 'px-2 py-2 text-left text-[0.6875rem] font-semibold tracking-wide text-slate-400 uppercase'
const td = 'px-2 py-1.5 align-top'
const num = 'px-2 py-1.5 text-right tabular-nums align-top whitespace-nowrap'
const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const casa = (busca: string, ...campos: (string | number | undefined)[]) => {
  const t = semAcento(busca.trim())
  if (!t) return true
  const alvo = semAcento(campos.filter((c) => c !== undefined).join(' '))
  return t.split(/\s+/).every((p) => alvo.includes(p) || (/^[\d.,]+$/.test(p) && alvo.includes(String(lerNumeroBR(p) ?? ''))))
}

function CampoBusca({ value, onChange, placeholder = 'Buscar fornecedor, NF, histórico ou valor' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <label className="relative block w-full sm:w-80">
      <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input className="input py-1.5 pl-9" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </label>
  )
}

const STATUS: Record<SituacaoTitulo['status'], { nome: string; cor: string }> = {
  aberto: { nome: 'Em aberto', cor: 'bg-amber-50 text-amber-700 ring-amber-200' },
  parcial: { nome: 'Parcial', cor: 'bg-sky-50 text-sky-700 ring-sky-200' },
  quitado: { nome: 'Quitada', cor: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  pago_maior: { nome: 'Pago a maior', cor: 'bg-rose-50 text-rose-700 ring-rose-200' },
}

function Selo({ status }: { status: SituacaoTitulo['status'] }) {
  return <span className={`rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold whitespace-nowrap ring-1 ring-inset ${STATUS[status].cor}`}>{STATUS[status].nome}</span>
}

// ================================================================ NOTAS

export type FiltroNotas = 'aberto' | 'todas' | 'periodo' | 'quitadas' | 'pago_maior' | 'antigos' | 'duplicidade' | 'sem_forn' | 'com_obs'

const FILTROS_NOTAS: [FiltroNotas, string][] = [
  ['aberto', 'Em aberto no fim do período'],
  ['periodo', 'Registradas no período'],
  ['todas', 'Todas até o fim do período'],
  ['quitadas', 'Quitadas'],
  ['pago_maior', 'Pago a maior'],
  ['antigos', 'Em aberto há mais de 90 dias'],
  ['duplicidade', 'Creditadas mais de uma vez'],
  ['sem_forn', 'Sem fornecedor'],
  ['com_obs', 'Com anotação ou ajuste'],
]

export function AbaNotas({ dados, sits, per, filtro, onFiltro, mudar }: { dados: Dados; sits: SituacaoTitulo[]; per: Periodo; filtro: FiltroNotas; onFiltro: (f: FiltroNotas) => void; mudar: Mudar }) {
  const [busca, setBusca] = useState('')
  const [aberto, setAberto] = useState<string | null>(null)
  const lista = useMemo(() => {
    const f = sits.filter((s) => {
      if (!s.existe && !s.pago) return false
      switch (filtro) {
        case 'aberto':
          return !zero(s.aberto)
        case 'periodo':
          return s.t.data >= per.ini && s.t.data <= per.fim
        case 'quitadas':
          return s.status === 'quitado'
        case 'pago_maior':
          return s.status === 'pago_maior'
        case 'antigos':
          return s.aberto > 0.005 && s.t.id !== SALDO_ANTERIOR && diasEntre(s.t.data, per.fim) > 90
        case 'duplicidade':
          return s.creditos.length >= 2
        case 'sem_forn':
          return !s.t.forn
        case 'com_obs':
          return !!s.t.obs || s.t.ajustes.length > 0
        default:
          return true
      }
    })
    return f
      .filter((s) => casa(busca, s.t.forn, s.t.nf, s.valor.toFixed(2), s.aberto.toFixed(2), s.t.obs, ...s.creditos.map((c) => c.hist)))
      .sort((a, b) => (a.t.id === SALDO_ANTERIOR ? -1 : b.t.id === SALDO_ANTERIOR ? 1 : a.t.data.localeCompare(b.t.data) || a.t.forn.localeCompare(b.t.forn)))
  }, [sits, filtro, busca, per])
  const tot = lista.reduce((a, s) => ({ valor: a.valor + s.valor, pago: a.pago + s.pago, aj: a.aj + s.ajustes, ab: a.ab + s.aberto }), { valor: 0, pago: 0, aj: 0, ab: 0 })

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select className="input w-auto cursor-pointer py-1.5" value={filtro} onChange={(e) => onFiltro(e.target.value as FiltroNotas)}>
          {FILTROS_NOTAS.map(([k, t]) => (
            <option key={k} value={k}>
              {t}
            </option>
          ))}
        </select>
        <CampoBusca value={busca} onChange={setBusca} />
        <span className="text-xs text-slate-400">
          Situação em {br(per.fim)} · {lista.length} nota(s). Clique na nota para vincular parcelas, registrar ajustes e anotações.
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200">
            <tr>
              <th className="w-6" />
              <th className={th}>Data</th>
              <th className={th}>Fornecedor</th>
              <th className={th}>NF</th>
              <th className={th}>Forma</th>
              <th className={`${th} text-right`}>Valor</th>
              <th className={`${th} text-right`}>Pago</th>
              <th className={`${th} text-right`}>Ajustes</th>
              <th className={`${th} text-right`}>Em aberto</th>
              <th className={th}>Situação</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((s) => {
              const ab = aberto === s.t.id
              return (
                <Fragment key={s.t.id}>
                  <tr className={`cursor-pointer border-b border-slate-100 hover:bg-slate-50 ${ab ? 'bg-brand-50/40' : ''}`} onClick={() => setAberto(ab ? null : s.t.id)}>
                    <td className="pl-1 text-slate-400">{ab ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</td>
                    <td className={`${td} whitespace-nowrap`}>{br(s.t.data)}</td>
                    <td className={td}>
                      <span className="font-medium text-slate-800">{s.t.forn || <i className="text-slate-400">sem fornecedor</i>}</span>
                      {s.t.manual && !s.t.manual.anterior && <span className="ml-1.5 rounded bg-violet-50 px-1.5 text-[0.625rem] font-semibold text-violet-700">não lançada</span>}
                      {s.t.obs && (
                        <div className="flex items-center gap-1 text-xs text-slate-500">
                          <MessageSquareText className="h-3 w-3 shrink-0" />
                          <span className="truncate">{s.t.obs}</span>
                        </div>
                      )}
                      {s.t.ajustes.map((a) => (
                        <div key={a.id} className="flex items-center gap-1 text-xs text-violet-600">
                          <Tag className="h-3 w-3 shrink-0" /> {TIPOS_AJUSTE[a.tipo].nome}: {fmtMoeda(a.valor)}
                          {a.obs ? ` — ${a.obs}` : ''}
                        </div>
                      ))}
                    </td>
                    <td className={td}>{s.t.nf}</td>
                    <td className={`${td} whitespace-nowrap text-xs`}>
                      {s.t.id === SALDO_ANTERIOR ? `${s.pagamentos.length} pagamento(s)` : s.t.forma === 'avista' ? 'À vista' : `Parcelado ${s.pagamentos.length}${s.t.qtdParcelas ? `/${s.t.qtdParcelas}` : ''}`}
                    </td>
                    <td className={num}>{fmtMoeda(s.valor)}</td>
                    <td className={num}>{s.pago ? fmtMoeda(s.pago) : '—'}</td>
                    <td className={num}>{s.ajustes ? fmtMoeda(s.ajustes) : '—'}</td>
                    <td className={`${num} font-semibold ${s.aberto < -0.005 ? 'text-rose-600' : 'text-slate-900'}`}>{fmtMoeda(s.aberto)}</td>
                    <td className={td}>
                      <Selo status={s.status} />
                    </td>
                  </tr>
                  {ab && (
                    <tr className="border-b border-slate-200 bg-slate-50/70">
                      <td colSpan={10} className="p-3">
                        <DetalheTitulo dados={dados} s={s} per={per} mudar={mudar} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
            {!lista.length && (
              <tr>
                <td colSpan={10} className="py-8 text-center text-sm text-slate-400">
                  Nenhuma nota neste filtro.
                </td>
              </tr>
            )}
          </tbody>
          {lista.length > 0 && (
            <tfoot className="border-t-2 border-slate-200 font-semibold">
              <tr>
                <td colSpan={5} className="px-2 py-2 text-right text-xs text-slate-500 uppercase">
                  Total
                </td>
                <td className={num}>{fmtMoeda(tot.valor)}</td>
                <td className={num}>{fmtMoeda(tot.pago)}</td>
                <td className={num}>{fmtMoeda(tot.aj)}</td>
                <td className={num}>{fmtMoeda(tot.ab)}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  )
}

/** Atualiza (ou cria, no caso do saldo anterior) um título. */
function alterarTitulo(d: Dados, id: string, p: Partial<Titulo>): Dados {
  if (id === SALDO_ANTERIOR && !d.titulos.some((t) => t.id === SALDO_ANTERIOR)) {
    const sa = tituloSaldoAnterior(d)
    if (!sa) return d
    return { ...d, titulos: [...d.titulos, { ...sa, manual: undefined, ...p, forma: 'parcelado' }] }
  }
  return { ...d, titulos: d.titulos.map((t) => (t.id === id ? { ...t, ...p } : t)) }
}

function DetalheTitulo({ dados, s, per, mudar }: { dados: Dados; s: SituacaoTitulo; per: Periodo; mudar: Mudar }) {
  const t = s.t
  const sa = t.id === SALDO_ANTERIOR
  const [vinculando, setVinculando] = useState(false)
  const [ajuste, setAjuste] = useState<Ajuste | 'novo' | null>(null)
  const [juntando, setJuntando] = useState(false)
  const todos = dados.lancs.filter((l) => l.tit === t.id).sort((a, b) => a.data.localeCompare(b.data))
  const pagamentos = todos.filter((l) => l.d > 0)
  const creditos = todos.filter((l) => l.c > 0)
  const qtd = t.qtdParcelas ?? 0
  const restantes = Math.max(0, qtd - pagamentos.length)
  const totalAberto = situacoes(dados).find((x) => x.t.id === t.id)?.aberto ?? s.aberto

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-3">
        {!sa && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_7rem]">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">Fornecedor</span>
              <input className="input py-1.5" defaultValue={t.forn} onBlur={(e) => e.target.value.trim().toUpperCase() !== t.forn && mudar((d) => alterarTitulo(d, t.id, { forn: e.target.value.trim().toUpperCase() }))} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">NF</span>
              <input className="input py-1.5" defaultValue={t.nf} onBlur={(e) => e.target.value.trim() !== t.nf && mudar((d) => alterarTitulo(d, t.id, { nf: e.target.value.trim() }))} />
            </label>
          </div>
        )}
        {t.manual && !sa && (
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">Data</span>
              <input type="date" className="input py-1.5" defaultValue={t.data} onBlur={(e) => e.target.value && e.target.value !== t.data && mudar((d) => alterarTitulo(d, t.id, { data: e.target.value }))} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">Valor da nota</span>
              <input
                className="input py-1.5 text-right"
                defaultValue={t.manual.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                onBlur={(e) => {
                  const v = lerNumeroBR(e.target.value)
                  if (v !== null && v !== t.manual!.valor) mudar((d) => alterarTitulo(d, t.id, { manual: { ...t.manual!, valor: r2(v) } }))
                }}
              />
            </label>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex rounded-lg bg-white p-0.5 ring-1 ring-slate-200">
            {(['avista', 'parcelado'] as const).map((f) => (
              <button
                key={f}
                disabled={sa}
                className={`cursor-pointer rounded-md px-3 py-1 text-xs font-semibold ${t.forma === f ? 'bg-brand-600 text-white' : 'text-slate-500 hover:text-slate-800'}`}
                onClick={() => mudar((d) => alterarTitulo(d, t.id, { forma: f, qtdParcelas: f === 'avista' ? undefined : t.qtdParcelas }))}
              >
                {f === 'avista' ? 'À vista' : 'Parcelado'}
              </button>
            ))}
          </div>
          {t.forma === 'parcelado' && !sa && (
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              Parcelas previstas:
              <input
                type="number"
                min={0}
                className="input w-16 py-1 text-center"
                defaultValue={t.qtdParcelas ?? ''}
                placeholder="—"
                onBlur={(e) => {
                  const n = Number(e.target.value) || undefined
                  if (n !== t.qtdParcelas) mudar((d) => alterarTitulo(d, t.id, { qtdParcelas: n }))
                }}
              />
            </label>
          )}
        </div>

        {creditos.length > 0 && (
          <div>
            <div className="mb-1 text-xs font-bold text-slate-600 uppercase">Registro no razão (créditos)</div>
            {creditos.map((l) => (
              <div key={l.id} className="flex items-center gap-2 border-b border-slate-200/70 py-1 text-xs">
                <span className="w-20 shrink-0 text-slate-500">{br(l.data)}</span>
                <span className="flex-1 truncate" title={l.hist}>
                  {l.hist}
                </span>
                <span className="tabular-nums">{fmtMoeda(l.c)}</span>
                {creditos.length > 1 && (
                  <button className="icon-btn h-6 w-6" title="Separar este crédito em outra nota" onClick={() => mudar((d) => desvincular(d, l.id))}>
                    <Unlink className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <div>
          <div className="mb-1 flex items-center gap-2 text-xs font-bold text-slate-600 uppercase">
            {t.forma === 'parcelado' ? 'Parcelas pagas' : 'Pagamento'}
            <button className="btn-secondary btn-sm ml-auto normal-case" onClick={() => setVinculando(true)}>
              <Link2 className="h-3.5 w-3.5" /> {t.forma === 'parcelado' ? 'Colocar parcela' : 'Vincular pagamento'}
            </button>
          </div>
          {pagamentos.map((l, i) => (
            <div key={l.id} className={`flex items-center gap-2 border-b border-slate-200/70 py-1 text-xs ${l.data > per.fim ? 'opacity-50' : ''}`}>
              {t.forma === 'parcelado' && <span className="w-12 shrink-0 font-semibold text-slate-700">{`${i + 1}${qtd ? `/${qtd}` : 'ª'}`}</span>}
              <span className="w-20 shrink-0 text-slate-500">{br(l.data)}</span>
              <span className="flex-1 truncate" title={l.hist}>
                {l.hist}
              </span>
              <span className="tabular-nums">{fmtMoeda(l.d)}</span>
              <button className="icon-btn h-6 w-6" title="Desvincular" onClick={() => mudar((d) => desvincular(d, l.id))}>
                <Unlink className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {Array.from({ length: restantes }, (_, k) => (
            <div key={k} className="flex items-center gap-2 border-b border-dashed border-slate-200 py-1 text-xs text-slate-400">
              <span className="w-12 shrink-0 font-semibold">{`${pagamentos.length + k + 1}/${qtd}`}</span>
              <span className="flex-1 italic">prevista</span>
              <span className="tabular-nums">{totalAberto > 0 ? fmtMoeda(r2(totalAberto / restantes)) : '—'}</span>
              <span className="w-6" />
            </div>
          ))}
          {!pagamentos.length && !restantes && <p className="py-1 text-xs text-slate-400">Nenhum pagamento vinculado.</p>}
          {pagamentos.some((l) => l.data > per.fim) && <p className="mt-1 text-[0.6875rem] text-slate-400">Em cinza: pagamentos depois do fim do período (não entram no saldo de {br(per.fim)}).</p>}
        </div>
      </div>

      <div className="space-y-3">
        <div>
          <div className="mb-1 flex items-center gap-2 text-xs font-bold text-slate-600 uppercase">
            Ajustes (baixa sem pagamento, juros, descontos...)
            <button className="btn-secondary btn-sm ml-auto normal-case" onClick={() => setAjuste('novo')}>
              <Plus className="h-3.5 w-3.5" /> Ajuste
            </button>
          </div>
          {t.ajustes.map((a) => (
            <div key={a.id} className="flex items-start gap-2 border-b border-slate-200/70 py-1 text-xs">
              <span className="w-20 shrink-0 text-slate-500">{br(a.data)}</span>
              <button className="flex-1 cursor-pointer text-left hover:text-brand-700" onClick={() => setAjuste(a)}>
                <b>{TIPOS_AJUSTE[a.tipo].nome}</b>
                {a.obs && <span className="text-slate-500"> — {a.obs}</span>}
                <div className="text-slate-400">
                  {TIPOS_AJUSTE[a.tipo].efeito === -1 ? `D Fornecedores / C ${a.contra || contraDe(dados, a.tipo)}` : `D ${a.contra || contraDe(dados, a.tipo)} / C Fornecedores`}
                </div>
              </button>
              <span className={`tabular-nums ${TIPOS_AJUSTE[a.tipo].efeito === -1 ? 'text-rose-600' : 'text-emerald-700'}`}>
                {TIPOS_AJUSTE[a.tipo].efeito === -1 ? '−' : '+'}
                {fmtMoeda(a.valor)}
              </span>
              <button className="icon-btn h-6 w-6" title="Excluir ajuste" onClick={() => mudar((d) => alterarTitulo(d, t.id, { ajustes: t.ajustes.filter((x) => x.id !== a.id) }))}>
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {!t.ajustes.length && <p className="py-1 text-xs text-slate-400">Ex.: despesa paga no cartão PF do sócio, desconto obtido, nota em duplicidade.</p>}
        </div>

        <label className="block">
          <span className="mb-1 block text-xs font-bold text-slate-600 uppercase">Informações / anotações</span>
          <textarea
            className="input min-h-[4.5rem] py-1.5 text-sm"
            defaultValue={t.obs}
            placeholder="Ex.: Despesa paga no cartão PF do sócio; aguardando boleto; fornecedor confirmou saldo..."
            onBlur={(e) => e.target.value !== t.obs && mudar((d) => alterarTitulo(d, t.id, { obs: e.target.value }))}
          />
        </label>

        <div className="flex flex-wrap gap-2 rounded-lg bg-white p-2 text-xs ring-1 ring-slate-200">
          <span className="text-slate-500">
            Valor {fmtMoeda(s.valor)} − pago {fmtMoeda(s.pago)} {s.ajustes >= 0 ? '+' : '−'} ajustes {fmtMoeda(Math.abs(s.ajustes))} = <b className="text-slate-800">{fmtMoeda(s.aberto)} em aberto</b> em {br(per.fim)}
          </span>
          {!zero(s.aberto) && s.aberto > 0 && (
            <button className="ml-auto font-semibold text-violet-700 hover:underline" onClick={() => setAjuste('novo')}>
              Baixar o saldo com ajuste
            </button>
          )}
        </div>

        {!sa && (
          <div className="flex flex-wrap gap-2">
            {!t.manual && (
              <button className="btn-ghost btn-sm" onClick={() => setJuntando(true)}>
                Juntar com outra nota
              </button>
            )}
            {(t.manual || (!creditos.length && !pagamentos.length)) && (
              <button
                className="btn-danger btn-sm"
                onClick={() => {
                  if (!confirm('Excluir esta nota? Os pagamentos vinculados voltam para "sem nota".')) return
                  mudar((d) => ({ ...d, lancs: d.lancs.map((l) => (l.tit === t.id ? { ...l, tit: undefined } : l)), titulos: d.titulos.filter((x) => x.id !== t.id) }))
                }}
              >
                <Trash2 className="h-3.5 w-3.5" /> Excluir nota
              </button>
            )}
          </div>
        )}
      </div>

      {vinculando && (
        <ModalVincularPagamento
          dados={dados}
          s={s}
          onClose={() => setVinculando(false)}
          onVincular={(ids) => {
            mudar((d) => ids.reduce((acc, id) => vincular(acc, id, t.id), d))
            setVinculando(false)
          }}
        />
      )}
      {ajuste && (
        <ModalAjuste
          dados={dados}
          inicial={ajuste === 'novo' ? null : ajuste}
          tipos={[...TIPOS_BAIXA, ...TIPOS_ACRESCIMO]}
          valorPadrao={s.aberto > 0 ? s.aberto : Math.abs(s.aberto)}
          tipoPadrao={s.aberto < 0 ? 'juros' : 'socio_pf'}
          dataPadrao={per.fim < new Date().toISOString().slice(0, 10) ? per.fim : new Date().toISOString().slice(0, 10)}
          referencia={`${t.nf ? `NF ${t.nf} — ` : ''}${t.forn}`}
          onClose={() => setAjuste(null)}
          onSalvar={(a) => {
            const lista = t.ajustes.some((x) => x.id === a.id) ? t.ajustes.map((x) => (x.id === a.id ? a : x)) : [...t.ajustes, a]
            mudar((d) => alterarTitulo(d, t.id, { ajustes: lista }))
            setAjuste(null)
          }}
        />
      )}
      {juntando && (
        <ModalJuntar
          dados={dados}
          t={t}
          onClose={() => setJuntando(false)}
          onJuntar={(outro) => {
            mudar((d) => juntarTitulos(d, t.id, outro))
            setJuntando(false)
          }}
        />
      )}
    </div>
  )
}

/** Pontuação de um pagamento para um título (para ordenar a lista de escolha). */
function pontuar(l: Lanc, s: SituacaoTitulo) {
  let p = 0
  const motivos: string[] = []
  if (nfNum(l.nf) && nfNum(l.nf) === nfNum(s.t.nf)) {
    p += 50
    motivos.push('mesma NF')
  }
  if (l.forn && s.t.forn && mesmoFornecedor(l.forn, s.t.forn)) {
    p += 30
    motivos.push('mesmo fornecedor')
  }
  if (zero(l.d - s.aberto)) {
    p += 35
    motivos.push('valor do saldo')
  } else if (s.parcelaPrevista && zero(l.d - s.parcelaPrevista)) {
    p += 30
    motivos.push('valor da parcela')
  } else if (zero(l.d - s.valor)) {
    p += 25
    motivos.push('valor da nota')
  }
  if (l.data < s.t.data) p -= 15
  return { p, motivos }
}

function ModalVincularPagamento({ dados, s, onClose, onVincular }: { dados: Dados; s: SituacaoTitulo; onClose: () => void; onVincular: (ids: string[]) => void }) {
  const [busca, setBusca] = useState('')
  const [todos, setTodos] = useState(false)
  const [marcados, setMarcados] = useState<string[]>([])
  const atual = situacoes(dados).find((x) => x.t.id === s.t.id) ?? s
  const lista = dados.lancs
    .filter((l) => l.d > 0 && !l.tit && !l.ajuste)
    .map((l) => ({ l, ...pontuar(l, atual) }))
    .filter((x) => casa(busca, x.l.hist, x.l.forn, x.l.nf, x.l.d.toFixed(2), br(x.l.data)))
    .filter((x) => todos || busca || x.p > 0)
    .sort((a, b) => b.p - a.p || a.l.data.localeCompare(b.l.data))
  const soma = r2(dados.lancs.filter((l) => marcados.includes(l.id)).reduce((t, l) => t + l.d, 0))
  return (
    <Modal
      title={atual.t.forma === 'parcelado' ? 'Colocar parcela' : 'Vincular pagamento'}
      subtitulo={`${atual.t.nf ? `NF ${atual.t.nf} — ` : ''}${atual.t.forn} · valor ${fmtMoeda(atual.valor)} · em aberto ${fmtMoeda(atual.aberto)}`}
      onClose={onClose}
      largura="max-w-4xl"
      footer={
        <>
          <span className="mr-auto self-center text-sm text-slate-600">
            {marcados.length} selecionado(s): <b>{fmtMoeda(soma)}</b> · saldo depois: <b>{fmtMoeda(r2(atual.aberto - soma))}</b>
          </span>
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" disabled={!marcados.length} onClick={() => onVincular(marcados)}>
            <Link2 className="h-4 w-4" /> Vincular
          </button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        <CampoBusca value={busca} onChange={setBusca} placeholder="Buscar pagamento por histórico, valor ou data" />
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          <input type="checkbox" checked={todos} onChange={(e) => setTodos(e.target.checked)} /> Mostrar todos os pagamentos sem nota
        </label>
      </div>
      <div className="max-h-[55vh] overflow-y-auto rounded-xl bg-white ring-1 ring-slate-200">
        <table className="w-full text-sm">
          <thead className="sticky top-0 border-b border-slate-200 bg-white">
            <tr>
              <th className="w-8" />
              <th className={th}>Data</th>
              <th className={th}>Histórico</th>
              <th className={`${th} text-right`}>Valor</th>
              <th className={th}>Por quê</th>
            </tr>
          </thead>
          <tbody>
            {lista.map(({ l, motivos }) => (
              <tr key={l.id} className="cursor-pointer border-b border-slate-100 hover:bg-slate-50" onClick={() => setMarcados((m) => (m.includes(l.id) ? m.filter((x) => x !== l.id) : [...m, l.id]))}>
                <td className="pl-2">
                  <input type="checkbox" readOnly checked={marcados.includes(l.id)} />
                </td>
                <td className={`${td} whitespace-nowrap`}>{br(l.data)}</td>
                <td className={td}>{l.hist}</td>
                <td className={num}>{fmtMoeda(l.d)}</td>
                <td className={`${td} text-xs text-emerald-700`}>{motivos.join(', ')}</td>
              </tr>
            ))}
            {!lista.length && (
              <tr>
                <td colSpan={5} className="py-6 text-center text-sm text-slate-400">
                  Nenhum pagamento sem nota parecido. Marque "Mostrar todos" ou busque pelo valor.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}

function ModalJuntar({ dados, t, onClose, onJuntar }: { dados: Dados; t: Titulo; onClose: () => void; onJuntar: (id: string) => void }) {
  const [busca, setBusca] = useState(t.nf || t.forn.split(' ')[0] || '')
  const lista = situacoes(dados)
    .filter((s) => s.existe && s.t.id !== t.id && s.t.id !== SALDO_ANTERIOR && !s.t.manual)
    .filter((s) => casa(busca, s.t.forn, s.t.nf, s.valor.toFixed(2)))
    .slice(0, 100)
  return (
    <Modal title="Juntar com outra nota" subtitulo="Os créditos, pagamentos e ajustes da nota escolhida passam para esta." onClose={onClose} largura="max-w-3xl">
      <CampoBusca value={busca} onChange={setBusca} />
      <div className="max-h-[50vh] overflow-y-auto rounded-xl bg-white ring-1 ring-slate-200">
        {lista.map((s) => (
          <button key={s.t.id} className="flex w-full cursor-pointer items-center gap-3 border-b border-slate-100 px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => onJuntar(s.t.id)}>
            <span className="w-20 text-slate-500">{br(s.t.data)}</span>
            <span className="flex-1">
              {s.t.forn} {s.t.nf && <span className="text-slate-500">· NF {s.t.nf}</span>}
            </span>
            <span className="tabular-nums">{fmtMoeda(s.valor)}</span>
          </button>
        ))}
      </div>
    </Modal>
  )
}

export function ModalAjuste({
  dados,
  inicial,
  tipos,
  valorPadrao,
  tipoPadrao,
  dataPadrao,
  referencia,
  onClose,
  onSalvar,
}: {
  dados: Dados
  inicial: Ajuste | null
  tipos: TipoAjuste[]
  valorPadrao: number
  tipoPadrao: TipoAjuste
  dataPadrao: string
  referencia: string
  onClose: () => void
  onSalvar: (a: Ajuste) => void
}) {
  const [tipo, setTipo] = useState<TipoAjuste>(inicial?.tipo ?? (tipos.includes(tipoPadrao) ? tipoPadrao : tipos[0]))
  const [valor, setValor] = useState((inicial?.valor ?? valorPadrao).toLocaleString('pt-BR', { minimumFractionDigits: 2 }))
  const [data, setData] = useState(inicial?.data ?? dataPadrao)
  const [contra, setContra] = useState(inicial?.contra ?? '')
  const [obs, setObs] = useState(inicial?.obs ?? '')
  const tp = TIPOS_AJUSTE[tipo]
  const v = lerNumeroBR(valor)
  const contraFinal = contra || contraDe(dados, tipo)
  return (
    <Modal
      title={inicial ? 'Editar ajuste' : 'Novo ajuste'}
      subtitulo={referencia}
      onClose={onClose}
      largura="max-w-2xl"
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn-primary"
            disabled={!v || v <= 0 || !data}
            onClick={() => onSalvar({ id: inicial?.id ?? novoId(), tipo, valor: r2(v!), data, contra: contra.trim(), obs: obs.trim() })}
          >
            Salvar ajuste
          </button>
        </>
      }
    >
      <div className="grid gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-600">Tipo</span>
          <select className="input cursor-pointer" value={tipo} onChange={(e) => setTipo(e.target.value as TipoAjuste)}>
            {tipos.some((t) => TIPOS_AJUSTE[t].efeito === -1) && (
              <optgroup label="Baixa a obrigação (sem pagamento pela conta)">
                {tipos
                  .filter((t) => TIPOS_AJUSTE[t].efeito === -1)
                  .map((t) => (
                    <option key={t} value={t}>
                      {TIPOS_AJUSTE[t].nome}
                    </option>
                  ))}
              </optgroup>
            )}
            {tipos.some((t) => TIPOS_AJUSTE[t].efeito === 1) && (
              <optgroup label="Aumenta a obrigação / reclassifica o pagamento">
                {tipos
                  .filter((t) => TIPOS_AJUSTE[t].efeito === 1)
                  .map((t) => (
                    <option key={t} value={t}>
                      {TIPOS_AJUSTE[t].nome}
                    </option>
                  ))}
              </optgroup>
            )}
          </select>
          <span className="mt-1 block text-xs text-slate-500">{tp.ajuda}</span>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Valor</span>
            <input className="input text-right" value={valor} onChange={(e) => setValor(e.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Data do ajuste</span>
            <input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} />
          </label>
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-600">Conta da contrapartida</span>
          <input className="input" value={contra} onChange={(e) => setContra(e.target.value)} placeholder={contraDe(dados, tipo) || 'Informe a conta'} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-600">Informação / justificativa</span>
          <textarea className="input min-h-[4rem]" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: Despesa paga no cartão PF do sócio João (fatura de março)" />
        </label>
        <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
          Lançamento sugerido: <b>D</b> {tp.efeito === -1 ? 'Fornecedores a pagar' : contraFinal || '(contrapartida)'} · <b>C</b> {tp.efeito === -1 ? contraFinal || '(contrapartida)' : 'Fornecedores a pagar'} ·{' '}
          <b>{v ? fmtMoeda(v) : '—'}</b>
        </div>
      </div>
    </Modal>
  )
}

export function ModalTituloManual({ per, onClose, onSalvar }: { per: Periodo; onClose: () => void; onSalvar: (t: Titulo) => void }) {
  const [anterior, setAnterior] = useState(false)
  const [forn, setForn] = useState('')
  const [nf, setNf] = useState('')
  const [data, setData] = useState(per.fim < new Date().toISOString().slice(0, 10) ? per.fim : new Date().toISOString().slice(0, 10))
  const [valor, setValor] = useState('')
  const [obs, setObs] = useState('')
  const v = lerNumeroBR(valor)
  return (
    <Modal
      title="Nota manual"
      subtitulo="Nota que não está no razão, ou detalhe do saldo anterior por fornecedor."
      onClose={onClose}
      largura="max-w-2xl"
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn-primary"
            disabled={!v || !forn.trim() || !data}
            onClick={() => onSalvar({ id: novoId(), forn: forn.trim().toUpperCase(), nf: nf.trim(), data, forma: 'avista', manual: { valor: r2(v!), anterior }, ajustes: [], obs: obs.trim() })}
          >
            Incluir
          </button>
        </>
      }
    >
      <div className="grid gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        <div className="flex flex-col gap-2 text-sm">
          <label className="flex items-start gap-2">
            <input type="radio" checked={!anterior} onChange={() => setAnterior(false)} className="mt-1" />
            <span>
              <b>Nota não lançada no razão</b> — entra no saldo que deve ficar e gera o ajuste de inclusão (D Estoque/Despesa · C Fornecedores).
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input type="radio" checked={anterior} onChange={() => setAnterior(true)} className="mt-1" />
            <span>
              <b>Detalhe do saldo anterior</b> — abre o saldo inicial por fornecedor/nota (sai do "saldo anterior não detalhado"), sem gerar ajuste.
            </span>
          </label>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Fornecedor</span>
            <input className="input" value={forn} onChange={(e) => setForn(e.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">NF</span>
            <input className="input" value={nf} onChange={(e) => setNf(e.target.value)} />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Data</span>
            <input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Valor</span>
            <input className="input text-right" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" />
          </label>
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-600">Informações</span>
          <textarea className="input min-h-[3.5rem]" value={obs} onChange={(e) => setObs(e.target.value)} />
        </label>
      </div>
    </Modal>
  )
}

// ================================================================ PAGAMENTOS

export type FiltroPag = 'pendentes' | 'periodo' | 'todos' | 'vinculados' | 'classificados'

export function AbaPagamentos({
  dados,
  per,
  sugestoes,
  filtro,
  onFiltro,
  mudar,
  onAuto,
}: {
  dados: Dados
  per: Periodo
  sugestoes: Sugestao[]
  filtro: FiltroPag
  onFiltro: (f: FiltroPag) => void
  mudar: Mudar
  onAuto: () => void
}) {
  const [busca, setBusca] = useState('')
  const [vincular_, setVincular] = useState<Lanc | null>(null)
  const [classificar, setClassificar] = useState<Lanc | null>(null)
  const [obsAberta, setObsAberta] = useState<string | null>(null)
  const sits = useMemo(() => situacoes(dados), [dados])
  const titPorId = useMemo(() => new Map(sits.map((s) => [s.t.id, s])), [sits])
  const sugPorLanc = useMemo(() => new Map(sugestoes.map((s) => [s.lanc, s])), [sugestoes])
  const lista = dados.lancs
    .filter((l) => l.d > 0)
    .filter((l) => {
      if (filtro === 'pendentes') return !l.tit && !l.ajuste && l.data <= per.fim
      if (filtro === 'periodo') return l.data >= per.ini && l.data <= per.fim
      if (filtro === 'vinculados') return !!l.tit && l.data >= per.ini && l.data <= per.fim
      if (filtro === 'classificados') return !!l.ajuste && l.data <= per.fim
      return l.data <= per.fim
    })
    .filter((l) => casa(busca, l.hist, l.forn, l.nf, l.d.toFixed(2), br(l.data), l.obs))
  const fortes = sugestoes.filter((s) => s.forte).length
  const comSug = lista.filter((l) => sugPorLanc.has(l.id))

  const recusar = (s: Sugestao) => mudar((d) => ({ ...d, recusados: [...(d.recusados ?? []), `${s.lanc}>${s.tit}`] }))
  const setObs = (id: string, obs: string) => mudar((d) => ({ ...d, lancs: d.lancs.map((l) => (l.id === id ? { ...l, obs } : l)) }))

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select className="input w-auto cursor-pointer py-1.5" value={filtro} onChange={(e) => onFiltro(e.target.value as FiltroPag)}>
          <option value="pendentes">Sem nota até o fim do período</option>
          <option value="periodo">Todos do período</option>
          <option value="vinculados">Vinculados no período</option>
          <option value="classificados">Classificados (ajustes)</option>
          <option value="todos">Todos até o fim do período</option>
        </select>
        <CampoBusca value={busca} onChange={setBusca} />
        {fortes > 0 && (
          <button className="btn-primary btn-sm" onClick={onAuto}>
            <Sparkles className="h-4 w-4" /> Conciliar automaticamente ({fortes})
          </button>
        )}
        {comSug.length > 0 && (
          <button className="btn-secondary btn-sm" onClick={() => mudar((d) => comSug.reduce((acc, l) => vincular(acc, l.id, sugPorLanc.get(l.id)!.tit), d))}>
            Aceitar as {comSug.length} sugestões da lista
          </button>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200">
            <tr>
              <th className={th}>Data</th>
              <th className={th}>Histórico</th>
              <th className={`${th} text-right`}>Valor</th>
              <th className={th}>Nota / classificação</th>
              <th className={`${th} w-44`} />
            </tr>
          </thead>
          <tbody>
            {lista.map((l) => {
              const t = l.tit ? titPorId.get(l.tit) : undefined
              const sug = !l.tit && !l.ajuste ? sugPorLanc.get(l.id) : undefined
              const ts = sug ? titPorId.get(sug.tit) : undefined
              return (
                <Fragment key={l.id}>
                  <tr className="border-b border-slate-100 hover:bg-slate-50">
                    <td className={`${td} whitespace-nowrap`}>{br(l.data)}</td>
                    <td className={td}>
                      {l.hist}
                      {l.obs && obsAberta !== l.id && (
                        <div className="flex items-center gap-1 text-xs text-slate-500">
                          <MessageSquareText className="h-3 w-3" /> {l.obs}
                        </div>
                      )}
                    </td>
                    <td className={num}>{fmtMoeda(l.d)}</td>
                    <td className={td}>
                      {t && (
                        <span className="text-xs">
                          <span className="font-semibold text-emerald-700">{t.t.id === SALDO_ANTERIOR ? 'Saldo anterior' : `${t.t.nf ? `NF ${t.t.nf} · ` : ''}${t.t.forn}`}</span>
                          {t.t.forma === 'parcelado' && <span className="text-slate-500"> · parcela {t.pagamentos.findIndex((p) => p.id === l.id) + 1}</span>}
                        </span>
                      )}
                      {l.ajuste && (
                        <span className="text-xs font-semibold text-violet-700">
                          <Tag className="mr-1 inline h-3 w-3" />
                          {TIPOS_AJUSTE[l.ajuste.tipo].nome}
                        </span>
                      )}
                      {sug && ts && (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className={`rounded-full px-2 py-0.5 font-semibold ${sug.forte ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>Sugestão</span>
                          <span>
                            {ts.t.nf ? `NF ${ts.t.nf} · ` : ''}
                            {ts.t.forn} ({fmtMoeda(ts.aberto)} em aberto) — <i className="text-slate-500">{sug.motivo}</i>
                          </span>
                          <button className="font-semibold text-emerald-700 hover:underline" onClick={() => mudar((d) => vincular(d, l.id, sug.tit))}>
                            aceitar
                          </button>
                          <button className="text-slate-400 hover:text-rose-600 hover:underline" onClick={() => recusar(sug)}>
                            recusar
                          </button>
                        </div>
                      )}
                      {!t && !l.ajuste && !sug && <span className="text-xs font-semibold text-rose-600">Sem nota</span>}
                    </td>
                    <td className={`${td} text-right whitespace-nowrap`}>
                      {!l.tit && !l.ajuste && (
                        <>
                          <button className="btn-ghost btn-sm" onClick={() => setVincular(l)} title="Vincular a uma nota">
                            <Link2 className="h-3.5 w-3.5" /> Nota
                          </button>
                          <button className="btn-ghost btn-sm" onClick={() => setClassificar(l)} title="Adiantamento, juros, outra natureza...">
                            <Tag className="h-3.5 w-3.5" /> Classificar
                          </button>
                        </>
                      )}
                      {(l.tit || l.ajuste) && (
                        <button
                          className="btn-ghost btn-sm"
                          onClick={() => mudar((d) => (l.tit ? desvincular(d, l.id) : { ...d, lancs: d.lancs.map((x) => (x.id === l.id ? { ...x, ajuste: undefined } : x)) }))}
                        >
                          <Unlink className="h-3.5 w-3.5" /> Desfazer
                        </button>
                      )}
                      <button className="icon-btn h-7 w-7" title="Anotação" onClick={() => setObsAberta(obsAberta === l.id ? null : l.id)}>
                        <MessageSquareText className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                  {obsAberta === l.id && (
                    <tr className="border-b border-slate-100 bg-slate-50">
                      <td />
                      <td colSpan={4} className="py-2 pr-2">
                        <input
                          autoFocus
                          className="input py-1.5"
                          defaultValue={l.obs ?? ''}
                          placeholder="Ex.: pago pelo sócio; boleto de duas notas; aguardando nota do fornecedor..."
                          onBlur={(e) => {
                            if (e.target.value !== (l.obs ?? '')) setObs(l.id, e.target.value)
                            setObsAberta(null)
                          }}
                          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
            {!lista.length && (
              <tr>
                <td colSpan={5} className="py-8 text-center text-sm text-slate-400">
                  {filtro === 'pendentes' ? 'Todos os pagamentos até o fim do período estão vinculados ou classificados.' : 'Nenhum pagamento neste filtro.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {vincular_ && (
        <ModalVincularNota
          dados={dados}
          lanc={vincular_}
          onClose={() => setVincular(null)}
          onVincular={(tit) => {
            mudar((d) => vincular(d, vincular_.id, tit))
            setVincular(null)
          }}
        />
      )}
      {classificar && (
        <ModalAjuste
          dados={dados}
          inicial={classificar.ajuste ?? null}
          tipos={TIPOS_ACRESCIMO}
          valorPadrao={classificar.d}
          tipoPadrao="adiantamento"
          dataPadrao={classificar.data}
          referencia={`${br(classificar.data)} · ${classificar.hist} · ${fmtMoeda(classificar.d)}`}
          onClose={() => setClassificar(null)}
          onSalvar={(a) => {
            mudar((d) => ({ ...d, lancs: d.lancs.map((x) => (x.id === classificar.id ? { ...x, ajuste: a } : x)) }))
            setClassificar(null)
          }}
        />
      )}
    </div>
  )
}

function ModalVincularNota({ dados, lanc, onClose, onVincular }: { dados: Dados; lanc: Lanc; onClose: () => void; onVincular: (tit: string) => void }) {
  const [busca, setBusca] = useState('')
  const [quitadas, setQuitadas] = useState(false)
  const lista = situacoes(dados)
    .filter((s) => s.existe && (quitadas || s.aberto > 0.005))
    .map((s) => ({ s, ...pontuar(lanc, s) }))
    .filter((x) => casa(busca, x.s.t.forn, x.s.t.nf, x.s.valor.toFixed(2), x.s.aberto.toFixed(2)))
    .sort((a, b) => b.p - a.p || a.s.t.data.localeCompare(b.s.t.data))
    .slice(0, 200)
  return (
    <Modal title="Vincular pagamento a uma nota" subtitulo={`${br(lanc.data)} · ${lanc.hist} · ${fmtMoeda(lanc.d)}`} onClose={onClose} largura="max-w-4xl">
      <div className="flex flex-wrap items-center gap-3">
        <CampoBusca value={busca} onChange={setBusca} placeholder="Buscar nota por fornecedor, NF ou valor" />
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          <input type="checkbox" checked={quitadas} onChange={(e) => setQuitadas(e.target.checked)} /> Incluir notas quitadas
        </label>
      </div>
      <div className="max-h-[55vh] overflow-y-auto rounded-xl bg-white ring-1 ring-slate-200">
        <table className="w-full text-sm">
          <thead className="sticky top-0 border-b border-slate-200 bg-white">
            <tr>
              <th className={th}>Data</th>
              <th className={th}>Fornecedor</th>
              <th className={th}>NF</th>
              <th className={`${th} text-right`}>Valor</th>
              <th className={`${th} text-right`}>Em aberto</th>
              <th className={th}>Por quê</th>
            </tr>
          </thead>
          <tbody>
            {lista.map(({ s, motivos }) => (
              <tr key={s.t.id} className="cursor-pointer border-b border-slate-100 hover:bg-brand-50" onClick={() => onVincular(s.t.id)}>
                <td className={`${td} whitespace-nowrap`}>{br(s.t.data)}</td>
                <td className={td}>{s.t.forn || <i className="text-slate-400">sem fornecedor</i>}</td>
                <td className={td}>{s.t.nf}</td>
                <td className={num}>{fmtMoeda(s.valor)}</td>
                <td className={num}>{fmtMoeda(s.aberto)}</td>
                <td className={`${td} text-xs text-emerald-700`}>{motivos.join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}

// ================================================================ COMPOSIÇÃO

export function AbaComposicao({ dados, per }: { dados: Dados; per: Periodo }) {
  const [aberto, setAberto] = useState<string | null>(null)
  const [busca, setBusca] = useState('')
  const grupos = useMemo(() => composicao(dados, per.fim), [dados, per.fim])
  const lista = grupos.filter((g) => casa(busca, g.forn, ...g.titulos.map((t) => t.t.nf)))
  const total = r2(grupos.reduce((s, g) => s + g.aberto, 0))
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <CampoBusca value={busca} onChange={setBusca} placeholder="Buscar fornecedor ou NF" />
        <span className="text-sm text-slate-600">
          Saldo que deve ficar em {br(per.fim)}: <b>{fmtMoeda(total)}</b> · {grupos.length} fornecedor(es)
        </span>
      </div>
      <table className="w-full text-sm">
        <thead className="border-b border-slate-200">
          <tr>
            <th className="w-6" />
            <th className={th}>Fornecedor</th>
            <th className={`${th} text-right`}>Notas</th>
            <th className={`${th} text-right`}>Em aberto</th>
            <th className={`${th} text-right`}>% do saldo</th>
          </tr>
        </thead>
        <tbody>
          {lista.map((g) => {
            const ab = aberto === g.forn
            return (
              <Fragment key={g.forn}>
                <tr className="cursor-pointer border-b border-slate-100 hover:bg-slate-50" onClick={() => setAberto(ab ? null : g.forn)}>
                  <td className="pl-1 text-slate-400">{ab ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</td>
                  <td className={`${td} font-medium`}>{g.forn}</td>
                  <td className={num}>{g.titulos.length}</td>
                  <td className={`${num} font-semibold ${g.aberto < 0 ? 'text-rose-600' : ''}`}>{fmtMoeda(g.aberto)}</td>
                  <td className={num}>{total ? `${((g.aberto / total) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : '—'}</td>
                </tr>
                {ab &&
                  g.titulos.map((s) => (
                    <tr key={s.t.id} className="border-b border-slate-100 bg-slate-50/60 text-xs">
                      <td />
                      <td className={td}>
                        {br(s.t.data)} {s.t.nf && `· NF ${s.t.nf}`} {s.t.obs && <span className="text-slate-500">· {s.t.obs}</span>}
                      </td>
                      <td className={num}>
                        {fmtMoeda(s.valor)} − {fmtMoeda(s.pago)}
                      </td>
                      <td className={num}>{fmtMoeda(s.aberto)}</td>
                      <td className={td}>
                        <Selo status={s.status} />
                      </td>
                    </tr>
                  ))}
              </Fragment>
            )
          })}
        </tbody>
        <tfoot className="border-t-2 border-slate-200 font-semibold">
          <tr>
            <td colSpan={3} className="px-2 py-2 text-right text-xs text-slate-500 uppercase">
              Saldo que deve ficar na conta
            </td>
            <td className={num}>{fmtMoeda(total)}</td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

// ================================================================ AJUSTES

export function AbaAjustes({ dados, res, per, conta, mudar }: { dados: Dados; res: Resumo; per: Periodo; conta: string; mudar: Mudar }) {
  const [acumulado, setAcumulado] = useState(false)
  const [contas, setContas] = useState(false)
  const linhas = acumulado ? res.ajustesAte : res.ajustesPeriodo
  const total = r2(linhas.reduce((s, a) => s + a.efeito * a.valor, 0))
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="flex rounded-lg bg-slate-100 p-0.5">
          <button className={`cursor-pointer rounded-md px-3 py-1 text-xs font-semibold ${!acumulado ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500'}`} onClick={() => setAcumulado(false)}>
            Do período ({res.ajustesPeriodo.length})
          </button>
          <button className={`cursor-pointer rounded-md px-3 py-1 text-xs font-semibold ${acumulado ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500'}`} onClick={() => setAcumulado(true)}>
            Todos até {br(per.fim)} ({res.ajustesAte.length})
          </button>
        </div>
        <button className="btn-ghost btn-sm" onClick={() => setContas((c) => !c)}>
          Contas padrão das contrapartidas
        </button>
        <span className="text-xs text-slate-500">
          Efeito na conta {conta}: <b className={total < 0 ? 'text-rose-600' : 'text-emerald-700'}>{fmtMoeda(total)}</b>
        </span>
      </div>
      {contas && (
        <div className="mb-4 grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-2">
          {(Object.keys(TIPOS_AJUSTE) as TipoAjuste[]).map((t) => (
            <label key={t} className="block text-xs">
              <span className="mb-0.5 block font-semibold text-slate-600">{TIPOS_AJUSTE[t].nome}</span>
              <input
                className="input py-1.5"
                defaultValue={dados.contas[t] ?? ''}
                placeholder={TIPOS_AJUSTE[t].contra || 'Informe a conta'}
                onBlur={(e) => e.target.value.trim() !== (dados.contas[t] ?? '') && mudar((d) => ({ ...d, contas: { ...d.contas, [t]: e.target.value.trim() } }))}
              />
            </label>
          ))}
          <p className="text-xs text-slate-500 sm:col-span-2">Use o código/nome da conta do plano de contas da empresa (ex.: "2.1.5.01 - Conta corrente sócio João"). Vale para os ajustes que não têm conta própria.</p>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200">
            <tr>
              <th className={th}>Data</th>
              <th className={th}>Histórico</th>
              <th className={th}>Débito</th>
              <th className={th}>Crédito</th>
              <th className={`${th} text-right`}>Valor</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((a) => (
              <tr key={a.id} className="border-b border-slate-100">
                <td className={`${td} whitespace-nowrap`}>{br(a.data)}</td>
                <td className={td}>
                  {a.descricao}
                  {a.obs && <div className="text-xs text-slate-500">{a.obs}</div>}
                </td>
                <td className={`${td} text-xs`}>{a.debito}</td>
                <td className={`${td} text-xs`}>{a.credito}</td>
                <td className={num}>{fmtMoeda(a.valor)}</td>
              </tr>
            ))}
            {!linhas.length && (
              <tr>
                <td colSpan={5} className="py-8 text-center text-sm text-slate-400">
                  Nenhum ajuste. Registre na nota (aba Notas → Ajuste) ou classifique o pagamento sem nota (aba Pagamentos → Classificar).
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Depois de contabilizar os ajustes e importar o razão de novo, vincule a linha do ajuste lançado à nota (como pagamento) e exclua o ajuste daqui, para não contar duas vezes.
      </p>
    </div>
  )
}

// ================================================================ EVOLUÇÃO

export function AbaEvolucao({ dados, per, conta, onPeriodo }: { dados: Dados; per: Periodo; conta: string; onPeriodo: (p: Periodo) => void }) {
  const linhas = useMemo(() => periodosDoAno(per.tipo, per.ano).map((p) => ({ p, r: resumir(dados, p.ini, p.fim, conta) })), [dados, per.tipo, per.ano, conta])
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-slate-200">
          <tr>
            <th className={th}>Período</th>
            <th className={`${th} text-right`}>Saldo anterior</th>
            <th className={`${th} text-right`}>(+) Notas</th>
            <th className={`${th} text-right`}>(−) Pagamentos</th>
            <th className={`${th} text-right`}>Saldo contábil</th>
            <th className={`${th} text-right`}>Ajustes acum.</th>
            <th className={`${th} text-right`}>Deve ficar</th>
            <th className={`${th} text-right`}>Diferença</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map(({ p, r }) => (
            <tr key={p.n} className={`cursor-pointer border-b border-slate-100 hover:bg-slate-50 ${p.n === per.n ? 'bg-brand-50/60 font-semibold' : ''}`} onClick={() => onPeriodo(p)}>
              <td className={`${td} whitespace-nowrap`}>{p.curto}</td>
              <td className={num}>{fmtMoeda(r.saldoAnterior)}</td>
              <td className={num}>{fmtMoeda(r.creditos)}</td>
              <td className={num}>{fmtMoeda(r.debitos)}</td>
              <td className={num}>{fmtMoeda(r.saldoContabil)}</td>
              <td className={num}>{fmtMoeda(r.ajustesAcum)}</td>
              <td className={`${num} text-brand-700`}>{fmtMoeda(r.deveFicar)}</td>
              <td className={`${num} ${zero(r.diferenca) ? 'text-emerald-600' : 'text-rose-600'}`}>{zero(r.diferenca) ? 'OK' : fmtMoeda(r.diferenca)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-slate-500">Clique em um período para abri-lo. A diferença é o valor dos pagamentos ainda sem nota até o fim do período.</p>
    </div>
  )
}

// ================================================================ RAZÃO

export function AbaRazao({ dados, per, mudar }: { dados: Dados; per: Periodo; mudar: Mudar }) {
  const [busca, setBusca] = useState('')
  const [todos, setTodos] = useState(false)
  const lista = dados.lancs.filter((l) => (todos || (l.data >= per.ini && l.data <= per.fim)) && casa(busca, l.hist, l.forn, l.nf, (l.d || l.c).toFixed(2), br(l.data), l.obs))
  const editar = (l: Lanc, p: Partial<Lanc>) =>
    mudar((d) => {
      let novo: Dados = { ...d, lancs: d.lancs.map((x) => (x.id === l.id ? { ...x, ...p } : x)) }
      // crédito único da nota: a nota acompanha a correção
      if (l.c > 0 && l.tit && d.lancs.filter((x) => x.tit === l.tit && x.c > 0).length === 1)
        novo = { ...novo, titulos: novo.titulos.map((t) => (t.id === l.tit ? { ...t, ...(p.forn !== undefined ? { forn: p.forn } : {}), ...(p.nf !== undefined ? { nf: p.nf } : {}) } : t)) }
      return novo
    })
  const si = dados.saldoInicial && (todos || dados.saldoInicial.data < per.ini) ? dados.saldoInicial.valor : 0
  let saldo = todos ? si : r2(si + dados.lancs.filter((l) => l.data < per.ini).reduce((s, l) => s + l.c - l.d, 0))
  const linhas = busca ? lista.map((l) => ({ l, saldo: null as number | null })) : lista.map((l) => ({ l, saldo: (saldo = r2(saldo + l.c - l.d)) }))
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <CampoBusca value={busca} onChange={setBusca} />
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          <input type="checkbox" checked={todos} onChange={(e) => setTodos(e.target.checked)} /> Todos os períodos
        </label>
        <span className="text-xs text-slate-400">Corrija o fornecedor e a NF lidos do histórico clicando no campo.</span>
      </div>
      <div className="max-h-[70vh] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 border-b border-slate-200 bg-white">
            <tr>
              <th className={th}>Data</th>
              <th className={th}>Histórico</th>
              <th className={th}>Fornecedor</th>
              <th className={th}>NF</th>
              <th className={`${th} text-right`}>Débito</th>
              <th className={`${th} text-right`}>Crédito</th>
              <th className={`${th} text-right`}>Saldo</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map(({ l, saldo: s }) => (
              <tr key={l.id} className="border-b border-slate-100">
                <td className={`${td} whitespace-nowrap`}>{br(l.data)}</td>
                <td className={`${td} text-xs`}>{l.hist}</td>
                <td className={td}>
                  <input className="w-full min-w-[10rem] rounded border border-transparent bg-transparent px-1 py-0.5 text-xs hover:border-slate-200 focus:border-brand-400 focus:bg-white" defaultValue={l.forn} onBlur={(e) => e.target.value.toUpperCase() !== l.forn && editar(l, { forn: e.target.value.trim().toUpperCase() })} />
                </td>
                <td className={td}>
                  <input className="w-20 rounded border border-transparent bg-transparent px-1 py-0.5 text-xs hover:border-slate-200 focus:border-brand-400 focus:bg-white" defaultValue={l.nf} onBlur={(e) => e.target.value !== l.nf && editar(l, { nf: e.target.value.trim() })} />
                </td>
                <td className={num}>{l.d ? fmtMoeda(l.d) : ''}</td>
                <td className={num}>{l.c ? fmtMoeda(l.c) : ''}</td>
                <td className={`${num} text-slate-500`}>{s === null ? '' : fmtMoeda(s)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl bg-slate-50 p-3">
          <div className="mb-2 text-xs font-bold text-slate-600 uppercase">Saldo inicial da conta</div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="block text-xs">
              <span className="mb-0.5 block text-slate-500">Em</span>
              <input type="date" className="input py-1.5" defaultValue={dados.saldoInicial?.data ?? ''} key={`d${dados.saldoInicial?.data}`} onBlur={(e) => e.target.value && mudar((d) => ({ ...d, saldoInicial: { data: e.target.value, valor: d.saldoInicial?.valor ?? 0 } }))} />
            </label>
            <label className="block text-xs">
              <span className="mb-0.5 block text-slate-500">Valor (credor = positivo)</span>
              <input
                className="input py-1.5 text-right"
                key={`v${dados.saldoInicial?.valor}`}
                defaultValue={dados.saldoInicial ? dados.saldoInicial.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : ''}
                onBlur={(e) => {
                  const v = lerNumeroBR(e.target.value)
                  if (v === null) return
                  mudar((d) => ({ ...d, saldoInicial: { data: d.saldoInicial?.data ?? (d.lancs[0] ? `${d.lancs[0].data.slice(0, 8)}01` : per.ini), valor: r2(v) } }))
                }}
              />
            </label>
            {dados.saldoInicial && (
              <button className="icon-btn" title="Remover saldo inicial" onClick={() => mudar((d) => ({ ...d, saldoInicial: null }))}>
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <p className="mt-2 text-xs text-slate-500">Vem do "Saldo anterior" do primeiro razão importado. Para abrir esse saldo por fornecedor, use "Nota manual → Detalhe do saldo anterior".</p>
        </div>
        <div className="rounded-xl bg-slate-50 p-3">
          <div className="mb-2 text-xs font-bold text-slate-600 uppercase">Arquivos importados</div>
          {dados.arquivos.map((a) => (
            <div key={a.id} className="flex items-center gap-2 border-b border-slate-200 py-1 text-xs">
              <span className="flex-1 truncate" title={a.nome}>
                {a.nome}
              </span>
              <span className="text-slate-500">
                {br(a.inicio)} a {br(a.fim)} · {a.novos}/{a.lancs} novos
              </span>
              <button
                className="icon-btn h-6 w-6"
                title="Remover o arquivo e os lançamentos que vieram dele"
                onClick={() => confirm(`Remover "${a.nome}" e os ${a.novos} lançamento(s) que vieram dele? Os vínculos desses lançamentos se perdem.`) && mudar((d) => removerArquivo(d, a.id))}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {!dados.arquivos.length && <p className="text-xs text-slate-400">Nenhum.</p>}
        </div>
      </div>
    </div>
  )
}

// ================================================================ BASE NORMATIVA

const NORMAS: { titulo: string; texto: string; link: string }[] = [
  {
    titulo: 'Lei nº 6.404/1976 — art. 177 e art. 184',
    texto: 'Art. 177: escrituração mantida em registros permanentes, com observância dos princípios contábeis e do regime de competência. Art. 184: no balanço, as obrigações são registradas pelo valor atualizado até a data do balanço.',
    link: 'https://www.planalto.gov.br/ccivil_03/leis/l6404consol.htm',
  },
  {
    titulo: 'Código Civil (Lei nº 10.406/2002) — arts. 1.179 a 1.195',
    texto: 'Obrigação de manter escrituração uniforme, com base na documentação, e de levantar anualmente o balanço patrimonial e o de resultado.',
    link: 'https://www.planalto.gov.br/ccivil_03/leis/2002/l10406compilada.htm',
  },
  {
    titulo: 'NBC ITG 2000 (R1) — Escrituração Contábil',
    texto: 'A escrituração deve ser feita com base em documentos que comprovem os atos e fatos, em ordem cronológica, e os saldos das contas devem ser passíveis de verificação (conciliação) a qualquer tempo.',
    link: 'https://cfc.org.br/tecnica/normas-brasileiras-de-contabilidade/normas-completas/',
  },
  {
    titulo: 'NBC TG Estrutura Conceitual (CPC 00 R2)',
    texto: 'Passivo é obrigação presente de transferir recurso econômico como resultado de eventos passados; a informação deve representar fidedignamente o saldo das obrigações.',
    link: 'https://www.cpc.org.br/CPC/Documentos-Emitidos/Pronunciamentos/Pronunciamento?Id=80',
  },
  {
    titulo: 'Decreto nº 9.580/2018 (RIR/2018) — art. 311',
    texto: 'Dedutibilidade das despesas operacionais (necessárias, usuais e normais). Despesa da empresa paga pelo sócio com recursos próprios deve ser comprovada com documento em nome da empresa e registrada contra a conta corrente/empréstimo do sócio.',
    link: 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/decreto/d9580.htm',
  },
  {
    titulo: 'Decreto nº 6.306/2007 (Regulamento do IOF) — art. 7º e art. 13',
    texto: 'Operações de crédito entre pessoa jurídica e pessoa física (mútuo), inclusive saldos de conta corrente com sócios, podem sofrer incidência de IOF. Avalie quando a empresa deve ao sócio ou o sócio deve à empresa.',
    link: 'https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2007/decreto/d6306.htm',
  },
]

export function AbaBase() {
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">Fundamentos para a conciliação da conta de fornecedores e para os ajustes mais comuns. Consulte o texto integral nos links.</p>
      {NORMAS.map((n) => (
        <div key={n.titulo} className="rounded-xl border border-slate-200 p-3">
          <a href={n.link} target="_blank" rel="noreferrer" className="text-sm font-bold text-brand-700 hover:underline">
            {n.titulo}
          </a>
          <p className="mt-1 text-sm text-slate-600">{n.texto}</p>
        </div>
      ))}
    </div>
  )
}
