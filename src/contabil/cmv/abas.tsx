import { useMemo, useState, type ReactNode } from 'react'
import { AlertTriangle, ClipboardPaste, Plus, RotateCcw, Search, Trash2 } from 'lucide-react'
import { classificarCfop, labelNatureza } from '../../tributario/engine/cfop'
import type { MovEstoque } from '../../tributario/engine/estoque'
import {
  NOME_TRATAMENTO,
  TRATAMENTOS_ENTRADA,
  TRATAMENTOS_SAIDA,
  lerEstoqueColado,
  resumoCfops,
  resumoNotas,
  resumoParceiros,
  type ArquivoCmv,
  type ConfigCmv,
  type EstoqueNcm,
  type LinhaCmv,
  type MovCmv,
  type OrigemEI,
  type ResultadoCmv,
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
              key={m.cfop}
              className={`rounded-md px-1.5 py-0.5 ring-1 ring-inset ${m.tratamento === 'compra' || m.tratamento === 'dev_venda' ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-sky-50 text-sky-800 ring-sky-200'}`}
              title={NOME_TRATAMENTO[m.tratamento]}
            >
              CFOP {m.cfop} · {q(m.qtd)} un. · {fmtMoeda(m.valor)}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- Notas de compra

export function AbaNotas({ movimento, config, onConfig, bloqueado }: { movimento: MovCmv[]; config: ConfigCmv; onConfig: (c: ConfigCmv) => void; bloqueado: boolean }) {
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState<'todas' | 'excluidas' | 'compra' | 'dev_compra'>('todas')
  const notas = useMemo(() => resumoNotas(movimento, config), [movimento, config])
  const lista = useMemo(() => {
    const t = semAcento(busca.trim())
    return notas.filter(
      (n) =>
        (filtro === 'todas' || (filtro === 'excluidas' ? n.excluida : n.tratamento === filtro)) &&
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
        Notas de <b>compra</b> (entradas) e de <b>devolução de compra</b> (saídas). Desmarque as que não devem entrar no CMV. Se a compra foi devolvida e a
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
            </tr>
          </thead>
          <tbody>
            {lista.map((n) => (
              <tr key={n.chave} className={`border-b border-slate-100 ${n.excluida ? 'bg-rose-50/40 text-slate-400 line-through decoration-slate-300' : ''}`}>
                <td className={tdL}>
                  <input type="checkbox" className="h-4 w-4 cursor-pointer" disabled={bloqueado} checked={!n.excluida} onChange={(e) => marcar([n.chave], e.target.checked)} />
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
              </tr>
            ))}
            {!lista.length && (
              <tr>
                <td colSpan={9} className="px-3 py-6 text-center text-slate-400">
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
  onPuxarAnterior,
  bloqueado,
}: {
  estoque: EstoqueNcm[]
  origem: OrigemEI
  anterior: string | null
  onMudar: (e: EstoqueNcm[]) => void
  onPuxarAnterior: () => void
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
          Origem: <b>{ORIGEM_EI[origem]}</b>
        </span>
        {!bloqueado && (
          <div className="ml-auto flex flex-wrap gap-1.5">
            {anterior && (
              <button className="btn-secondary btn-sm" onClick={onPuxarAnterior}>
                <RotateCcw className="h-3.5 w-3.5" /> Puxar estoque final de {mesCurto(anterior)}
              </button>
            )}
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
