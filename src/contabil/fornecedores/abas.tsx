import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, FileSpreadsheet, FileText, Link2, MessageSquareText, Pencil, Plus, Search, Sparkles, Tag, Trash2, Unlink, X } from 'lucide-react'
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
  planoGrupo,
  conciliarEmGrupo,
  type ParteGrupo,
  partesDe,
  CONTRA_MANUAL,
  adicionarPagamentoManual,
  definirParte,
  editarPagamentoManual,
  removerLancamentos,
  restante,
  livre,
  partesPorTitulo,
  tirarDoRateio,
  mesmoFornecedor,
  nfNum,
  novoId,
  periodo,
  periodoLivre,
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
  type ResumoConciliacao,
  type SituacaoTitulo,
  type Sugestao,
  type TipoAjuste,
  type Titulo,
} from './conciliacao'
import { fmtMoeda } from '../cmv/util'
import { comoFoi, motivo, refNota } from './textos'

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

const STATUS: Record<SituacaoTitulo['status'], { nome: string; cor: string; barra: string }> = {
  aberto: { nome: 'Sem pagamento', cor: 'bg-amber-50 text-amber-700 ring-amber-200', barra: 'border-l-amber-400' },
  parcial: { nome: 'Pago em parte', cor: 'bg-sky-50 text-sky-700 ring-sky-200', barra: 'border-l-sky-400' },
  quitado: { nome: 'Conciliada', cor: 'bg-emerald-50 text-emerald-700 ring-emerald-200', barra: 'border-l-emerald-500' },
  pago_maior: { nome: 'Pago a maior', cor: 'bg-rose-50 text-rose-700 ring-rose-200', barra: 'border-l-rose-500' },
}

function Selo({ status }: { status: SituacaoTitulo['status'] }) {
  return <span className={`rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold whitespace-nowrap ring-1 ring-inset ${STATUS[status].cor}`}>{STATUS[status].nome}</span>
}

// ================================================================ RESUMO DO PERÍODO

export function AbaResumo({
  rc,
  res,
  per,
  onAba,
  onAuto,
  fortes,
}: {
  rc: ResumoConciliacao
  res: Resumo
  per: Periodo
  onAba: (a: 'abertas' | 'conciliadas' | 'pagamentos' | 'ajustes') => void
  onAuto: () => void
  fortes: number
}) {
  const totConc = r2(rc.conciliadas.reduce((t, s) => t + s.valor, 0))
  const totAberto = r2(rc.naoConciliadas.reduce((t, s) => t + s.aberto, 0))
  const MAX = 8
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700">
        <b className="text-slate-800">Como conciliar:</b>
        <span>
          <b className="text-brand-700">1.</b> {fortes ? (
            <button className="font-semibold text-brand-700 hover:underline" onClick={onAuto}>
              Conciliar automaticamente ({fortes})
            </button>
          ) : (
            'Conciliação automática feita'
          )}
        </span>
        <span>
          <b className="text-brand-700">2.</b> Em <b>Não conciliadas</b>, abra a nota e adicione o(s) pagamento(s)
        </span>
        <span>
          <b className="text-brand-700">3.</b> Em <b>Pagamentos sem nota</b>, vincule a uma ou mais notas, ou classifique
        </span>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Painel
          cor="emerald"
          titulo="Conciliadas no período"
          sub={`${rc.conciliadas.length} nota(s) · ${fmtMoeda(totConc)}`}
          vazio="Nenhuma nota conciliada no período ainda."
          mais={rc.conciliadas.length > MAX ? () => onAba('conciliadas') : undefined}
        >
          {rc.conciliadas.slice(0, MAX).map((s) => (
            <LinhaPainel key={s.t.id} data={s.t.data} titulo={refNota(s)} detalhe={comoFoi(s)} valor={s.valor} />
          ))}
        </Painel>
        <Painel
          cor="amber"
          titulo="Não conciliadas (em aberto no fim do período)"
          sub={`${rc.naoConciliadas.length} nota(s) · saldo ${fmtMoeda(totAberto)}`}
          vazio="Todas as notas estão conciliadas."
          mais={rc.naoConciliadas.length ? () => onAba('abertas') : undefined}
          maisTexto="Abrir para conciliar →"
        >
          {rc.naoConciliadas.slice(0, MAX).map((s) => (
            <LinhaPainel key={s.t.id} data={s.t.data} titulo={refNota(s)} detalhe={motivo(s)} valor={s.aberto} alerta={s.status === 'pago_maior'} />
          ))}
        </Painel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Painel
          cor="rose"
          titulo="Pagamentos do período sem nota"
          sub={`${rc.pagamentosPeriodo.semNota.length} de ${rc.pagamentosPeriodo.total} pagamento(s) · ${fmtMoeda(rc.pagamentosPeriodo.valorSemNota)}`}
          vazio="Todos os pagamentos do período têm nota ou classificação."
          mais={rc.pagamentosPeriodo.semNota.length ? () => onAba('pagamentos') : undefined}
          maisTexto="Vincular ou classificar →"
        >
          {rc.pagamentosPeriodo.semNota.slice(0, MAX).map((l) => (
            <LinhaPainel key={l.id} data={l.data} titulo={l.hist} detalhe={l.forn || ''} valor={l.d} />
          ))}
        </Painel>
        <Painel
          cor="violet"
          titulo="Ajustes a lançar no período"
          sub={`${res.ajustesPeriodo.length} ajuste(s) · efeito ${fmtMoeda(r2(res.ajustesPeriodo.reduce((t, a) => t + a.efeito * a.valor, 0)))}`}
          vazio="Nenhum ajuste no período."
          mais={res.ajustesPeriodo.length ? () => onAba('ajustes') : undefined}
          maisTexto="Ver lançamentos →"
        >
          {res.ajustesPeriodo.slice(0, MAX).map((a) => (
            <LinhaPainel key={a.id} data={a.data} titulo={a.descricao} detalhe={`D ${a.debito} · C ${a.credito}${a.obs ? ` — ${a.obs}` : ''}`} valor={a.valor} />
          ))}
        </Painel>
      </div>
      <p className="text-xs text-slate-400">
        {per.rotulo}: "conciliadas no período" são as notas pagas (ou baixadas) que tiveram lançamento, pagamento ou ajuste no período. "Não conciliadas" é tudo o que está em aberto em {br(per.fim)} —
        inclusive notas de meses anteriores.
      </p>
    </div>
  )
}

const CORES_PAINEL = {
  emerald: { borda: 'border-t-emerald-500', icone: 'bg-emerald-500', titulo: 'text-emerald-800' },
  amber: { borda: 'border-t-amber-500', icone: 'bg-amber-500', titulo: 'text-amber-800' },
  rose: { borda: 'border-t-rose-500', icone: 'bg-rose-500', titulo: 'text-rose-800' },
  violet: { borda: 'border-t-violet-500', icone: 'bg-violet-500', titulo: 'text-violet-800' },
}

function Painel({
  cor,
  titulo,
  sub,
  vazio,
  mais,
  maisTexto = 'Ver todas →',
  children,
}: {
  cor: keyof typeof CORES_PAINEL
  titulo: string
  sub: string
  vazio: string
  mais?: () => void
  maisTexto?: string
  children: ReactNode
}) {
  const c = CORES_PAINEL[cor]
  const itens = Array.isArray(children) ? children.length : children ? 1 : 0
  return (
    <div className={`rounded-xl border border-t-4 border-slate-200 bg-white ${c.borda}`}>
      <div className="flex items-start gap-2 px-4 pt-3 pb-2">
        <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${c.icone}`} />
        <div className="min-w-0 flex-1">
          <div className={`text-sm font-bold ${c.titulo}`}>{titulo}</div>
          <div className="text-xs text-slate-500">{sub}</div>
        </div>
        {mais && (
          <button className="shrink-0 text-xs font-semibold text-brand-700 hover:underline" onClick={mais}>
            {maisTexto}
          </button>
        )}
      </div>
      <div className="divide-y divide-slate-100 px-4 pb-2">{itens ? children : <p className="py-3 text-sm text-slate-400">{vazio}</p>}</div>
    </div>
  )
}

function LinhaPainel({ data, titulo, detalhe, valor, alerta }: { data: string; titulo: string; detalhe: string; valor: number; alerta?: boolean }) {
  return (
    <div className="flex items-start gap-3 py-1.5 text-sm">
      <span className="w-20 shrink-0 text-xs text-slate-400 tabular-nums">{br(data)}</span>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium text-slate-800" title={titulo}>
          {titulo}
        </div>
        {detalhe && (
          <div className="truncate text-xs text-slate-500" title={detalhe}>
            {detalhe}
          </div>
        )}
      </div>
      <span className={`shrink-0 font-semibold tabular-nums ${alerta ? 'text-rose-600' : 'text-slate-800'}`}>{fmtMoeda(valor)}</span>
    </div>
  )
}

// ================================================================ NOTAS (não conciliadas / conciliadas)

export type FiltroNotas = 'aberto' | 'periodo' | 'pago_maior' | 'antigos' | 'duplicidade' | 'sem_forn' | 'com_obs' | 'sem_pagamento' | 'parcial'

const FILTROS_ABERTAS: [FiltroNotas, string][] = [
  ['aberto', 'Todas as não conciliadas'],
  ['periodo', 'Lançadas no período'],
  ['sem_pagamento', 'Sem nenhum pagamento'],
  ['parcial', 'Pagas em parte (parcelas faltando)'],
  ['pago_maior', 'Pago a maior'],
  ['antigos', 'Em aberto há mais de 90 dias'],
  ['duplicidade', 'Lançadas mais de uma vez'],
  ['sem_forn', 'Sem fornecedor'],
  ['com_obs', 'Com anotação ou ajuste'],
]

export function AbaNotas({
  modo,
  dados,
  sits,
  rc,
  per,
  filtro,
  onFiltro,
  mudar,
}: {
  modo: 'abertas' | 'conciliadas'
  dados: Dados
  sits: SituacaoTitulo[]
  rc: ResumoConciliacao
  per: Periodo
  filtro: FiltroNotas
  onFiltro: (f: FiltroNotas) => void
  mudar: Mudar
}) {
  const [busca, setBusca] = useState('')
  const [aberto, setAberto] = useState<string | null>(null)
  const [todasConc, setTodasConc] = useState(false)
  const [grupo, setGrupo] = useState(false)
  const lista = useMemo(() => {
    let f: SituacaoTitulo[]
    if (modo === 'conciliadas') f = todasConc ? sits.filter((s) => (s.existe || s.pago) && s.status === 'quitado') : rc.conciliadas
    else
      f = rc.naoConciliadas.filter((s) => {
        switch (filtro) {
          case 'periodo':
            return s.t.data >= per.ini && s.t.data <= per.fim
          case 'sem_pagamento':
            return s.status === 'aberto'
          case 'parcial':
            return s.status === 'parcial'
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
  }, [modo, sits, rc, filtro, busca, per, todasConc])
  const tot = lista.reduce((a, s) => ({ valor: a.valor + s.valor, pago: a.pago + s.pago, aj: a.aj + s.ajustes, ab: a.ab + s.aberto }), { valor: 0, pago: 0, aj: 0, ab: 0 })

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {modo === 'abertas' ? (
          <select className="input w-auto cursor-pointer py-1.5" value={FILTROS_ABERTAS.some(([k]) => k === filtro) ? filtro : 'aberto'} onChange={(e) => onFiltro(e.target.value as FiltroNotas)}>
            {FILTROS_ABERTAS.map(([k, t]) => (
              <option key={k} value={k}>
                {t}
              </option>
            ))}
          </select>
        ) : (
          <div className="flex rounded-lg bg-slate-100 p-0.5">
            <button className={`cursor-pointer rounded-md px-3 py-1 text-xs font-semibold ${!todasConc ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500'}`} onClick={() => setTodasConc(false)}>
              Conciliadas no período
            </button>
            <button className={`cursor-pointer rounded-md px-3 py-1 text-xs font-semibold ${todasConc ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500'}`} onClick={() => setTodasConc(true)}>
              Todas até {br(per.fim)}
            </button>
          </div>
        )}
        <CampoBusca value={busca} onChange={setBusca} />
        <span className="text-xs text-slate-400">
          {lista.length} nota(s) · {modo === 'abertas' ? 'clique na nota para adicionar pagamento(s), parcelas, ajustes ou anotações' : 'clique para ver como foi paga ou desfazer'}
        </span>
        {modo === 'abertas' && (
          <button className="btn-secondary btn-sm ml-auto" onClick={() => setGrupo(true)} title="Vários pagamentos para várias notas">
            <Link2 className="h-3.5 w-3.5" /> Conciliar em grupo
          </button>
        )}
      </div>
      {grupo && (
        <ModalGrupo
          dados={dados}
          iniciais={[]}
          onClose={() => setGrupo(false)}
          onConfirmar={(partes) => {
            mudar((d) => conciliarEmGrupo(d, partes))
            setGrupo(false)
          }}
        />
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200">
            <tr>
              <th className="w-6" />
              <th className={th}>Data</th>
              <th className={th}>Fornecedor</th>
              <th className={th}>NF</th>
              <th className={th}>{modo === 'conciliadas' ? 'Como foi conciliada' : 'O que falta'}</th>
              <th className={`${th} text-right`}>Valor</th>
              <th className={`${th} text-right`}>Pago</th>
              <th className={`${th} text-right`}>Ajustes</th>
              <th className={`${th} text-right`}>Saldo</th>
              <th className={th}>Situação</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((s) => {
              const ab = aberto === s.t.id
              return (
                <Fragment key={s.t.id}>
                  <tr className={`cursor-pointer border-b border-slate-100 hover:bg-slate-50 ${ab ? 'bg-brand-50/40' : ''}`} onClick={() => setAberto(ab ? null : s.t.id)}>
                    <td className={`border-l-4 pl-1 text-slate-400 ${STATUS[s.status].barra}`}>{ab ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</td>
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
                    <td className={`${td} text-xs text-slate-600`}>{modo === 'conciliadas' ? comoFoi(s) : motivo(s)}</td>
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
  const [manual, setManual] = useState<Lanc | 'novo' | null>(null)
  const [ajuste, setAjuste] = useState<Ajuste | 'novo' | null>(null)
  const [juntando, setJuntando] = useState(false)
  const todos = partesPorTitulo(dados).get(t.id) ?? []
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
            {t.forma === 'parcelado' ? 'Parcelas pagas' : 'Pagamento(s)'}
            <button className="btn-primary btn-sm ml-auto normal-case" onClick={() => setVinculando(true)}>
              <Link2 className="h-3.5 w-3.5" /> Adicionar pagamento(s) do razão
            </button>
            <button className="btn-secondary btn-sm normal-case" onClick={() => setManual('novo')}>
              <Plus className="h-3.5 w-3.5" /> Pagamento manual
            </button>
          </div>
          {pagamentos.map((l, i) => (
            <div key={l.id} className={`flex items-center gap-2 border-b border-slate-200/70 py-1 text-xs ${l.data > per.fim ? 'opacity-50' : ''}`}>
              {t.forma === 'parcelado' && <span className="w-12 shrink-0 font-semibold text-slate-700">{`${i + 1}${qtd ? `/${qtd}` : 'ª'}`}</span>}
              <span className="w-20 shrink-0 text-slate-500">{br(l.data)}</span>
              <span className="flex-1 truncate" title={l.hist}>
                {l.hist}
                {l.manual && <span className="ml-1 rounded bg-amber-50 px-1 text-[0.625rem] font-semibold text-amber-700">manual · não está no razão</span>}
                {l.parteDe && <span className="ml-1 rounded bg-violet-50 px-1 text-[0.625rem] font-semibold text-violet-700">parte de um pagamento de {fmtMoeda(l.parteDe)}</span>}
              </span>
              {l.manual ? (
                <>
                  <span className="tabular-nums">{fmtMoeda(l.d)}</span>
                  <button className="icon-btn h-6 w-6" title="Editar pagamento manual" onClick={() => setManual(dados.lancs.find((x) => x.id === l.id) ?? null)}>
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </>
              ) : (
                <input
                  key={`${l.id}-${l.d}`}
                  className="w-28 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-right text-xs tabular-nums hover:border-slate-300 focus:border-brand-400"
                  title="Valor deste pagamento que vai para esta nota (pode ser só uma parte)"
                  defaultValue={l.d.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                  onBlur={(e) => {
                    const v = lerNumeroBR(e.target.value)
                    if (v !== null && !zero(v - l.d)) mudar((d) => definirParte(d, l.id, t.id, v))
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                />
              )}
              <button className="icon-btn h-6 w-6" title={l.manual ? 'Excluir pagamento manual' : 'Desvincular'} onClick={() => mudar((d) => tirarDoRateio(d, l.id, t.id))}>
                {l.manual ? <Trash2 className="h-3.5 w-3.5" /> : <Unlink className="h-3.5 w-3.5" />}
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
          {!pagamentos.length && !restantes && (
            <p className="py-1 text-xs text-slate-400">Nenhum pagamento. Adicione um ou mais pagamentos do razão (cada um vira uma parcela) ou lance um pagamento manual se ele não estiver no razão.</p>
          )}
          {pagamentos.length > 0 && <p className="mt-1 text-[0.6875rem] text-slate-400">O valor de cada pagamento pode ser alterado no campo (ex.: o boleto pagou esta e outra nota).</p>}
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
                  mudar((d) => {
                    let n = d
                    for (const l of d.lancs) if (l.rateio?.some((r) => r.tit === t.id)) n = tirarDoRateio(n, l.id, t.id)
                    return { ...n, lancs: n.lancs.map((l) => (l.tit === t.id ? { ...l, tit: undefined } : l)), titulos: n.titulos.filter((x) => x.id !== t.id) }
                  })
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
          onVincular={(partes) => {
            mudar((d) => partes.reduce((acc, p) => vincular(acc, p.id, t.id, p.valor), d))
            setVinculando(false)
          }}
          onManual={() => {
            setVinculando(false)
            setManual('novo')
          }}
        />
      )}
      {manual && (
        <ModalPagamentoManual
          dados={dados}
          inicial={manual === 'novo' ? null : manual}
          titulo={s}
          valorPadrao={s.parcelaPrevista ?? Math.max(0, totalAberto)}
          dataPadrao={per.fim < new Date().toISOString().slice(0, 10) ? per.fim : new Date().toISOString().slice(0, 10)}
          onClose={() => setManual(null)}
          onExcluir={manual === 'novo' ? undefined : () => {
            mudar((d) => removerLancamentos(d, [manual.id]))
            setManual(null)
          }}
          onSalvar={(p) => {
            mudar((d) => (manual === 'novo' ? adicionarPagamentoManual(d, { ...p, tit: t.id }) : editarPagamentoManual(d, manual.id, p)))
            setManual(null)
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

function ModalVincularPagamento({
  dados,
  s,
  onClose,
  onVincular,
  onManual,
}: {
  dados: Dados
  s: SituacaoTitulo
  onClose: () => void
  onVincular: (partes: { id: string; valor: number }[]) => void
  onManual: () => void
}) {
  const [busca, setBusca] = useState('')
  const [todos, setTodos] = useState(false)
  const [marcados, setMarcados] = useState<{ id: string; valor: string }[]>([])
  const atual = situacoes(dados).find((x) => x.t.id === s.t.id) ?? s
  const porId = new Map(dados.lancs.map((l) => [l.id, l]))
  const lista = dados.lancs
    .filter(livre)
    .map((l) => ({ l, ...pontuar({ ...l, d: restante(l) }, atual) }))
    .filter((x) => casa(busca, x.l.hist, x.l.forn, x.l.nf, x.l.d.toFixed(2), restante(x.l).toFixed(2), br(x.l.data)))
    .filter((x) => todos || busca || x.p > 0 || marcados.some((m) => m.id === x.l.id))
    .sort((a, b) => b.p - a.p || a.l.data.localeCompare(b.l.data))
  const valores = marcados.map((m) => lerNumeroBR(m.valor) ?? 0)
  const soma = r2(valores.reduce((t, v) => t + v, 0))
  const fmtV = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const invalido = marcados.some((m, i) => valores[i] <= 0 || valores[i] > restante(porId.get(m.id)!) + 0.005)

  function marcar(l: Lanc) {
    setMarcados((ms) => {
      if (ms.some((m) => m.id === l.id)) return ms.filter((m) => m.id !== l.id)
      const usado = ms.reduce((t, m) => t + (lerNumeroBR(m.valor) ?? 0), 0)
      const falta = r2(atual.aberto - usado)
      const livreV = restante(l)
      // sugere o que falta da nota, sem passar do que está livre no pagamento
      return [...ms, { id: l.id, valor: fmtV(falta > 0 ? Math.min(falta, livreV) : livreV) }]
    })
  }

  return (
    <Modal
      title="Adicionar pagamento(s) à nota"
      subtitulo={`${atual.t.nf ? `NF ${atual.t.nf} — ` : ''}${atual.t.forn} · valor ${fmtMoeda(atual.valor)} · em aberto ${fmtMoeda(atual.aberto)}`}
      onClose={onClose}
      largura="max-w-5xl"
      footer={
        <>
          <span className="mr-auto self-center text-sm text-slate-600">
            {marcados.length} pagamento(s): <b>{fmtMoeda(soma)}</b> · saldo da nota depois: <b>{fmtMoeda(r2(atual.aberto - soma))}</b>
          </span>
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" disabled={!marcados.length || invalido} onClick={() => onVincular(marcados.map((m, i) => ({ id: m.id, valor: valores[i] })))}>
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
        <button className="btn-secondary btn-sm ml-auto" onClick={onManual}>
          <Plus className="h-3.5 w-3.5" /> O pagamento não está no razão: lançar manual
        </button>
      </div>
      {marcados.length > 0 && (
        <div className="rounded-xl bg-white p-3 ring-1 ring-brand-200">
          <div className="mb-1 text-xs font-bold text-slate-600 uppercase">Quanto de cada pagamento vai para esta nota</div>
          {marcados.map((m, i) => {
            const l = porId.get(m.id)!
            return (
              <div key={m.id} className="flex items-center gap-2 border-b border-slate-100 py-1 text-sm">
                <span className="w-20 shrink-0 text-xs text-slate-500">{br(l.data)}</span>
                <span className="flex-1 truncate">{l.hist}</span>
                <span className="text-xs text-slate-500">disponível {fmtMoeda(restante(l))}</span>
                <input
                  className={`input w-32 py-1 text-right ${valores[i] > restante(l) + 0.005 ? 'border-rose-400' : ''}`}
                  value={m.valor}
                  onChange={(e) => setMarcados((ms) => ms.map((x, k) => (k === i ? { ...x, valor: e.target.value } : x)))}
                />
                <button className="icon-btn h-7 w-7" onClick={() => marcar(l)} title="Tirar">
                  <X className="h-4 w-4" />
                </button>
              </div>
            )
          })}
          <p className="mt-1 text-xs text-slate-500">Se o pagamento também pagou outra nota, deixe aqui só a parte desta nota — o resto continua disponível para as outras.</p>
        </div>
      )}
      <div className="max-h-[45vh] overflow-y-auto rounded-xl bg-white ring-1 ring-slate-200">
        <table className="w-full text-sm">
          <thead className="sticky top-0 border-b border-slate-200 bg-white">
            <tr>
              <th className="w-8" />
              <th className={th}>Data</th>
              <th className={th}>Histórico</th>
              <th className={`${th} text-right`}>Valor</th>
              <th className={`${th} text-right`}>Disponível</th>
              <th className={th}>Por quê</th>
            </tr>
          </thead>
          <tbody>
            {lista.map(({ l, motivos }) => (
              <tr key={l.id} className={`cursor-pointer border-b border-slate-100 hover:bg-slate-50 ${marcados.some((m) => m.id === l.id) ? 'bg-brand-50' : ''}`} onClick={() => marcar(l)}>
                <td className="pl-2">
                  <input type="checkbox" readOnly checked={marcados.some((m) => m.id === l.id)} />
                </td>
                <td className={`${td} whitespace-nowrap`}>{br(l.data)}</td>
                <td className={td}>
                  {l.hist}
                  {l.manual && <span className="ml-1 rounded bg-violet-50 px-1 text-[0.625rem] font-semibold text-violet-700">manual</span>}
                </td>
                <td className={num}>{fmtMoeda(l.d)}</td>
                <td className={num}>{fmtMoeda(restante(l))}</td>
                <td className={`${td} text-xs text-emerald-700`}>{motivos.join(', ')}</td>
              </tr>
            ))}
            {!lista.length && (
              <tr>
                <td colSpan={6} className="py-6 text-center text-sm text-slate-400">
                  Nenhum pagamento sem nota parecido. Marque "Mostrar todos", busque pelo valor, ou lance o pagamento manual.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}

export function ModalPagamentoManual({
  dados,
  inicial,
  titulo,
  valorPadrao,
  dataPadrao,
  onClose,
  onSalvar,
  onExcluir,
}: {
  dados: Dados
  inicial?: Lanc | null
  /** Nota já escolhida (aberto pela nota). Sem ela, o usuário escolhe a nota. */
  titulo?: SituacaoTitulo
  valorPadrao: number
  dataPadrao: string
  onClose: () => void
  onSalvar: (p: { data: string; valor: number; hist: string; contra: string; obs: string; tit?: string }) => void
  onExcluir?: () => void
}) {
  const ref = titulo ? refNota(titulo) : ''
  const [data, setData] = useState(inicial?.data ?? dataPadrao)
  const [valor, setValor] = useState((inicial?.d ?? valorPadrao).toLocaleString('pt-BR', { minimumFractionDigits: 2 }))
  const [hist, setHist] = useState(inicial?.hist ?? (titulo ? `Pagamento ${ref}` : 'Pagamento manual'))
  const [contra, setContra] = useState(inicial?.contra ?? CONTRA_MANUAL)
  const [obs, setObs] = useState(inicial?.obs ?? '')
  const [tit, setTit] = useState(titulo?.t.id ?? '')
  const abertas = useMemo(() => (titulo ? [] : situacoes(dados).filter((x) => x.existe && x.aberto > 0.005)), [dados, titulo])
  const v = lerNumeroBR(valor)
  return (
    <Modal
      title={inicial ? 'Editar pagamento manual' : 'Lançar pagamento manual'}
      subtitulo={ref || 'Pagamento que não está no razão (ex.: parcela paga e ainda não contabilizada, pago no cartão)'}
      onClose={onClose}
      largura="max-w-2xl"
      footer={
        <>
          {onExcluir && (
            <button className="btn-danger mr-auto" onClick={onExcluir}>
              <Trash2 className="h-4 w-4" /> Excluir pagamento
            </button>
          )}
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" disabled={!v || v <= 0 || !data || !hist.trim()} onClick={() => onSalvar({ data, valor: r2(v!), hist: hist.trim(), contra: contra.trim() || CONTRA_MANUAL, obs: obs.trim(), tit: tit || undefined })}>
            Salvar pagamento
          </button>
        </>
      }
    >
      <div className="grid gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        {!titulo && !inicial && (
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Nota paga</span>
            <select className="input cursor-pointer" value={tit} onChange={(e) => setTit(e.target.value)}>
              <option value="">— escolha a nota —</option>
              {abertas.map((x) => (
                <option key={x.t.id} value={x.t.id}>
                  {br(x.t.data)} · {refNota(x)} · saldo {fmtMoeda(x.aberto)}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Data do pagamento</span>
            <input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Valor pago</span>
            <input className="input text-right" value={valor} onChange={(e) => setValor(e.target.value)} />
          </label>
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-600">Histórico</span>
          <input className="input" value={hist} onChange={(e) => setHist(e.target.value)} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-600">Pago por (conta da contrapartida)</span>
          <input className="input" value={contra} onChange={(e) => setContra(e.target.value)} placeholder="Ex.: Banco do Brasil, Caixa, Cartão da empresa, Conta corrente sócio" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-600">Informações</span>
          <textarea className="input min-h-[3.5rem]" value={obs} onChange={(e) => setObs(e.target.value)} />
        </label>
        <div className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Como este pagamento não está no razão, ele entra em <b>Ajustes a lançar</b>: <b>D</b> Fornecedores a pagar · <b>C</b> {contra || CONTRA_MANUAL} · <b>{v ? fmtMoeda(v) : '—'}</b>. Quando o
          lançamento aparecer no razão, vincule a linha do razão à nota e exclua este pagamento manual.
        </div>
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
  const [manualNovo, setManualNovo] = useState(false)
  const [manualEdit, setManualEdit] = useState<Lanc | null>(null)
  const [obsAberta, setObsAberta] = useState<string | null>(null)
  const [selecionados, setSelecionados] = useState<string[]>([])
  const [grupo, setGrupo] = useState(false)
  const sits = useMemo(() => situacoes(dados), [dados])
  const titPorId = useMemo(() => new Map(sits.map((s) => [s.t.id, s])), [sits])
  const sugPorLanc = useMemo(() => new Map(sugestoes.map((s) => [s.lanc, s])), [sugestoes])
  const lista = dados.lancs
    .filter((l) => l.d > 0)
    .filter((l) => {
      if (filtro === 'pendentes') return livre(l) && l.data <= per.fim
      if (filtro === 'periodo') return l.data >= per.ini && l.data <= per.fim
      if (filtro === 'vinculados') return (!!l.tit || !!l.rateio?.length) && l.data >= per.ini && l.data <= per.fim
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
        <button className={`${selecionados.length ? 'btn-primary' : 'btn-secondary'} btn-sm ml-auto`} onClick={() => setGrupo(true)} title="Vários pagamentos para várias notas">
          <Link2 className="h-3.5 w-3.5" /> {selecionados.length ? `Conciliar ${selecionados.length} pagamento(s) em grupo` : 'Conciliar em grupo'}
        </button>
        <button className="btn-secondary btn-sm" onClick={() => setManualNovo(true)}>
          <Plus className="h-3.5 w-3.5" /> Pagamento manual
        </button>
      </div>
      {selecionados.length === 0 && <p className="mb-2 text-xs text-slate-500">Dica: marque dois ou mais pagamentos e clique em “Conciliar em grupo” para abater várias notas de uma vez.</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200">
            <tr>
              <th className="w-7" />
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
              const sug = livre(l) ? sugPorLanc.get(l.id) : undefined
              const ts = sug ? titPorId.get(sug.tit) : undefined
              return (
                <Fragment key={l.id}>
                  <tr className={`border-b border-slate-100 hover:bg-slate-50 ${selecionados.includes(l.id) ? 'bg-brand-50/60' : ''}`}>
                    <td className="pl-1 align-top">
                      {livre(l) && (
                        <input
                          type="checkbox"
                          className="mt-1.5"
                          checked={selecionados.includes(l.id)}
                          onChange={(e) => setSelecionados((m) => (e.target.checked ? [...m, l.id] : m.filter((x) => x !== l.id)))}
                          aria-label="Selecionar pagamento"
                        />
                      )}
                    </td>
                    <td className={`${td} whitespace-nowrap`}>{br(l.data)}</td>
                    <td className={td}>
                      {l.hist}
                      {l.obs && obsAberta !== l.id && (
                        <div className="flex items-center gap-1 text-xs text-slate-500">
                          <MessageSquareText className="h-3 w-3" /> {l.obs}
                        </div>
                      )}
                    </td>
                    <td className={num}>
                      {fmtMoeda(l.d)}
                      {l.manual && (
                        <button className="block w-full text-right text-[0.625rem] font-semibold text-amber-700 hover:underline" onClick={() => setManualEdit(l)}>
                          manual · editar
                        </button>
                      )}
                    </td>
                    <td className={td}>
                      {t && (
                        <span className="text-xs">
                          <span className="font-semibold text-emerald-700">{t.t.id === SALDO_ANTERIOR ? 'Saldo anterior' : `${t.t.nf ? `NF ${t.t.nf} · ` : ''}${t.t.forn}`}</span>
                          {t.t.forma === 'parcelado' && <span className="text-slate-500"> · parcela {t.pagamentos.findIndex((p) => p.id === l.id) + 1}</span>}
                        </span>
                      )}
                      {l.rateio?.map((r) => {
                        const rt = titPorId.get(r.tit)
                        return (
                          <div key={r.tit} className="text-xs">
                            <span className="font-semibold text-emerald-700">{rt ? refNota(rt) : 'nota excluída'}</span> <span className="text-slate-500">· {fmtMoeda(r.valor)}</span>
                          </div>
                        )
                      })}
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
                      {livre(l) && !sug && (
                        <span className="text-xs font-semibold text-rose-600">{restante(l) < l.d - 0.005 ? `${fmtMoeda(restante(l))} ainda sem nota` : 'Sem nota'}</span>
                      )}
                    </td>
                    <td className={`${td} text-right whitespace-nowrap`}>
                      {livre(l) && (
                        <>
                          <button className="btn-ghost btn-sm" onClick={() => setVincular(l)} title="Vincular a uma ou mais notas">
                            <Link2 className="h-3.5 w-3.5" /> Nota(s)
                          </button>
                          <button className="btn-ghost btn-sm" onClick={() => setClassificar(l)} title="Adiantamento, juros, outra natureza...">
                            <Tag className="h-3.5 w-3.5" /> Classificar
                          </button>
                        </>
                      )}
                      {!livre(l) && (
                        <button
                          className="btn-ghost btn-sm"
                          onClick={() => mudar((d) => (l.tit || l.rateio ? desvincular(d, l.id) : { ...d, lancs: d.lancs.map((x) => (x.id === l.id ? { ...x, ajuste: undefined } : x)) }))}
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
                      <td colSpan={2} />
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
                <td colSpan={6} className="py-8 text-center text-sm text-slate-400">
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
          onVincular={(partes) => {
            mudar((d) => partes.reduce((acc, p) => vincular(acc, vincular_.id, p.tit, p.valor), d))
            setVincular(null)
          }}
        />
      )}
      {grupo && (
        <ModalGrupo
          dados={dados}
          iniciais={selecionados}
          onClose={() => setGrupo(false)}
          onConfirmar={(partes) => {
            mudar((d) => conciliarEmGrupo(d, partes))
            setSelecionados([])
            setGrupo(false)
          }}
        />
      )}
      {(manualNovo || manualEdit) && (
        <ModalPagamentoManual
          dados={dados}
          inicial={manualEdit}
          valorPadrao={0}
          dataPadrao={per.fim < new Date().toISOString().slice(0, 10) ? per.fim : new Date().toISOString().slice(0, 10)}
          onClose={() => {
            setManualNovo(false)
            setManualEdit(null)
          }}
          onExcluir={
            manualEdit
              ? () => {
                  mudar((d) => removerLancamentos(d, [manualEdit.id]))
                  setManualEdit(null)
                }
              : undefined
          }
          onSalvar={(p) => {
            mudar((d) => (manualEdit ? editarPagamentoManual(d, manualEdit.id, p) : adicionarPagamentoManual(d, p)))
            setManualNovo(false)
            setManualEdit(null)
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

/** Vários pagamentos para várias notas: marca os dois lados e o sistema distribui (mais antigos primeiro). */
export function ModalGrupo({ dados, iniciais, onClose, onConfirmar }: { dados: Dados; iniciais: string[]; onClose: () => void; onConfirmar: (partes: ParteGrupo[]) => void }) {
  const [pags, setPags] = useState<string[]>(iniciais)
  const [notas, setNotas] = useState<string[]>([])
  const [buscaP, setBuscaP] = useState('')
  const [buscaN, setBuscaN] = useState('')
  const sits = useMemo(() => situacoes(dados), [dados])
  const porTit = useMemo(() => new Map(sits.map((x) => [x.t.id, x])), [sits])
  const porLanc = useMemo(() => new Map(dados.lancs.map((l) => [l.id, l])), [dados])
  const selP = pags.map((id) => porLanc.get(id)).filter((l): l is Lanc => !!l)
  const listaP = dados.lancs
    .filter((l) => livre(l))
    .filter((l) => pags.includes(l.id) || casa(buscaP, l.hist, l.forn, l.nf, l.d.toFixed(2), restante(l).toFixed(2), br(l.data)))
    // ordem fixa (por data): a lista não pula enquanto o usuário marca
    .sort((a, b) => a.data.localeCompare(b.data))
    .slice(0, 300)
  // notas sugeridas: mesmo fornecedor ou mesma NF dos pagamentos marcados
  const afinidade = (x: SituacaoTitulo) => (selP.some((l) => (nfNum(l.nf) && nfNum(l.nf) === nfNum(x.t.nf)) || (l.forn && x.t.forn && mesmoFornecedor(l.forn, x.t.forn))) ? 1 : 0)
  const listaN = sits
    .filter((x) => x.existe && x.aberto > 0.005)
    .filter((x) => notas.includes(x.t.id) || casa(buscaN, x.t.forn, x.t.nf, x.valor.toFixed(2), x.aberto.toFixed(2), br(x.t.data)))
    // sugeridas (pelos pagamentos marcados) primeiro; marcar uma nota não muda a ordem
    .sort((a, b) => afinidade(b) - afinidade(a) || a.t.data.localeCompare(b.t.data))
    .slice(0, 300)
  // quanto abater de cada nota marcada: a parcela prevista (nota parcelada) ou o saldo; o usuário pode mudar
  const [alvos, setAlvos] = useState<Record<string, string>>({})
  const fmtV = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const alvosNum = Object.fromEntries(notas.map((id) => [id, lerNumeroBR(alvos[id]) ?? porTit.get(id)?.aberto ?? 0]))
  const g = planoGrupo(dados, pags, notas, alvosNum)
  const alternar = (set: (f: (m: string[]) => string[]) => void, id: string) => set((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]))
  function alternarNota(x: SituacaoTitulo) {
    if (!notas.includes(x.t.id) && alvos[x.t.id] === undefined) setAlvos((a) => ({ ...a, [x.t.id]: fmtV(x.parcelaPrevista ?? x.aberto) }))
    alternar(setNotas, x.t.id)
  }
  return (
    <Modal
      title="Conciliar em grupo: vários pagamentos para várias notas"
      subtitulo="Marque os pagamentos e as notas e, em cada nota, quanto abater (ex.: só a parcela). O sistema distribui os pagamentos (do mais antigo para o mais novo) entre as notas (da mais antiga para a mais nova)."
      onClose={onClose}
      largura="max-w-6xl"
      footer={
        <>
          <span className="mr-auto self-center text-sm text-slate-600">
            Pagamentos <b>{fmtMoeda(g.totalPagamentos)}</b> · a abater nas notas <b>{fmtMoeda(g.totalNotas)}</b>
            {g.partes.length > 0 && (
              <span className={zero(g.sobraPagamentos) && zero(g.faltaNotas) ? 'text-emerald-700' : 'text-amber-700'}>
                {' '}
                · {zero(g.sobraPagamentos) && zero(g.faltaNotas) ? 'fecha certinho' : g.sobraPagamentos > 0 ? `sobram ${fmtMoeda(g.sobraPagamentos)} sem nota` : `faltam ${fmtMoeda(g.faltaNotas)} para o valor a abater`}
              </span>
            )}
          </span>
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" disabled={!g.partes.length} onClick={() => onConfirmar(g.partes)}>
            <Link2 className="h-4 w-4" /> Conciliar {g.partes.length ? `(${g.partes.length} vínculo(s))` : ''}
          </button>
        </>
      }
    >
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl bg-white p-3 ring-1 ring-slate-200">
          <div className="mb-2 flex items-center gap-2">
            <b className="text-sm text-slate-800">1. Pagamentos ({pags.length})</b>
            <span className="ml-auto text-xs text-slate-500">{fmtMoeda(g.totalPagamentos)}</span>
          </div>
          <CampoBusca value={buscaP} onChange={setBuscaP} placeholder="Buscar pagamento (histórico, valor, data)" />
          <div className="mt-2 max-h-[38vh] overflow-y-auto">
            {listaP.map((l) => (
              <label key={l.id} className={`flex cursor-pointer items-center gap-2 border-b border-slate-100 px-1 py-1 text-sm ${pags.includes(l.id) ? 'bg-brand-50' : 'hover:bg-slate-50'}`}>
                <input type="checkbox" checked={pags.includes(l.id)} onChange={() => alternar(setPags, l.id)} />
                <span className="w-20 shrink-0 text-xs text-slate-500">{br(l.data)}</span>
                <span className="flex-1 truncate" title={l.hist}>
                  {l.hist}
                </span>
                <span className="tabular-nums">{fmtMoeda(restante(l))}</span>
              </label>
            ))}
            {!listaP.length && <p className="py-4 text-center text-xs text-slate-400">Nenhum pagamento sem nota.</p>}
          </div>
        </div>
        <div className="rounded-xl bg-white p-3 ring-1 ring-slate-200">
          <div className="mb-2 flex items-center gap-2">
            <b className="text-sm text-slate-800">2. Notas a abater ({notas.length})</b>
            <span className="text-xs text-slate-400">em cada nota marcada, ajuste o valor a abater</span>
            <span className="ml-auto text-xs text-slate-500">{fmtMoeda(g.totalNotas)}</span>
          </div>
          <CampoBusca value={buscaN} onChange={setBuscaN} placeholder="Buscar nota (fornecedor, NF, valor)" />
          <div className="mt-2 max-h-[38vh] overflow-y-auto">
            {listaN.map((x) => {
              const marcada = notas.includes(x.t.id)
              const v = lerNumeroBR(alvos[x.t.id])
              const passou = v !== null && v > x.aberto + 0.005
              const pagas = x.pagamentos.length
              return (
                <div key={x.t.id} className={`border-b border-slate-100 px-1 py-1 text-sm ${marcada ? 'bg-brand-50' : 'hover:bg-slate-50'}`}>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input type="checkbox" checked={marcada} onChange={() => alternarNota(x)} />
                    <span className="w-20 shrink-0 text-xs text-slate-500">{br(x.t.data)}</span>
                    <span className="flex-1 truncate" title={refNota(x)}>
                      {refNota(x)}
                      {afinidade(x) > 0 && !marcada && <span className="ml-1 rounded bg-emerald-50 px-1 text-[0.625rem] font-semibold text-emerald-700">sugerida</span>}
                    </span>
                    <span className="tabular-nums" title="Saldo em aberto">
                      {fmtMoeda(x.aberto)}
                    </span>
                  </label>
                  {marcada && (
                    <div className="mt-1 flex flex-wrap items-center gap-2 pl-6 text-xs">
                      <span className="text-slate-500">
                        {x.t.forma === 'parcelado'
                          ? x.t.qtdParcelas
                            ? `Parcelada: ${pagas} de ${x.t.qtdParcelas} paga(s)${x.parcelaPrevista ? ` · parcela prevista ${fmtMoeda(x.parcelaPrevista)}` : ''}`
                            : `Parcelada (${pagas} paga(s)) — informe o nº de parcelas na nota para sugerir o valor`
                          : 'À vista'}
                      </span>
                      <label className="ml-auto flex items-center gap-1.5 font-semibold text-slate-700">
                        Abater
                        <input
                          className={`input w-32 py-1 text-right text-xs ${passou ? 'border-rose-400' : ''}`}
                          value={alvos[x.t.id] ?? ''}
                          onChange={(e) => setAlvos((a) => ({ ...a, [x.t.id]: e.target.value }))}
                        />
                      </label>
                      {x.parcelaPrevista !== null && (
                        <button className="text-brand-700 hover:underline" onClick={() => setAlvos((a) => ({ ...a, [x.t.id]: fmtV(x.parcelaPrevista!) }))}>
                          parcela
                        </button>
                      )}
                      <button className="text-brand-700 hover:underline" onClick={() => setAlvos((a) => ({ ...a, [x.t.id]: fmtV(x.aberto) }))}>
                        saldo todo
                      </button>
                      {passou && <span className="w-full text-right text-rose-600">Maior que o saldo: será abatido no máximo {fmtMoeda(x.aberto)}.</span>}
                    </div>
                  )}
                </div>
              )
            })}
            {!listaN.length && <p className="py-4 text-center text-xs text-slate-400">Nenhuma nota em aberto.</p>}
          </div>
        </div>
      </div>
      {g.partes.length > 0 && (
        <div className="rounded-xl bg-white p-3 ring-1 ring-brand-200">
          <div className="mb-1 text-xs font-bold text-slate-600 uppercase">3. Como vai ficar</div>
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className={th}>Pagamento</th>
                <th className={th}>Nota</th>
                <th className={`${th} text-right`}>Valor abatido</th>
              </tr>
            </thead>
            <tbody>
              {g.partes.map((p, i) => {
                const l = porLanc.get(p.lanc)!
                const x = porTit.get(p.tit)
                return (
                  <tr key={i} className="border-b border-slate-100">
                    <td className={td}>
                      {br(l.data)} · {l.hist}
                    </td>
                    <td className={td}>{x ? refNota(x) : ''}</td>
                    <td className={num}>{fmtMoeda(p.valor)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {!zero(g.faltaNotas) && g.faltaNotas > 0 && <p className="mt-1 text-xs text-amber-700">Os pagamentos não cobrem tudo o que foi pedido para abater: faltam {fmtMoeda(g.faltaNotas)} (as notas mais novas ficam pagas em parte).</p>}
          {!zero(g.sobraPagamentos) && g.sobraPagamentos > 0 && <p className="mt-1 text-xs text-amber-700">{fmtMoeda(g.sobraPagamentos)} dos pagamentos continuam sem nota, para usar depois.</p>}
        </div>
      )}
    </Modal>
  )
}

function ModalVincularNota({ dados, lanc, onClose, onVincular }: { dados: Dados; lanc: Lanc; onClose: () => void; onVincular: (partes: { tit: string; valor: number }[]) => void }) {
  const [busca, setBusca] = useState('')
  const [quitadas, setQuitadas] = useState(false)
  // notas marcadas, na ordem em que foram marcadas, com o valor de cada uma
  const [marcadas, setMarcadas] = useState<{ tit: string; valor: string }[]>([])
  const sits = useMemo(() => situacoes(dados), [dados])
  const porId = new Map(sits.map((s) => [s.t.id, s]))
  const lista = sits
    .filter((s) => s.existe && (quitadas || s.aberto > 0.005 || marcadas.some((m) => m.tit === s.t.id)))
    .map((s) => ({ s, ...pontuar(lanc, s) }))
    .filter((x) => casa(busca, x.s.t.forn, x.s.t.nf, x.s.valor.toFixed(2), x.s.aberto.toFixed(2)))
    .sort((a, b) => b.p - a.p || a.s.t.data.localeCompare(b.s.t.data))
    .slice(0, 200)
  const valores = marcadas.map((m) => lerNumeroBR(m.valor) ?? 0)
  const soma = r2(valores.reduce((t, v) => t + v, 0))
  const disponivel = restante(lanc)
  const falta = r2(disponivel - soma)
  const fmtV = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

  function marcar(id: string) {
    setMarcadas((ms) => {
      if (ms.some((m) => m.tit === id)) return ms.filter((m) => m.tit !== id)
      const usado = r2(ms.reduce((t, m) => t + (lerNumeroBR(m.valor) ?? 0), 0))
      const resto = r2(restante(lanc) - usado)
      const aberto = porId.get(id)?.aberto ?? 0
      // sugere o saldo da nota, limitado ao que sobra do pagamento
      const v = resto > 0 ? Math.min(resto, aberto > 0 ? aberto : resto) : 0
      return [...ms, { tit: id, valor: fmtV(v) }]
    })
  }

  return (
    <Modal
      title="Vincular pagamento a nota(s)"
      subtitulo={`${br(lanc.data)} · ${lanc.hist} · ${fmtMoeda(lanc.d)}${disponivel < lanc.d - 0.005 ? ` (disponível ${fmtMoeda(disponivel)})` : ''} — marque uma ou mais notas e informe o valor de cada uma`}
      onClose={onClose}
      largura="max-w-5xl"
      footer={
        <>
          <span className={`mr-auto self-center text-sm ${zero(falta) ? 'text-emerald-700' : 'text-rose-600'}`}>
            {marcadas.length} nota(s) · distribuído <b>{fmtMoeda(soma)}</b> de {fmtMoeda(disponivel)}
            {!zero(falta) && marcadas.length > 0 && <> · {falta > 0 ? `${fmtMoeda(falta)} continuam sem nota` : `passou ${fmtMoeda(-falta)}`}</>}
          </span>
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn-primary"
            disabled={!marcadas.length || falta < -0.005 || valores.some((v) => v <= 0)}
            onClick={() => onVincular(marcadas.map((m, i) => ({ tit: m.tit, valor: valores[i] })))}
          >
            <Link2 className="h-4 w-4" /> Vincular
          </button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        <CampoBusca value={busca} onChange={setBusca} placeholder="Buscar nota por fornecedor, NF ou valor" />
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          <input type="checkbox" checked={quitadas} onChange={(e) => setQuitadas(e.target.checked)} /> Incluir notas já conciliadas
        </label>
      </div>
      {marcadas.length > 0 && (
        <div className="rounded-xl bg-white p-3 ring-1 ring-brand-200">
          <div className="mb-1 text-xs font-bold text-slate-600 uppercase">Quanto deste pagamento vai para cada nota</div>
          {marcadas.map((m, i) => {
            const st = porId.get(m.tit)
            return (
              <div key={m.tit} className="flex items-center gap-2 border-b border-slate-100 py-1 text-sm">
                <span className="flex-1 truncate">{st ? refNota(st) : ''}</span>
                <span className="text-xs text-slate-500">saldo {fmtMoeda(st?.aberto ?? 0)}</span>
                <input
                  className="input w-32 py-1 text-right"
                  value={m.valor}
                  onChange={(e) => setMarcadas((ms) => ms.map((x, k) => (k === i ? { ...x, valor: e.target.value } : x)))}
                />
                <button className="icon-btn h-7 w-7" onClick={() => marcar(m.tit)} title="Tirar">
                  <X className="h-4 w-4" />
                </button>
              </div>
            )
          })}
          {!zero(falta) && falta > 0 && (
            <button
              className="mt-1 text-xs font-semibold text-brand-700 hover:underline"
              onClick={() => setMarcadas((ms) => ms.map((x, k) => (k === ms.length - 1 ? { ...x, valor: fmtV(r2((lerNumeroBR(x.valor) ?? 0) + falta)) } : x)))}
            >
              Colocar a diferença ({fmtMoeda(falta)}) na última nota
            </button>
          )}
        </div>
      )}
      <div className="max-h-[45vh] overflow-y-auto rounded-xl bg-white ring-1 ring-slate-200">
        <table className="w-full text-sm">
          <thead className="sticky top-0 border-b border-slate-200 bg-white">
            <tr>
              <th className="w-8" />
              <th className={th}>Data</th>
              <th className={th}>Fornecedor</th>
              <th className={th}>NF</th>
              <th className={`${th} text-right`}>Valor</th>
              <th className={`${th} text-right`}>Saldo</th>
              <th className={th}>Por quê</th>
            </tr>
          </thead>
          <tbody>
            {lista.map(({ s, motivos }) => (
              <tr key={s.t.id} className={`cursor-pointer border-b border-slate-100 hover:bg-brand-50 ${marcadas.some((m) => m.tit === s.t.id) ? 'bg-brand-50' : ''}`} onClick={() => marcar(s.t.id)}>
                <td className="pl-2">
                  <input type="checkbox" readOnly checked={marcadas.some((m) => m.tit === s.t.id)} />
                </td>
                <td className={`${td} whitespace-nowrap`}>{br(s.t.data)}</td>
                <td className={td}>{s.t.id === SALDO_ANTERIOR ? 'Saldo anterior' : s.t.forn || <i className="text-slate-400">sem fornecedor</i>}</td>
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

// ================================================================ ESCOLHA DO RELATÓRIO

const MESES_NOME = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']

export function ModalRelatorios({ per, anos, onClose, onPdf, onExcel }: { per: Periodo; anos: number[]; onClose: () => void; onPdf: (p: Periodo) => void; onExcel: (p: Periodo) => void }) {
  const [modo, setModo] = useState<'tela' | 'mes' | 'ano' | 'livre'>('tela')
  const [mes, setMes] = useState(Number(per.fim.slice(5, 7)))
  const [ano, setAno] = useState(per.ano)
  const [ini, setIni] = useState(per.ini)
  const [fim, setFim] = useState(per.fim)
  const escolhido: Periodo | null =
    modo === 'tela' ? per : modo === 'mes' ? periodo('mes', ano, mes) : modo === 'ano' ? periodo('ano', ano, 1) : ini && fim && ini <= fim ? periodoLivre(ini, fim) : null
  const opcao = (m: typeof modo, titulo: string, sub: ReactNode) => (
    <label className={`flex cursor-pointer items-start gap-3 rounded-xl p-3 ring-1 ${modo === m ? 'bg-brand-50 ring-brand-300' : 'bg-white ring-slate-200 hover:ring-slate-300'}`}>
      <input type="radio" className="mt-1" checked={modo === m} onChange={() => setModo(m)} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-slate-800">{titulo}</span>
        <span className="block text-xs text-slate-500">{sub}</span>
      </span>
    </label>
  )
  return (
    <Modal
      title="Relatórios da conciliação"
      subtitulo="Escolha o período e o formato. O PDF é o relatório completo (você escolhe as seções antes de gerar); o Excel traz todas as abas."
      onClose={onClose}
      largura="max-w-2xl"
      footer={
        <>
          <span className="mr-auto self-center text-sm text-slate-600">{escolhido ? escolhido.rotulo : 'Informe as datas'}</span>
          <button className="btn-secondary" disabled={!escolhido} onClick={() => escolhido && onExcel(escolhido)}>
            <FileSpreadsheet className="h-4 w-4" /> Planilha Excel
          </button>
          <button className="btn-primary" disabled={!escolhido} onClick={() => escolhido && onPdf(escolhido)}>
            <FileText className="h-4 w-4" /> Relatório em PDF
          </button>
        </>
      }
    >
      <div className="grid gap-2">
        {opcao('tela', 'Período aberto na tela', per.rotulo)}
        {opcao(
          'mes',
          'Mês',
          <span className="mt-1 flex gap-2" onClick={() => setModo('mes')}>
            <select className="input w-auto cursor-pointer py-1" value={mes} onChange={(e) => setMes(Number(e.target.value))}>
              {MESES_NOME.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
            <select className="input w-auto cursor-pointer py-1" value={ano} onChange={(e) => setAno(Number(e.target.value))}>
              {anos.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </span>,
        )}
        {opcao(
          'ano',
          'Ano inteiro (com a evolução mês a mês)',
          <span className="mt-1 flex gap-2" onClick={() => setModo('ano')}>
            <select className="input w-auto cursor-pointer py-1" value={ano} onChange={(e) => setAno(Number(e.target.value))}>
              {anos.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </span>,
        )}
        {opcao(
          'livre',
          'Outro período (datas)',
          <span className="mt-1 flex flex-wrap items-center gap-2" onClick={() => setModo('livre')}>
            <input type="date" className="input w-auto py-1" value={ini} onChange={(e) => setIni(e.target.value)} />
            até
            <input type="date" className="input w-auto py-1" value={fim} onChange={(e) => setFim(e.target.value)} />
          </span>,
        )}
      </div>
      <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
        <b>O relatório traz:</b> resumo e ponte de saldos, indicadores, evolução mês a mês, composição do saldo por fornecedor, notas conciliadas e não conciliadas, pagamentos (com as notas de cada
        um), pagamentos sem nota, ajustes a lançar com débito e crédito, pagamentos manuais, anotações, movimento do razão e base normativa, com espaço para assinatura.
      </div>
    </Modal>
  )
}

// ================================================================ LANÇAMENTOS QUE SAÍRAM DO RAZÃO

export function ModalAusentes({ dados, ids, onClose, onExcluir }: { dados: Dados; ids: string[]; onClose: () => void; onExcluir: (ids: string[]) => void }) {
  const [marcados, setMarcados] = useState<string[]>([])
  const sits = useMemo(() => new Map(situacoes(dados).map((s) => [s.t.id, s])), [dados])
  const lancs = dados.lancs.filter((l) => ids.includes(l.id))
  const situacao = (l: Lanc) => {
    if (l.c > 0) {
      const st = l.tit ? sits.get(l.tit) : undefined
      const pagos = st?.pagamentos.length ?? 0
      return pagos ? `Nota com ${pagos} pagamento(s) vinculado(s) — os pagamentos voltam para "sem nota"` : 'Nota sem pagamento'
    }
    const ps = partesDe(l)
    if (ps.length) return `Pagamento vinculado a ${ps.map((p) => (sits.get(p.tit) ? refNota(sits.get(p.tit)!) : 'nota')).join(', ')}`
    if (l.ajuste) return `Classificado: ${TIPOS_AJUSTE[l.ajuste.tipo].nome}`
    return 'Pagamento sem nota'
  }
  return (
    <Modal
      title="Lançamentos que saíram do razão"
      subtitulo="Estavam salvos na conciliação, mas não aparecem no razão importado para o mesmo período (excluídos ou alterados na contabilidade)."
      onClose={onClose}
      largura="max-w-4xl"
      footer={
        <>
          <button className="btn-ghost mr-auto" onClick={() => setMarcados(marcados.length === lancs.length ? [] : lancs.map((l) => l.id))}>
            {marcados.length === lancs.length ? 'Desmarcar todos' : 'Marcar todos'}
          </button>
          <button className="btn-secondary" onClick={onClose}>
            Manter todos
          </button>
          <button className="btn-danger" disabled={!marcados.length} onClick={() => onExcluir(marcados)}>
            <Trash2 className="h-4 w-4" /> Excluir selecionados ({marcados.length})
          </button>
        </>
      }
    >
      <div className="rounded-xl bg-white ring-1 ring-slate-200">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200">
            <tr>
              <th className="w-8" />
              <th className={th}>Data</th>
              <th className={th}>Histórico</th>
              <th className={`${th} text-right`}>Débito</th>
              <th className={`${th} text-right`}>Crédito</th>
              <th className={th}>Na conciliação</th>
            </tr>
          </thead>
          <tbody>
            {lancs.map((l) => (
              <tr key={l.id} className="cursor-pointer border-b border-slate-100 hover:bg-slate-50" onClick={() => setMarcados((m) => (m.includes(l.id) ? m.filter((x) => x !== l.id) : [...m, l.id]))}>
                <td className="pl-2">
                  <input type="checkbox" readOnly checked={marcados.includes(l.id)} />
                </td>
                <td className={`${td} whitespace-nowrap`}>{br(l.data)}</td>
                <td className={td}>{l.hist}</td>
                <td className={num}>{l.d ? fmtMoeda(l.d) : ''}</td>
                <td className={num}>{l.c ? fmtMoeda(l.c) : ''}</td>
                <td className={`${td} text-xs text-slate-600`}>{situacao(l)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">
        Se o lançamento só mudou de valor ou histórico na contabilidade, a versão nova já entrou como lançamento novo: exclua a antiga e refaça o vínculo. Se o razão enviado era de só uma parte das
        contas, mantenha todos.
      </p>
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
  const lista = dados.lancs.filter((l) => !l.manual && (todos || (l.data >= per.ini && l.data <= per.fim)) && casa(busca, l.hist, l.forn, l.nf, (l.d || l.c).toFixed(2), br(l.data), l.obs))
  const editar = (l: Lanc, p: Partial<Lanc>) =>
    mudar((d) => {
      let novo: Dados = { ...d, lancs: d.lancs.map((x) => (x.id === l.id ? { ...x, ...p } : x)) }
      // crédito único da nota: a nota acompanha a correção
      if (l.c > 0 && l.tit && d.lancs.filter((x) => x.tit === l.tit && x.c > 0).length === 1)
        novo = { ...novo, titulos: novo.titulos.map((t) => (t.id === l.tit ? { ...t, ...(p.forn !== undefined ? { forn: p.forn } : {}), ...(p.nf !== undefined ? { nf: p.nf } : {}) } : t)) }
      return novo
    })
  const si = dados.saldoInicial && (todos || dados.saldoInicial.data < per.ini) ? dados.saldoInicial.valor : 0
  let saldo = todos ? si : r2(si + dados.lancs.filter((l) => l.data < per.ini && !l.manual).reduce((s, l) => s + l.c - l.d, 0))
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
              <th className="w-8" />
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
                <td className="align-top">
                  <button
                    className="icon-btn h-7 w-7 hover:text-rose-600"
                    title="Excluir este lançamento (ex.: saiu do razão ou mudou de data na contabilidade)"
                    onClick={() => {
                      const ligado = l.tit || l.rateio?.length || l.ajuste
                      if (
                        confirm(
                          `Excluir o lançamento de ${br(l.data)} — ${l.hist} (${fmtMoeda(l.d || l.c)})?${ligado ? '\n\nEle está vinculado a uma nota ou classificado; o vínculo será desfeito.' : ''}`,
                        )
                      )
                        mudar((d) => removerLancamentos(d, [l.id]))
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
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
