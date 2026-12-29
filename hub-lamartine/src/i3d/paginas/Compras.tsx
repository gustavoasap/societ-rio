import { useState } from 'react'
import { Plus, ShoppingCart, Wrench } from 'lucide-react'
import { Cabecalho, Segmentado, Vazio } from '../../components/ui'
import { dataBR, moeda } from '../../lib/formato'
import { custoHoraEquipamento, quantidadeTexto, totalDaCompra } from '../../lib/i3d/calculos'
import { Cor, Kpi, dentroDe, usePeriodo } from '../comum'
import { porId, useI3D } from '../contexto'

const TIPOS_EQ = { impressora: 'Impressora', ferramenta: 'Ferramenta', acessorio: 'Acessório', outro: 'Outro' }

export function Compras() {
  const { b, abrir } = useI3D()
  const [aba, setAba] = useState<'materiais' | 'equipamentos'>('materiais')
  const { periodo, seletor } = usePeriodo('tudo')
  const forn = porId(b.fornecedores)
  const mats = porId(b.materiais)
  const compras = b.compras.filter((c) => dentroDe(c.data, periodo)).sort((a, c) => c.data.localeCompare(a.data))
  const equips = b.equipamentos.filter((e) => dentroDe(e.data_compra, periodo)).sort((a, c) => c.data_compra.localeCompare(a.data_compra))
  const itensDe = (id: string) => b.compraItens.filter((i) => i.compra_id === id)
  const totalMat = compras.reduce((s, c) => s + totalDaCompra(c, itensDe(c.id)), 0)
  const totalEq = equips.reduce((s, e) => s + e.valor, 0)
  const fil = new Set(b.materiais.filter((m) => m.categoria === 'filamento').map((m) => m.id))
  const ids = new Set(compras.map((c) => c.id))
  const gramas = b.compraItens.filter((i) => ids.has(i.compra_id) && fil.has(i.material_id)).reduce((s, i) => s + i.quantidade, 0)

  return (
    <div className="space-y-5">
      <Cabecalho
        titulo="Compras"
        descricao="Filamentos e insumos (vão para o estoque) e equipamentos (investimento)."
        acoes={
          <>
            <button className="btn-secondary" onClick={() => abrir({ tipo: 'equipamento' })}>
              <Wrench className="h-4 w-4" /> Equipamento
            </button>
            <button className="btn-primary" onClick={() => abrir({ tipo: 'compra' })}>
              <Plus className="h-4 w-4" /> Material
            </button>
          </>
        }
      />
      {seletor}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Kpi rotulo="Materiais" valor={moeda(totalMat)} detalhe={`${quantidadeTexto(gramas, 'g')} de filamento`} />
        <Kpi rotulo="Equipamentos" valor={moeda(totalEq)} detalhe={`${equips.length} ${equips.length === 1 ? 'item' : 'itens'}`} />
        <div className="col-span-2 lg:col-span-1">
          <Kpi rotulo="Total comprado" valor={moeda(totalMat + totalEq)} />
        </div>
      </div>
      <div className="max-w-sm">
        <Segmentado
          valor={aba}
          onChange={setAba}
          opcoes={[
            { value: 'materiais', label: 'Materiais' },
            { value: 'equipamentos', label: 'Equipamentos' },
          ]}
        />
      </div>

      {aba === 'materiais' ? (
        compras.length === 0 ? (
          <Vazio icone={ShoppingCart}>Nenhuma compra de material no período.</Vazio>
        ) : (
          <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-superficie">
            {compras.map((c) => {
              const its = itensDe(c.id)
              return (
                <button key={c.id} className="flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left hover:bg-slate-50" onClick={() => abrir({ tipo: 'compra', compra: c })}>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-slate-900">{c.fornecedor_id ? (forn.get(c.fornecedor_id)?.nome ?? '—') : 'Sem fornecedor'}</span>
                    <span className="mt-0.5 flex flex-wrap gap-x-3 gap-y-1">
                      {its.map((i) => {
                        const m = mats.get(i.material_id)
                        return (
                          <span key={i.id} className="inline-flex items-center gap-1 text-xs text-slate-600">
                            <Cor hex={m?.cor_hex} className="h-2.5 w-2.5" />
                            {m?.nome ?? '—'} · {quantidadeTexto(i.quantidade, m?.unidade ?? 'g')}
                          </span>
                        )
                      })}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block text-sm font-medium text-slate-900 tabular-nums">{moeda(totalDaCompra(c, its))}</span>
                    <span className="block text-xs text-slate-500">{dataBR(c.data)}</span>
                  </span>
                </button>
              )
            })}
          </div>
        )
      ) : equips.length === 0 ? (
        <Vazio icone={Wrench}>Nenhum equipamento no período.</Vazio>
      ) : (
        <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-superficie">
          {equips.map((e) => (
            <button key={e.id} className={`flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 ${e.ativo ? '' : 'opacity-60'}`} onClick={() => abrir({ tipo: 'equipamento', equipamento: e })}>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-slate-900">{e.nome}</span>
                <span className="block text-xs text-slate-500">
                  {TIPOS_EQ[e.tipo]}
                  {e.fornecedor_id ? ` · ${forn.get(e.fornecedor_id)?.nome ?? ''}` : ''}
                  {custoHoraEquipamento(e) ? ` · ${moeda(custoHoraEquipamento(e))}/h de depreciação` : ''}
                  {e.ativo ? '' : ' · fora de uso'}
                </span>
              </span>
              <span className="text-right">
                <span className="block text-sm font-medium text-slate-900 tabular-nums">{moeda(e.valor)}</span>
                <span className="block text-xs text-slate-500">{dataBR(e.data_compra)}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
