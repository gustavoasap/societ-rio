import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, FileSpreadsheet, Pencil } from 'lucide-react'
import { baixarArquivo, gerarXlsx, TIPO_XLSX } from '../../lib/planilha'
import { Select } from '../../components/ui'
import { AGRUPAMENTOS, mesDe, orcamento, rotuloPeriodo, somarMes, type Agrupamento, type DadosFluxo } from './calculo'
import { Painel, Valor, moeda, pct } from './componentes'

/** Meses do período (calendário) que contém `mes`. */
function mesesDoPeriodo(mes: string, ag: Agrupamento) {
  const tam = AGRUPAMENTOS.find((a) => a.value === ag)?.meses ?? 1
  const n = Number(mes.slice(5, 7))
  const primeiro = `${mes.slice(0, 4)}-${String(Math.floor((n - 1) / tam) * tam + 1).padStart(2, '0')}`
  return Array.from({ length: tam }, (_, i) => somarMes(primeiro, i))
}

export function Orcamento({ dados, onEditar }: { dados: DadosFluxo; onEditar: () => void }) {
  const [ag, setAg] = useState<Agrupamento>('mensal')
  const [ref, setRef] = useState(mesDe(dados.hoje))
  const meses = useMemo(() => mesesDoPeriodo(ref, ag), [ref, ag])
  const tam = meses.length
  const linhas = useMemo(() => orcamento(dados, meses), [dados, meses])
  const rotulo = rotuloPeriodo(meses, ag)
  const semOrcamento = !dados.categorias.some((c) => c.orcamento_mensal)

  const totais = (t: 'receita' | 'despesa') => {
    const ls = linhas.filter((l) => l.categoria.tipo === t)
    return { orcado: ls.reduce((s, l) => s + l.orcado, 0), real: ls.reduce((s, l) => s + l.realizado, 0), prev: ls.reduce((s, l) => s + l.previsto, 0) }
  }

  function exportar() {
    const arq = gerarXlsx({
      aba: 'Orçamento',
      colunas: [
        { titulo: 'Tipo', largura: 10 },
        { titulo: 'Grupo', largura: 22 },
        { titulo: 'Categoria', largura: 40 },
        { titulo: `Orçado (${rotulo})`, tipo: 'moeda', largura: 16 },
        { titulo: 'Realizado', tipo: 'moeda', largura: 16 },
        { titulo: 'Previsto', tipo: 'moeda', largura: 16 },
        { titulo: 'Realizado + previsto', tipo: 'moeda', largura: 18 },
        { titulo: 'Desvio', tipo: 'moeda', largura: 16 },
        { titulo: '% do orçado', tipo: 'percentual', largura: 12 },
      ],
      linhas: linhas.map((l) => [
        l.categoria.tipo === 'receita' ? 'Receita' : 'Despesa',
        l.categoria.grupo,
        l.categoria.nome,
        l.orcado || null,
        l.realizado,
        l.previsto,
        l.realizado + l.previsto,
        l.orcado ? { valor: l.desvio, destaque: l.desvio > 0 ? 'negativo' : 'positivo' } : null,
        l.uso,
      ]),
    })
    baixarArquivo(`Orçamento ${rotulo.replace('/', '-')}.xlsx`, arq, TIPO_XLSX)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/70">
        <Select value={ag} onChange={(v) => setAg(v as Agrupamento)} opcoes={AGRUPAMENTOS.map((a) => ({ value: a.value, label: a.label }))} className="input w-auto" />
        <div className="flex items-center gap-1">
          <button className="btn-secondary px-2.5" onClick={() => setRef((m) => somarMes(m, -tam))} aria-label="Período anterior" title="Período anterior">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-28 text-center text-sm font-bold text-slate-800">{rotulo}</span>
          <button className="btn-secondary px-2.5" onClick={() => setRef((m) => somarMes(m, tam))} aria-label="Próximo período" title="Próximo período">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        <button className="btn-secondary ml-auto" onClick={onEditar}>
          <Pencil className="h-4 w-4" />
          Definir orçamento por categoria
        </button>
        <button className="btn-primary from-emerald-500 to-emerald-600 shadow-emerald-500/20" onClick={exportar} disabled={!linhas.length}>
          <FileSpreadsheet className="h-4 w-4" />
          Excel
        </button>
      </div>

      {semOrcamento && (
        <div className="rounded-2xl bg-sky-50 px-4 py-3 text-sm text-sky-900 ring-1 ring-sky-200">
          Ainda não há orçamento. Clique em <b>Definir orçamento por categoria</b> e informe a meta mensal de cada despesa (e de receita, se quiser): o portal compara com o
          realizado e o previsto em qualquer período e avisa quando passar de 110%.
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {(['receita', 'despesa'] as const).map((t) => {
          const x = totais(t)
          return (
            <div key={t} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
              <div className="text-sm font-semibold text-slate-500">{t === 'receita' ? 'Receitas' : 'Despesas'} no período</div>
              <div className="mt-1 flex flex-wrap gap-x-6 gap-y-1 text-sm">
                <span>
                  Orçado <b className="tabular-nums">{moeda(x.orcado)}</b>
                </span>
                <span>
                  Realizado <b className="tabular-nums">{moeda(x.real)}</b>
                </span>
                <span>
                  + Previsto <b className="tabular-nums">{moeda(x.prev)}</b>
                </span>
              </div>
            </div>
          )
        })}
      </div>

      <Painel>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr>
                <th className="px-2 py-2">Categoria</th>
                <th className="px-2 py-2 text-right">Orçado</th>
                <th className="px-2 py-2 text-right">Realizado</th>
                <th className="px-2 py-2 text-right">Previsto</th>
                <th className="px-2 py-2 text-right">Desvio</th>
                <th className="w-48 px-2 py-2">Uso do orçamento</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => {
                const uso = l.uso ?? 0
                const ruim = l.categoria.tipo === 'despesa' ? uso > 1 : uso < 1
                return (
                  <tr key={l.categoria.id} className="border-t border-slate-100">
                    <td className="px-2 py-2">
                      <span className={`mr-2 inline-block h-2 w-2 rounded-full ${l.categoria.tipo === 'receita' ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                      <span className="text-xs text-slate-400">{l.categoria.grupo} · </span>
                      <b className="font-semibold">{l.categoria.nome}</b>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{l.orcado ? moeda(l.orcado) : <span className="text-slate-300">—</span>}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{moeda(l.realizado)}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-slate-500">{moeda(l.previsto)}</td>
                    <td className="px-2 py-2 text-right font-semibold">{l.orcado ? <Valor v={-l.desvio} /> : ''}</td>
                    <td className="px-2 py-2">
                      {l.uso !== null && (
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                            <div className={`h-full rounded-full ${ruim ? 'bg-rose-500' : 'bg-emerald-500'}`} style={{ width: `${Math.min(100, uso * 100)}%` }} />
                          </div>
                          <span className={`w-12 text-right text-xs font-semibold tabular-nums ${ruim ? 'text-rose-600' : 'text-slate-600'}`}>{pct(l.uso, 0)}</span>
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-slate-500">Desvio positivo (verde) = sobrou orçamento na despesa ou passou da meta na receita. Orçado do período = orçamento mensal × {tam} mês(es).</p>
      </Painel>
    </div>
  )
}
