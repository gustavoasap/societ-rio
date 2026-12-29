import { useState } from 'react'
import { Package, Plus } from 'lucide-react'
import { Cabecalho, Modal, Vazio } from '../../components/ui'
import { dataBR, moeda } from '../../lib/formato'
import { quantidadeTexto, tipoImpressao } from '../../lib/i3d/calculos'
import type { Material } from '../../lib/i3d/tipos'
import { Cor, Kpi, Tabela, dentroDe, rotuloMaterial, usePeriodo } from '../comum'
import { porId, useI3D } from '../contexto'
import { FormMaterial } from '../formularios'

const preco = (m: Material, cm: number | null | undefined) => (cm === null || cm === undefined ? '—' : m.unidade === 'g' ? `${moeda(cm * 1000)}/kg` : `${moeda(cm)}/${m.unidade}`)

export function Estoque() {
  const { b, estoque, produtos } = useI3D()
  const [kardex, setKardex] = useState<Material | null>(null)
  const [novo, setNovo] = useState(false)
  const { periodo, seletor, rotulo } = usePeriodo('mes')

  const lista = b.materiais.filter((m) => m.ativo || (estoque.materiais.get(m.id)?.saldo ?? 0) !== 0)
  const filamentos = lista.filter((m) => m.categoria === 'filamento')
  const insumos = lista.filter((m) => m.categoria === 'insumo')
  let valorMat = 0
  let gramas = 0
  for (const m of lista) {
    const p = estoque.materiais.get(m.id)
    valorMat += p?.valor ?? 0
    if (m.categoria === 'filamento') gramas += Math.max(0, p?.saldo ?? 0)
  }
  const pecas = b.projetos.map((p) => ({ p, pos: produtos.projetos.get(p.id) })).filter((x) => x.pos && (x.pos.produzido > 0 || x.pos.vendido > 0))
  const valorPecas = pecas.reduce((s, x) => s + (x.pos?.valor ?? 0), 0)

  // custo das mercadorias impressas no período (consumo de material por material)
  const imps = new Map(b.impressoes.filter((i) => dentroDe(i.data, periodo)).map((i) => [i.id, i]))
  const consumo = new Map<string, { qtd: number; valor: number; perdas: number }>()
  for (const m of b.materiais) {
    for (const mv of estoque.materiais.get(m.id)?.movimentos ?? []) {
      const i = mv.tipo === 'saida' ? imps.get(mv.origem) : undefined
      if (!i) continue
      const c = consumo.get(m.id) ?? { qtd: 0, valor: 0, perdas: 0 }
      c.qtd += mv.quantidade
      c.valor += mv.valor
      if (!tipoImpressao(i, b.tiposImpressao).vende) c.perdas += mv.valor // falhas, testes e uso próprio: não viram peça para vender
      consumo.set(m.id, c)
    }
  }
  const totalConsumo = [...consumo.values()].reduce((s, c) => s + c.valor, 0)
  const totalPerdas = [...consumo.values()].reduce((s, c) => s + c.perdas, 0)

  const linhas = (ms: Material[]) =>
    ms.map((m) => {
      const p = estoque.materiais.get(m.id)
      const baixo = m.estoque_minimo !== null && (p?.saldo ?? 0) < m.estoque_minimo
      return (
        <tr key={m.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setKardex(m)}>
          <td className="px-3 py-2.5">
            <span className="flex items-center gap-2">
              <Cor hex={m.cor_hex} />
              <span className="min-w-0">
                <span className="block font-medium text-slate-900">{rotuloMaterial(m, b.tipos)}</span>
                <span className="block text-xs text-slate-500 sm:hidden">{preco(m, p?.custoMedio)}</span>
              </span>
            </span>
          </td>
          <td className={`px-3 py-2.5 text-right whitespace-nowrap tabular-nums ${p?.negativo ? 'text-rose-700' : baixo ? 'text-amber-700' : 'text-slate-800'}`}>{quantidadeTexto(p?.saldo ?? 0, m.unidade)}</td>
          <td className="hidden px-3 py-2.5 text-right whitespace-nowrap text-slate-600 tabular-nums sm:table-cell">{preco(m, p?.custoMedio)}</td>
          <td className="px-3 py-2.5 text-right font-medium whitespace-nowrap text-slate-900 tabular-nums">{moeda(p?.valor ?? 0)}</td>
        </tr>
      )
    })

  return (
    <div className="space-y-5">
      <Cabecalho
        titulo="Estoque"
        descricao="Valor pelo custo médio ponderado: cada compra (com frete) entra no custo, e cada impressão baixa pelo custo médio do dia."
        acoes={
          <button className="btn-secondary" onClick={() => setNovo(true)}>
            <Plus className="h-4 w-4" /> Material
          </button>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi rotulo="Materiais em estoque" valor={moeda(valorMat)} detalhe="a custo médio" />
        <Kpi rotulo="Filamento disponível" valor={quantidadeTexto(gramas, 'g')} detalhe={gramas ? `custo médio geral ${moeda((filamentos.reduce((s, m) => s + (estoque.materiais.get(m.id)?.valor ?? 0), 0) / gramas) * 1000)}/kg` : undefined} />
        <Kpi rotulo="Peças prontas" valor={moeda(valorPecas)} detalhe={`${pecas.reduce((s, x) => s + Math.max(0, x.pos?.saldo ?? 0), 0)} peças a custo`} />
        <Kpi rotulo="Estoque total" valor={moeda(valorMat + valorPecas)} />
      </div>

      {lista.length === 0 ? (
        <Vazio icone={Package}>Nenhum material ainda. Ele aparece aqui quando você lançar a primeira compra.</Vazio>
      ) : (
        <Tabela
          cabecalho={
            <tr>
              <th className="px-3 py-2">Material</th>
              <th className="px-3 py-2 text-right">Saldo</th>
              <th className="hidden px-3 py-2 text-right sm:table-cell">Custo médio</th>
              <th className="px-3 py-2 text-right">Valor</th>
            </tr>
          }
          rodape={
            <tr>
              <td className="px-3 py-2.5" colSpan={2}>
                Total
              </td>
              <td className="hidden sm:table-cell" />
              <td className="px-3 py-2.5 text-right tabular-nums">{moeda(valorMat)}</td>
            </tr>
          }
        >
          {filamentos.length > 0 && insumos.length > 0 && (
            <tr>
              <td colSpan={4} className="bg-slate-50/60 px-3 py-1.5 text-xs font-medium text-slate-500">
                Filamentos
              </td>
            </tr>
          )}
          {linhas(filamentos)}
          {insumos.length > 0 && (
            <tr>
              <td colSpan={4} className="bg-slate-50/60 px-3 py-1.5 text-xs font-medium text-slate-500">
                Outros materiais
              </td>
            </tr>
          )}
          {linhas(insumos)}
        </Tabela>
      )}
      <p className="text-xs text-slate-500">Toque em um material para ver a ficha de estoque (entradas, saídas e custo médio a cada movimento).</p>

      {pecas.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-base font-semibold text-slate-900">Peças prontas (produzidas e ainda não vendidas)</h2>
          <Tabela
            cabecalho={
              <tr>
                <th className="px-3 py-2">Projeto</th>
                <th className="hidden px-3 py-2 text-right sm:table-cell">Produzidas</th>
                <th className="hidden px-3 py-2 text-right sm:table-cell">Vendidas</th>
                <th className="px-3 py-2 text-right">Saldo</th>
                <th className="px-3 py-2 text-right">Custo/un</th>
                <th className="px-3 py-2 text-right">Valor</th>
              </tr>
            }
          >
            {pecas.map(({ p, pos }) => (
              <tr key={p.id}>
                <td className="px-3 py-2.5">
                  <span className="block font-medium text-slate-900">{p.nome}</span>
                  <span className="block text-xs text-slate-500 sm:hidden">
                    {pos!.produzido} produzidas · {pos!.vendido} vendidas
                  </span>
                </td>
                <td className="hidden px-3 py-2.5 text-right tabular-nums sm:table-cell">{pos!.produzido}</td>
                <td className="hidden px-3 py-2.5 text-right tabular-nums sm:table-cell">{pos!.vendido}</td>
                <td className={`px-3 py-2.5 text-right tabular-nums ${pos!.saldo < 0 ? 'text-rose-700' : ''}`}>{pos!.saldo}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{moeda(pos!.custoMedio)}</td>
                <td className="px-3 py-2.5 text-right font-medium tabular-nums">{moeda(pos!.valor)}</td>
              </tr>
            ))}
          </Tabela>
          {pecas.some((x) => (x.pos?.saldo ?? 0) < 0) && <p className="text-xs text-rose-700">Saldo negativo: houve venda sem a impressão registrada. O custo dessas peças foi estimado pelo projeto.</p>}
        </section>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Custo das mercadorias impressas</h2>
            <p className="text-sm text-slate-500 first-letter:uppercase">Material consumido nas impressões · {rotulo}</p>
          </div>
          {seletor}
        </div>
        {consumo.size === 0 ? (
          <p className="text-sm text-slate-500">Nenhuma impressão no período.</p>
        ) : (
          <Tabela
            cabecalho={
              <tr>
                <th className="px-3 py-2">Material</th>
                <th className="px-3 py-2 text-right">Consumo</th>
                <th className="px-3 py-2 text-right">Custo</th>
                <th className="px-3 py-2 text-right">Sem venda</th>
              </tr>
            }
            rodape={
              <tr>
                <td className="px-3 py-2.5" colSpan={2}>
                  Total
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">{moeda(totalConsumo)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{moeda(totalPerdas)}</td>
              </tr>
            }
          >
            {[...consumo].map(([id, c]) => {
              const m = b.materiais.find((x) => x.id === id)
              return (
                <tr key={id}>
                  <td className="px-3 py-2.5">
                    <span className="flex items-center gap-2">
                      <Cor hex={m?.cor_hex} />
                      {m?.nome}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{quantidadeTexto(c.qtd, m?.unidade ?? 'g')}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{moeda(c.valor)}</td>
                  <td className="px-3 py-2.5 text-right text-rose-700 tabular-nums">{c.perdas ? moeda(c.perdas) : '—'}</td>
                </tr>
              )
            })}
          </Tabela>
        )}
      </section>

      {kardex && <Kardex material={kardex} onClose={() => setKardex(null)} />}
      {novo && <FormMaterial onClose={() => setNovo(false)} />}
    </div>
  )
}

function Kardex({ material: m, onClose }: { material: Material; onClose: () => void }) {
  const { b, estoque } = useI3D()
  const [editar, setEditar] = useState(false)
  const p = estoque.materiais.get(m.id)
  const compras = porId(b.compras)
  const forn = porId(b.fornecedores)
  const imps = porId(b.impressoes)
  const projetos = porId(b.projetos)
  const origem = (tipo: 'entrada' | 'saida', id: string) => {
    if (tipo === 'entrada') {
      const c = compras.get(id)
      return `Compra${c?.fornecedor_id ? ` · ${forn.get(c.fornecedor_id)?.nome ?? ''}` : ''}`
    }
    const i = imps.get(id)
    const t = i ? tipoImpressao(i, b.tiposImpressao) : null
    return `${!t || t.vende ? 'Impressão' : t.nome} · ${projetos.get(i?.projeto_id ?? '')?.nome ?? i?.observacao ?? ''}`
  }
  if (editar) return <FormMaterial material={m} onClose={onClose} />
  return (
    <Modal
      titulo={
        <span className="flex items-center gap-2">
          <Cor hex={m.cor_hex} /> {m.nome}
        </span>
      }
      onClose={onClose}
      rodape={
        <>
          <button className="btn-secondary mr-auto" onClick={() => setEditar(true)}>
            Editar material
          </button>
          <button className="btn-primary" onClick={onClose}>
            Fechar
          </button>
        </>
      }
    >
      <div className="grid grid-cols-3 gap-2 text-sm">
        <div>
          <div className="text-xs text-slate-500">Saldo</div>
          <div className="font-semibold text-slate-900 tabular-nums">{quantidadeTexto(p?.saldo ?? 0, m.unidade)}</div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Custo médio</div>
          <div className="font-semibold text-slate-900 tabular-nums">{preco(m, p?.custoMedio)}</div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Valor</div>
          <div className="font-semibold text-slate-900 tabular-nums">{moeda(p?.valor ?? 0)}</div>
        </div>
      </div>
      {!p?.movimentos.length ? (
        <p className="text-sm text-slate-500">Sem movimentos.</p>
      ) : (
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="border-y border-slate-200 bg-slate-50 text-left text-slate-500">
              <tr>
                <th className="px-3 py-1.5">Data</th>
                <th className="px-2 py-1.5">Movimento</th>
                <th className="px-2 py-1.5 text-right">Qtd</th>
                <th className="px-2 py-1.5 text-right">Valor</th>
                <th className="px-3 py-1.5 text-right">Saldo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {[...p.movimentos].reverse().map((mv, i) => (
                <tr key={i}>
                  <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{dataBR(mv.data)}</td>
                  <td className="max-w-40 truncate px-2 py-1.5">{origem(mv.tipo, mv.origem)}</td>
                  <td className={`px-2 py-1.5 text-right whitespace-nowrap tabular-nums ${mv.tipo === 'entrada' ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {mv.tipo === 'entrada' ? '+' : '−'}
                    {quantidadeTexto(mv.quantidade, m.unidade)}
                  </td>
                  <td className="px-2 py-1.5 text-right whitespace-nowrap tabular-nums">{moeda(mv.valor)}</td>
                  <td className="px-3 py-1.5 text-right whitespace-nowrap tabular-nums">
                    {quantidadeTexto(mv.saldo, m.unidade)}
                    <span className="block text-slate-400">{preco(m, mv.custoMedio)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  )
}
