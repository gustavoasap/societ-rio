// Apuração mensal da antecipação de ICMS por empresa: um cálculo por competência (tabela icms_antec_apuracoes).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CalendarPlus, Calculator, FileSpreadsheet, FileText, Loader2, Trash2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { comRetentativa } from '../../lib/retentar'
import { baixarArquivo, TIPO_XLSX } from '../../lib/planilha'
import { BuscaCliente } from '../../components/BuscaCliente'
import { calcularItem, itemVazio, normalizarItem, totalizar, type Item } from './calculo'
import { fmtCnpj, mesAno, planilhaApuracao } from './exportar'
import { faltandoNaMemoria, Grade, type useAliquotas } from './Grade'
import { RelatorioAntecipacao } from './Relatorio'
import { Indicador, useAutoSalvar, type Resultado } from './salvar'

interface Empresa {
  id: string
  codigo: number
  razao_social: string
  cnpj: string | null
  regime_tributario: string | null
}

interface Reg {
  id: string | null
  competencia: string
  itens: Item[]
  observacoes: string
  versao: string | null
}

const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const pct = (v: number) => `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`
const mesAtual = () => new Date().toISOString().slice(0, 7)
const params = () => new URLSearchParams(window.location.search)

export function Apuracao({ mem }: { mem: ReturnType<typeof useAliquotas> }) {
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [clienteId, setClienteId] = useState(params().get('empresa') ?? '')
  const [regs, setRegs] = useState<Reg[] | null>(null)
  const [comp, setComp] = useState(params().get('comp') ?? '')
  const [novaComp, setNovaComp] = useState(mesAtual())
  const [erro, setErro] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(false)
  const [relatorio, setRelatorio] = useState(false)
  const regsRef = useRef(regs)
  regsRef.current = regs
  const sujos = useRef(new Set<string>())
  const pedido = useRef(0)

  useEffect(() => {
    comRetentativa(() => Promise.all([supabase.rpc('fech_empresas', { p_departamento: 'fiscal' })])).then(([{ data, error }]) => {
      if (error) setErro(error.message)
      setEmpresas((data as Empresa[]) ?? [])
    })
  }, [])

  useEffect(() => {
    const q = params()
    q.set('aba', 'apuracao')
    q.delete('projecao')
    if (clienteId) q.set('empresa', clienteId)
    else q.delete('empresa')
    if (comp) q.set('comp', comp)
    else q.delete('comp')
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?${q}`)
  }, [clienteId, comp])

  const gravar = useCallback(async (): Promise<Resultado> => {
    for (const c of [...sujos.current]) {
      sujos.current.delete(c)
      const r = regsRef.current?.find((x) => x.competencia === c)
      if (!r || !clienteId) continue
      const linha = { cliente_id: clienteId, competencia: c, itens: r.itens, observacoes: r.observacoes }
      const q = r.id
        ? supabase.from('icms_antec_apuracoes').update(linha).eq('id', r.id).eq('updated_at', r.versao ?? '').select('id, updated_at')
        : supabase.from('icms_antec_apuracoes').insert(linha).select('id, updated_at')
      const { data, error } = await q
      if (error) {
        sujos.current.add(c)
        return { erro: error.message }
      }
      const row = (data as { id: string; updated_at: string }[] | null)?.[0]
      if (!row) return 'conflito'
      setRegs((rs) => rs?.map((x) => (x.competencia === c ? { ...x, id: row.id, versao: row.updated_at } : x)) ?? rs)
      regsRef.current = regsRef.current?.map((x) => (x.competencia === c ? { ...x, id: row.id, versao: row.updated_at } : x)) ?? null
      mem.lembrar(faltandoNaMemoria(r.itens, mem.mapa))
    }
    return 'ok'
  }, [clienteId, mem])
  const auto = useAutoSalvar(gravar)

  const carregar = useCallback(async (id: string, compPreferida?: string) => {
    const n = ++pedido.current
    setCarregando(true)
    setErro(null)
    const { data, error } = await supabase.from('icms_antec_apuracoes').select('id, competencia, itens, observacoes, updated_at').eq('cliente_id', id).order('competencia', { ascending: false })
    if (n !== pedido.current) return
    setCarregando(false)
    if (error) return setErro(error.message)
    const lista: Reg[] = ((data as { id: string; competencia: string; itens: Partial<Item>[]; observacoes: string; updated_at: string }[] | null) ?? []).map((r) => ({
      id: r.id,
      competencia: r.competencia,
      itens: (Array.isArray(r.itens) ? r.itens : []).map(normalizarItem),
      observacoes: r.observacoes ?? '',
      versao: r.updated_at,
    }))
    sujos.current.clear()
    setRegs(lista)
    auto.setEstado({ s: 'ok', quando: '' })
    setComp(compPreferida && lista.some((r) => r.competencia === compPreferida) ? compPreferida : (lista[0]?.competencia ?? ''))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const abriu = useRef(false)
  useEffect(() => {
    if (abriu.current || !clienteId || !empresas.length) return
    abriu.current = true
    carregar(clienteId, comp)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empresas])

  async function escolherEmpresa(id: string) {
    await auto.salvarJa()
    setClienteId(id)
    setRegs(null)
    setComp('')
    if (id) await carregar(id)
  }

  function mudar(c: string, fn: (r: Reg) => Reg) {
    setRegs((rs) => rs?.map((r) => (r.competencia === c ? fn(r) : r)) ?? rs)
    sujos.current.add(c)
    auto.agendar()
  }

  async function abrirCompetencia(c: string) {
    if (!c || !regs) return
    await auto.salvarJa()
    if (!regs.some((r) => r.competencia === c)) {
      // a nova competência começa com o Estado de destino usado por último
      const destino = regs.flatMap((r) => r.itens).find((i) => i.ufDestino)?.ufDestino ?? 'SP'
      setRegs([...regs, { id: null, competencia: c, itens: [itemVazio({ ufDestino: destino })], observacoes: '', versao: null }].sort((a, b) => b.competencia.localeCompare(a.competencia)))
    }
    setComp(c)
  }

  async function excluirCompetencia(r: Reg) {
    if (!confirm(`Excluir a apuração de ${mesAno(r.competencia)} (${r.itens.length} item(ns))?`)) return
    sujos.current.delete(r.competencia)
    if (r.id) {
      const { error } = await supabase.from('icms_antec_apuracoes').delete().eq('id', r.id)
      if (error) return setErro(error.message)
    }
    const resto = (regs ?? []).filter((x) => x.competencia !== r.competencia)
    setRegs(resto)
    setComp(resto[0]?.competencia ?? '')
  }

  const empresa = empresas.find((e) => e.id === clienteId) ?? null
  const atual = regs?.find((r) => r.competencia === comp) ?? null
  const totais = useMemo(() => (atual ? totalizar(atual.itens.map(calcularItem)) : null), [atual])

  if (relatorio && atual && empresa)
    return <RelatorioAntecipacao modo="apuracao" itens={atual.itens} empresa={empresa} competencia={atual.competencia} observacoes={atual.observacoes} onVoltar={() => setRelatorio(false)} />

  function exportarExcel() {
    if (!atual || !empresa) return
    baixarArquivo(`Antecipacao ICMS - ${String(empresa.codigo).padStart(3, '0')} - ${mesAno(atual.competencia).replace('/', '-')}.xlsx`, planilhaApuracao(atual.itens, empresa, atual.competencia, atual.observacoes), TIPO_XLSX)
  }

  const cartao = 'rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]'
  const pendentes = atual ? atual.itens.map(calcularItem).filter((c) => !c.completo).length : 0

  return (
    <div className="space-y-5">
      <section className={cartao}>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div>
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">Empresa que está sendo apurada</span>
            <BuscaCliente itens={empresas} value={clienteId} onChange={escolherEmpresa} />
          </div>
          <div className="flex items-end gap-2">
            <button className="btn-secondary btn-sm h-[2.6rem]" onClick={exportarExcel} disabled={!atual || !atual.itens.length}>
              <FileSpreadsheet className="h-4 w-4" /> Excel
            </button>
            <button className="btn-primary btn-sm h-[2.6rem]" onClick={() => setRelatorio(true)} disabled={!atual || !atual.itens.length}>
              <FileText className="h-4 w-4" /> Relatório PDF
            </button>
          </div>
        </div>
        {empresa && (
          <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-slate-500">
            <span>
              CNPJ: <b className="text-slate-700">{fmtCnpj(empresa.cnpj)}</b>
            </span>
            <span>
              Regime: <b className="text-slate-700">{empresa.regime_tributario || '—'}</b>
            </span>
            <span className="ml-auto">
              <Indicador estado={auto.estado} onTentar={() => auto.tentarDeNovo()} onRecarregar={() => carregar(clienteId, comp)} />
            </span>
          </div>
        )}
      </section>

      {erro && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium whitespace-pre-line text-rose-600">{erro}</p>}

      {!clienteId && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-10 text-center text-sm text-slate-500">
          <Calculator className="mx-auto mb-2 h-8 w-8 text-slate-300" />
          Escolha a empresa para abrir as apurações mensais da antecipação de ICMS.
        </div>
      )}
      {carregando && (
        <p className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando...
        </p>
      )}

      {regs && !carregando && (
        <>
          <section className={`${cartao} p-4`}>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="mr-1 text-sm font-bold text-slate-800">Competências</h2>
              {regs.map((r) => {
                const t = totalizar(r.itens.map(calcularItem))
                return (
                  <button
                    key={r.competencia}
                    onClick={() => abrirCompetencia(r.competencia)}
                    className={`rounded-xl border px-3 py-1.5 text-left text-xs transition ${r.competencia === comp ? 'border-brand-500 bg-brand-50 text-brand-800 ring-2 ring-brand-100' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'}`}
                  >
                    <b className="block text-sm">{mesAno(r.competencia)}</b>
                    {moeda(t.antecipacao)} · {r.itens.length} item(ns)
                  </button>
                )
              })}
              <div className="ml-auto flex items-center gap-2">
                <input type="month" className="input w-40 py-1.5 text-sm" value={novaComp} onChange={(e) => setNovaComp(e.target.value)} />
                <button className="btn-secondary btn-sm" onClick={() => abrirCompetencia(novaComp)} disabled={!novaComp}>
                  <CalendarPlus className="h-4 w-4" /> {regs.some((r) => r.competencia === novaComp) ? 'Abrir mês' : 'Novo mês'}
                </button>
              </div>
            </div>
            {!regs.length && <p className="mt-2 text-sm text-slate-500">Nenhuma apuração para esta empresa ainda. Escolha o mês e clique em “Novo mês”.</p>}
          </section>

          {atual && totais && (
            <>
              <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  { r: `Valor das compras — ${mesAno(atual.competencia)}`, v: moeda(totais.valorTotal), s: `${totais.notas} NF · ${totais.itens} item(ns)${totais.comSt ? ` · ${totais.comSt} com ST` : ''}` },
                  { r: 'ICMS destacado pelos fornecedores', v: moeda(totais.icmsInter), s: 'Alíquota interestadual (4%, 7% ou 12%)' },
                  { r: 'Antecipação de ICMS a recolher', v: moeda(totais.antecipacao), s: pendentes ? `${pendentes} item(ns) incompleto(s) fora do total` : 'Todos os itens calculados', forte: true },
                  { r: '% médio sobre as compras', v: pct(totais.percentualMedio), s: 'Antecipação ÷ valor das compras' },
                ].map((c) => (
                  <div key={c.r} className={`${cartao.replace('p-5', 'p-4')} ${c.forte ? 'border-brand-300 bg-brand-50/60' : ''}`}>
                    <p className="text-xs font-semibold text-slate-500">{c.r}</p>
                    <p className={`mt-1 text-lg font-extrabold ${c.forte ? 'text-brand-700' : 'text-slate-900'}`}>{c.v}</p>
                    <p className={`mt-0.5 text-xs ${c.forte && pendentes ? 'text-amber-600' : 'text-slate-500'}`}>{c.s}</p>
                  </div>
                ))}
              </section>

              <section className={`${cartao} p-0`}>
                <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
                  <h2 className="text-sm font-bold text-slate-800">Itens das notas fiscais — {mesAno(atual.competencia)}</h2>
                  <button className="btn-ghost btn-sm ml-auto text-rose-600" onClick={() => excluirCompetencia(atual)}>
                    <Trash2 className="h-4 w-4" /> Excluir mês
                  </button>
                </div>
                <Grade apuracao mem={mem} itens={atual.itens} onChange={(fn) => mudar(atual.competencia, (r) => ({ ...r, itens: fn(r.itens) }))} />
              </section>

              <section className={cartao}>
                <span className="mb-1.5 block text-xs font-semibold text-slate-600">Observações do mês (saem no Excel e no relatório)</span>
                <textarea className="input min-h-16 text-sm" value={atual.observacoes} onChange={(e) => mudar(atual.competencia, (r) => ({ ...r, observacoes: e.target.value }))} />
              </section>
            </>
          )}
        </>
      )}
    </div>
  )
}
