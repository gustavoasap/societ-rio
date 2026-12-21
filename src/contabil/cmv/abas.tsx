import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { AlertTriangle, ArrowRightLeft, Building2, Check, Eye, EyeOff, Pencil, ClipboardPaste, Link2, Plus, RotateCcw, Search, Trash2, Undo2 } from 'lucide-react'
import { classificarCfop, labelNatureza } from '../../tributario/engine/cfop'
import type { MovEstoque } from '../../tributario/engine/estoque'
import {
  NOME_TRATAMENTO,
  TRATAMENTOS_ENTRADA,
  TRATAMENTOS_SAIDA,
  lerEstoqueColado,
  motivoFora,
  notasForaPorCfop,
  devolucoesSemCompra,
  devolucaoMaiorQueCompra,
  chaveNota,
  chaveItem,
  ajustarItem,
  type AjusteItem,
  custoLiquido,
  vinculoDe,
  sugestoesNcm,
  type MovMes,
  type AcaoSugestao,
  tratamentoCfop,
  tratamentoPadrao,
  ARQ_MOVIDA,
  produtosComprados,
  produtosVendidos,
  sugerirComprados,
  termosBusca,
  resumoCfops,
  resumoNotas,
  resumoParceiros,
  type ArquivoCmv,
  type ConfigCmv,
  type EstoqueNcm,
  type LinhaCmv,
  type MovCmv,
  type OrigemEI,
  type ProdutoComprado,
  type ProdutoVendido,
  type ResultadoCmv,
  type ResumoNota,
  type SituacaoVendido,
  type Vinculo,
  type RegraEstoqueOutra,
} from './calculo'
import { ORIGEM_EI, fmtCnpj, fmtMoeda, fmtNcm, fmtNum, fmtQtd, fmtUnit, mesCurto } from './util'
import { Modal } from '../../components/ui'
import { BuscaCliente } from '../../components/BuscaCliente'
import { formatarData } from '../../lib/format'

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

const th = 'px-2 py-2 text-right text-[0.6875rem] font-semibold tracking-wide whitespace-nowrap text-slate-500 uppercase'
const thL = th.replace('text-right', 'text-left')
const td = 'px-2 py-1.5 text-right whitespace-nowrap tabular-nums'
const tdL = 'px-2 py-1.5 text-left'

function Busca({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="relative block w-full sm:max-w-xs">
      <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input className="input py-2 pl-9" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </label>
  )
}

function Tabela({ children }: { children: ReactNode }) {
  return <div className="overflow-x-auto rounded-xl border border-slate-200">{children}</div>
}

/** NCM com o detalhamento aberto, guardado no endereço (?ncm=): o F5 reabre o mesmo detalhamento. */
function useNcmAberto(): [string | null, (ncm: string | null) => void] {
  const [aberto, setAberto] = useState<string | null>(() => new URLSearchParams(window.location.search).get('ncm'))
  const mudar = (ncm: string | null) => {
    setAberto(ncm)
    const q = new URLSearchParams(window.location.search)
    if (ncm) q.set('ncm', ncm)
    else q.delete('ncm')
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?${q.toString()}`)
  }
  return [aberto, mudar]
}

// ---------------------------------------------------------------- Resultado por NCM (com memória de cálculo)

export function AbaResultado({
  res,
  movimento,
  config,
  onConfig,
  bloqueado,
}: {
  res: ResultadoCmv
  movimento: MovCmv[]
  config: ConfigCmv
  onConfig: (c: ConfigCmv) => void
  bloqueado: boolean
}) {
  const [aberto, setAberto] = useNcmAberto()
  const linhaAberta = aberto ? res.linhas.find((x) => x.ncm === aberto) : null
  const [busca, setBusca] = useState('')
  const [soAlerta, setSoAlerta] = useState(false)
  const [memoria, setMemoria] = useState(true)
  const linhas = useMemo(() => {
    const t = semAcento(busca.trim())
    const d = t.replace(/\D/g, '')
    return res.linhas.filter(
      (l) => (!soAlerta || l.negativo || l.unidades.length > 1 || devolucaoMaiorQueCompra(l)) && (!t || (d && l.ncm.includes(d)) || semAcento(l.desc).includes(t)),
    )
  }, [res.linhas, busca, soAlerta])
  const alertas = res.linhas.filter((l) => l.negativo || l.unidades.length > 1 || devolucaoMaiorQueCompra(l)).length

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Busca value={busca} onChange={setBusca} placeholder="NCM ou descrição" />
        <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={memoria} onChange={(e) => setMemoria(e.target.checked)} /> Mostrar memória de cálculo
        </label>
        {alertas > 0 && (
          <label className="flex cursor-pointer items-center gap-2 text-sm text-amber-700">
            <input type="checkbox" checked={soAlerta} onChange={(e) => setSoAlerta(e.target.checked)} /> Só NCMs com alerta ({alertas})
          </label>
        )}
        <span className="ml-auto text-xs text-slate-400">{linhas.length} NCM(s)</span>
      </div>
      <Tabela>
        <table className="w-full text-sm">
          <thead className="bg-slate-50">
            <tr className="border-b border-slate-200">
              <th className={thL} rowSpan={2}>NCM</th>
              <th className={`${th} border-l border-slate-200 text-center`} colSpan={3}>Estoque inicial</th>
              <th className={`${th} border-l border-slate-200 text-center`} colSpan={2}>Compras</th>
              <th className={`${th} border-l border-slate-200 text-center`} colSpan={2}>(−) Dev. compra</th>
              <th className={`${th} border-l border-slate-200 text-center`} colSpan={3}>Compras líquidas</th>
              <th className={`${th} border-l border-slate-200`} rowSpan={2}>Custo médio</th>
              <th className={`${th} border-l border-slate-200 text-center`} colSpan={3}>Saídas (qtd)</th>
              <th className={`${th} border-l border-slate-200 text-center`} colSpan={3}>Estoque final</th>
              <th className={`${th} border-l border-slate-200`} rowSpan={2}>CMV</th>
              <th className={th} rowSpan={2}>Receita líq.</th>
            </tr>
            <tr className="border-b border-slate-200">
              <th className={`${th} border-l border-slate-200`}>Qtd</th>
              <th className={th}>V. unit.</th>
              <th className={th}>Total</th>
              <th className={`${th} border-l border-slate-200`}>Qtd</th>
              <th className={th}>Total</th>
              <th className={`${th} border-l border-slate-200`}>Qtd</th>
              <th className={th}>Total</th>
              <th className={`${th} border-l border-slate-200`}>Qtd</th>
              <th className={th}>V. unit.</th>
              <th className={th}>Total</th>
              <th className={`${th} border-l border-slate-200`}>Vendas</th>
              <th className={th}>(−) Dev.</th>
              <th className={th}>Líquida</th>
              <th className={`${th} border-l border-slate-200`}>Qtd</th>
              <th className={th}>V. unit.</th>
              <th className={th}>Total</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => (
              <LinhaNcm key={l.ncm} l={l} memoria={memoria} onAbrir={() => setAberto(l.ncm)} />
            ))}
            {!linhas.length && (
              <tr>
                <td colSpan={21} className="px-3 py-6 text-center text-slate-400">
                  Nenhum NCM. Importe os registros de entradas e saídas.
                </td>
              </tr>
            )}
          </tbody>
          {linhas.length > 0 && (
            <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-bold">
              <tr>
                <td className={tdL}>Total geral</td>
                <td className={td} />
                <td className={td} />
                <td className={td}>{fmtNum(res.totais.eiV)}</td>
                <td className={td} />
                <td className={td}>{fmtNum(res.totais.compV)}</td>
                <td className={td} />
                <td className={td}>{fmtNum(res.totais.devCompV)}</td>
                <td className={td} />
                <td className={td} />
                <td className={td}>{fmtNum(res.totais.liqV)}</td>
                <td className={td} />
                <td className={td} colSpan={3} />
                <td className={td} />
                <td className={td} />
                <td className={td}>{fmtNum(res.totais.efV)}</td>
                <td className={td}>{fmtNum(res.totais.cmv)}</td>
                <td className={td}>{fmtNum(res.totais.receita)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </Tabela>
      {linhaAberta && (
        <DetalheNcm l={linhaAberta} movimento={movimento} config={config} onConfig={onConfig} bloqueado={bloqueado} onClose={() => setAberto(null)} />
      )}
    </div>
  )
}

function LinhaNcm({ l, memoria, onAbrir }: { l: LinhaCmv; memoria: boolean; onAbrir: () => void }) {
  const b = 'border-l border-slate-100'
  return (
    <>
      <tr className={`${memoria ? '' : 'border-b border-slate-100'} align-top hover:bg-slate-50/60`}>
        <td className={`${tdL} min-w-52`}>
          <button className="group block cursor-pointer text-left" onClick={onAbrir} title="Abrir o detalhamento do cálculo deste NCM">
            <div className="font-mono text-xs font-semibold text-brand-700 group-hover:underline">{fmtNcm(l.ncm)} ›</div>
            <div className="max-w-64 truncate text-xs text-slate-500 group-hover:text-slate-800">{l.desc || '—'}</div>
          </button>
          {(l.vendOutraQ || l.baixaRecebidaQ) && (
            <div className="mt-0.5 flex flex-wrap gap-1">
              {l.vendOutraQ ? (
                <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[0.65rem] font-semibold text-indigo-700" title="Vendido aqui com mercadoria de outra empresa: só receita aqui; baixa e CMV lá">
                  {fmtQtd(l.vendOutraQ)} un. c/ estoque de outra empresa
                </span>
              ) : null}
              {l.baixaRecebidaQ ? (
                <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[0.65rem] font-semibold text-indigo-700" title="Baixa de vendas feitas por outra empresa com o estoque desta (CMV aqui)">
                  {fmtQtd(l.baixaRecebidaQ)} un. vendidas por outra empresa
                </span>
              ) : null}
            </div>
          )}
          {(l.negativo || l.unidades.length > 1 || devolucaoMaiorQueCompra(l)) && (
            <div className="mt-0.5 flex flex-wrap gap-1">
              {devolucaoMaiorQueCompra(l) && (
                <button onClick={onAbrir} className="cursor-pointer rounded bg-rose-50 px-1.5 py-0.5 text-[0.65rem] font-semibold text-rose-700">
                  Devolução &gt; compra — ver motivo
                </button>
              )}
              {l.negativo && (
                <button onClick={onAbrir} className="cursor-pointer rounded bg-rose-50 px-1.5 py-0.5 text-[0.65rem] font-semibold text-rose-700">
                  Saída &gt; disponível — ver motivo
                </button>
              )}
              {l.unidades.length > 1 && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[0.65rem] font-semibold text-amber-700">Unid.: {l.unidades.join(', ')}</span>}
            </div>
          )}
        </td>
        <td className={`${td} ${b}`}>{fmtQtd(l.eiQ)}</td>
        <td className={td}>{fmtUnit(l.eiV, l.eiQ)}</td>
        <td className={td}>{fmtNum(l.eiV)}</td>
        <td className={`${td} ${b}`}>{fmtQtd(l.compQ)}</td>
        <td className={td}>{fmtNum(l.compV)}</td>
        <td className={`${td} ${b} text-rose-600`}>{l.devCompQ ? fmtQtd(l.devCompQ) : '—'}</td>
        <td className={`${td} text-rose-600`}>{l.devCompV ? fmtNum(l.devCompV) : '—'}</td>
        <td className={`${td} ${b}`}>{fmtQtd(l.liqQ)}</td>
        <td className={td}>{fmtUnit(l.liqV, l.liqQ)}</td>
        <td className={`${td} font-semibold`}>{fmtNum(l.liqV)}</td>
        <td className={`${td} ${b} font-semibold text-brand-700`}>{l.dispQ > 0 ? fmtNum(l.custoMedio, 4) : '—'}</td>
        <td className={`${td} ${b}`}>{fmtQtd(l.vendQ)}</td>
        <td className={`${td} text-rose-600`}>{l.devVendQ ? fmtQtd(l.devVendQ) : '—'}</td>
        <td className={td}>{fmtQtd(l.saidaQ)}</td>
        <td className={`${td} ${b}`}>{fmtQtd(l.efQ)}</td>
        <td className={td}>{fmtUnit(l.efV, l.efQ)}</td>
        <td className={`${td} font-semibold`}>{fmtNum(l.efV)}</td>
        <td className={`${td} ${b} font-bold text-slate-900`}>{fmtNum(l.cmv)}</td>
        <td className={td}>{fmtNum(l.receita)}</td>
      </tr>
      {memoria && (
        <tr className="border-b border-slate-100 bg-slate-50/50">
          <td colSpan={20} className="px-3 pt-1 pb-2">
            <Memoria l={l} />
          </td>
        </tr>
      )}
    </>
  )
}

/** Memória de cálculo do NCM (sempre à vista). */
export function Memoria({ l }: { l: LinhaCmv }) {
  const n = fmtNum
  const q = fmtQtd
  const item = 'whitespace-nowrap'
  return (
    <div className="space-y-1 text-xs text-slate-600">
      <div className="flex flex-wrap gap-x-5 gap-y-1">
        <span className={item}>
          <b>Compras líq.</b> = {n(l.compV)} − {n(l.devCompV)} = <b>{n(l.liqV)}</b> ({q(l.compQ)} − {q(l.devCompQ)} = {q(l.liqQ)} un.)
        </span>
        <span className={item}>
          <b>Custo médio</b> ={' '}
          {l.dispQ > 0 ? (
            <>
              ({n(l.eiV)} + {n(l.liqV)}) ÷ ({q(l.eiQ)} + {q(l.liqQ)}) = <b>{n(l.custoMedio, 4)}</b>
            </>
          ) : (
            'sem quantidade disponível'
          )}
        </span>
        <span className={item}>
          <b>Saídas líq.</b> = {q(l.vendQ)} − {q(l.devVendQ)} = <b>{q(l.saidaQ)}</b> un.
        </span>
        <span className={item}>
          <b>EF</b> ={' '}
          {l.negativo ? (
            <span className="text-rose-600">0 (saídas maiores que o disponível — confira o estoque inicial, as notas e os CFOPs)</span>
          ) : (
            <>
              ({q(l.dispQ)} − {q(l.saidaQ)}) × {n(l.custoMedio, 4)} = <b>{n(l.efV)}</b>
            </>
          )}
        </span>
        <span className={item}>
          <b>CMV</b> = {n(l.eiV)} + {n(l.liqV)} − {n(l.efV)} = <b className="text-slate-900">{n(l.cmv)}</b>
        </span>
      </div>
      {l.memo.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {l.memo.map((m) => (
            <span
              key={`${m.cfop}|${m.kit ?? ''}`}
              className={`rounded-md px-1.5 py-0.5 ring-1 ring-inset ${m.kit ? 'bg-violet-50 text-violet-800 ring-violet-200' : m.tratamento === 'compra' || m.tratamento === 'dev_venda' ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-sky-50 text-sky-800 ring-sky-200'}`}
              title={`${NOME_TRATAMENTO[m.tratamento]}${m.kit ? ` — componente do kit/vínculo "${m.kit}"` : ''}`}
            >
              CFOP {m.cfop}
              {m.kit ? ` · kit "${m.kit.slice(0, 30)}"` : ''} · {q(m.qtd)} un. · {fmtMoeda(m.valor)}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- Notas de compra

export function AbaNotas({
  movimento,
  config,
  onConfig,
  onMover,
  onDesfazer,
  onTrazer,
  onDesfazerIntercompany,
  bloqueado,
}: {
  movimento: MovCmv[]
  config: ConfigCmv
  onConfig: (c: ConfigCmv) => void
  onMover: (n: ResumoNota) => void
  onDesfazer: (n: ResumoNota) => void
  onTrazer?: () => void
  onDesfazerIntercompany: (n: ResumoNota) => void
  bloqueado: boolean
}) {
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState<'todas' | 'excluidas' | 'compra' | 'dev_compra' | 'movidas' | 'intercompany'>('todas')
  const notas = useMemo(() => resumoNotas(movimento, config), [movimento, config])
  const lista = useMemo(() => {
    const t = semAcento(busca.trim())
    return notas.filter(
      (n) =>
        (filtro === 'todas' || (filtro === 'intercompany' ? n.cedidaPara || n.veioDeEmpresa : filtro === 'excluidas' ? n.excluida || n.foraPorCfop : filtro === 'movidas' ? n.movidaPara || n.veioDe : n.tratamento === filtro)) &&
        (!t || n.nota.includes(t) || semAcento(n.nome).includes(t) || n.doc.includes(t.replace(/\D/g, '') || '§') || n.ncms.some((x) => x.includes(t.replace(/\D/g, '') || '§'))),
    )
  }, [notas, busca, filtro])
  const marcar = (chaves: string[], considerar: boolean) => {
    const s = new Set(config.notasExcluidas)
    chaves.forEach((k) => (considerar ? s.delete(k) : s.add(k)))
    onConfig({ ...config, notasExcluidas: [...s] })
  }
  const fora = notas.filter((n) => n.excluida || n.foraPorCfop)
  const orfas = useMemo(() => devolucoesSemCompra(movimento, config), [movimento, config])
  const [editando, setEditando] = useState<ResumoNota | null>(null)

  return (
    <div className="space-y-3">
      <p className="rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-800">
        Notas de <b>compra</b> (entradas) e de <b>devolução de compra</b> (saídas). Use <b>Desconsiderar</b> nas que não devem entrar no CMV, ou <b>Mover</b> para
        considerar a nota em outra competência (ex.: escriturada em maio, mercadoria recebida em junho). Nota com CFOP marcado como “Não considerar” na aba
        CFOPs sai inteira do cálculo. Se a compra foi devolvida e a devolução também está no registro de saídas, desconsidere as <b>duas</b> — ou mantenha as
        duas (a devolução já desconta a compra); desconsiderar só uma delas desconta duas vezes ou deixa a compra inteira.
      </p>
      {orfas.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800 ring-1 ring-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span className="flex-1">
            {orfas.size} devolução(ões) de compra continua(m) no cálculo, mas a compra correspondente está fora (
            {[...orfas.values()].flat().map((x) => `NF ${x}`).join(', ')}). Isso deixa as compras líquidas e o CMV negativos.
          </span>
          {!bloqueado && (
            <button className="btn-secondary btn-sm" onClick={() => marcar([...orfas.keys()], false)}>
              <EyeOff className="h-3.5 w-3.5" /> Desconsiderar também essas devoluções
            </button>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Busca value={busca} onChange={setBusca} placeholder="Nota, fornecedor, CNPJ ou NCM" />
        <select className="input w-auto py-2" value={filtro} onChange={(e) => setFiltro(e.target.value as typeof filtro)}>
          <option value="todas">Todas ({notas.length})</option>
          <option value="compra">Compras</option>
          <option value="dev_compra">Devoluções de compra</option>
          <option value="excluidas">Desconsideradas ({fora.length})</option>
          <option value="movidas">Com competência alterada ({notas.filter((n) => n.movidaPara || n.veioDe).length})</option>
          <option value="intercompany">Intercompany ({notas.filter((n) => n.cedidaPara || n.veioDeEmpresa).length})</option>
        </select>
        {!bloqueado && lista.length > 0 && (
          <div className="flex gap-1.5">
            <button className="btn-secondary btn-sm" onClick={() => marcar(lista.filter((n) => !n.foraPorCfop).map((n) => n.chave), true)}>
              Considerar as {lista.length} listadas
            </button>
            <button className="btn-secondary btn-sm" onClick={() => marcar(lista.filter((n) => !n.foraPorCfop).map((n) => n.chave), false)}>
              Desconsiderar as {lista.length} listadas
            </button>
          </div>
        )}
        {!bloqueado && onTrazer && (
          <button className="btn-secondary btn-sm" onClick={onTrazer} title="Nota faturada para outra empresa (não filial) e vendida por esta">
            <Building2 className="h-3.5 w-3.5" /> Trazer nota de outra empresa
          </button>
        )}
        <span className="ml-auto text-xs text-slate-500">
          Desconsideradas: {fora.length} nota(s) · {fmtMoeda(fora.reduce((s, n) => s + n.custo, 0))}
        </span>
      </div>
      <Tabela>
        <table className="w-full text-sm">
          <thead className="bg-slate-50">
            <tr className="border-b border-slate-200">
              <th className={thL}>Situação</th>
              <th className={thL}>Tipo</th>
              <th className={thL}>Data</th>
              <th className={thL}>Nota</th>
              <th className={thL}>Fornecedor</th>
              <th className={thL}>CFOP</th>
              <th className={th}>NCMs</th>
              <th className={th}>Qtd</th>
              <th className={th}>Custo (CMV)</th>
              <th className={thL}>Ações</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((n) => (
              <tr key={n.chave} className={`border-b border-slate-100 ${n.excluida || n.movidaPara || n.foraPorCfop || n.cedidaPara ? 'bg-rose-50/40 text-slate-400' : ''}`}>
                <td className={`${tdL} whitespace-nowrap`}>
                  {n.cedidaPara ? (
                    <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[0.7rem] font-semibold text-indigo-700" title={`Cedida a ${n.cedidaPara.nome}: entra no CMV de lá`}>
                      Cedida à {String(n.cedidaPara.codigo).padStart(3, '0')} ({mesCurto(n.cedidaPara.comp)})
                    </span>
                  ) : n.veioDeEmpresa ? (
                    <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[0.7rem] font-semibold text-indigo-700" title={`Comprada por ${n.veioDeEmpresa.nome}; entra aqui sem crédito de impostos`}>
                      Veio da {String(n.veioDeEmpresa.codigo).padStart(3, '0')} ({mesCurto(n.veioDeEmpresa.comp)})
                    </span>
                  ) : n.foraPorCfop ? (
                    <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[0.7rem] font-semibold text-slate-600" title="Mude o tratamento do CFOP na aba CFOPs para voltar a nota">
                      Fora pelo CFOP {n.foraPorCfop}
                    </span>
                  ) : n.movidaPara ? (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[0.7rem] font-semibold text-amber-700">Em {mesCurto(n.movidaPara)}</span>
                  ) : n.excluida ? (
                    <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[0.7rem] font-semibold text-rose-700">Desconsiderada</span>
                  ) : orfas.has(n.chave) ? (
                    <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[0.7rem] font-semibold text-rose-800" title="A compra desta devolução está fora do cálculo">
                      Sem a compra (NF {orfas.get(n.chave)!.join(', ')})
                    </span>
                  ) : (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[0.7rem] font-semibold text-emerald-700">Considerada</span>
                  )}
                  {n.ajustada && !n.excluida && !n.foraPorCfop && !n.movidaPara && (
                    <span className="ml-1 rounded-full bg-violet-50 px-2 py-0.5 text-[0.7rem] font-semibold text-violet-700" title="Quantidade ou valor unitário editado à mão">
                      Ajustada
                    </span>
                  )}
                </td>
                <td className={tdL}>
                  {n.tratamento === 'compra' ? (
                    <span className="text-emerald-700">Compra</span>
                  ) : (
                    <span className="text-rose-700">Dev. compra</span>
                  )}
                </td>
                <td className={`${tdL} whitespace-nowrap`}>{formatarData(n.data)}</td>
                <td className={`${tdL} font-mono text-xs`}>{n.nota}</td>
                <td className={tdL}>
                  <div className="max-w-80 truncate" title={n.nome}>
                    {n.nome}
                  </div>
                  <div className="text-xs text-slate-400">{fmtCnpj(n.doc)}</div>
                </td>
                <td className={`${tdL} text-xs`}>{n.cfops.join(', ')}</td>
                <td className={`${td} text-xs`} title={n.ncms.map(fmtNcm).join(', ')}>
                  {n.ncms.length}
                </td>
                <td className={td}>{fmtQtd(n.qtd)}</td>
                <td className={`${td} font-semibold`}>{fmtNum(n.custo)}</td>
                <td className={`${tdL} whitespace-nowrap`}>
                  <div className="flex items-center gap-1">
                    {(n.cedidaPara || n.veioDeEmpresa) && !bloqueado && (
                      <button className="btn-secondary btn-sm" onClick={() => onDesfazerIntercompany(n)} title="Desfazer a nota intercompany nas duas empresas">
                        <Undo2 className="h-3.5 w-3.5" /> Desfazer intercompany
                      </button>
                    )}
                    {!bloqueado &&
                      !n.movidaPara &&
                      !n.foraPorCfop &&
                      !n.cedidaPara &&
                      !n.veioDeEmpresa &&
                      (n.excluida ? (
                        <button className="btn-secondary btn-sm" onClick={() => marcar([n.chave], true)} title="Voltar a nota para o cálculo">
                          <Eye className="h-3.5 w-3.5" /> Considerar
                        </button>
                      ) : (
                        <>
                          <button className="btn-secondary btn-sm" onClick={() => marcar([n.chave], false)} title="Tirar a nota do CMV (ex.: compra devolvida)">
                            <EyeOff className="h-3.5 w-3.5" /> Desconsiderar
                          </button>
                          <button className="btn-secondary btn-sm" onClick={() => setEditando(n)} title="Editar quantidade ou valor unitário dos itens (meia nota)">
                            <Pencil className="h-3.5 w-3.5" /> Editar itens
                          </button>
                        </>
                      ))}
                  {n.movidaPara ? (
                    <span className="inline-flex items-center gap-1 text-xs text-amber-700">
                      levada para {mesCurto(n.movidaPara)}
                      {!bloqueado && (
                        <button className="icon-btn h-6 w-6" title="Desfazer: voltar a nota para este mês" onClick={() => onDesfazer(n)}>
                          <Undo2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </span>
                  ) : n.veioDe ? (
                    <span className="inline-flex items-center gap-1 text-xs text-sky-700">
                      veio de {mesCurto(n.veioDe)}
                      {!bloqueado && (
                        <button className="icon-btn h-6 w-6" title={`Desfazer: devolver a nota para ${mesCurto(n.veioDe)}`} onClick={() => onDesfazer(n)}>
                          <Undo2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </span>
                  ) : (
                    !bloqueado &&
                    !n.excluida &&
                    !n.foraPorCfop &&
                    !n.cedidaPara &&
                    !n.veioDeEmpresa && (
                      <button className="btn-ghost btn-sm" title="Considerar esta nota em outra competência" onClick={() => onMover(n)}>
                        <ArrowRightLeft className="h-3.5 w-3.5" /> Mover
                      </button>
                    )
                  )}
                  </div>
                </td>
              </tr>
            ))}
            {!lista.length && (
              <tr>
                <td colSpan={10} className="px-3 py-6 text-center text-slate-400">
                  Nenhuma nota de compra.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Tabela>
      {editando && (
        <EditorItensNota
          nota={editando}
          itens={movimento.filter((m) => chaveNota(m) === editando.chave)}
          config={config}
          onClose={() => setEditando(null)}
          onSalvar={(ajustes) => {
            onConfig({ ...config, ajustesItens: ajustes })
            setEditando(null)
          }}
        />
      )}
    </div>
  )
}

/** Edição manual dos itens de uma nota: quantidade e valor unitário considerados ("meia nota"). */
function EditorItensNota({
  nota,
  itens,
  config,
  onClose,
  onSalvar,
}: {
  nota: ResumoNota
  itens: MovCmv[]
  config: ConfigCmv
  onClose: () => void
  onSalvar: (ajustes: Record<string, AjusteItem>) => void
}) {
  const unitOriginal = (m: MovCmv) => (m.qtd ? m.custo / m.qtd : 0)
  const [valores, setValores] = useState<Record<string, { qtd: string; unit: string }>>(() =>
    Object.fromEntries(
      itens.map((m) => {
        const a = config.ajustesItens?.[chaveItem(m)]
        return [chaveItem(m), { qtd: String(a?.qtd ?? m.qtd).replace('.', ','), unit: (a?.unit ?? unitOriginal(m)).toFixed(4).replace('.', ',') }]
      }),
    ),
  )
  const [pct, setPct] = useState('50')
  const num = (t: string) => {
    const x = Number(t.replace(/\./g, '').replace(',', '.'))
    return Number.isFinite(x) ? x : NaN
  }
  const linhas = itens.map((m) => {
    const v = valores[chaveItem(m)]
    const qtd = num(v.qtd)
    const unit = num(v.unit)
    const total = Number.isFinite(qtd) && Number.isFinite(unit) ? Math.round(qtd * unit * 100) / 100 : NaN
    const mudou = Math.abs(qtd - m.qtd) > 1e-9 || Math.abs(unit - unitOriginal(m)) > 0.00005
    return { m, qtd, unit, total, mudou }
  })
  const valido = linhas.every((l) => Number.isFinite(l.total) && l.qtd >= 0 && l.unit >= 0)
  const totalOrig = itens.reduce((s, m) => s + m.custo, 0)
  const totalNovo = linhas.reduce((s, l) => s + (Number.isFinite(l.total) ? l.total : 0), 0)
  const aplicarPct = () => {
    const p = num(pct)
    if (!Number.isFinite(p)) return
    setValores(Object.fromEntries(itens.map((m) => [chaveItem(m), { qtd: String(Math.round(m.qtd * p * 100) / 10000).replace('.', ','), unit: unitOriginal(m).toFixed(4).replace('.', ',') }])))
  }
  const restaurar = () => setValores(Object.fromEntries(itens.map((m) => [chaveItem(m), { qtd: String(m.qtd).replace('.', ','), unit: unitOriginal(m).toFixed(4).replace('.', ',') }])))
  function salvar() {
    const novos = { ...(config.ajustesItens ?? {}) }
    for (const l of linhas) {
      const k = chaveItem(l.m)
      if (l.mudou) novos[k] = { qtd: Math.round(l.qtd * 10000) / 10000, unit: Math.round(l.unit * 10000) / 10000 }
      else delete novos[k]
    }
    onSalvar(novos)
  }
  return (
    <Modal
      title={`Editar itens da NF ${nota.nota}`}
      subtitulo={`${nota.nome} · ${nota.tratamento === 'compra' ? 'Compra' : 'Devolução de compra'} · ${nota.data ? nota.data.split('-').reverse().join('/') : ''}`}
      largura="max-w-7xl"
      onClose={onClose}
      footer={
        <>
          <button className="btn-ghost mr-auto" onClick={restaurar}>
            <RotateCcw className="h-4 w-4" /> Voltar ao original
          </button>
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" onClick={salvar} disabled={!valido}>
            Aplicar ajuste
          </button>
        </>
      }
    >
      <p className="rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-800">
        Use para “meia nota” ou nota com quantidade/valor diferente do recebido: informe a quantidade e o valor unitário que devem entrar no CMV. O valor unitário é o
        custo de compra por unidade (produtos − desconto + frete + seguro + outras despesas + IPI + ICMS-ST); os créditos de ICMS/PIS/COFINS, quando houver, acompanham na
        mesma proporção. O ajuste vale só neste mês e fica marcado como “Ajustada”.
      </p>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-slate-600">Considerar</span>
        <input className="input w-20 py-1.5 text-right" value={pct} onChange={(e) => setPct(e.target.value)} inputMode="decimal" aria-label="Percentual da nota" />
        <span className="text-slate-600">% das quantidades de todos os itens</span>
        <button className="btn-secondary btn-sm" onClick={aplicarPct}>
          Aplicar
        </button>
      </div>
      <div className="overflow-x-auto rounded-xl bg-white ring-1 ring-slate-200">
        <table className="w-full text-sm">
          <thead className="bg-slate-50">
            <tr className="border-b border-slate-200">
              <th className={thL}>Produto</th>
              <th className={thL}>NCM · CFOP</th>
              <th className={th}>Qtd na nota</th>
              <th className={th}>V. unit. na nota</th>
              <th className={th}>Total na nota</th>
              <th className={th}>Qtd considerada</th>
              <th className={th}>V. unit. considerado</th>
              <th className={th}>Total considerado</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map(({ m, total, mudou }) => {
              const k = chaveItem(m)
              return (
                <tr key={k} className={`border-b border-slate-100 ${mudou ? 'bg-violet-50/50' : ''}`}>
                  <td className={tdL}>
                    <div className="max-w-56 truncate" title={m.desc}>
                      {m.desc}
                    </div>
                    <div className="font-mono text-xs text-slate-400">
                      {m.cod} {m.un && `· ${m.un}`}
                    </div>
                  </td>
                  <td className={`${tdL} font-mono text-xs whitespace-nowrap`}>
                    {fmtNcm(m.ncm)} · {m.cfop}
                  </td>
                  <td className={td}>{fmtQtd(m.qtd)}</td>
                  <td className={td}>{fmtNum(unitOriginal(m), 4)}</td>
                  <td className={td}>{fmtNum(m.custo)}</td>
                  <td className={td}>
                    <input
                      className="input w-24 py-1 text-right"
                      inputMode="decimal"
                      value={valores[k].qtd}
                      onChange={(e) => setValores({ ...valores, [k]: { ...valores[k], qtd: e.target.value } })}
                      aria-label="Quantidade considerada"
                    />
                  </td>
                  <td className={td}>
                    <input
                      className="input w-28 py-1 text-right"
                      inputMode="decimal"
                      value={valores[k].unit}
                      onChange={(e) => setValores({ ...valores, [k]: { ...valores[k], unit: e.target.value } })}
                      aria-label="Valor unitário considerado"
                    />
                  </td>
                  <td className={`${td} font-semibold ${Number.isFinite(total) ? '' : 'text-rose-600'}`}>{Number.isFinite(total) ? fmtNum(total) : 'inválido'}</td>
                </tr>
              )
            })}
          </tbody>
          <tfoot className="bg-slate-50 font-bold">
            <tr>
              <td className={tdL} colSpan={4}>
                Total da nota
              </td>
              <td className={td}>{fmtNum(totalOrig)}</td>
              <td className={td} colSpan={2} />
              <td className={td}>{fmtNum(totalNovo)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="text-xs text-slate-500">
        Diferença: {fmtMoeda(totalNovo - totalOrig)} ({totalOrig ? ((totalNovo / totalOrig) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) : '—'}% da nota). Clique em Salvar na
        apuração depois de aplicar.
      </p>
    </Modal>
  )
}

// ---------------------------------------------------------------- CFOPs

/** CFOP no período todo da empresa (todas as apurações). */
export interface CfopEmpresa {
  cfop: string
  t: 'E' | 'S'
  meses: string[]
  itens: number
  valor: number
}

export function AbaCfops({
  movimento,
  config,
  empresa,
  onConfig,
  bloqueado,
}: {
  movimento: MovCmv[]
  config: ConfigCmv
  /** CFOPs de todos os meses da empresa (null enquanto carrega) */
  empresa: CfopEmpresa[] | null
  onConfig: (c: ConfigCmv) => void
  bloqueado: boolean
}) {
  const doMes = useMemo(() => new Map(resumoCfops(movimento, config).map((c) => [c.cfop, c])), [movimento, config])
  const linhas = useMemo(() => {
    const m = new Map<string, { cfop: string; t: 'E' | 'S'; meses: string[]; itensMes: number; valorMes: number; valorPeriodo: number }>()
    for (const e of empresa ?? []) m.set(e.cfop, { cfop: e.cfop, t: e.t, meses: e.meses, itensMes: 0, valorMes: 0, valorPeriodo: e.valor })
    for (const c of doMes.values()) {
      const x = m.get(c.cfop) ?? { cfop: c.cfop, t: c.t, meses: [], itensMes: 0, valorMes: 0, valorPeriodo: c.valor }
      x.itensMes = c.itens
      x.valorMes = c.valor
      m.set(c.cfop, x)
    }
    return [...m.values()].sort((a, b) => a.cfop.localeCompare(b.cfop))
  }, [empresa, doMes])
  const mudar = (cfop: string, t: MovEstoque) => {
    const c = { ...config.cfops }
    if (t === tratamentoPadrao(cfop)) delete c[cfop]
    else c[cfop] = t
    onConfig({ ...config, cfops: c })
  }
  const bloco = (t: 'E' | 'S') => {
    const lista = linhas.filter((c) => c.t === t)
    return (
      <div>
        <h4 className="mb-2 text-sm font-bold text-slate-700">{t === 'E' ? 'Entradas' : 'Saídas'}</h4>
        <Tabela>
          <table className="w-full text-sm">
            <thead className="bg-slate-50">
              <tr className="border-b border-slate-200">
                <th className={thL}>CFOP</th>
                <th className={thL}>Natureza</th>
                <th className={thL}>Aparece em</th>
                <th className={th}>Itens no mês</th>
                <th className={th}>Valor no mês</th>
                <th className={th}>Valor no período</th>
                <th className={thL}>Tratamento no CMV</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((c) => {
                const trat = tratamentoCfop(c.cfop, config)
                const padrao = tratamentoPadrao(c.cfop)
                return (
                  <tr key={c.cfop} className={`border-b border-slate-100 ${trat === 'neutro' ? 'text-slate-400' : ''} ${c.itensMes ? '' : 'bg-slate-50/60'}`}>
                    <td className={`${tdL} font-mono font-semibold`}>{c.cfop}</td>
                    <td className={`${tdL} text-xs`}>{labelNatureza(classificarCfop(c.cfop))}</td>
                    <td className={`${tdL} text-xs`}>{c.meses.length ? c.meses.map(mesCurto).join(', ') : 'este mês'}</td>
                    <td className={td}>{c.itensMes || '—'}</td>
                    <td className={td}>{c.itensMes ? fmtNum(c.valorMes) : '—'}</td>
                    <td className={td}>{fmtNum(c.valorPeriodo)}</td>
                    <td className={tdL}>
                      <div className="flex items-center gap-1">
                        <select className="input w-auto py-1.5 text-xs" disabled={bloqueado} value={trat} onChange={(e) => mudar(c.cfop, e.target.value as MovEstoque)}>
                          {(t === 'E' ? TRATAMENTOS_ENTRADA : TRATAMENTOS_SAIDA).map((x) => (
                            <option key={x} value={x}>
                              {NOME_TRATAMENTO[x]}
                              {x === padrao ? ' (padrão)' : ''}
                            </option>
                          ))}
                        </select>
                        {trat !== padrao && (
                          <button className="icon-btn h-7 w-7" disabled={bloqueado} title={`Voltar ao padrão: ${NOME_TRATAMENTO[padrao]}`} onClick={() => mudar(c.cfop, padrao)}>
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
              {!lista.length && (
                <tr>
                  <td colSpan={7} className="px-3 py-4 text-center text-slate-400">
                    {empresa === null ? 'Carregando os CFOPs da empresa...' : `Sem ${t === 'E' ? 'registro de entradas' : 'registro de saídas'} importado.`}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Tabela>
      </div>
    )
  }
  return (
    <div className="space-y-4">
      <p className="rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-800">
        Aqui aparecem os CFOPs de <b>todos os meses</b> importados da empresa (as linhas em cinza não têm movimento no mês aberto). O tratamento padrão segue a
        natureza do CFOP (Ajuste SINIEF 07/2001): transferências entre matriz e filial (x152), remessas e retornos de armazém/marketplace (x905, x907, x949) já
        ficam fora do CMV. Marcar um CFOP de compra como “Não considerar” tira do cálculo a <b>nota inteira</b> que tem esse CFOP. Ao salvar com “Aplicar
        filtros e vínculos a todos os meses abertos”, a escolha vale para o período inteiro.
      </p>
      {bloco('E')}
      {bloco('S')}
    </div>
  )
}

// ---------------------------------------------------------------- Fornecedores / clientes

export function AbaParceiros({ movimento, config, onConfig, bloqueado }: { movimento: MovCmv[]; config: ConfigCmv; onConfig: (c: ConfigCmv) => void; bloqueado: boolean }) {
  const [busca, setBusca] = useState('')
  const [soFora, setSoFora] = useState(false)
  const parceiros = useMemo(() => resumoParceiros(movimento, config), [movimento, config])
  const lista = useMemo(() => {
    const t = semAcento(busca.trim())
    const d = t.replace(/\D/g, '')
    return parceiros.filter((p) => (!soFora || p.excluido) && (!t || semAcento(p.nome).includes(t) || (d.length >= 3 && p.doc.includes(d))))
  }, [parceiros, busca, soFora])
  const marcar = (chaves: string[], considerar: boolean) => {
    const s = new Set(config.parceirosExcluidos)
    chaves.forEach((k) => (considerar ? s.delete(k) : s.add(k)))
    onConfig({ ...config, parceirosExcluidos: [...s] })
  }
  const fora = parceiros.filter((p) => p.excluido).length
  return (
    <div className="space-y-3">
      <p className="rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-800">
        Desmarque fornecedores/clientes cujas notas não representam compra ou venda (ex.: Amazon, quando é só transferência de mercadoria para o centro de
        distribuição). Dica: busque “amazon” e use “Desconsiderar os listados” para pegar todos os CNPJs de uma vez. A escolha passa para os meses seguintes.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Busca value={busca} onChange={setBusca} placeholder="Nome ou CNPJ" />
        <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={soFora} onChange={(e) => setSoFora(e.target.checked)} /> Só desconsiderados ({fora})
        </label>
        {!bloqueado && lista.length > 0 && (
          <div className="flex gap-1.5">
            <button className="btn-secondary btn-sm" onClick={() => marcar(lista.map((p) => p.chave), true)}>
              Considerar os {lista.length} listados
            </button>
            <button className="btn-secondary btn-sm" onClick={() => marcar(lista.map((p) => p.chave), false)}>
              Desconsiderar os {lista.length} listados
            </button>
          </div>
        )}
      </div>
      <Tabela>
        <table className="w-full text-sm">
          <thead className="bg-slate-50">
            <tr className="border-b border-slate-200">
              <th className={thL}>Considerar</th>
              <th className={thL}>Fornecedor / cliente</th>
              <th className={thL}>CFOPs</th>
              <th className={th}>Entradas</th>
              <th className={th}>Saídas</th>
            </tr>
          </thead>
          <tbody>
            {lista.slice(0, 500).map((p) => (
              <tr key={p.chave} className={`border-b border-slate-100 ${p.excluido ? 'bg-rose-50/40 text-slate-400' : ''}`}>
                <td className={tdL}>
                  <input type="checkbox" className="h-4 w-4 cursor-pointer" disabled={bloqueado} checked={!p.excluido} onChange={(e) => marcar([p.chave], e.target.checked)} />
                </td>
                <td className={tdL}>
                  <div>{p.nome || '—'}</div>
                  <div className="text-xs text-slate-400">{fmtCnpj(p.doc)}</div>
                </td>
                <td className={`${tdL} text-xs`}>{p.cfops.join(', ')}</td>
                <td className={td}>{p.entradas ? fmtNum(p.entradas) : '—'}</td>
                <td className={td}>{p.saidas ? fmtNum(p.saidas) : '—'}</td>
              </tr>
            ))}
            {lista.length > 500 && (
              <tr>
                <td colSpan={5} className="px-3 py-3 text-center text-xs text-slate-400">
                  Mostrando 500 de {lista.length}. Use a busca para encontrar os demais.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Tabela>
    </div>
  )
}

// ---------------------------------------------------------------- Estoque inicial

export function AbaEstoque({
  estoque,
  origem,
  anterior,
  onMudar,
  bloqueado,
}: {
  estoque: EstoqueNcm[]
  origem: OrigemEI
  anterior: string | null
  onMudar: (e: EstoqueNcm[]) => void
  bloqueado: boolean
}) {
  const [colando, setColando] = useState(false)
  const [texto, setTexto] = useState('')
  const lido = useMemo(() => lerEstoqueColado(texto), [texto])
  const atualizar = (i: number, campo: keyof EstoqueNcm, v: string) => {
    const novo = [...estoque]
    const num = Number(v.replace(/\./g, '').replace(',', '.'))
    novo[i] = { ...novo[i], [campo]: campo === 'qtd' || campo === 'valor' ? (Number.isFinite(num) ? num : 0) : campo === 'ncm' ? v.replace(/\D/g, '').slice(0, 8) : v }
    onMudar(novo)
  }
  const total = estoque.reduce((s, e) => s + e.valor, 0)
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-slate-600">
          {anterior ? (
            <>
              Estoque inicial = <b>estoque final de {mesCurto(anterior)}</b> (automático, não editável). NCMs novos entram com saldo zero.
            </>
          ) : (
            <>
              Origem: <b>{ORIGEM_EI[origem]}</b>. Como é a primeira apuração da empresa, informe aqui o inventário de abertura (estoque do fim do mês anterior).
            </>
          )}
        </span>
        {!bloqueado && (
          <div className="ml-auto flex flex-wrap gap-1.5">
            <button className="btn-secondary btn-sm" onClick={() => setColando(true)}>
              <ClipboardPaste className="h-3.5 w-3.5" /> Colar do Excel
            </button>
            <button className="btn-secondary btn-sm" onClick={() => onMudar([...estoque, { ncm: '', desc: '', un: '', qtd: 0, valor: 0 }])}>
              <Plus className="h-3.5 w-3.5" /> Adicionar NCM
            </button>
          </div>
        )}
      </div>
      <Tabela>
        <table className="w-full text-sm">
          <thead className="bg-slate-50">
            <tr className="border-b border-slate-200">
              <th className={thL}>NCM</th>
              <th className={thL}>Descrição</th>
              <th className={th}>Quantidade</th>
              <th className={th}>Valor total</th>
              <th className={th}>V. unit.</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {estoque.map((e, i) => (
              <tr key={i} className="border-b border-slate-100">
                <td className={tdL}>
                  <input className="input w-32 py-1 font-mono text-xs" disabled={bloqueado} value={e.ncm} onChange={(x) => atualizar(i, 'ncm', x.target.value)} />
                </td>
                <td className={tdL}>
                  <input className="input min-w-48 py-1 text-xs" disabled={bloqueado} value={e.desc} onChange={(x) => atualizar(i, 'desc', x.target.value)} />
                </td>
                <td className={td}>
                  <NumeroBR className="input w-28 py-1 text-right text-xs" disabled={bloqueado} value={e.qtd} casas={4} onChange={(v) => atualizar(i, 'qtd', String(v).replace('.', ','))} />
                </td>
                <td className={td}>
                  <NumeroBR className="input w-32 py-1 text-right text-xs" disabled={bloqueado} value={e.valor} casas={2} onChange={(v) => atualizar(i, 'valor', String(v).replace('.', ','))} />
                </td>
                <td className={td}>{fmtUnit(e.valor, e.qtd)}</td>
                <td className="px-1">
                  {!bloqueado && (
                    <button className="icon-btn h-7 w-7 hover:text-rose-600" onClick={() => onMudar(estoque.filter((_, j) => j !== i))} aria-label="Remover">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {!estoque.length && (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-slate-400">
                  Sem estoque inicial. Na primeira apuração, informe o inventário por NCM (ou cole do Excel).
                </td>
              </tr>
            )}
          </tbody>
          {estoque.length > 0 && (
            <tfoot className="bg-slate-50 font-bold">
              <tr>
                <td className={tdL} colSpan={3}>
                  Total ({estoque.length} NCM)
                </td>
                <td className={td}>{fmtNum(total)}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          )}
        </table>
      </Tabela>
      {colando && (
        <Modal
          title="Colar estoque inicial do Excel"
          subtitulo="Colunas: NCM, descrição (opcional), quantidade e valor total — uma linha por NCM"
          largura="max-w-2xl"
          onClose={() => setColando(false)}
          footer={
            <>
              <button className="btn-secondary" onClick={() => setColando(false)}>
                Cancelar
              </button>
              <button
                className="btn-primary"
                disabled={!lido.length}
                onClick={() => {
                  onMudar(lido)
                  setColando(false)
                  setTexto('')
                }}
              >
                Substituir pelo colado ({lido.length})
              </button>
            </>
          }
        >
          <textarea className="input h-64 font-mono text-xs" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={'85171231\tCelular\t5\t1.234,50\n39269090\tPeça\t10\t100,00'} />
          <p className="text-xs text-slate-500">
            {lido.length} linha(s) reconhecida(s) · total {fmtMoeda(lido.reduce((s, e) => s + e.valor, 0))}
          </p>
        </Modal>
      )}
    </div>
  )
}

function NumeroBR({ value, onChange, casas, className, disabled }: { value: number; onChange: (v: number) => void; casas: number; className: string; disabled: boolean }) {
  const [texto, setTexto] = useState<string | null>(null)
  return (
    <input
      className={className}
      disabled={disabled}
      inputMode="decimal"
      value={texto ?? value.toLocaleString('pt-BR', { maximumFractionDigits: casas })}
      onFocus={() => setTexto(value ? value.toLocaleString('pt-BR', { maximumFractionDigits: casas, useGrouping: false }) : '')}
      onChange={(e) => setTexto(e.target.value)}
      onBlur={() => {
        const n = Number((texto ?? '').replace(/\./g, '').replace(',', '.'))
        onChange(Number.isFinite(n) ? n : 0)
        setTexto(null)
      }}
    />
  )
}

// ---------------------------------------------------------------- Arquivos

export function AbaArquivos({
  arquivos,
  movimento,
  config,
  matrizCnpj,
  onRemover,
  bloqueado,
}: {
  arquivos: ArquivoCmv[]
  movimento: MovCmv[]
  config: ConfigCmv
  matrizCnpj: string
  onRemover: (id: string) => void
  bloqueado: boolean
}) {
  const [vendo, setVendo] = useState<{ titulo: string; arq: string | null } | null>(null)
  const movidas = movimento.filter((m) => m.arq.startsWith(ARQ_MOVIDA))
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-slate-600">
          {arquivos.length} arquivo(s) neste mês · {movimento.reduce((s, m) => s + m.n, 0)} item(ns) lidos
        </span>
        {movimento.length > 0 && (
          <button className="btn-secondary btn-sm ml-auto" onClick={() => setVendo({ titulo: 'Todos os itens importados do mês', arq: null })}>
            <Eye className="h-3.5 w-3.5" /> Ver todos os itens do mês
          </button>
        )}
      </div>
      <Tabela>
        <table className="w-full text-sm">
          <thead className="bg-slate-50">
            <tr className="border-b border-slate-200">
              <th className={thL}>Arquivo</th>
              <th className={thL}>Registro</th>
              <th className={thL}>Estabelecimento</th>
              <th className={th}>Itens no mês</th>
              <th className={thL}>Importado em</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {arquivos.map((a) => {
              const itens = movimento.filter((m) => m.arq === a.id).reduce((s, m) => s + m.n, 0)
              return (
                <tr key={a.id} className="border-b border-slate-100">
                  <td className={tdL}>
                    <div className="max-w-96 truncate" title={a.nome}>
                      {a.nome}
                    </div>
                  </td>
                  <td className={tdL}>{a.t === 'E' ? 'Entradas' : 'Saídas'}</td>
                  <td className={tdL}>
                    <div>{a.cnpj === matrizCnpj ? 'Matriz' : a.cnpj ? `Filial ${a.cnpj.slice(8, 12)}` : '—'}</div>
                    <div className="text-xs text-slate-400">{fmtCnpj(a.cnpj)}</div>
                  </td>
                  <td className={td}>{itens}</td>
                  <td className={`${tdL} text-xs`}>{new Date(a.importado_em).toLocaleString('pt-BR')}</td>
                  <td className="px-1 whitespace-nowrap">
                    <button className="btn-secondary btn-sm" onClick={() => setVendo({ titulo: a.nome, arq: a.id })}>
                      <Eye className="h-3.5 w-3.5" /> Ver itens
                    </button>
                    {!bloqueado && (
                      <button className="icon-btn ml-1 h-7 w-7 hover:text-rose-600" onClick={() => onRemover(a.id)} title="Remover o arquivo e o movimento dele">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              )
            })}
            {movidas.length > 0 && (
              <tr className="border-b border-slate-100 text-sky-800">
                <td className={tdL} colSpan={3}>
                  Notas trazidas de outra competência
                </td>
                <td className={td}>{movidas.reduce((s, m) => s + m.n, 0)}</td>
                <td />
                <td className="px-1">
                  <button className="btn-secondary btn-sm" onClick={() => setVendo({ titulo: 'Notas trazidas de outra competência', arq: ARQ_MOVIDA })}>
                    <Eye className="h-3.5 w-3.5" /> Ver itens
                  </button>
                </td>
              </tr>
            )}
            {!arquivos.length && !movidas.length && (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-slate-400">
                  <AlertTriangle className="mx-auto mb-1 h-5 w-5" />
                  Nenhum arquivo neste mês. Se o relatório é de outros meses, veja a Visão mensal (coluna Arquivos) e abra o mês correspondente.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Tabela>
      {vendo && (
        <ItensImportados
          titulo={vendo.titulo}
          movimento={vendo.arq === null ? movimento : vendo.arq === ARQ_MOVIDA ? movidas : movimento.filter((m) => m.arq === vendo.arq)}
          config={config}
          onClose={() => setVendo(null)}
        />
      )}
    </div>
  )
}

const CURTO: Record<MovEstoque, string> = { compra: 'Compra', dev_compra: 'Dev. compra', venda: 'Venda', dev_venda: 'Dev. venda', neutro: 'Fora' }

/** Itens lidos do relatório (agrupados por CFOP × NCM × produto × parceiro × nota), com a situação no cálculo. */
function ItensImportados({ titulo, movimento, config, onClose }: { titulo: string; movimento: MovCmv[]; config: ConfigCmv; onClose: () => void }) {
  const [busca, setBusca] = useState('')
  const [tipo, setTipo] = useState<'' | 'E' | 'S'>('')
  const [situacao, setSituacao] = useState<'' | 'dentro' | 'fora'>('')
  const porCfop = useMemo(() => notasForaPorCfop(movimento, config), [movimento, config])
  const linhas = useMemo(
    () =>
      movimento
        .map((m0) => {
          const m = ajustarItem(m0, config)
          return { m, fora: motivoFora(m, config, porCfop), trat: tratamentoCfop(m.cfop, config) }
        })
        .sort((a, b) => a.m.t.localeCompare(b.m.t) || (a.m.data ?? '').localeCompare(b.m.data ?? '') || a.m.cfop.localeCompare(b.m.cfop) || a.m.ncm.localeCompare(b.m.ncm)),
    [movimento, config],
  )
  const lista = useMemo(() => {
    const t = semAcento(busca.trim())
    const d = t.replace(/\D/g, '')
    return linhas.filter(
      ({ m, fora }) =>
        (!tipo || m.t === tipo) &&
        (!situacao || (situacao === 'fora' ? fora : !fora)) &&
        (!t ||
          semAcento(`${m.desc} ${m.cod ?? ''} ${m.nome}`).includes(t) ||
          (d.length >= 3 && (m.ncm.includes(d) || m.doc.includes(d) || (m.nota ?? '').includes(d))) ||
          m.cfop === d),
    )
  }, [linhas, busca, tipo, situacao])
  const soma = (f: (m: MovCmv) => number) => lista.reduce((s, x) => s + f(x.m), 0)
  return (
    <Modal title="Itens importados" subtitulo={titulo} largura="max-w-7xl" onClose={onClose}>
      <div className="flex flex-wrap items-center gap-3">
        <Busca value={busca} onChange={setBusca} placeholder="Produto, código, parceiro, NCM, nota ou CFOP" />
        <select className="input w-auto py-2" value={tipo} onChange={(e) => setTipo(e.target.value as typeof tipo)}>
          <option value="">Entradas e saídas</option>
          <option value="E">Só entradas</option>
          <option value="S">Só saídas</option>
        </select>
        <select className="input w-auto py-2" value={situacao} onChange={(e) => setSituacao(e.target.value as typeof situacao)}>
          <option value="">Todos</option>
          <option value="dentro">Entram no cálculo</option>
          <option value="fora">Fora do cálculo</option>
        </select>
        <span className="ml-auto text-xs text-slate-500">
          {lista.length} linha(s) · {soma((m) => m.n)} item(ns) · valor {fmtMoeda(soma((m) => m.valor))}
        </span>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50">
            <tr className="border-b border-slate-200">
              <th className={thL}>Tipo</th>
              <th className={thL}>Data / nota</th>
              <th className={thL}>CFOP</th>
              <th className={thL}>NCM</th>
              <th className={thL}>Produto</th>
              <th className={thL}>Fornecedor / cliente</th>
              <th className={th}>Itens</th>
              <th className={th}>Qtd</th>
              <th className={th}>Custo</th>
              <th className={th}>Valor contábil</th>
              <th className={thL}>No cálculo</th>
            </tr>
          </thead>
          <tbody>
            {lista.slice(0, 1000).map(({ m, fora, trat }, i) => (
              <tr key={i} className={`border-b border-slate-100 align-top ${fora ? 'text-slate-400' : ''}`}>
                <td className={tdL}>{m.t === 'E' ? 'Entrada' : 'Saída'}</td>
                <td className={`${tdL} text-xs whitespace-nowrap`}>
                  {m.data ? formatarData(m.data) : '—'}
                  {m.nota && <div className="font-mono">NF {m.nota}</div>}
                </td>
                <td className={`${tdL} font-mono text-xs`}>{m.cfop}</td>
                <td className={`${tdL} font-mono text-xs whitespace-nowrap`}>{fmtNcm(m.ncm)}</td>
                <td className={tdL}>
                  <div className="max-w-72 truncate" title={m.desc}>
                    {m.desc}
                  </div>
                  <div className="font-mono text-xs text-slate-400">
                    {m.cod}
                    {m.un ? ` · ${m.un}` : ''}
                  </div>
                </td>
                <td className={tdL}>
                  <div className="max-w-64 truncate" title={m.nome}>
                    {m.nome || '—'}
                  </div>
                  <div className="text-xs text-slate-400">{fmtCnpj(m.doc)}</div>
                </td>
                <td className={td}>{m.n}</td>
                <td className={td}>{fmtQtd(m.qtd)}</td>
                <td className={td}>{fmtNum(m.custo)}</td>
                <td className={td}>{fmtNum(m.valor)}</td>
                <td className={`${tdL} text-xs whitespace-nowrap`} title={fora ?? NOME_TRATAMENTO[trat]}>
                  {fora ? <span className="text-rose-600">{fora}</span> : <span className="text-emerald-700">✓ {CURTO[trat]}</span>}
                </td>
              </tr>
            ))}
            {!lista.length && (
              <tr>
                <td colSpan={11} className="px-3 py-6 text-center text-slate-400">
                  Nenhum item com esses filtros.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {lista.length > 1000 && <p className="text-xs text-slate-500">Mostrando 1.000 de {lista.length} linhas. Use a busca ou os filtros para ver as demais.</p>}
      <p className="text-xs text-slate-500">
        Os itens aparecem somados por CFOP × NCM × produto × fornecedor/cliente (e por nota nas compras e devoluções de compra). Vendas para pessoa física ficam
        juntas em “Consumidores pessoa física”.
      </p>
    </Modal>
  )
}

// ---------------------------------------------------------------- Kits e vínculos

const SITUACAO: Record<SituacaoVendido, { rotulo: string; cor: string }> = {
  sem_compra: { rotulo: 'Sem custo no NCM', cor: 'bg-rose-50 text-rose-700 ring-rose-200' },
  negativo: { rotulo: 'Vende mais que o estoque', cor: 'bg-amber-50 text-amber-700 ring-amber-200' },
  kit: { rotulo: 'Parece kit', cor: 'bg-violet-50 text-violet-700 ring-violet-200' },
  vinculado: { rotulo: 'Vinculado', cor: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  ok: { rotulo: 'Custo pelo próprio NCM', cor: 'bg-slate-100 text-slate-600 ring-slate-200' },
  excluido: { rotulo: 'Fora do cálculo', cor: 'bg-slate-200 text-slate-600 ring-slate-300' },
  outra_empresa: { rotulo: 'Estoque de outra empresa', cor: 'bg-indigo-50 text-indigo-700 ring-indigo-200' },
}

/** "3× 3302.90.19 (Bamboo + Vanilla + Lavanda)": componentes do mesmo NCM somados. */
const textoComponentes = (v: Vinculo) => {
  const m = new Map<string, { fator: number; nomes: string[] }>()
  for (const c of v.componentes) {
    const x = m.get(c.ncm) ?? { fator: 0, nomes: [] }
    x.fator += c.fator
    if (c.desc) x.nomes.push(c.desc.length > 28 ? `${c.desc.slice(0, 28)}…` : c.desc)
    m.set(c.ncm, x)
  }
  return [...m].map(([ncm, x]) => `${fmtQtd(x.fator)}× ${fmtNcm(ncm)}${x.nomes.length ? ` (${x.nomes.join(' + ')})` : ''}`).join(' + ')
}

export function AbaVinculos({
  movimento,
  entradasEmpresa,
  estoque,
  config,
  res,
  onConfig,
  bloqueado,
  empresas,
}: {
  movimento: MovCmv[]
  /** entradas de todos os meses da empresa (catálogo de produtos comprados); null enquanto carrega */
  entradasEmpresa: MovCmv[] | null
  estoque: EstoqueNcm[]
  config: ConfigCmv
  res: ResultadoCmv
  onConfig: (c: ConfigCmv) => void
  bloqueado: boolean
  /** outras empresas da Base de Clientes (dona do estoque nas vendas intercompany) */
  empresas: { id: string; codigo: number; razao_social: string; cnpj?: string | null }[]
}) {
  const [filtro, setFiltro] = useState<'pendentes' | 'todos' | 'vinculados' | 'excluidos' | 'outra'>('pendentes')
  const [outraDe, setOutraDe] = useState<ProdutoVendido | null>(null)
  const regras = config.estoqueDeOutra ?? []
  const regraDe = (p: ProdutoVendido) => regras.find((r) => r.chave === p.chave) ?? regras.find((r) => r.chave === `N:${p.ncm}`) ?? null
  const [busca, setBusca] = useState('')
  const [editando, setEditando] = useState<{ produto: ProdutoVendido | null; vinculo: Vinculo } | null>(null)
  const vendidos = useMemo(() => produtosVendidos(movimento, config, res), [movimento, config, res])
  const comprados = useMemo(() => produtosComprados(entradasEmpresa ?? movimento, estoque, config), [entradasEmpresa, movimento, estoque, config])
  const pend = vendidos.filter((p) => p.situacao === 'sem_compra' || p.situacao === 'negativo' || p.situacao === 'kit')
  const lista = useMemo(() => {
    const t = semAcento(busca.trim())
    const base =
      filtro === 'pendentes'
        ? pend
        : filtro === 'vinculados'
          ? vendidos.filter((p) => p.situacao === 'vinculado')
          : filtro === 'excluidos'
            ? vendidos.filter((p) => p.situacao === 'excluido')
            : filtro === 'outra'
              ? vendidos.filter((p) => p.situacao === 'outra_empresa')
              : vendidos
    return base.filter((p) => !t || semAcento(p.desc).includes(t) || semAcento(p.cod).includes(t) || p.ncm.includes(t.replace(/\D/g, '') || '§'))
  }, [vendidos, pend, filtro, busca])
  const vinculos = config.vinculos ?? []
  const usados = new Set(vendidos.map((p) => p.vinculo?.chave).filter(Boolean))

  const excluidos = config.produtosExcluidos ?? []
  function alternarProduto(chave: string, considerar: boolean) {
    const s = new Set(excluidos)
    if (considerar) s.delete(chave)
    else s.add(chave)
    onConfig({ ...config, produtosExcluidos: [...s] })
  }
  function salvarVinculo(v: Vinculo, chaveAntiga?: string) {
    const outros = vinculos.filter((x) => x.chave !== v.chave && x.chave !== chaveAntiga)
    onConfig({ ...config, vinculos: [...outros, v] })
    setEditando(null)
  }
  function remover(chave: string) {
    onConfig({ ...config, vinculos: vinculos.filter((x) => x.chave !== chave) })
    setEditando(null)
  }
  function abrir(p: ProdutoVendido) {
    const v = p.vinculo ?? {
      chave: p.cod ? `P:${p.cod}` : `D:${p.desc.trim().toUpperCase()}`,
      ncmVenda: p.ncm,
      desc: p.desc,
      componentes: [{ ncm: p.situacao === 'sem_compra' ? '' : p.ncm, fator: 1 }],
    }
    setEditando({ produto: p, vinculo: v })
  }

  return (
    <div className="space-y-3">
      <p className="rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-800">
        Ligue o produto vendido ao(s) NCM(s) comprado(s): <b>kit</b> (ex.: 1 kit de essências = 3 essências de 10 ml → 3× NCM da essência) ou <b>mesmo produto com NCM
        diferente</b> na venda e na compra (ex.: óleo vendido no 3304 e comprado no 1515 → 1× 1515). Cada unidade vendida baixa as quantidades informadas pelo custo
        médio do NCM do componente; a receita é rateada entre os componentes. O vínculo é guardado na empresa e vale para os meses seguintes. Produto que não vai ter
        entrada (ex.: vendido sem nota de compra) pode ser <b>desconsiderado</b>: sai do CMV e da receita desta calculadora, e a escolha também passa para os meses
        seguintes.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Busca value={busca} onChange={setBusca} placeholder="Produto, código ou NCM" />
        <select className="input w-auto py-2" value={filtro} onChange={(e) => setFiltro(e.target.value as typeof filtro)}>
          <option value="pendentes">Para conferir ({pend.length})</option>
          <option value="vinculados">Vinculados ({vendidos.filter((p) => p.situacao === 'vinculado').length})</option>
          <option value="excluidos">Fora do cálculo ({vendidos.filter((p) => p.situacao === 'excluido').length})</option>
          <option value="outra">Estoque de outra empresa ({vendidos.filter((p) => p.situacao === 'outra_empresa').length})</option>
          <option value="todos">Todos os vendidos ({vendidos.length})</option>
        </select>
      </div>
      <Tabela>
        <table className="w-full text-sm">
          <thead className="bg-slate-50">
            <tr className="border-b border-slate-200">
              <th className={thL}>Situação</th>
              <th className={thL}>Produto vendido</th>
              <th className={thL}>NCM venda</th>
              <th className={th}>Qtd vendida</th>
              <th className={th}>Receita</th>
              <th className={thL}>Baixa no estoque</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lista.map((p) => (
              <tr key={p.chave} className="border-b border-slate-100">
                <td className={tdL}>
                  <span className={`rounded-full px-2 py-0.5 text-[0.7rem] font-semibold whitespace-nowrap ring-1 ring-inset ${SITUACAO[p.situacao].cor}`}>{SITUACAO[p.situacao].rotulo}</span>
                </td>
                <td className={tdL}>
                  <div className="max-w-96 truncate" title={p.desc}>
                    {p.desc}
                  </div>
                  <div className="font-mono text-xs text-slate-400">
                    {p.cod}
                    {p.vendidoPor && <span className="ml-2 font-sans text-indigo-700">vendido pela {p.vendidoPor}</span>}
                  </div>
                </td>
                <td className={`${tdL} font-mono text-xs`}>{fmtNcm(p.ncm)}</td>
                <td className={td}>{fmtQtd(p.qtd)}</td>
                <td className={td}>{fmtNum(p.receita)}</td>
                <td className={`${tdL} text-xs`}>
                  {p.situacao === 'excluido' ? (
                    <span className="text-slate-400">não entra no cálculo</span>
                  ) : p.situacao === 'outra_empresa' ? (
                    <span className="text-indigo-700">
                      só receita aqui · baixa e CMV na {String(regraDe(p)!.empresa.codigo).padStart(3, '0')} - {regraDe(p)!.empresa.nome.slice(0, 30)}
                      {regraDe(p)!.chave.startsWith('N:') && ' (todo o NCM)'}
                      {p.vinculo && ` · ${textoComponentes(p.vinculo)}`}
                    </span>
                  ) : p.vinculo ? (
                    <>
                      {textoComponentes(p.vinculo)}
                      {p.vinculo.chave.startsWith('N:') && <span className="ml-1 text-slate-400">(todo o NCM)</span>}
                    </>
                  ) : (
                    <span className="text-slate-400">1× {fmtNcm(p.ncm)}</span>
                  )}
                </td>
                <td className="px-2 py-1.5 text-right whitespace-nowrap">
                  {!bloqueado &&
                    (p.situacao === 'excluido' ? (
                      <button className="btn-secondary btn-sm" onClick={() => alternarProduto(p.chave, true)} title="Voltar o produto para o cálculo">
                        <Eye className="h-3.5 w-3.5" /> Considerar
                      </button>
                    ) : (
                      <div className="flex justify-end gap-1.5">
                        <button className="btn-secondary btn-sm" onClick={() => abrir(p)}>
                          <Link2 className="h-3.5 w-3.5" /> {p.vinculo ? 'Editar' : 'Vincular'}
                        </button>
                        {!p.vendidoPor && (
                        <button
                          className={p.situacao === 'outra_empresa' ? 'btn-secondary btn-sm' : 'btn-ghost btn-sm'}
                          onClick={() => setOutraDe(p)}
                          title="Vendido por esta empresa, mas a mercadoria é de outra empresa: aqui só a receita; baixa e CMV lá"
                        >
                          <Building2 className="h-3.5 w-3.5" /> {p.situacao === 'outra_empresa' ? 'Estoque de outra' : 'Estoque de outra empresa'}
                        </button>
                        )}
                        {!p.vendidoPor && (
                        <button
                          className="btn-ghost btn-sm"
                          onClick={() => alternarProduto(p.chave, false)}
                          title="Tirar este produto do cálculo (vendas e receita), ex.: não vai ter entrada"
                        >
                          <EyeOff className="h-3.5 w-3.5" /> Desconsiderar
                        </button>
                        )}
                      </div>
                    ))}
                </td>
              </tr>
            ))}
            {!lista.length && (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-slate-400">
                  {filtro === 'pendentes' ? 'Nenhum produto vendido sem custo, com venda maior que o estoque ou com cara de kit.' : 'Nenhum produto.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Tabela>
      {vinculos.some((v) => !usados.has(v.chave)) && (
        <div className="text-xs text-slate-500">
          <b>Vínculos sem venda neste mês:</b>{' '}
          {vinculos
            .filter((v) => !usados.has(v.chave))
            .map((v) => (
              <span key={v.chave} className="mr-3 inline-flex items-center gap-1">
                {v.desc || v.chave} → {textoComponentes(v)}
                {!bloqueado && (
                  <button className="text-rose-600 hover:underline" onClick={() => remover(v.chave)}>
                    remover
                  </button>
                )}
              </span>
            ))}
        </div>
      )}
      {outraDe && (
        <EstoqueOutraModal
          produto={outraDe}
          atual={regraDe(outraDe)}
          empresas={empresas}
          onClose={() => setOutraDe(null)}
          onSalvar={(regra, chaveAntiga) => {
            const outras = regras.filter((r) => r.chave !== chaveAntiga && (!regra || r.chave !== regra.chave))
            onConfig({ ...config, estoqueDeOutra: regra ? [...outras, regra] : outras })
            setOutraDe(null)
          }}
        />
      )}
      {editando && (
        <EditorVinculo
          produto={editando.produto}
          inicial={editando.vinculo}
          comprados={comprados}
          existe={vinculos.some((v) => v.chave === editando.vinculo.chave)}
          onClose={() => setEditando(null)}
          onSalvar={(v) => salvarVinculo(v, editando.vinculo.chave)}
          onRemover={() => remover(editando.vinculo.chave)}
        />
      )}
    </div>
  )
}

function EditorVinculo({
  produto,
  inicial,
  comprados,
  existe,
  onClose,
  onSalvar,
  onRemover,
}: {
  produto: ProdutoVendido | null
  inicial: Vinculo
  comprados: ProdutoComprado[]
  existe: boolean
  onClose: () => void
  onSalvar: (v: Vinculo) => void
  onRemover: () => void
}) {
  const [v, setV] = useState<Vinculo>(inicial)
  const [busca, setBusca] = useState(() => (produto ? termosBusca(produto.desc).join(' ') : ''))
  const chaveProduto = produto ? (produto.cod ? `P:${produto.cod}` : `D:${produto.desc.trim().toUpperCase()}`) : inicial.chave
  const porNcm = v.chave.startsWith('N:')
  const sugestoes = useMemo(() => sugerirComprados(comprados, busca, v.ncmVenda).slice(0, 40), [comprados, busca, v.ncmVenda])
  const comps = v.componentes
  const setComp = (i: number, c: Partial<{ ncm: string; fator: number }>) => setV({ ...v, componentes: comps.map((x, j) => (j === i ? { ...x, ...c, ...(c.ncm !== undefined ? { desc: undefined, cod: undefined } : {}) } : x)) })
  const jaTem = (p: ProdutoComprado) => comps.some((c) => c.ncm === p.ncm && (c.cod ? c.cod === p.cod : c.desc === p.desc))
  /** cada clique adiciona um produto comprado como componente (pode repetir o NCM: kit com 3 essências do mesmo NCM) */
  const adicionar = (p: ProdutoComprado) => {
    if (jaTem(p)) return
    const novo = { ncm: p.ncm, fator: 1, desc: p.desc, cod: p.cod || undefined }
    const vazio = comps.findIndex((c) => !c.ncm || (c.ncm === p.ncm && !c.desc && !c.cod))
    setV({ ...v, componentes: vazio >= 0 ? comps.map((c, j) => (j === vazio ? { ...novo, fator: c.fator || 1 } : c)) : [...comps, novo] })
  }
  const totalPorNcm = comps.reduce<Record<string, number>>((m, c) => (c.ncm ? { ...m, [c.ncm]: (m[c.ncm] ?? 0) + c.fator } : m), {})
  const valido = comps.some((c) => /^\d{8}$/.test(c.ncm) && c.fator > 0) && comps.every((c) => !c.ncm || (/^\d{8}$/.test(c.ncm) && c.fator > 0))
  return (
    <Modal
      title={existe ? 'Editar vínculo' : 'Vincular produto vendido'}
      subtitulo={`${v.desc}${produto?.cod ? ` · ${produto.cod}` : ''} · NCM de venda ${fmtNcm(v.ncmVenda)}`}
      largura="max-w-3xl"
      onClose={onClose}
      footer={
        <>
          {existe && (
            <button className="btn-danger mr-auto" onClick={onRemover}>
              <Trash2 className="h-4 w-4" /> Remover vínculo
            </button>
          )}
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" disabled={!valido} onClick={() => onSalvar({ ...v, componentes: comps.filter((c) => c.ncm) })}>
            Salvar vínculo
          </button>
        </>
      }
    >
      <div className="space-y-2 rounded-xl bg-white p-4 ring-1 ring-slate-200">
        <div className="text-xs font-semibold text-slate-600">Vale para</div>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="radio" checked={!porNcm} onChange={() => setV({ ...v, chave: chaveProduto })} />
          Só este produto {produto?.cod ? <span className="font-mono text-xs text-slate-500">({produto.cod})</span> : null}
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="radio" checked={porNcm} onChange={() => setV({ ...v, chave: `N:${v.ncmVenda}` })} />
          Todas as vendas do NCM {fmtNcm(v.ncmVenda)}
        </label>
      </div>
      <div className="space-y-2 rounded-xl bg-white p-4 ring-1 ring-slate-200">
        <div className="text-xs font-semibold text-slate-600">Cada unidade vendida baixa do estoque:</div>
        {comps.map((c, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <input
              className="input w-24 py-1.5 text-right"
              inputMode="decimal"
              value={String(c.fator).replace('.', ',')}
              onChange={(e) => {
                const n = Number(e.target.value.replace(',', '.'))
                setComp(i, { fator: Number.isFinite(n) ? n : 0 })
              }}
              aria-label="Quantidade por unidade vendida"
            />
            <span className="text-sm text-slate-500">un. do NCM</span>
            <input className="input w-36 py-1.5 font-mono" placeholder="NCM comprado" value={c.ncm} onChange={(e) => setComp(i, { ncm: e.target.value.replace(/\D/g, '').slice(0, 8) })} />
            <span className="min-w-0 flex-1 truncate text-xs text-slate-500" title={c.desc}>
              {c.desc ?? comprados.find((p) => p.ncm === c.ncm)?.desc ?? (c.ncm.length === 8 ? 'NCM sem compra no período' : '')}
            </span>
            {comps.length > 1 && (
              <button className="icon-btn h-7 w-7 hover:text-rose-600" onClick={() => setV({ ...v, componentes: comps.filter((_, j) => j !== i) })} aria-label="Remover componente">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ))}
        <button className="btn-ghost btn-sm" onClick={() => setV({ ...v, componentes: [...comps, { ncm: '', fator: 1 }] })}>
          <Plus className="h-3.5 w-3.5" /> Adicionar componente
        </button>
        {Object.keys(totalPorNcm).length > 0 && (
          <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
            Cada unidade vendida baixa:{' '}
            {Object.entries(totalPorNcm)
              .map(([ncm, q]) => `${fmtQtd(q)} un. do NCM ${fmtNcm(ncm)}`)
              .join(' + ')}
            . Produtos do mesmo NCM saem pelo mesmo custo médio (o cálculo é por NCM).
          </div>
        )}
      </div>
      <div className="space-y-2 rounded-xl bg-white p-4 ring-1 ring-slate-200">
        <div className="text-xs font-semibold text-slate-600">Produtos comprados no período (clique para adicionar cada produto do kit)</div>
        <Busca value={busca} onChange={setBusca} placeholder="Buscar produto comprado ou NCM" />
        <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto text-sm">
          {sugestoes.map((p) => (
            <li key={`${p.ncm}|${p.cod}|${p.desc}`}>
              <button
                className={`flex w-full cursor-pointer items-center gap-3 px-2 py-1.5 text-left hover:bg-brand-50 ${jaTem(p) ? 'bg-emerald-50 text-emerald-800' : ''}`}
                onClick={() => adicionar(p)}
                disabled={jaTem(p)}
              >
                {jaTem(p) ? <Check className="h-3.5 w-3.5 shrink-0" /> : <Plus className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
                <span className="font-mono text-xs text-slate-500">{fmtNcm(p.ncm)}</span>
                <span className="min-w-0 flex-1 truncate">{p.desc}</span>
                <span className="text-xs whitespace-nowrap text-slate-400">
                  {fmtQtd(p.qtd)} un. · {fmtMoeda(p.custo)}
                </span>
              </button>
            </li>
          ))}
          {!sugestoes.length && <li className="px-2 py-2 text-slate-400">Nenhum produto comprado com esse texto no período. Busque por outra palavra ou pelo NCM, ou digite o NCM direto no componente.</li>}
        </ul>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- Estoque final por NCM (inventário do mês)

export function AbaEstoqueFinal({
  res,
  competencia,
  movimento,
  config,
  onConfig,
  bloqueado,
}: {
  res: ResultadoCmv
  competencia: string
  movimento: MovCmv[]
  config: ConfigCmv
  onConfig: (c: ConfigCmv) => void
  bloqueado: boolean
}) {
  const [aberto, setAberto] = useNcmAberto()
  const linhaAberta = aberto ? res.linhas.find((x) => x.ncm === aberto) : null
  const [busca, setBusca] = useState('')
  const [comSaldo, setComSaldo] = useState(true)
  const linhas = useMemo(() => {
    const t = semAcento(busca.trim())
    const d = t.replace(/\D/g, '')
    return res.linhas.filter((l) => (!comSaldo || l.efQ !== 0 || l.eiQ !== 0) && (!t || (d && l.ncm.includes(d)) || semAcento(l.desc).includes(t)))
  }, [res.linhas, busca, comSaldo])
  const soma = (f: (l: LinhaCmv) => number) => linhas.reduce((s, l) => s + f(l), 0)
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Busca value={busca} onChange={setBusca} placeholder="NCM ou descrição" />
        <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={comSaldo} onChange={(e) => setComSaldo(e.target.checked)} /> Só NCMs com estoque
        </label>
        <span className="ml-auto text-sm text-slate-600">
          Estoque final em {mesCurto(competencia)}: <b className="text-slate-900">{fmtMoeda(res.totais.efV)}</b>
        </span>
      </div>
      <Tabela>
        <table className="w-full text-sm">
          <thead className="bg-slate-50">
            <tr className="border-b border-slate-200">
              <th className={thL} rowSpan={2}>NCM</th>
              <th className={thL} rowSpan={2}>Descrição</th>
              <th className={thL} rowSpan={2}>Unid.</th>
              <th className={`${th} border-l border-slate-200 text-center`} colSpan={3}>Estoque inicial</th>
              <th className={`${th} border-l border-slate-200 text-center`} colSpan={3}>Estoque final</th>
              <th className={`${th} border-l border-slate-200`} rowSpan={2}>Variação</th>
            </tr>
            <tr className="border-b border-slate-200">
              <th className={`${th} border-l border-slate-200`}>Qtd</th>
              <th className={th}>V. unit.</th>
              <th className={th}>Total</th>
              <th className={`${th} border-l border-slate-200`}>Qtd</th>
              <th className={th}>Custo médio</th>
              <th className={th}>Total</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => {
              const variacao = l.efV - l.eiV
              return (
                <tr key={l.ncm} className="border-b border-slate-100 hover:bg-slate-50/60">
                  <td className={`${tdL} font-mono text-xs font-semibold whitespace-nowrap`}>
                    <button className="cursor-pointer text-brand-700 hover:underline" onClick={() => setAberto(l.ncm)} title="Abrir o detalhamento do cálculo">
                      {fmtNcm(l.ncm)} ›
                    </button>
                  </td>
                  <td className={tdL}>
                    <button className="block max-w-96 cursor-pointer truncate text-left hover:underline" title={l.desc} onClick={() => setAberto(l.ncm)}>
                      {l.desc || '—'}
                    </button>
                    {l.negativo && <span className="text-[0.7rem] font-semibold text-rose-600">Saída maior que o disponível: estoque zerado</span>}
                  </td>
                  <td className={`${tdL} text-xs`}>{l.unidades.join('/') || '—'}</td>
                  <td className={`${td} border-l border-slate-100`}>{fmtQtd(l.eiQ)}</td>
                  <td className={td}>{fmtUnit(l.eiV, l.eiQ)}</td>
                  <td className={td}>{fmtNum(l.eiV)}</td>
                  <td className={`${td} border-l border-slate-100 font-semibold`}>{fmtQtd(l.efQ)}</td>
                  <td className={td}>{l.efQ ? fmtNum(l.custoMedio, 4) : '—'}</td>
                  <td className={`${td} font-bold text-slate-900`}>{fmtNum(l.efV)}</td>
                  <td className={`${td} border-l border-slate-100 ${variacao > 0 ? 'text-emerald-700' : variacao < 0 ? 'text-rose-600' : 'text-slate-400'}`}>
                    {variacao ? `${variacao > 0 ? '+' : ''}${fmtNum(variacao)}` : '—'}
                  </td>
                </tr>
              )
            })}
            {!linhas.length && (
              <tr>
                <td colSpan={10} className="px-3 py-6 text-center text-slate-400">
                  Nenhum NCM com estoque neste mês.
                </td>
              </tr>
            )}
          </tbody>
          {linhas.length > 0 && (
            <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-bold">
              <tr>
                <td className={tdL} colSpan={3}>
                  Total ({linhas.length} NCM)
                </td>
                <td className={`${td} border-l border-slate-200`}>{fmtQtd(soma((l) => l.eiQ))}</td>
                <td className={td} />
                <td className={td}>{fmtNum(soma((l) => l.eiV))}</td>
                <td className={`${td} border-l border-slate-200`}>{fmtQtd(soma((l) => l.efQ))}</td>
                <td className={td} />
                <td className={td}>{fmtNum(soma((l) => l.efV))}</td>
                <td className={`${td} border-l border-slate-200`}>{fmtNum(soma((l) => l.efV - l.eiV))}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </Tabela>
      <p className="text-xs text-slate-500">
        Estoque final = (estoque inicial + compras líquidas − saídas líquidas) em quantidade × custo médio ponderado do NCM. Ele vira o estoque inicial do mês
        seguinte. Clique no NCM para ver o cálculo passo a passo e as notas.
      </p>
      {linhaAberta && (
        <DetalheNcm l={linhaAberta} movimento={movimento} config={config} onConfig={onConfig} bloqueado={bloqueado} onClose={() => setAberto(null)} />
      )}
    </div>
  )
}

// ---------------------------------------------------------------- Detalhamento de um NCM (clique no NCM)

/** O que o detalhamento precisa da tela (outros meses, navegação) sem passar por todas as abas. */
export interface ContextoDetalhe {
  outrosMeses: MovMes[]
  competencia: string
  primeiroMes: boolean
  res: ResultadoCmv | null
  irAba: (aba: 'estoque' | 'vinculos' | 'cfops' | 'notas') => void
  irMes: (mes: string) => void
}
export const DetalheCtx = createContext<ContextoDetalhe | null>(null)

export function DetalheNcm({
  l,
  movimento,
  config,
  onConfig,
  bloqueado,
  onClose,
}: {
  l: LinhaCmv
  movimento: MovCmv[]
  config: ConfigCmv
  onConfig: (c: ConfigCmv) => void
  bloqueado: boolean
  onClose: () => void
}) {
  const porCfop = useMemo(() => notasForaPorCfop(movimento, config), [movimento, config])
  const orfas = useMemo(() => devolucoesSemCompra(movimento, config), [movimento, config])
  const vinculos = useMemo(() => new Map((config.vinculos ?? []).map((v) => [v.chave, v])), [config.vinculos])
  // linhas do NCM e vendas de kits/vínculos que baixam este NCM
  const linhas = useMemo(() => {
    const out: { m: MovCmv; fator: number; kit: string | null; fora: string | null; trat: MovEstoque }[] = []
    for (const m0 of movimento) {
      const m = ajustarItem(m0, config) // itens editados à mão aparecem com a quantidade/valor considerados
      const trat = tratamentoCfop(m.cfop, config)
      const v = trat === 'venda' || trat === 'dev_venda' ? vinculoDe(m, vinculos) : null
      if (v) {
        const f = v.componentes.filter((c) => c.ncm === l.ncm).reduce((s, c) => s + c.fator, 0)
        if (f) out.push({ m, fator: f, kit: v.desc || v.chave, fora: motivoFora(m, config, porCfop), trat })
        continue
      }
      if (m.ncm === l.ncm) out.push({ m, fator: 1, kit: null, fora: motivoFora(m, config, porCfop), trat })
    }
    const ordem: Record<MovEstoque, number> = { compra: 0, dev_compra: 1, venda: 2, dev_venda: 3, neutro: 4 }
    return out.sort((a, b) => Number(!!a.fora) - Number(!!b.fora) || ordem[a.trat] - ordem[b.trat] || (a.m.data ?? '').localeCompare(b.m.data ?? ''))
  }, [movimento, config, porCfop, vinculos, l.ncm])
  const marcarNota = (chave: string, considerar: boolean) => {
    const s = new Set(config.notasExcluidas)
    if (considerar) s.delete(chave)
    else s.add(chave)
    onConfig({ ...config, notasExcluidas: [...s] })
  }
  const ctx = useContext(DetalheCtx)
  const sugestoes = useMemo(
    () =>
      sugestoesNcm(l, {
        movimento,
        cfg: config,
        res: ctx?.res ?? { linhas: [l], totais: { eiV: 0, compV: 0, devCompV: 0, liqV: 0, dispV: 0, efV: 0, cmv: 0, receita: 0 }, ignorados: { parceiros: 0, notas: 0, cfops: 0, movidas: 0, produtos: 0, receitaProdutos: 0 } },
        outrosMeses: ctx?.outrosMeses ?? [],
        competencia: ctx?.competencia ?? '',
        primeiroMes: ctx?.primeiroMes ?? false,
      }),
    [l, movimento, config, ctx],
  )
  // produtos vendidos que saem deste NCM (próprios e vendidos por outra empresa com o estoque desta) — para vincular à compra
  const [vinculando, setVinculando] = useState<{ produto: ProdutoVendido; vinculo: Vinculo } | null>(null)
  const produtosNcm = useMemo(() => {
    const todos = produtosVendidos(movimento, config, ctx?.res ?? { linhas: [l], totais: { eiV: 0, compV: 0, devCompV: 0, liqV: 0, dispV: 0, efV: 0, cmv: 0, receita: 0 }, ignorados: { parceiros: 0, notas: 0, cfops: 0, movidas: 0, produtos: 0, receitaProdutos: 0 } })
    return todos.filter((p) => p.ncm === l.ncm || p.vinculo?.componentes.some((c) => c.ncm === l.ncm))
  }, [movimento, config, ctx, l])
  const comprados = useMemo(() => produtosComprados(ctx?.outrosMeses?.length ? ctx.outrosMeses : movimento, [], config), [ctx, movimento, config])
  const abrirVinculo = (p: ProdutoVendido) =>
    setVinculando({
      produto: p,
      vinculo: p.vinculo ?? { chave: p.cod ? `P:${p.cod}` : `D:${p.desc.trim().toUpperCase()}`, ncmVenda: p.ncm, desc: p.desc, componentes: [{ ncm: '', fator: 1 }] },
    })
  const agir = (a: AcaoSugestao) => {
    if (a.tipo === 'considerar_nota') marcarNota(a.chave, true)
    else if (a.tipo === 'desconsiderar_nota') marcarNota(a.chave, false)
    else if (a.tipo === 'aba') {
      onClose()
      ctx?.irAba(a.aba)
    } else if (a.tipo === 'mes') ctx?.irMes(a.mes)
  }
  const n = (v: number, d = 2) => fmtNum(v, d)
  // baixas por kit/vínculo separadas das vendas do próprio produto (cada venda do kit baixa uma vez cada componente)
  const vendKit = l.memo.filter((x) => x.kit && x.cfop !== 'IC' && x.tratamento === 'venda').reduce((s, x) => s + x.qtd, 0)
  const devKit = l.memo.filter((x) => x.kit && x.cfop !== 'IC' && x.tratamento === 'dev_venda').reduce((s, x) => s + x.qtd, 0)
  const icVend = l.memo.filter((x) => x.cfop === 'IC' && x.tratamento === 'venda').reduce((s, x) => s + x.qtd, 0)
  const icDev = l.memo.filter((x) => x.cfop === 'IC' && x.tratamento === 'dev_venda').reduce((s, x) => s + x.qtd, 0)
  const icDe = [...new Set(l.memo.filter((x) => x.cfop === 'IC').map((x) => x.kit!.replace('venda pela ', '')))].join(', ')
  const kitsTexto = [...new Set(l.memo.filter((x) => x.kit).map((x) => x.kit!))]
    .map((k) => {
      const v = (config.vinculos ?? []).find((x) => (x.desc || x.chave) === k)
      const f = v ? v.componentes.filter((c) => c.ncm === l.ncm).reduce((s, c) => s + c.fator, 0) : 0
      const q = l.memo.filter((x) => x.kit === k).reduce((s, x) => s + (x.tratamento === 'venda' ? x.qtd : -x.qtd), 0)
      return f ? `${fmtQtd(q / f)} kit(s) líquidos × ${fmtQtd(f)} un. = ${fmtQtd(q)} — ${k.slice(0, 40)}` : k
    })
    .join('; ')
  const passos: [string, ReactNode, ReactNode, ReactNode?][] = [
    ['Estoque inicial', fmtQtd(l.eiQ), n(l.eiV), 'estoque final do mês anterior'],
    ['(+) Compras', fmtQtd(l.compQ), n(l.compV), 'notas de compra consideradas'],
    ['(−) Devoluções de compra', fmtQtd(l.devCompQ), n(l.devCompV), l.devExcQ || l.devExcV ? `abate só até o estoque; ${fmtQtd(l.devExcQ ?? 0)} un. / ${n(l.devExcV ?? 0)} ficaram fora` : 'pelo valor da nota de devolução'],
    ['(=) Compras líquidas', fmtQtd(l.liqQ), n(l.liqV), `${n(l.compV)} − ${n(l.devCompV)}`],
    ['(=) Disponível', fmtQtd(l.dispQ), n(l.dispV), 'estoque inicial + compras líquidas'],
    ['Custo médio ponderado', '', l.dispQ > 0 ? n(l.custoMedio, 4) : '—', l.dispQ > 0 ? `${n(l.dispV)} ÷ ${fmtQtd(l.dispQ)}` : 'sem quantidade disponível'],
    ['Vendas do próprio produto (qtd)', fmtQtd(l.vendQ - vendKit - icVend), '', 'vendas com o NCM deste produto, sem kit/vínculo'],
    ...(icVend || icDev
      ? ([['Baixas de vendas de outra empresa (qtd)', fmtQtd(icVend - icDev), '', `vendidas pela ${icDe} com o estoque desta (CMV aqui, receita lá)`]] as [string, ReactNode, ReactNode, ReactNode?][])
      : []),
    ...(l.vendOutraQ
      ? ([['Vendido aqui com estoque de outra empresa (qtd)', fmtQtd(l.vendOutraQ), '', 'não baixa o estoque daqui: só a receita; baixa e CMV na dona do estoque']] as [string, ReactNode, ReactNode, ReactNode?][])
      : []),
    ...(vendKit || devKit
      ? ([['Baixas por kit/vínculo (qtd)', fmtQtd(vendKit - devKit), '', kitsTexto]] as [string, ReactNode, ReactNode, ReactNode?][])
      : []),
    ['(−) Devoluções de venda (qtd)', fmtQtd(l.devVendQ - devKit - icDev), '', 'do próprio produto; voltam ao estoque pelo custo médio'],
    ['(=) Saídas líquidas (qtd)', fmtQtd(l.saidaQ), '', vendKit || devKit ? 'próprio produto + baixas por kit, sem contar duas vezes' : ''],
    ['Estoque final', fmtQtd(l.efQ), n(l.efV), l.negativo ? 'zerado: saídas maiores que o disponível' : `(${fmtQtd(l.dispQ)} − ${fmtQtd(l.saidaQ)}) × ${n(l.custoMedio, 4)}`],
    ['CMV', '', n(l.cmv), `${n(l.eiV)} + ${n(l.liqV)} − ${n(l.efV)}`],
    ['Receita líquida', '', n(l.receita), 'vendas − devoluções de venda (valor contábil)'],
    ['Lucro bruto', '', n(l.receita - l.cmv), l.receita > 0 && l.cmv >= 0 ? `margem ${((1 - l.cmv / l.receita) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : ''],
  ]
  return (
    <Modal title={`NCM ${fmtNcm(l.ncm)}`} subtitulo={l.desc} largura="max-w-6xl" onClose={onClose}>
      {produtosNcm.length > 0 && (
        <div className="rounded-xl bg-white ring-1 ring-slate-200">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2">
            <span className="text-xs font-bold tracking-wide text-slate-500 uppercase">Produtos vendidos deste NCM ({produtosNcm.length})</span>
            <span className="text-xs text-slate-400">
              Se a compra foi com outro produto/NCM (ou em outro mês), use “Vincular à compra” — o estoque de meses anteriores já passa para cá.
            </span>
          </div>
          <div className="max-h-72 overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-50">
                <tr className="border-b border-slate-200">
                  <th className={thL}>Produto vendido</th>
                  <th className={thL}>Vendido por</th>
                  <th className={th}>Qtd</th>
                  <th className={thL}>Baixa no estoque</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {produtosNcm.map((p) => (
                  <tr key={p.chave} className="border-b border-slate-100">
                    <td className={tdL}>
                      <div className="max-w-80 truncate" title={p.desc}>
                        {p.desc}
                      </div>
                      <div className="font-mono text-xs text-slate-400">{p.cod}</div>
                    </td>
                    <td className={`${tdL} text-xs`}>{p.vendidoPor ? <span className="text-indigo-700">{p.vendidoPor}</span> : 'esta empresa'}</td>
                    <td className={td}>{fmtQtd(p.qtd)}</td>
                    <td className={`${tdL} text-xs`}>
                      {p.situacao === 'excluido' ? (
                        <span className="text-slate-400">fora do cálculo</span>
                      ) : p.situacao === 'outra_empresa' ? (
                        <span className="text-indigo-700">estoque de outra empresa</span>
                      ) : p.vinculo ? (
                        <span className="text-emerald-700">{textoComponentes(p.vinculo)}</span>
                      ) : (
                        <span className={p.situacao === 'sem_compra' || p.situacao === 'negativo' ? 'font-semibold text-rose-600' : 'text-slate-500'}>
                          {p.situacao === 'sem_compra' ? 'sem compra neste NCM' : p.situacao === 'negativo' ? 'vende mais que o estoque' : `1× ${fmtNcm(p.ncm)}`}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-right whitespace-nowrap">
                      {!bloqueado && p.situacao !== 'excluido' && p.situacao !== 'outra_empresa' && (
                        <button className={p.vinculo ? 'btn-secondary btn-sm' : 'btn-primary btn-sm'} onClick={() => abrirVinculo(p)}>
                          <Link2 className="h-3.5 w-3.5" /> {p.vinculo ? 'Editar vínculo' : 'Vincular à compra'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {vinculando && (
        <EditorVinculo
          produto={vinculando.produto}
          inicial={vinculando.vinculo}
          comprados={comprados}
          existe={(config.vinculos ?? []).some((v) => v.chave === vinculando.vinculo.chave)}
          onClose={() => setVinculando(null)}
          onSalvar={(v) => {
            const outros = (config.vinculos ?? []).filter((x) => x.chave !== v.chave && x.chave !== vinculando.vinculo.chave)
            onConfig({ ...config, vinculos: [...outros, v] })
            setVinculando(null)
          }}
          onRemover={() => {
            onConfig({ ...config, vinculos: (config.vinculos ?? []).filter((x) => x.chave !== vinculando.vinculo.chave) })
            setVinculando(null)
          }}
        />
      )}
      {sugestoes.length > 0 && (
        <div className={`rounded-xl px-4 py-3 ring-1 ${l.negativo || devolucaoMaiorQueCompra(l) ? 'bg-amber-50 ring-amber-200' : 'bg-sky-50 ring-sky-200'}`}>
          <div className="mb-1 flex items-center gap-2 text-sm font-bold text-slate-800">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            {l.negativo
              ? `Saíram ${fmtQtd(l.semEstoqueQ ?? 0)} un. além do disponível — o estoque foi zerado (não fica negativo). Prováveis motivos:`
              : devolucaoMaiorQueCompra(l)
                ? 'Devolução maior que o estoque — o excedente ficou fora do cálculo. Prováveis motivos:'
                : 'Atenção:'}
          </div>
          <ol className="space-y-2">
            {sugestoes.map((sg, i) => (
              <li key={i} className="rounded-lg bg-white/70 px-3 py-2 text-sm ring-1 ring-black/5">
                <div className="font-semibold text-slate-800">
                  {i + 1}. {sg.titulo}
                </div>
                <div className="text-xs text-slate-600">{sg.texto}</div>
                {!bloqueado && sg.acoes.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {sg.acoes.map((a, j) => (
                      <button key={j} className="btn-secondary btn-sm" onClick={() => agir(a)}>
                        {a.rotulo}
                      </button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
      <div className="space-y-4">
        <div className="max-w-2xl rounded-xl bg-white ring-1 ring-slate-200">
          <div className="border-b border-slate-100 px-4 py-2 text-xs font-bold tracking-wide text-slate-500 uppercase">Cálculo passo a passo</div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[0.6875rem] text-slate-400 uppercase">
                <th className="px-3 py-1 text-left" />
                <th className="px-3 py-1 text-right">Qtd</th>
                <th className="px-3 py-1 text-right">R$</th>
              </tr>
            </thead>
            <tbody>
              {passos.map(([rot, q, v, obs]) => (
                <tr key={rot} className={`border-t border-slate-100 ${rot === 'CMV' || rot === 'Estoque final' ? 'font-bold text-slate-900' : ''}`}>
                  <td className="px-3 py-1.5">
                    {rot}
                    {obs && <div className="text-[0.7rem] font-normal text-slate-400">{obs}</div>}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{q}</td>
                  <td className={`px-3 py-1.5 text-right tabular-nums ${typeof v === 'string' && v.startsWith('-') ? 'text-rose-600' : ''}`}>{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="min-w-0 rounded-xl bg-white ring-1 ring-slate-200">
          <div className="border-b border-slate-100 px-4 py-2 text-xs font-bold tracking-wide text-slate-500 uppercase">
            Notas e itens deste NCM ({linhas.length})
          </div>
          <div className="max-h-[36rem] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-50">
                <tr className="border-b border-slate-200">
                  <th className={thL}>Movimento</th>
                  <th className={thL}>Data / nota</th>
                  <th className={thL}>Fornecedor / cliente · produto</th>
                  <th className={th}>Qtd</th>
                  <th className={th}>Valor</th>
                  <th className={thL}>No cálculo</th>
                </tr>
              </thead>
              <tbody>
                {linhas.map(({ m, fator, kit, fora, trat }, i) => {
                  const kn = chaveNota(m)
                  const valor = trat === 'compra' || trat === 'dev_compra' ? custoLiquido(m, config) : m.valor
                  const orfa = !fora && kn && orfas.has(kn)
                  return (
                    <tr key={i} className={`border-b border-slate-100 align-top ${fora ? 'text-slate-400' : orfa ? 'bg-rose-50/60' : ''}`}>
                      <td className={`${tdL} text-xs whitespace-nowrap`}>
                        <div className="font-semibold">{CURTO[trat] === 'Fora' ? (m.t === 'E' ? 'Entrada' : 'Saída') : CURTO[trat]}</div>
                        <div className="font-mono">CFOP {m.cfop}</div>
                      </td>
                      <td className={`${tdL} text-xs whitespace-nowrap`}>
                        {m.data ? formatarData(m.data) : '—'}
                        {m.nota && <div className="font-mono">NF {m.nota}</div>}
                      </td>
                      <td className={tdL}>
                        <div className="max-w-md truncate text-xs" title={m.nome}>
                          {m.nome || '—'}
                        </div>
                        <div className="max-w-md truncate text-xs text-slate-400" title={m.desc}>
                          {kit ? `kit/vínculo "${kit}" · ${fmtQtd(fator)} un. por venda` : `${m.cod ?? ''} ${m.desc}`}
                        </div>
                      </td>
                      <td className={td}>{fmtQtd(m.qtd * fator)}</td>
                      <td className={td}>{fmtNum(kit ? 0 : valor)}</td>
                      <td className={`${tdL} text-xs whitespace-nowrap`}>
                        {fora ? (
                          <span className="text-rose-600">{fora}</span>
                        ) : orfa ? (
                          <span className="font-semibold text-rose-700">Sem a compra (NF {orfas.get(kn)!.join(', ')} fora)</span>
                        ) : (
                          <span className="text-emerald-700">✓ entra</span>
                        )}
                        {config.ajustesItens?.[chaveItem(m)] && <span className="ml-1 font-semibold text-violet-700">· ajustado à mão</span>}
                        {!bloqueado && kn && !m.arq.startsWith(ARQ_MOVIDA) && !config.notasMovidas?.[kn] && !porCfop.has(kn) && (
                          <div>
                            {config.notasExcluidas.includes(kn) ? (
                              <button className="text-brand-600 hover:underline" onClick={() => marcarNota(kn, true)}>
                                considerar a nota
                              </button>
                            ) : (
                              <button className="text-brand-600 hover:underline" onClick={() => marcarNota(kn, false)}>
                                desconsiderar a nota
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <p className="text-xs text-slate-500">
        Alterações feitas aqui (desconsiderar/considerar nota) entram no cálculo na hora; clique em Salvar na apuração para gravar e recalcular os meses seguintes.
      </p>
    </Modal>
  )
}

/** Produto vendido por esta empresa com mercadoria de outra: escolhe a empresa dona do estoque. */
function EstoqueOutraModal({
  produto,
  atual,
  empresas,
  onClose,
  onSalvar,
}: {
  produto: ProdutoVendido
  atual: RegraEstoqueOutra | null
  empresas: { id: string; codigo: number; razao_social: string; cnpj?: string | null }[]
  onClose: () => void
  onSalvar: (regra: RegraEstoqueOutra | null, chaveAntiga?: string) => void
}) {
  const chaveProduto = produto.cod ? `P:${produto.cod}` : `D:${produto.desc.trim().toUpperCase()}`
  const [empresaId, setEmpresaId] = useState(atual?.empresa.cliente ?? '')
  const [porNcm, setPorNcm] = useState(atual?.chave.startsWith('N:') ?? false)
  const emp = empresas.find((e) => e.id === empresaId)
  return (
    <Modal
      title="Vendido com estoque de outra empresa"
      subtitulo={`${produto.desc}${produto.cod ? ` · ${produto.cod}` : ''} · NCM ${fmtNcm(produto.ncm)}`}
      largura="max-w-2xl"
      onClose={onClose}
      footer={
        <>
          {atual && (
            <button className="btn-danger mr-auto" onClick={() => onSalvar(null, atual.chave)}>
              <Trash2 className="h-4 w-4" /> Remover (volta a baixar aqui)
            </button>
          )}
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn-primary"
            disabled={!emp}
            onClick={() =>
              emp &&
              onSalvar(
                { chave: porNcm ? `N:${produto.ncm}` : chaveProduto, ncmVenda: produto.ncm, desc: produto.desc, empresa: { cliente: emp.id, codigo: emp.codigo, nome: emp.razao_social } },
                atual?.chave,
              )
            }
          >
            Salvar
          </button>
        </>
      }
    >
      <p className="rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-800">
        Use quando esta empresa <b>vendeu</b>, mas a mercadoria foi <b>comprada por outra empresa</b> (não filial). Aqui fica <b>só a receita</b> da venda; a{' '}
        <b>baixa do estoque e o CMV</b> vão para a empresa dona do estoque, pelo custo médio de lá (kit vinculado baixa os componentes). A regra vale para os meses
        seguintes e as duas empresas são recalculadas ao salvar. Fiscal: a mercadoria precisa ter vindo da outra empresa com nota (venda entre as empresas ou venda à
        ordem).
      </p>
      <div>
        <span className="mb-1.5 block text-xs font-semibold text-slate-600">Empresa dona do estoque (que comprou a mercadoria)</span>
        <BuscaCliente itens={empresas} value={empresaId} onChange={setEmpresaId} />
      </div>
      <div className="space-y-1 text-sm">
        <label className="flex cursor-pointer items-center gap-2">
          <input type="radio" checked={!porNcm} onChange={() => setPorNcm(false)} /> Só este produto {produto.cod && <span className="font-mono text-xs text-slate-500">({produto.cod})</span>}
        </label>
        <label className="flex cursor-pointer items-center gap-2">
          <input type="radio" checked={porNcm} onChange={() => setPorNcm(true)} /> Todas as vendas do NCM {fmtNcm(produto.ncm)}
        </label>
      </div>
      <p className="text-xs text-slate-500">
        Neste mês: {fmtQtd(produto.qtd)} un. vendidas · receita {fmtMoeda(produto.receita)} (fica aqui).
      </p>
    </Modal>
  )
}
