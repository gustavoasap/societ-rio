import { useState } from 'react'
import { ArrowDownUp, ChevronDown, ChevronUp, Plus, Printer } from 'lucide-react'
import { Cabecalho, Erro, Vazio } from '../../components/ui'
import { dataBR, moeda, percentual } from '../../lib/formato'
import { minutosDaImpressao, quantidadeTexto, tipoImpressao } from '../../lib/i3d/calculos'
import { Foto, Kpi, corTipo, dentroDe, usePeriodo } from '../comum'
import { porId, useI3D } from '../contexto'
import { compararImpressoes, moverImpressao } from '../../lib/i3d/ordem'
import { avisarMudanca, salvarI3D } from '../../lib/i3d/dados'

export function Impressoes() {
  const { b, estoque, abrir } = useI3D()
  const { periodo, seletor } = usePeriodo('mes')
  const projetos = porId(b.projetos)
  const equip = porId(b.equipamentos)
  const lista = b.impressoes.filter((i) => dentroDe(i.data, periodo)).sort((a, c) => compararImpressoes(c, a))
  const tipo = (i: (typeof lista)[number]) => tipoImpressao(i, b.tiposImpressao)
  const boas = lista.filter((i) => tipo(i).vende)
  const falhas = lista.filter((i) => tipo(i).chave === 'falha')
  const internas = lista.filter((i) => !tipo(i).vende && tipo(i).chave !== 'falha')
  const foraDoResultado = internas.filter((i) => !tipo(i).conta_custo)
  const custo = (ids: typeof lista) => ids.reduce((s, i) => s + (estoque.custoImpressao.get(i.id) ?? 0), 0)
  const minutos = lista.reduce((s, i) => s + minutosDaImpressao(i, projetos.get(i.projeto_id ?? '')), 0)
  const gramas = (ids: typeof lista) => {
    const ok = new Set(ids.map((i) => i.id))
    const fil = new Set(b.materiais.filter((m) => m.categoria === 'filamento').map((m) => m.id))
    return b.impressaoMateriais.filter((m) => ok.has(m.impressao_id) && fil.has(m.material_id)).reduce((s, m) => s + m.quantidade, 0)
  }

  const [ordenando, setOrdenando] = useState(false)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  async function mover(id: string, direcao: -1 | 1) {
    // move dentro do período exibido (a lista visível)
    const r = moverImpressao(lista, id, direcao)
    if (!r) return
    if (r.mudaData && !confirm(`Passar esta impressão para o dia ${dataBR(r.mudaData)}?`)) return
    setGravando(true)
    setErro(null)
    try {
      for (const m of r.mudancas) await salvarI3D('i3d_impressoes', m.id, m.data ? { sequencia: m.sequencia, data: m.data } : { sequencia: m.sequencia }, false)
      avisarMudanca()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível mudar a ordem.')
    } finally {
      setGravando(false)
    }
  }

  return (
    <div className="space-y-5">
      <Cabecalho
        titulo="Impressões"
        descricao="Produtos impressos: cada registro baixa o filamento do estoque pelo custo médio."
        acoes={
          <div className="flex flex-wrap gap-2">
            {lista.length > 1 && (
              <button className={ordenando ? 'btn-primary' : 'btn-secondary'} onClick={() => setOrdenando((o) => !o)}>
                <ArrowDownUp className="h-4 w-4" /> {ordenando ? 'Concluir' : 'Ordenar'}
              </button>
            )}
            {!ordenando && (
              <button className="btn-primary" onClick={() => abrir({ tipo: 'impressao' })}>
                <Plus className="h-4 w-4" /> Registrar impressão
              </button>
            )}
          </div>
        }
      />
      {seletor}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi rotulo="Peças boas" valor={boas.reduce((s, i) => s + i.quantidade, 0)} detalhe={`${lista.length} ${lista.length === 1 ? 'impressão' : 'impressões'}`} />
        <Kpi rotulo="Custo das mercadorias impressas" valor={moeda(custo(boas))} detalhe={`${quantidadeTexto(gramas(boas), 'g')} de filamento`} />
        <Kpi rotulo="Perdas com falhas" valor={moeda(custo(falhas))} tom={falhas.length ? 'negativo' : 'neutro'} detalhe={lista.length ? `${percentual(falhas.length / lista.length)} das impressões · ${quantidadeTexto(gramas(falhas), 'g')}` : '—'} />
        <Kpi
          rotulo="Testes, uso próprio e outros"
          valor={moeda(custo(internas))}
          detalhe={
            internas.length
              ? `${internas.length} ${internas.length === 1 ? 'impressão' : 'impressões'} · ${quantidadeTexto(gramas(internas), 'g')}${foraDoResultado.length ? ` · ${moeda(custo(foraDoResultado))} fora do resultado` : ''}`
              : 'Filamento sem peça para vender'
          }
        />
        <Kpi rotulo="Horas de impressora" valor={`${(minutos / 60).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h`} />
      </div>
      {lista.length === 0 ? (
        <Vazio icone={Printer}>Nenhuma impressão no período.</Vazio>
      ) : (
        <div className="space-y-2">
        {ordenando && (
          <p className="text-sm text-slate-600">
            Use as setas para deixar na ordem em que você imprimiu (a mais recente fica em cima). Passar da primeira ou da última de um dia leva a impressão para o dia vizinho.
          </p>
        )}
        <Erro>{erro}</Erro>
        <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-superficie">
          {lista.map((i, idx) => {
            const p = i.projeto_id ? projetos.get(i.projeto_id) : undefined
            const t = tipo(i)
            const c = estoque.custoImpressao.get(i.id) ?? 0
            return (
              <div key={i.id} role={ordenando ? undefined : 'button'} tabIndex={ordenando ? undefined : 0} className={`flex w-full items-center gap-3 px-4 py-3 text-left ${ordenando ? '' : 'cursor-pointer hover:bg-slate-50'}`} onClick={() => !ordenando && abrir({ tipo: 'impressao', impressao: i })} onKeyDown={(e) => !ordenando && e.key === 'Enter' && abrir({ tipo: 'impressao', impressao: i })}>
                {ordenando && (
                  <span className="flex shrink-0 flex-col">
                    <button type="button" className="icon-btn h-7 w-7" disabled={gravando || idx === 0} onClick={() => void mover(i.id, -1)} aria-label="Mover para cima (mais recente)">
                      <ChevronUp className="h-4 w-4" />
                    </button>
                    <button type="button" className="icon-btn h-7 w-7" disabled={gravando || idx === lista.length - 1} onClick={() => void mover(i.id, 1)} aria-label="Mover para baixo (mais antiga)">
                      <ChevronDown className="h-4 w-4" />
                    </button>
                  </span>
                )}
                <Foto caminho={p?.foto} className="h-11 w-11" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-900">
                    {p?.nome ?? i.observacao ?? '—'}
                    {i.parte_id && <span className="font-normal text-slate-500"> · {b.partes.find((x) => x.id === i.parte_id)?.nome}</span>}
                  </span>
                  <span className="block truncate text-xs text-slate-500">
                    {dataBR(i.data)}
                    {i.placas > 1 ? ` · ${i.placas} mesas` : ''}
                    {i.equipamento_id ? ` · ${equip.get(i.equipamento_id)?.nome ?? ''}` : ''}
                    {estoque.semCusto.has(i.id) ? ' · sem compra do material' : ''}
                  </span>
                </span>
                <span className="text-right">
                  <span className={`block text-sm font-medium ${t.vende ? 'text-slate-900' : corTipo(t)}`}>{t.vende ? `${i.quantidade} un` : t.nome}</span>
                  <span className="block text-xs text-slate-500 tabular-nums">
                    {moeda(c)}
                    {t.vende && i.quantidade > 0 ? ` · ${moeda(c / i.quantidade)}/un` : ''}
                  </span>
                </span>
              </div>
            )
          })}
        </div>
        </div>
      )}
    </div>
  )
}
