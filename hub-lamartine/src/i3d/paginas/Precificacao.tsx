import { useEffect, useMemo, useState } from 'react'
import { Check, Info } from 'lucide-react'
import { Cabecalho, Campo, CampoValor, Segmentado, Selecao } from '../../components/ui'
import { moeda, percentual } from '../../lib/formato'
import { custoHoraEquipamento, custoMaterialProjeto, precificar, resumoKit } from '../../lib/i3d/calculos'
import { salvarI3D } from '../../lib/i3d/dados'
import { Link } from '../../lib/rotas'
import { CampoNumero, Foto } from '../comum'
import { useI3D } from '../contexto'

export function Precificacao() {
  const { b, estoque, produtos } = useI3D()
  const busca = new URLSearchParams(window.location.search)
  const inicial = busca.get('kit') ? `k:${busca.get('kit')}` : busca.get('projeto') ? `p:${busca.get('projeto')}` : ''
  // "p:<projeto>" ou "k:<kit>"
  const [projetoId, setProjetoId] = useState(
    (inicial.startsWith('k:') ? b.kits.some((k) => `k:${k.id}` === inicial) : b.projetos.some((p) => `p:${p.id}` === inicial)) ? inicial : '',
  )
  const projeto = projetoId.startsWith('p:') ? b.projetos.find((p) => p.id === projetoId.slice(2)) : undefined
  const kit = projetoId.startsWith('k:') ? b.kits.find((k) => k.id === projetoId.slice(2)) : undefined
  const rk = kit ? resumoKit(kit.id, b, estoque, produtos) : null
  const un = kit ? 'kit' : 'peça'
  const impressoras = b.equipamentos.filter((e) => e.tipo === 'impressora')
  const [equipId, setEquipId] = useState(impressoras.find((e) => e.ativo)?.id ?? '')
  const equip = impressoras.find((e) => e.id === equipId)

  const custoProjeto = rk ? rk.custo : projeto ? custoMaterialProjeto(projeto.id, b, estoque).porImpressao / projeto.unidades_por_impressao : null
  const minutosBase = rk ? Math.round(rk.minutos) || null : projeto?.tempo_min ? Math.round(projeto.tempo_min / projeto.unidades_por_impressao) : null
  const posBase = rk ? rk.posProcesso : (projeto?.pos_processo_min ?? 0)
  const [material, setMaterial] = useState<number | null>(custoProjeto)
  const [minutos, setMinutos] = useState<number | null>(minutosBase)
  const [pos, setPos] = useState<number | null>(posBase)
  useEffect(() => {
    setMaterial(custoProjeto === null ? null : Math.round(custoProjeto * 100) / 100)
    setMinutos(minutosBase)
    setPos(posBase)
  }, [projetoId]) // eslint-disable-line react-hooks/exhaustive-deps

  const [modo, setModo] = useState<'avulsa' | 'marketplace'>('avulsa')
  const mkts = b.canais.filter((c) => c.tipo === 'marketplace' && c.ativo)
  const [canalId, setCanalId] = useState(mkts[0]?.id ?? '')
  const canalBase = mkts.find((c) => c.id === canalId)
  const [comissao, setComissao] = useState<number | null>(canalBase?.comissao_pct ?? 20)
  const [tarifa, setTarifa] = useState<number | null>(canalBase?.tarifa_fixa ?? 0)
  const [anuncio, setAnuncio] = useState<number | null>(canalBase?.anuncio_pct ?? 0)
  const [imposto, setImposto] = useState<number | null>(canalBase?.imposto_pct ?? 0)
  useEffect(() => {
    if (!canalBase) return
    setComissao(canalBase.comissao_pct)
    setTarifa(canalBase.tarifa_fixa)
    setAnuncio(canalBase.anuncio_pct)
    setImposto(canalBase.imposto_pct)
  }, [canalId]) // eslint-disable-line react-hooks/exhaustive-deps
  const [frete, setFrete] = useState<number | null>(null)
  const [margem, setMargem] = useState<number | null>(b.config.margem_pct)
  const [precoTeste, setPrecoTeste] = useState<number | null>(null)
  const [salvo, setSalvo] = useState(false)

  const canal = modo === 'avulsa' ? { comissao_pct: 0, tarifa_fixa: 0, anuncio_pct: 0, imposto_pct: 0 } : { comissao_pct: comissao ?? 0, tarifa_fixa: tarifa ?? 0, anuncio_pct: anuncio ?? 0, imposto_pct: imposto ?? 0 }
  const entrada = {
    custoMaterial: material ?? 0,
    minutos: minutos ?? 0,
    posProcessoMin: pos ?? 0,
    potenciaW: equip?.potencia_w ?? 0,
    custoHoraMaquina: custoHoraEquipamento(equip),
    config: b.config,
    fretePorPeca: frete ?? 0,
    margemPct: margem ?? 0,
  }
  const p = precificar({ ...entrada, canal, precoInformado: precoTeste })
  const sugerido = precificar({ ...entrada, canal }).sugerido

  const comparacao = useMemo(
    () =>
      [{ id: 'avulsa', nome: 'Venda avulsa', canal: { comissao_pct: 0, tarifa_fixa: 0, anuncio_pct: 0, imposto_pct: 0 } }, ...mkts.map((c) => ({ id: c.id, nome: c.nome, canal: c }))].map((c) => ({ ...c, r: precificar({ ...entrada, canal: c.canal }) })),
    [mkts, entrada.custoMaterial, entrada.minutos, entrada.posProcessoMin, entrada.potenciaW, entrada.custoHoraMaquina, entrada.fretePorPeca, entrada.margemPct, b.config], // eslint-disable-line react-hooks/exhaustive-deps
  )

  const linha = (rotulo: string, valor: number, dica?: string) =>
    valor ? (
      <div className="flex justify-between gap-3 py-1 text-sm">
        <span className="text-slate-600">
          {rotulo}
          {dica && <span className="block text-xs text-slate-400">{dica}</span>}
        </span>
        <span className="text-slate-900 tabular-nums">{moeda(valor)}</span>
      </div>
    ) : null

  return (
    <div className="space-y-5">
      <Cabecalho titulo="Precificação" descricao="Preço de venda a partir do custo real: filamento pelo custo médio, energia, desgaste da impressora, seu tempo, embalagem, taxas e margem." />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="space-y-4">
          <div className="cartao space-y-4">
            <div className="flex items-center gap-3">
              {(projeto || kit) && <Foto caminho={projeto?.foto ?? kit?.foto ?? b.projetos.find((x) => x.id === rk?.itens[0]?.projeto_id)?.foto} className="h-12 w-12" />}
              <div className="min-w-0 flex-1">
                <Campo label="Projeto ou kit">
                  <Selecao value={projetoId} onChange={setProjetoId} vazio="Simulação livre (sem projeto)" opcoes={[...b.projetos.filter((x) => x.ativo).map((x) => ({ value: `p:${x.id}`, label: x.nome })), ...b.kits.filter((x) => x.ativo).map((x) => ({ value: `k:${x.id}`, label: `Kit: ${x.nome}` }))]} />
                </Campo>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Campo label={`Custo do filamento por ${un}`} dica={kit ? 'Soma das peças do kit (custo médio).' : projeto ? 'Pelo custo médio do estoque.' : undefined}>
                <CampoValor valor={material} onChange={setMaterial} />
              </Campo>
              <Campo label={`Tempo de impressão por ${un}`}>
                <CampoNumero valor={minutos} onChange={setMinutos} sufixo="min" inteiro />
              </Campo>
              <Campo label={`Seu tempo de acabamento por ${un}`}>
                <CampoNumero valor={pos} onChange={setPos} sufixo="min" inteiro />
              </Campo>
              {impressoras.length > 0 && (
                <Campo label="Impressora" dica={equip ? `${equip.potencia_w ?? 0} W · ${moeda(custoHoraEquipamento(equip))}/h de depreciação` : undefined}>
                  <Selecao value={equipId} onChange={setEquipId} vazio="Nenhuma" opcoes={impressoras.map((e) => ({ value: e.id, label: e.nome }))} />
                </Campo>
              )}
            </div>
          </div>

          <div className="cartao space-y-4">
            <Segmentado
              valor={modo}
              onChange={setModo}
              opcoes={[
                { value: 'avulsa', label: 'Venda avulsa' },
                { value: 'marketplace', label: 'Marketplace (CNPJ)' },
              ]}
            />
            {modo === 'marketplace' && (
              <>
                {mkts.length > 0 && (
                  <Campo label="Marketplace cadastrado">
                    <Selecao value={canalId} onChange={setCanalId} vazio="Simular valores" opcoes={mkts.map((c) => ({ value: c.id, label: c.nome }))} />
                  </Campo>
                )}
                <div className="grid grid-cols-2 gap-4">
                  <Campo label="Comissão">
                    <CampoNumero valor={comissao} onChange={setComissao} sufixo="%" />
                  </Campo>
                  <Campo label="Tarifa fixa por item">
                    <CampoValor valor={tarifa} onChange={setTarifa} />
                  </Campo>
                  <Campo label="Anúncios (Ads)">
                    <CampoNumero valor={anuncio} onChange={setAnuncio} sufixo="%" />
                  </Campo>
                  <Campo label="Imposto sobre a venda" dica="Alíquota do Simples Nacional/MEI">
                    <CampoNumero valor={imposto} onChange={setImposto} sufixo="%" />
                  </Campo>
                </div>
                <p className="flex gap-2 text-xs text-slate-500">
                  <Info className="h-4 w-4 shrink-0" /> As taxas dos marketplaces mudam com frequência. Confira na central do vendedor e salve cada canal em Cadastros → Canais de venda.
                </p>
              </>
            )}
            <div className="grid grid-cols-2 gap-4">
              <Campo label="Margem de lucro desejada" dica="Sobre o preço de venda.">
                <CampoNumero valor={margem} onChange={setMargem} sufixo="%" />
              </Campo>
              <Campo label={`Frete que você paga por ${un}`}>
                <CampoValor valor={frete} onChange={setFrete} />
              </Campo>
            </div>
            <p className="text-xs text-slate-500">
              Energia ({moeda(b.config.kwh)}/kWh), mão de obra ({moeda(b.config.mao_obra_hora)}/h), embalagem ({moeda(b.config.embalagem)}) e reserva para falhas ({b.config.falha_pct}%) vêm de{' '}
              <Link para="/cadastros" className="text-azul-700 hover:underline">
                Cadastros → Custos
              </Link>
              .
            </p>
          </div>
        </div>

        <div className="space-y-4">
          <div className="destaque">
            <div className="text-sm text-white/75">Preço sugerido por {un}</div>
            <div className="text-3xl font-semibold tracking-tight tabular-nums">{sugerido === null ? 'Impossível' : moeda(sugerido)}</div>
            {sugerido === null ? (
              <div className="text-sm text-white/85">Taxas + margem passam de 100% do preço. Reduza a margem.</div>
            ) : (
              <div className="text-sm text-white/85">
                Lucro de {moeda(precificar({ ...entrada, canal }).analise?.lucro ?? 0)} por peça ({percentual((margem ?? 0) / 100)})
              </div>
            )}
            {(projeto || kit) && sugerido !== null && (
              <button
                className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-sm font-medium text-white hover:bg-white/25"
                onClick={async () => {
                  if (kit) await salvarI3D('i3d_kits', kit.id, { preco_venda: Math.ceil(sugerido * 10) / 10 })
                  else if (projeto) await salvarI3D('i3d_projetos', projeto.id, { preco_venda: Math.ceil(sugerido * 10) / 10 })
                  setSalvo(true)
                  setTimeout(() => setSalvo(false), 2500)
                }}
              >
                {salvo ? <Check className="h-4 w-4" /> : null}
                {salvo ? (kit ? 'Salvo no kit' : 'Salvo no projeto') : `Usar ${moeda(Math.ceil(sugerido * 10) / 10)} no ${kit ? 'kit' : 'projeto'}`}
              </button>
            )}
          </div>

          <div className="cartao">
            <h2 className="mb-1 text-sm font-medium text-slate-500">Custo por {un}</h2>
            {linha('Filamento', p.material)}
            {linha('Reserva para falhas', p.reservaFalhas, `${b.config.falha_pct}% do filamento`)}
            {linha('Energia', p.energia)}
            {linha('Desgaste da impressora', p.maquina)}
            {linha('Mão de obra', p.maoObra)}
            {linha('Embalagem', p.embalagem)}
            <div className="mt-1 flex justify-between border-t border-slate-200 pt-2 text-sm font-semibold text-slate-900">
              <span>Custo de produção</span>
              <span className="tabular-nums">{moeda(p.custoProducao)}</span>
            </div>
          </div>

          <div className="cartao space-y-3">
            <Campo label="Testar um preço" dica="Veja quanto sobra cobrando este valor.">
              <CampoValor valor={precoTeste} onChange={setPrecoTeste} placeholder={sugerido ? sugerido.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '0,00'} />
            </Campo>
            {p.analise && (
              <div>
                {linha('Preço', p.analise.preco)}
                {linha('(−) Comissão', -p.analise.comissao)}
                {linha('(−) Tarifa fixa', -p.tarifaFixa)}
                {linha('(−) Anúncios', -p.analise.anuncio)}
                {linha('(−) Imposto', -p.analise.imposto)}
                {linha('(−) Frete', -p.frete)}
                {linha('(−) Custo de produção', -p.custoProducao)}
                <div className="mt-1 flex justify-between border-t border-slate-200 pt-2 text-sm font-semibold">
                  <span>Lucro por {un}</span>
                  <span className={`tabular-nums ${p.analise.lucro >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {moeda(p.analise.lucro)} ({percentual(p.analise.margem)})
                  </span>
                </div>
                <div className="text-right text-xs text-slate-500">Markup {p.analise.markup.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}× o custo</div>
              </div>
            )}
          </div>

          {comparacao.length > 1 && (
            <div className="cartao">
              <h2 className="mb-2 text-sm font-medium text-slate-500">Mesmo lucro em cada canal</h2>
              {comparacao.map((c) => (
                <div key={c.id} className="flex justify-between py-1 text-sm">
                  <span className="text-slate-700">{c.nome}</span>
                  <span className="font-medium text-slate-900 tabular-nums">{c.r.sugerido === null ? '—' : moeda(c.r.sugerido)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
