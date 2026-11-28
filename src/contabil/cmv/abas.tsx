import { useMemo, useState, type ReactNode } from 'react'
import { AlertTriangle, ArrowRightLeft, Eye, EyeOff, ClipboardPaste, Link2, Plus, RotateCcw, Search, Trash2, Undo2 } from 'lucide-react'
import { classificarCfop, labelNatureza } from '../../tributario/engine/cfop'
import type { MovEstoque } from '../../tributario/engine/estoque'
import {
  NOME_TRATAMENTO,
  TRATAMENTOS_ENTRADA,
  TRATAMENTOS_SAIDA,
  lerEstoqueColado,
  produtosComprados,
  produtosVendidos,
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
} from './calculo'
import { ORIGEM_EI, fmtCnpj, fmtMoeda, fmtNcm, fmtNum, fmtQtd, fmtUnit, mesCurto } from './util'
import { Modal } from '../../components/ui'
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

// ---------------------------------------------------------------- Resultado por NCM (com memória de cálculo)

export function AbaResultado({ res }: { res: ResultadoCmv }) {
  const [busca, setBusca] = useState('')
  const [soAlerta, setSoAlerta] = useState(false)
  const [memoria, setMemoria] = useState(true)
  const linhas = useMemo(() => {
    const t = semAcento(busca.trim())
    const d = t.replace(/\D/g, '')
    return res.linhas.filter(
      (l) => (!soAlerta || l.negativo || l.unidades.length > 1) && (!t || (d && l.ncm.includes(d)) || semAcento(l.desc).includes(t)),
    )
  }, [res.linhas, busca, soAlerta])
  const alertas = res.linhas.filter((l) => l.negativo || l.unidades.length > 1).length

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
              <LinhaNcm key={l.ncm} l={l} memoria={memoria} />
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
    </div>
  )
}

function LinhaNcm({ l, memoria }: { l: LinhaCmv; memoria: boolean }) {
  const b = 'border-l border-slate-100'
  return (
    <>
      <tr className={`${memoria ? '' : 'border-b border-slate-100'} align-top hover:bg-slate-50/60`}>
        <td className={`${tdL} min-w-52`}>
          <div className="font-mono text-xs font-semibold text-slate-800">{fmtNcm(l.ncm)}</div>
          <div className="max-w-64 truncate text-xs text-slate-500" title={l.desc}>
            {l.desc || '—'}
          </div>
          {(l.negativo || l.unidades.length > 1) && (
            <div className="mt-0.5 flex flex-wrap gap-1">
              {l.negativo && <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[0.65rem] font-semibold text-rose-700">Saída &gt; disponível</span>}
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
  bloqueado,
}: {
  movimento: MovCmv[]
  config: ConfigCmv
  onConfig: (c: ConfigCmv) => void
  onMover: (n: ResumoNota) => void
  onDesfazer: (n: ResumoNota) => void
  bloqueado: boolean
}) {
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState<'todas' | 'excluidas' | 'compra' | 'dev_compra' | 'movidas'>('todas')
  const notas = useMemo(() => resumoNotas(movimento, config), [movimento, config])
  const lista = useMemo(() => {
    const t = semAcento(busca.trim())
    return notas.filter(
      (n) =>
        (filtro === 'todas' || (filtro === 'excluidas' ? n.excluida : filtro === 'movidas' ? n.movidaPara || n.veioDe : n.tratamento === filtro)) &&
        (!t || n.nota.includes(t) || semAcento(n.nome).includes(t) || n.doc.includes(t.replace(/\D/g, '') || '§') || n.ncms.some((x) => x.includes(t.replace(/\D/g, '') || '§'))),
    )
  }, [notas, busca, filtro])
  const marcar = (chaves: string[], considerar: boolean) => {
    const s = new Set(config.notasExcluidas)
    chaves.forEach((k) => (considerar ? s.delete(k) : s.add(k)))
    onConfig({ ...config, notasExcluidas: [...s] })
  }
  const fora = notas.filter((n) => n.excluida)

  return (
    <div className="space-y-3">
      <p className="rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-800">
        Notas de <b>compra</b> (entradas) e de <b>devolução de compra</b> (saídas). Desmarque as que não devem entrar no CMV, ou use <b>Mover</b> para considerar a
        nota em outra competência (ex.: escriturada em maio, mercadoria recebida em junho). Se a compra foi devolvida e a
        devolução também está no registro de saídas, desmarque as <b>duas</b> — ou mantenha as duas marcadas (a devolução já desconta a compra). Desmarcar só
        uma delas desconta duas vezes ou deixa a compra inteira.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Busca value={busca} onChange={setBusca} placeholder="Nota, fornecedor, CNPJ ou NCM" />
        <select className="input w-auto py-2" value={filtro} onChange={(e) => setFiltro(e.target.value as typeof filtro)}>
          <option value="todas">Todas ({notas.length})</option>
          <option value="compra">Compras</option>
          <option value="dev_compra">Devoluções de compra</option>
          <option value="excluidas">Desconsideradas ({fora.length})</option>
          <option value="movidas">Com competência alterada ({notas.filter((n) => n.movidaPara || n.veioDe).length})</option>
        </select>
        {!bloqueado && lista.length > 0 && (
          <div className="flex gap-1.5">
            <button className="btn-secondary btn-sm" onClick={() => marcar(lista.map((n) => n.chave), true)}>
              Considerar as {lista.length} listadas
            </button>
            <button className="btn-secondary btn-sm" onClick={() => marcar(lista.map((n) => n.chave), false)}>
              Desconsiderar as {lista.length} listadas
            </button>
          </div>
        )}
        <span className="ml-auto text-xs text-slate-500">
          Desconsideradas: {fora.length} nota(s) · {fmtMoeda(fora.reduce((s, n) => s + n.custo, 0))}
        </span>
      </div>
      <Tabela>
        <table className="w-full text-sm">
          <thead className="bg-slate-50">
            <tr className="border-b border-slate-200">
              <th className={thL}>Considerar</th>
              <th className={thL}>Tipo</th>
              <th className={thL}>Data</th>
              <th className={thL}>Nota</th>
              <th className={thL}>Fornecedor</th>
              <th className={thL}>CFOP</th>
              <th className={th}>NCMs</th>
              <th className={th}>Qtd</th>
              <th className={th}>Custo (CMV)</th>
              <th className={thL}>Competência</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((n) => (
              <tr key={n.chave} className={`border-b border-slate-100 ${n.excluida || n.movidaPara ? 'bg-rose-50/40 text-slate-400 line-through decoration-slate-300' : ''}`}>
                <td className={tdL}>
                  <input type="checkbox" className="h-4 w-4 cursor-pointer" disabled={bloqueado || !!n.movidaPara} checked={!n.excluida && !n.movidaPara} onChange={(e) => marcar([n.chave], e.target.checked)} />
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
                <td className={`${tdL} whitespace-nowrap no-underline`}>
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
                    !bloqueado && (
                      <button className="btn-ghost btn-sm" title="Considerar esta nota em outra competência" onClick={() => onMover(n)}>
                        <ArrowRightLeft className="h-3.5 w-3.5" /> Mover
                      </button>
                    )
                  )}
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
    </div>
  )
}

// ---------------------------------------------------------------- CFOPs

export function AbaCfops({ movimento, config, onConfig, bloqueado }: { movimento: MovCmv[]; config: ConfigCmv; onConfig: (c: ConfigCmv) => void; bloqueado: boolean }) {
  const cfops = useMemo(() => resumoCfops(movimento, config), [movimento, config])
  const mudar = (cfop: string, t: MovEstoque, padrao: MovEstoque) => {
    const c = { ...config.cfops }
    if (t === padrao) delete c[cfop]
    else c[cfop] = t
    onConfig({ ...config, cfops: c })
  }
  const bloco = (t: 'E' | 'S') => {
    const lista = cfops.filter((c) => c.t === t)
    return (
      <div>
        <h4 className="mb-2 text-sm font-bold text-slate-700">{t === 'E' ? 'Entradas' : 'Saídas'}</h4>
        <Tabela>
          <table className="w-full text-sm">
            <thead className="bg-slate-50">
              <tr className="border-b border-slate-200">
                <th className={thL}>CFOP</th>
                <th className={thL}>Natureza</th>
                <th className={th}>Itens</th>
                <th className={th}>Qtd</th>
                <th className={th}>Valor contábil</th>
                <th className={thL}>Tratamento no CMV</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((c) => (
                <tr key={c.cfop} className={`border-b border-slate-100 ${c.tratamento === 'neutro' ? 'text-slate-400' : ''}`}>
                  <td className={`${tdL} font-mono font-semibold`}>{c.cfop}</td>
                  <td className={`${tdL} text-xs`}>{labelNatureza(classificarCfop(c.cfop))}</td>
                  <td className={td}>{c.itens}</td>
                  <td className={td}>{fmtQtd(c.qtd)}</td>
                  <td className={td}>{fmtNum(c.valor)}</td>
                  <td className={tdL}>
                    <div className="flex items-center gap-1">
                      <select
                        className="input w-auto py-1.5 text-xs"
                        disabled={bloqueado}
                        value={c.tratamento}
                        onChange={(e) => mudar(c.cfop, e.target.value as MovEstoque, c.padrao)}
                      >
                        {(t === 'E' ? TRATAMENTOS_ENTRADA : TRATAMENTOS_SAIDA).map((x) => (
                          <option key={x} value={x}>
                            {NOME_TRATAMENTO[x]}
                          </option>
                        ))}
                      </select>
                      {c.tratamento !== c.padrao && (
                        <button className="icon-btn h-7 w-7" disabled={bloqueado} title={`Voltar ao padrão: ${NOME_TRATAMENTO[c.padrao]}`} onClick={() => mudar(c.cfop, c.padrao, c.padrao)}>
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {!lista.length && (
                <tr>
                  <td colSpan={6} className="px-3 py-4 text-center text-slate-400">
                    Sem {t === 'E' ? 'registro de entradas' : 'registro de saídas'} importado.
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
        O tratamento padrão segue a natureza do CFOP (Ajuste SINIEF 07/2001). Transferências entre matriz e filial (x152), remessas e retornos de armazém/
        marketplace (x905, x907, x949) não entram no CMV: a mercadoria continua sendo da empresa. Ajuste aqui se algum CFOP for usado de outro jeito.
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
  matrizCnpj,
  onRemover,
  bloqueado,
}: {
  arquivos: ArquivoCmv[]
  movimento: MovCmv[]
  matrizCnpj: string
  onRemover: (id: string) => void
  bloqueado: boolean
}) {
  return (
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
                <td className="px-1">
                  {!bloqueado && (
                    <button className="icon-btn h-7 w-7 hover:text-rose-600" onClick={() => onRemover(a.id)} title="Remover o arquivo e o movimento dele">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </td>
              </tr>
            )
          })}
          {!arquivos.length && (
            <tr>
              <td colSpan={6} className="px-3 py-6 text-center text-slate-400">
                <AlertTriangle className="mx-auto mb-1 h-5 w-5" />
                Nenhum arquivo importado neste mês.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </Tabela>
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
}

const textoComponentes = (v: Vinculo) => v.componentes.map((c) => `${fmtQtd(c.fator)}× ${fmtNcm(c.ncm)}`).join(' + ')

export function AbaVinculos({
  movimento,
  estoque,
  config,
  res,
  onConfig,
  bloqueado,
}: {
  movimento: MovCmv[]
  estoque: EstoqueNcm[]
  config: ConfigCmv
  res: ResultadoCmv
  onConfig: (c: ConfigCmv) => void
  bloqueado: boolean
}) {
  const [filtro, setFiltro] = useState<'pendentes' | 'todos' | 'vinculados' | 'excluidos'>('pendentes')
  const [busca, setBusca] = useState('')
  const [editando, setEditando] = useState<{ produto: ProdutoVendido | null; vinculo: Vinculo } | null>(null)
  const vendidos = useMemo(() => produtosVendidos(movimento, config, res), [movimento, config, res])
  const comprados = useMemo(() => produtosComprados(movimento, estoque, config), [movimento, estoque, config])
  const pend = vendidos.filter((p) => p.situacao === 'sem_compra' || p.situacao === 'negativo' || p.situacao === 'kit')
  const lista = useMemo(() => {
    const t = semAcento(busca.trim())
    const base =
      filtro === 'pendentes' ? pend : filtro === 'vinculados' ? vendidos.filter((p) => p.situacao === 'vinculado') : filtro === 'excluidos' ? vendidos.filter((p) => p.situacao === 'excluido') : vendidos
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
                  <div className="font-mono text-xs text-slate-400">{p.cod}</div>
                </td>
                <td className={`${tdL} font-mono text-xs`}>{fmtNcm(p.ncm)}</td>
                <td className={td}>{fmtQtd(p.qtd)}</td>
                <td className={td}>{fmtNum(p.receita)}</td>
                <td className={`${tdL} text-xs`}>
                  {p.situacao === 'excluido' ? (
                    <span className="text-slate-400">não entra no cálculo</span>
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
                        <button
                          className="btn-ghost btn-sm"
                          onClick={() => alternarProduto(p.chave, false)}
                          title="Tirar este produto do cálculo (vendas e receita), ex.: não vai ter entrada"
                        >
                          <EyeOff className="h-3.5 w-3.5" /> Desconsiderar
                        </button>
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
  const [busca, setBusca] = useState(() => (produto ? produto.desc.split(/\s+/).slice(0, 2).join(' ') : ''))
  const chaveProduto = produto ? (produto.cod ? `P:${produto.cod}` : `D:${produto.desc.trim().toUpperCase()}`) : inicial.chave
  const porNcm = v.chave.startsWith('N:')
  const sugestoes = useMemo(() => {
    const termos = semAcento(busca.trim()).split(/\s+/).filter(Boolean)
    const d = busca.replace(/\D/g, '')
    return comprados.filter((p) => !termos.length || termos.every((t) => semAcento(`${p.desc} ${p.cod}`).includes(t)) || (d.length >= 4 && p.ncm.includes(d))).slice(0, 30)
  }, [comprados, busca])
  const comps = v.componentes
  const setComp = (i: number, c: Partial<{ ncm: string; fator: number }>) => setV({ ...v, componentes: comps.map((x, j) => (j === i ? { ...x, ...c } : x)) })
  const adicionar = (ncm: string) => {
    const i = comps.findIndex((c) => c.ncm === ncm)
    if (i >= 0) return
    const vazio = comps.findIndex((c) => !c.ncm)
    setV({ ...v, componentes: vazio >= 0 ? comps.map((c, j) => (j === vazio ? { ...c, ncm } : c)) : [...comps, { ncm, fator: 1 }] })
  }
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
            <span className="min-w-0 flex-1 truncate text-xs text-slate-400">{comprados.find((p) => p.ncm === c.ncm)?.desc ?? (c.ncm.length === 8 ? 'NCM sem compra neste mês' : '')}</span>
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
      </div>
      <div className="space-y-2 rounded-xl bg-white p-4 ring-1 ring-slate-200">
        <div className="text-xs font-semibold text-slate-600">Produtos comprados (clique para usar o NCM)</div>
        <Busca value={busca} onChange={setBusca} placeholder="Buscar produto comprado ou NCM" />
        <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto text-sm">
          {sugestoes.map((p) => (
            <li key={`${p.ncm}|${p.cod}|${p.desc}`}>
              <button className="flex w-full cursor-pointer items-center gap-3 px-2 py-1.5 text-left hover:bg-brand-50" onClick={() => adicionar(p.ncm)}>
                <span className="font-mono text-xs text-slate-500">{fmtNcm(p.ncm)}</span>
                <span className="min-w-0 flex-1 truncate">{p.desc}</span>
                <span className="text-xs whitespace-nowrap text-slate-400">
                  {fmtQtd(p.qtd)} un. · {fmtMoeda(p.custo)}
                </span>
              </button>
            </li>
          ))}
          {!sugestoes.length && <li className="px-2 py-2 text-slate-400">Nenhum produto comprado com esse texto neste mês. Digite o NCM direto no componente.</li>}
        </ul>
      </div>
    </Modal>
  )
}
