// Projeção da antecipação de ICMS para cotações (sem empresa; tabela icms_antec_projecoes). Cada projeção fica salva
// numa lista geral e é exportada sozinha (Excel ou PDF), para não correr o risco de mandar as outras ao cliente.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Copy, FileSpreadsheet, FileText, Loader2, Plus, Search, Trash2, TrendingUp } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { baixarArquivo, TIPO_XLSX } from '../../lib/planilha'
import { calcularItem, fmtNcm, itemVazio, normalizarItem, r2, totalizar, type Item } from './calculo'
import { planilhaProjecao } from './exportar'
import { faltandoNaMemoria, Grade, type useAliquotas } from './Grade'
import { RelatorioAntecipacao } from './Relatorio'
import { Indicador, useAutoSalvar, type Resultado } from './salvar'

interface Proj {
  id: string
  titulo: string
  cliente: string
  itens: Item[]
  observacoes: string
  versao: string
  criada: string
}

const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const pct = (v: number) => `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`
const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const params = () => new URLSearchParams(window.location.search)

export function Projecao({ mem }: { mem: ReturnType<typeof useAliquotas> }) {
  const [lista, setLista] = useState<Proj[] | null>(null)
  const [selId, setSelId] = useState(params().get('projecao') ?? '')
  const [busca, setBusca] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [relatorio, setRelatorio] = useState(false)
  const listaRef = useRef(lista)
  listaRef.current = lista
  const sujos = useRef(new Set<string>())

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.from('icms_antec_projecoes').select('id, titulo, cliente, itens, observacoes, updated_at, created_at').order('updated_at', { ascending: false })
    if (error) return setErro(error.message)
    sujos.current.clear()
    setLista(
      ((data as { id: string; titulo: string; cliente: string; itens: Partial<Item>[]; observacoes: string; updated_at: string; created_at: string }[] | null) ?? []).map((r) => ({
        id: r.id,
        titulo: r.titulo,
        cliente: r.cliente,
        // a projeção não trata ST: só a diferença de alíquotas
        itens: (Array.isArray(r.itens) ? r.itens : []).map((i) => ({ ...normalizarItem(i), st: false, mva: null })),
        observacoes: r.observacoes ?? '',
        versao: r.updated_at,
        criada: r.created_at,
      })),
    )
  }, [])
  useEffect(() => {
    carregar()
  }, [carregar])

  useEffect(() => {
    const q = params()
    q.set('aba', 'projecao')
    q.delete('empresa')
    q.delete('comp')
    if (selId) q.set('projecao', selId)
    else q.delete('projecao')
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?${q}`)
  }, [selId])

  const gravar = useCallback(async (): Promise<Resultado> => {
    for (const id of [...sujos.current]) {
      sujos.current.delete(id)
      const p = listaRef.current?.find((x) => x.id === id)
      if (!p) continue
      const { data, error } = await supabase
        .from('icms_antec_projecoes')
        .update({ titulo: p.titulo, cliente: p.cliente, itens: p.itens, observacoes: p.observacoes })
        .eq('id', id)
        .eq('updated_at', p.versao)
        .select('updated_at')
      if (error) {
        sujos.current.add(id)
        return { erro: error.message }
      }
      const row = (data as { updated_at: string }[] | null)?.[0]
      if (!row) return 'conflito'
      const atualizar = (l: Proj[] | null) => l?.map((x) => (x.id === id ? { ...x, versao: row.updated_at } : x)) ?? l
      listaRef.current = atualizar(listaRef.current)
      setLista(atualizar)
      mem.lembrar(faltandoNaMemoria(p.itens, mem.mapa))
    }
    return 'ok'
  }, [mem])
  const auto = useAutoSalvar(gravar)

  function mudar(id: string, fn: (p: Proj) => Proj) {
    setLista((l) => l?.map((p) => (p.id === id ? fn(p) : p)) ?? l)
    sujos.current.add(id)
    auto.agendar()
  }

  async function criar(base?: Proj) {
    await auto.salvarJa()
    const hoje = new Date().toLocaleDateString('pt-BR')
    const nova = base
      ? { titulo: `${base.titulo} (cópia)`, cliente: base.cliente, itens: base.itens.map((i) => ({ ...i, id: crypto.randomUUID() })), observacoes: base.observacoes }
      : { titulo: `Cotação de ${hoje}`, cliente: '', itens: [itemVazio()], observacoes: '' }
    const { data, error } = await supabase.from('icms_antec_projecoes').insert(nova).select('id, updated_at, created_at').single()
    if (error) return setErro(error.message)
    const r = data as { id: string; updated_at: string; created_at: string }
    setLista((l) => [{ ...nova, id: r.id, versao: r.updated_at, criada: r.created_at }, ...(l ?? [])])
    setSelId(r.id)
  }

  async function excluir(p: Proj) {
    if (!confirm(`Excluir a projeção “${p.titulo}”?`)) return
    sujos.current.delete(p.id)
    const { error } = await supabase.from('icms_antec_projecoes').delete().eq('id', p.id)
    if (error) return setErro(error.message)
    setLista((l) => l?.filter((x) => x.id !== p.id) ?? l)
    if (selId === p.id) setSelId('')
  }

  async function abrir(id: string) {
    await auto.salvarJa()
    setSelId(id)
  }

  const sel = lista?.find((p) => p.id === selId) ?? null
  const calc = useMemo(() => (sel ? sel.itens.map(calcularItem) : []), [sel])
  const totais = useMemo(() => totalizar(calc), [calc])
  const filtradas = (lista ?? []).filter((p) => {
    const t = semAcento(busca.trim())
    return !t || semAcento(`${p.titulo} ${p.cliente} ${p.itens.map((i) => `${i.ncm} ${i.produto}`).join(' ')}`).includes(t)
  })

  if (relatorio && sel) return <RelatorioAntecipacao modo="projecao" itens={sel.itens} titulo={sel.titulo} cliente={sel.cliente} observacoes={sel.observacoes} onVoltar={() => setRelatorio(false)} />

  function exportarExcel() {
    if (!sel) return
    baixarArquivo(`Projecao Antecipacao ICMS - ${(sel.titulo || 'cotacao').replace(/[\\/:*?"<>|]/g, '-')}.xlsx`, planilhaProjecao(sel.itens, sel.titulo, sel.cliente, sel.observacoes), TIPO_XLSX)
  }

  const cartao = 'rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]'

  return (
    <div className="grid gap-5 xl:grid-cols-[19rem_minmax(0,1fr)]">
      <aside className={`${cartao} h-fit p-3`}>
        <div className="flex items-center gap-2 px-1">
          <h2 className="text-sm font-bold text-slate-800">Projeções salvas</h2>
          <button className="btn-primary btn-sm ml-auto" onClick={() => criar()}>
            <Plus className="h-4 w-4" /> Nova
          </button>
        </div>
        <div className="relative mt-2">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input py-1.5 pl-8 text-sm" placeholder="Buscar título, cliente, NCM ou produto" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        {!lista && (
          <p className="mt-3 flex items-center gap-2 px-1 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando...
          </p>
        )}
        <ul className="mt-2 max-h-[70vh] space-y-1 overflow-y-auto">
          {filtradas.map((p) => {
            const t = totalizar(p.itens.map(calcularItem))
            return (
              <li key={p.id}>
                <button
                  onClick={() => abrir(p.id)}
                  className={`w-full rounded-xl px-3 py-2 text-left text-xs transition ${p.id === selId ? 'bg-brand-50 text-brand-800 ring-1 ring-brand-200' : 'text-slate-600 hover:bg-slate-50'}`}
                >
                  <b className="block truncate text-sm">{p.titulo || 'Sem título'}</b>
                  <span className="block truncate">{p.cliente || '—'}</span>
                  <span className="block">
                    {p.itens.length} produto(s) · antecipação {moeda(t.antecipacao)}
                  </span>
                </button>
              </li>
            )
          })}
          {lista && !filtradas.length && <li className="px-1 py-2 text-sm text-slate-500">{lista.length ? 'Nada encontrado.' : 'Nenhuma projeção ainda.'}</li>}
        </ul>
      </aside>

      <div className="min-w-0 space-y-5">
        {erro && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium whitespace-pre-line text-rose-600">{erro}</p>}
        {!sel ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-10 text-center text-sm text-slate-500">
            <TrendingUp className="mx-auto mb-2 h-8 w-8 text-slate-300" />
            Crie uma projeção (botão “Nova”) ou abra uma da lista para simular quanto o cliente vai pagar de antecipação na compra.
          </div>
        ) : (
          <>
            <section className={cartao}>
              <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                <label>
                  <span className="mb-1.5 block text-xs font-semibold text-slate-600">Título da projeção</span>
                  <input className="input py-2" value={sel.titulo} onChange={(e) => mudar(sel.id, (p) => ({ ...p, titulo: e.target.value }))} placeholder="Ex.: Cotação fornecedor X — secadores" />
                </label>
                <label>
                  <span className="mb-1.5 block text-xs font-semibold text-slate-600">Cliente / fornecedor (opcional, sai no relatório)</span>
                  <input className="input py-2" value={sel.cliente} onChange={(e) => mudar(sel.id, (p) => ({ ...p, cliente: e.target.value }))} />
                </label>
                <div className="flex items-end gap-2">
                  <button className="btn-secondary btn-sm h-[2.6rem]" onClick={exportarExcel} disabled={!sel.itens.length} title="Exporta só esta projeção">
                    <FileSpreadsheet className="h-4 w-4" /> Excel
                  </button>
                  <button className="btn-primary btn-sm h-[2.6rem]" onClick={() => setRelatorio(true)} disabled={!sel.itens.length} title="Exporta só esta projeção">
                    <FileText className="h-4 w-4" /> Relatório PDF
                  </button>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                <span>Criada em {new Date(sel.criada).toLocaleDateString('pt-BR')}. A exportação leva só esta projeção.</span>
                <button className="font-semibold text-brand-600 hover:underline" onClick={() => criar(sel)}>
                  <Copy className="mr-1 inline h-3.5 w-3.5" />
                  Duplicar
                </button>
                <button className="font-semibold text-rose-600 hover:underline" onClick={() => excluir(sel)}>
                  <Trash2 className="mr-1 inline h-3.5 w-3.5" />
                  Excluir
                </button>
                <span className="ml-auto">
                  <Indicador estado={auto.estado} onTentar={() => auto.tentarDeNovo()} onRecarregar={carregar} />
                </span>
              </div>
            </section>

            <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {[
                { r: 'Valor da compra', v: moeda(totais.valorTotal), s: `${totais.itens} produto(s)` },
                { r: '% de antecipação', v: totais.completos ? pct(totais.percentualMedio) : '—', s: 'Sobre o valor da compra' },
                { r: 'Antecipação de ICMS estimada', v: moeda(totais.antecipacao), s: totais.completos < totais.itens ? `${totais.itens - totais.completos} produto(s) incompleto(s) fora do total` : 'A pagar em guia própria', forte: true },
                { r: 'Custo da compra com a antecipação', v: moeda(r2(totais.valorTotal + totais.antecipacao)), s: 'Para comparar com fornecedores do próprio Estado' },
              ].map((c) => (
                <div key={c.r} className={`${cartao.replace('p-5', 'p-4')} ${c.forte ? 'border-brand-300 bg-brand-50/60' : ''}`}>
                  <p className="text-xs font-semibold text-slate-500">{c.r}</p>
                  <p className={`mt-1 text-lg font-extrabold ${c.forte ? 'text-brand-700' : 'text-slate-900'}`}>{c.v}</p>
                  <p className="mt-0.5 text-xs text-slate-500">{c.s}</p>
                </div>
              ))}
            </section>

            <section className={`${cartao} p-0`}>
              <div className="border-b border-slate-100 px-4 py-3">
                <h2 className="text-sm font-bold text-slate-800">Produtos da cotação</h2>
              </div>
              <Grade apuracao={false} mem={mem} itens={sel.itens} onChange={(fn) => mudar(sel.id, (p) => ({ ...p, itens: fn(p.itens) }))} />
            </section>

            {calc.some((c) => c.completo) && (
              <section className={cartao}>
                <h2 className="text-sm font-bold text-slate-800">Para considerar na compra</h2>
                <ul className="mt-2 space-y-1 text-sm text-slate-700">
                  {calc
                    .filter((c) => c.completo)
                    .map((c) => (
                      <li key={c.item.id}>
                        <b>{c.item.produto || `NCM ${fmtNcm(c.item.ncm)}`}</b> ({c.item.ufOrigem} → {c.item.ufDestino}): antecipação de <b>{pct(c.percentual)}</b> — {moeda(c.antecipacaoUnit)} por unidade, {moeda(c.antecipacaoTotal)} no total. Custo unitário com a antecipação:{' '}
                        <b>{moeda((c.item.valorUnit ?? 0) + c.antecipacaoUnit)}</b>.
                      </li>
                    ))}
                </ul>
              </section>
            )}

            <section className={cartao}>
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Observações (saem no Excel e no relatório)</span>
              <textarea className="input min-h-16 text-sm" value={sel.observacoes} onChange={(e) => mudar(sel.id, (p) => ({ ...p, observacoes: e.target.value }))} />
            </section>
          </>
        )}
      </div>
    </div>
  )
}
