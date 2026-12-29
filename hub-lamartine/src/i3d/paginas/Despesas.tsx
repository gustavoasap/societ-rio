import { Plus, Receipt } from 'lucide-react'
import { Cabecalho, Progresso, Vazio } from '../../components/ui'
import { dataBR, moeda } from '../../lib/formato'
import { dentroDe, usePeriodo } from '../comum'
import { porId, useI3D } from '../contexto'

export function Despesas() {
  const { b, abrir } = useI3D()
  const { periodo, seletor } = usePeriodo('mes')
  const tipos = porId(b.tiposDespesa)
  const canais = porId(b.canais)
  const lista = b.despesas.filter((d) => dentroDe(d.data, periodo)).sort((a, c) => c.data.localeCompare(a.data))
  const total = lista.reduce((s, d) => s + d.valor, 0)
  const porTipo = [...lista.reduce((m, d) => m.set(d.tipo_id, (m.get(d.tipo_id) ?? 0) + d.valor), new Map<string, number>())].sort((a, c) => c[1] - a[1])

  return (
    <div className="space-y-5">
      <Cabecalho
        titulo="Despesas gerais"
        descricao="Anúncios, taxas, embalagens, energia, manutenção… Os tipos você cria como quiser."
        acoes={
          <button className="btn-primary" onClick={() => abrir({ tipo: 'despesa' })}>
            <Plus className="h-4 w-4" /> Nova despesa
          </button>
        }
      />
      {seletor}
      {lista.length === 0 ? (
        <Vazio icone={Receipt}>Nenhuma despesa no período.</Vazio>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-superficie">
            {lista.map((d) => (
              <button key={d.id} className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left hover:bg-slate-50" onClick={() => abrir({ tipo: 'despesa', despesa: d })}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-900">{d.descricao}</span>
                  <span className="block truncate text-xs text-slate-500">
                    {dataBR(d.data)} · {tipos.get(d.tipo_id)?.nome}
                    {d.canal_id ? ` · ${canais.get(d.canal_id)?.nome}` : ''}
                  </span>
                </span>
                <span className="text-sm font-medium text-slate-900 tabular-nums">{moeda(d.valor)}</span>
              </button>
            ))}
          </div>
          <div className="cartao h-fit">
            <div className="text-sm text-slate-500">Total</div>
            <div className="mb-4 text-2xl font-semibold text-slate-900 tabular-nums">{moeda(total)}</div>
            {porTipo.map(([id, v]) => (
              <div key={id} className="mb-2.5">
                <div className="mb-1 flex justify-between text-sm">
                  <span className="text-slate-600">{tipos.get(id)?.nome}</span>
                  <span className="font-medium text-slate-900 tabular-nums">{moeda(v)}</span>
                </div>
                <Progresso fracao={v / total} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
