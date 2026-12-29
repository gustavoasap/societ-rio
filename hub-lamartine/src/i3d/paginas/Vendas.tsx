import { Plus, Store } from 'lucide-react'
import { Cabecalho, Vazio } from '../../components/ui'
import { dataBR, moeda, percentual } from '../../lib/formato'
import { resultadoVendas } from '../../lib/i3d/calculos'
import { Kpi, dentroDe, usePeriodo } from '../comum'
import { porId, useI3D } from '../contexto'

export function Vendas() {
  const { b, produtos, abrir } = useI3D()
  const { periodo, seletor } = usePeriodo('mes')
  const projetos = porId(b.projetos)
  const canais = porId(b.canais)
  const lista = resultadoVendas(b, produtos)
    .filter((r) => dentroDe(r.venda.data, periodo))
    .sort((a, c) => c.venda.data.localeCompare(a.venda.data) || (c.venda.criado_em ?? '').localeCompare(a.venda.criado_em ?? ''))
  const soma = (f: (r: (typeof lista)[number]) => number) => lista.reduce((s, r) => s + f(r), 0)
  const bruta = soma((r) => r.receitaBruta)
  const lucro = soma((r) => r.lucro)

  return (
    <div className="space-y-5">
      <Cabecalho
        titulo="Vendas"
        descricao="Venda avulsa ou por marketplace. O custo das peças sai do estoque pelo custo médio."
        acoes={
          <button className="btn-primary" onClick={() => abrir({ tipo: 'venda' })}>
            <Plus className="h-4 w-4" /> Nova venda
          </button>
        }
      />
      {seletor}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi rotulo="Faturamento" valor={moeda(bruta)} detalhe={`${lista.length} ${lista.length === 1 ? 'venda' : 'vendas'}`} />
        <Kpi rotulo="Taxas, impostos e descontos" valor={moeda(soma((r) => r.deducoes))} />
        <Kpi rotulo="Custo das peças vendidas" valor={moeda(soma((r) => r.cmv))} />
        <Kpi rotulo="Lucro das vendas" valor={moeda(lucro)} tom={lucro > 0 ? 'positivo' : lucro < 0 ? 'negativo' : 'neutro'} detalhe={bruta ? `Margem ${percentual(lucro / bruta)} (antes das despesas gerais)` : undefined} />
      </div>
      {lista.length === 0 ? (
        <Vazio icone={Store}>Nenhuma venda no período.</Vazio>
      ) : (
        <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-superficie">
          {lista.map((r) => {
            const its = b.vendaItens.filter((i) => i.venda_id === r.venda.id)
            return (
              <button key={r.venda.id} className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left hover:bg-slate-50" onClick={() => abrir({ tipo: 'venda', venda: r.venda })}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-900">{its.map((i) => `${i.quantidade}× ${projetos.get(i.projeto_id)?.nome ?? '—'}`).join(', ')}</span>
                  <span className="block truncate text-xs text-slate-500">
                    {dataBR(r.venda.data)} · {canais.get(r.venda.canal_id)?.nome}
                    {r.venda.cliente ? ` · ${r.venda.cliente}` : ''}
                    {r.estimado ? ' · custo estimado (sem impressão registrada)' : ''}
                  </span>
                </span>
                <span className="text-right">
                  <span className="block text-sm font-medium text-slate-900 tabular-nums">{moeda(r.receitaBruta)}</span>
                  <span className={`block text-xs tabular-nums ${r.lucro >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    lucro {moeda(r.lucro)}
                    {r.margem !== null ? ` (${percentual(r.margem)})` : ''}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
