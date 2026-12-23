// Grade de itens da Calculadora de Antecipação de ICMS (usada na Apuração e na Projeção), com a memória da
// alíquota interna (e da MVA-ST) por UF de destino + NCM, que preenche os campos automaticamente.
import { useCallback, useEffect, useRef, useState } from 'react'
import { ClipboardPaste, Copy, Plus, Sparkles, Trash2, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { lerNumeroBR } from '../../lib/format'
import { ALIQ_INTER, UFS, calcularItem, fmtNcm, itemVazio, lerColagem, lerPercentual, memoria, soDigitos, sugerirAliqInter, type Item } from './calculo'

// ---------- memória das alíquotas internas ----------

export type Aliq = { aliquota: number | null; mva: number | null }
export type MemAliq = Map<string, Aliq>
const chave = (uf: string, ncm: string) => `${uf}|${ncm}`

export function useAliquotas() {
  const [mapa, setMapa] = useState<MemAliq>(new Map())
  const mapaRef = useRef(mapa)
  useEffect(() => {
    supabase
      .from('icms_aliquotas_internas')
      .select('uf, ncm, aliquota, mva')
      .then(({ data }) => {
        const m: MemAliq = new Map()
        for (const r of (data as { uf: string; ncm: string; aliquota: number | null; mva: number | null }[] | null) ?? [])
          m.set(chave(r.uf, r.ncm), { aliquota: r.aliquota === null ? null : Number(r.aliquota), mva: r.mva === null ? null : Number(r.mva) })
        mapaRef.current = m
        setMapa(m)
      })
  }, [])

  /** Guarda a alíquota interna e/ou a MVA de uma UF + NCM (só NCM com 8 dígitos). */
  const lembrar = useCallback((lista: { uf: string; ncm: string; aliquota?: number | null; mva?: number | null }[]) => {
    const novo = new Map(mapaRef.current)
    const gravar: { uf: string; ncm: string; aliquota: number | null; mva: number | null }[] = []
    for (const l of lista) {
      if (!/^[A-Z]{2}$/.test(l.uf) || !/^\d{8}$/.test(l.ncm)) continue
      const antes = novo.get(chave(l.uf, l.ncm)) ?? { aliquota: null, mva: null }
      const depois = { aliquota: l.aliquota === undefined ? antes.aliquota : l.aliquota, mva: l.mva === undefined ? antes.mva : l.mva }
      if (depois.aliquota !== null && (depois.aliquota < 0 || depois.aliquota >= 1)) continue
      if (depois.mva !== null && depois.mva < 0) continue
      if (depois.aliquota === antes.aliquota && depois.mva === antes.mva) continue
      novo.set(chave(l.uf, l.ncm), depois)
      gravar.push({ uf: l.uf, ncm: l.ncm, ...depois })
    }
    if (!gravar.length) return
    mapaRef.current = novo
    setMapa(novo)
    supabase
      .from('icms_aliquotas_internas')
      .upsert(gravar)
      .then(({ error }) => error && console.error('Memória de alíquotas:', error.message))
  }, [])

  const esquecer = useCallback(async (uf: string, ncm: string) => {
    const { error } = await supabase.from('icms_aliquotas_internas').delete().eq('uf', uf).eq('ncm', ncm)
    if (error) return alert(error.message)
    const novo = new Map(mapaRef.current)
    novo.delete(chave(uf, ncm))
    mapaRef.current = novo
    setMapa(novo)
  }, [])

  return { mapa, lembrar, esquecer }
}

/** Itens com alíquota interna (e MVA) cuja UF + NCM ainda não está na memória: usados ao salvar. */
export function faltandoNaMemoria(itens: Item[], mapa: MemAliq) {
  return itens
    .filter((i) => i.aliqInterna !== null && /^\d{8}$/.test(i.ncm) && i.ufDestino && !mapa.get(chave(i.ufDestino, i.ncm)))
    .map((i) => ({ uf: i.ufDestino, ncm: i.ncm, aliquota: i.aliqInterna, ...(i.st && i.mva !== null ? { mva: i.mva } : {}) }))
}

/** Preenche o que a memória e as regras sabem quando muda NCM, UF ou ST. */
export function aplicarRegras(antes: Item | null, depois: Item, mapa: MemAliq): Item {
  const r = { ...depois }
  const mudouChave = !antes || antes.ncm !== r.ncm || antes.ufDestino !== r.ufDestino
  const mem = /^\d{8}$/.test(r.ncm) && r.ufDestino ? mapa.get(chave(r.ufDestino, r.ncm)) : undefined
  if (mem && mudouChave && mem.aliquota !== null) r.aliqInterna = mem.aliquota
  if (mem && mem.mva !== null && r.st && (r.mva === null || mudouChave)) r.mva = mem.mva
  const mudouUf = !antes || antes.ufOrigem !== r.ufOrigem || antes.ufDestino !== r.ufDestino
  if (mudouUf && (r.aliqInter === null || (antes && antes.aliqInter === sugerirAliqInter(antes.ufOrigem, antes.ufDestino) && antes.aliqInter !== 0.04))) {
    const s = sugerirAliqInter(r.ufOrigem, r.ufDestino)
    if (s !== null) r.aliqInter = s
  }
  return r
}

// ---------- campos ----------

const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const pct = (v: number | null, d = 2) => (v === null ? '—' : `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })}%`)
const fmtValor = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
const fmtQtd = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 4 })
const fmtPct = (v: number) => (v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 4 })

function pularLinha(e: React.KeyboardEvent<HTMLInputElement>) {
  if (e.key !== 'Enter' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  e.preventDefault()
  const col = e.currentTarget.dataset.col
  const inputs = [...document.querySelectorAll<HTMLInputElement>(`input[data-col="${col}"]`)]
  const i = inputs.indexOf(e.currentTarget)
  e.currentTarget.blur()
  inputs[i + (e.key === 'ArrowUp' ? -1 : 1)]?.focus()
}

function Campo({
  valor,
  onChange,
  col,
  className = '',
  placeholder,
  title,
}: {
  valor: string
  onChange: (v: string) => void
  col: string
  className?: string
  placeholder?: string
  title?: string
}) {
  const [texto, setTexto] = useState<string | null>(null)
  return (
    <input
      className={`input h-8 px-2 py-1 text-sm ${className}`}
      data-col={col}
      title={title}
      placeholder={placeholder}
      value={texto ?? valor}
      onFocus={() => setTexto(valor)}
      onChange={(e) => setTexto(e.target.value)}
      onBlur={() => {
        if (texto !== null && texto !== valor) onChange(texto)
        setTexto(null)
      }}
      onKeyDown={pularLinha}
    />
  )
}

function CampoNum({
  valor,
  onChange,
  col,
  fmt,
  ler,
  className = 'w-24',
  placeholder = '—',
  title,
}: {
  valor: number | null
  onChange: (v: number | null) => void
  col: string
  fmt: (v: number) => string
  ler: (s: string) => number | null
  className?: string
  placeholder?: string
  title?: string
}) {
  const [texto, setTexto] = useState<string | null>(null)
  return (
    <input
      className={`input h-8 px-2 py-1 text-right text-sm tabular-nums ${className}`}
      inputMode="decimal"
      data-col={col}
      title={title}
      placeholder={placeholder}
      value={texto ?? (valor === null ? '' : fmt(valor))}
      onFocus={(e) => {
        setTexto(valor === null ? '' : fmt(valor))
        requestAnimationFrame(() => e.target.select())
      }}
      onChange={(e) => setTexto(e.target.value)}
      onBlur={() => {
        if (texto !== null) {
          const n = texto.trim() === '' ? null : ler(texto)
          const novo = texto.trim() !== '' && n === null ? valor : n
          if (novo !== valor) onChange(novo)
        }
        setTexto(null)
      }}
      onKeyDown={pularLinha}
    />
  )
}

function SelUf({ valor, onChange }: { valor: string; onChange: (v: string) => void }) {
  return (
    <select className="input h-8 w-[4.2rem] cursor-pointer px-1.5 py-1 text-sm" value={valor} onChange={(e) => onChange(e.target.value)}>
      <option value="">—</option>
      {UFS.map((u) => (
        <option key={u}>{u}</option>
      ))}
    </select>
  )
}

// ---------- grade ----------

export function Grade({
  itens,
  onChange,
  apuracao,
  mem,
}: {
  itens: Item[]
  onChange: (fn: (itens: Item[]) => Item[]) => void
  apuracao: boolean
  mem: ReturnType<typeof useAliquotas>
}) {
  const [colar, setColar] = useState(false)

  function atualizar(id: string, patch: Partial<Item>) {
    const atual = itens.find((i) => i.id === id)
    if (!atual) return
    const novo = aplicarRegras(atual, { ...atual, ...patch }, mem.mapa)
    onChange((lista) => lista.map((i) => (i.id === id ? novo : i)))
    // o que o usuário digita vira memória para a UF de destino + NCM
    if ('aliqInterna' in patch || ('mva' in patch && novo.st))
      mem.lembrar([{ uf: novo.ufDestino, ncm: novo.ncm, ...('aliqInterna' in patch ? { aliquota: novo.aliqInterna } : {}), ...('mva' in patch ? { mva: novo.mva } : {}) }])
  }

  function novaLinha(base?: Item) {
    const ult = base ?? itens[itens.length - 1]
    const herda = ult ? { nf: ult.nf, ufOrigem: ult.ufOrigem, ufDestino: ult.ufDestino, aliqInter: ult.aliqInter } : {}
    const novo = base ? { ...base, id: crypto.randomUUID() } : itemVazio(herda)
    onChange((lista) => {
      if (!base) return [...lista, novo]
      const k = lista.findIndex((i) => i.id === base.id)
      return [...lista.slice(0, k + 1), novo, ...lista.slice(k + 1)]
    })
    requestAnimationFrame(() => {
      const inputs = document.querySelectorAll<HTMLInputElement>('input[data-col="ncm"]')
      inputs[base ? [...itens].findIndex((i) => i.id === base.id) + 1 : inputs.length - 1]?.focus()
    })
  }

  function importar(texto: string) {
    const lidos = lerColagem(texto, lerNumeroBR).map((i) => {
      const r = apuracao ? i : { ...i, nf: '' }
      return r.aliqInterna === null ? aplicarRegras(null, r, mem.mapa) : r
    })
    if (!lidos.length) return alert('Não encontrei linhas válidas. Copie as colunas na ordem da planilha (NF, Estado origem, Estado destino, NCM, Produto, Valor unitário, Quantidade...).')
    mem.lembrar(lidos.filter((i) => i.aliqInterna !== null).map((i) => ({ uf: i.ufDestino, ncm: i.ncm, aliquota: i.aliqInterna, ...(i.st && i.mva !== null ? { mva: i.mva } : {}) })))
    onChange((lista) => [...lista.filter((i) => i.valorUnit !== null || i.ncm || i.produto), ...lidos])
    setColar(false)
  }

  const th = 'px-1.5 py-2 text-right text-[0.66rem] font-semibold uppercase tracking-wide text-slate-500 whitespace-nowrap align-bottom'
  const thL = th.replace('text-right', 'text-left')
  const td = 'px-1.5 py-1 align-top'
  const tdC = 'px-1.5 py-1 text-right tabular-nums whitespace-nowrap align-top'

  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead className="bg-slate-50">
            <tr>
              {apuracao && <th className={thL}>NF</th>}
              <th className={thL}>Origem</th>
              <th className={thL}>Destino</th>
              <th className={thL}>NCM</th>
              <th className={thL}>Produto{apuracao ? '' : ' (opcional)'}</th>
              <th className={th}>Valor unit.</th>
              <th className={th}>Qtd.</th>
              <th className={th}>Valor total</th>
              <th className={`${th} text-center`}>Incide ST?</th>
              <th className={th}>
                MVA-ST
                <span className="block font-normal normal-case">original → ajustada</span>
              </th>
              <th className={th}>Alíq. inter.</th>
              <th className={th}>
                ICMS inter.
                <span className="block font-normal normal-case">total · unit.</span>
              </th>
              <th className={th}>Alíq. interna</th>
              <th className={th}>
                ICMS interno
                <span className="block font-normal normal-case">total · unit.</span>
              </th>
              <th className={th}>% antecip.</th>
              <th className={th}>Antecip. unit.</th>
              <th className={th}>Antecip. total</th>
              {!apuracao && <th className={th}>Custo unit. c/ antecip.</th>}
              <th className="w-16" />
            </tr>
          </thead>
          <tbody>
            {itens.map((i) => {
              const c = calcularItem(i)
              const memo = /^\d{8}$/.test(i.ncm) && i.ufDestino ? mem.mapa.get(chave(i.ufDestino, i.ncm)) : undefined
              const daMemoria = memo && memo.aliquota !== null && memo.aliquota === i.aliqInterna
              return (
                <tr key={i.id} className="border-t border-slate-100 hover:bg-slate-50/60">
                  {apuracao && (
                    <td className={td}>
                      <Campo col="nf" valor={i.nf} onChange={(v) => atualizar(i.id, { nf: v.trim() })} className="w-24" />
                    </td>
                  )}
                  <td className={td}>
                    <SelUf valor={i.ufOrigem} onChange={(v) => atualizar(i.id, { ufOrigem: v })} />
                  </td>
                  <td className={td}>
                    <SelUf valor={i.ufDestino} onChange={(v) => atualizar(i.id, { ufDestino: v })} />
                  </td>
                  <td className={td}>
                    <Campo
                      col="ncm"
                      valor={fmtNcm(i.ncm)}
                      onChange={(v) => atualizar(i.id, { ncm: soDigitos(v).slice(0, 8) })}
                      className={`w-[6.6rem] ${i.ncm && i.ncm.length !== 8 ? 'border-amber-400' : ''}`}
                      placeholder="0000.00.00"
                      title={i.ncm && i.ncm.length !== 8 ? 'O NCM tem 8 dígitos' : undefined}
                    />
                  </td>
                  <td className={td}>
                    <Campo col="produto" valor={i.produto} onChange={(v) => atualizar(i.id, { produto: v })} className="w-56 min-w-40" />
                  </td>
                  <td className={td}>
                    <CampoNum col="valor" valor={i.valorUnit} onChange={(v) => atualizar(i.id, { valorUnit: v })} fmt={fmtValor} ler={lerNumeroBR} />
                  </td>
                  <td className={td}>
                    <CampoNum col="qtd" valor={i.quantidade} onChange={(v) => atualizar(i.id, { quantidade: v })} fmt={fmtQtd} ler={lerNumeroBR} className="w-20" />
                  </td>
                  <td className={tdC}>{i.valorUnit !== null && i.quantidade !== null ? moeda(c.valorTotal) : '—'}</td>
                  <td className={`${td} text-center`}>
                    <select
                      className={`input h-8 w-[4.4rem] cursor-pointer px-1.5 py-1 text-sm ${i.st ? 'font-semibold text-brand-700' : ''}`}
                      value={i.st ? 'S' : 'N'}
                      onChange={(e) => atualizar(i.id, { st: e.target.value === 'S' })}
                    >
                      <option value="N">Não</option>
                      <option value="S">Sim</option>
                    </select>
                  </td>
                  <td className={`${td} whitespace-nowrap`}>
                    {i.st ? (
                      <div className="flex items-center justify-end gap-1">
                        <CampoNum col="mva" valor={i.mva} onChange={(v) => atualizar(i.id, { mva: v })} fmt={fmtPct} ler={lerPercentual} className="w-[4.6rem]" placeholder="%" title="MVA-ST original, em % (ex.: 72,15)" />
                        <span className="text-xs text-slate-500 tabular-nums">→ {pct(c.mvaAjustada)}</span>
                      </div>
                    ) : (
                      <span className="block pt-1.5 text-right text-xs text-slate-400">—</span>
                    )}
                  </td>
                  <td className={td}>
                    <select
                      className="input h-8 w-[4.6rem] cursor-pointer px-1.5 py-1 text-right text-sm"
                      value={i.aliqInter === null ? '' : String(i.aliqInter)}
                      onChange={(e) => atualizar(i.id, { aliqInter: e.target.value === '' ? null : Number(e.target.value) })}
                      title="4% = importados (Res. SF 13/2012); 7% ou 12% conforme origem e destino (Res. SF 22/1989)"
                    >
                      <option value="">—</option>
                      {ALIQ_INTER.map((a) => (
                        <option key={a} value={a}>
                          {Math.round(a * 100)}%
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className={tdC}>
                    {i.valorUnit !== null && i.quantidade !== null ? moeda(c.icmsInterTotal) : '—'}
                    {i.valorUnit !== null && <span className="block text-[0.68rem] text-slate-400">{moeda(c.icmsInterUnit)}</span>}
                  </td>
                  <td className={`${td} whitespace-nowrap`}>
                    <div className="flex items-center justify-end gap-1">
                      {daMemoria && (
                        <span title="Preenchida pela memória (mesmo Estado de destino e NCM)">
                          <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                        </span>
                      )}
                      <CampoNum col="interna" valor={i.aliqInterna} onChange={(v) => atualizar(i.id, { aliqInterna: v })} fmt={fmtPct} ler={lerPercentual} className="w-[4.4rem]" placeholder="%" title="Alíquota interna do Estado de destino, em % (ex.: 18). Fica na memória para este NCM e Estado." />
                    </div>
                  </td>
                  <td className={tdC}>
                    {i.valorUnit !== null && i.quantidade !== null ? moeda(c.icmsInternoTotal) : '—'}
                    {i.valorUnit !== null && <span className="block text-[0.68rem] text-slate-400">{moeda(c.icmsInternoUnit)}</span>}
                  </td>
                  <td className={`${tdC} font-semibold ${c.temPercentual ? 'text-brand-700' : ''}`} title={memoria(c)}>
                    {c.temPercentual ? pct(c.percentual) : '—'}
                  </td>
                  <td className={tdC}>{c.temUnitario ? moeda(c.antecipacaoUnit) : '—'}</td>
                  <td className={`${tdC} font-bold text-slate-900`} title={memoria(c)}>
                    {c.completo ? (
                      moeda(c.antecipacaoTotal)
                    ) : (
                      <span className={`text-xs font-normal ${c.temPercentual ? 'text-slate-500' : 'text-amber-600'}`}>
                        {c.temPercentual ? `sem ${c.pendencias.map((p) => (p === 'valor unitário' ? 'valor' : 'qtd.')).join(' e ')}` : `falta ${c.pendencias.join(', ')}`}
                      </span>
                    )}
                  </td>
                  {!apuracao && <td className={tdC}>{c.temUnitario ? moeda((i.valorUnit ?? 0) + c.antecipacaoUnit) : '—'}</td>}
                  <td className={`${td} whitespace-nowrap`}>
                    <button className="icon-btn" title="Duplicar linha (ex.: outro produto da mesma NF)" onClick={() => novaLinha(i)}>
                      <Copy className="h-4 w-4" />
                    </button>
                    <button className="icon-btn text-rose-500" title="Excluir linha" onClick={() => onChange((lista) => lista.filter((x) => x.id !== i.id))}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-4 py-3">
        <button className="btn-secondary btn-sm" onClick={() => novaLinha()}>
          <Plus className="h-4 w-4" /> Adicionar {apuracao ? 'item' : 'produto'}
        </button>
        <button className="btn-ghost btn-sm" onClick={() => setColar(true)}>
          <ClipboardPaste className="h-4 w-4" /> Colar do Excel
        </button>
        <span className="text-xs text-slate-500">
          A nova linha repete {apuracao ? 'a NF, ' : ''}os Estados e a alíquota interestadual da anterior. Enter/↓ vai para a linha de baixo.{' '}
          <Sparkles className="inline h-3 w-3 text-amber-500" /> = alíquota interna lembrada para o mesmo Estado e NCM.
        </span>
      </div>
      {colar && <ModalColar apuracao={apuracao} onFechar={() => setColar(false)} onImportar={importar} />}
    </>
  )
}

function ModalColar({ apuracao, onFechar, onImportar }: { apuracao: boolean; onFechar: () => void; onImportar: (t: string) => void }) {
  const [texto, setTexto] = useState('')
  return (
    <div className="animar-fundo fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={onFechar}>
      <div className="animar-modal w-full max-w-3xl rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2">
          <h3 className="text-base font-bold text-slate-800">Colar linhas do Excel</h3>
          <button className="icon-btn ml-auto" onClick={onFechar}>
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          Copie as linhas da planilha de cálculo (pode ser a planilha inteira, com as colunas calculadas) na ordem:{' '}
          <b>
            NF, Estado origem, Estado destino, NCM, Produto, Valor unitário, Quantidade, [Valor total], Incide ST?, MVA-ST original, [MVA ajustada], Alíq. interestadual, ..., Alíq. interna
          </b>
          . Também aceita só as 11 colunas de entrada (sem as calculadas).{!apuracao && ' Na projeção, a NF é ignorada.'} As alíquotas internas coladas ficam na memória.
        </p>
        <textarea className="input mt-3 h-56 font-mono text-xs" autoFocus value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Cole aqui (Ctrl+V)" />
        <div className="mt-3 flex justify-end gap-2">
          <button className="btn-secondary btn-sm" onClick={onFechar}>
            Cancelar
          </button>
          <button className="btn-primary btn-sm" disabled={!texto.trim()} onClick={() => onImportar(texto)}>
            Importar linhas
          </button>
        </div>
      </div>
    </div>
  )
}
