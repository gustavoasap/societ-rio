import { useState } from 'react'
import { ArrowLeft, Box, ChevronRight, Folder, FolderPlus, Calculator, Download, ExternalLink, FileBox, Package, Pencil, Plus, Printer, Search, Store } from 'lucide-react'
import { Cabecalho, Segmentado, Vazio } from '../../components/ui'
import { dataBR, moeda, percentual } from '../../lib/formato'
import { custoMaterialProjeto, duracao, gramasProjeto, quantidadeTexto, resultadoVendas, resumoKit, tipoImpressao, custoMedioFilamentos } from '../../lib/i3d/calculos'
import { urlAssinada } from '../../lib/i3d/dados'
import { Link } from '../../lib/rotas'
import { Cor, Foto, Kpi, corTipo, rotuloMaterial, useUrl } from '../comum'
import { porId, useI3D } from '../contexto'
import { caminhoPasta, filhas, nomeCaminho, projetosNaPasta } from '../../lib/i3d/pastas'

const normalizar = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')

export function Projetos({ pastaId }: { pastaId?: string }) {
  const { b, estoque, produtos, abrir } = useI3D()
  const [busca, setBusca] = useState('')
  const [arquivados, setArquivados] = useState(false)
  const [abaSel, setAba] = useState<'projetos' | 'kits'>('projetos')
  const pasta = pastaId ? b.pastas.find((p) => p.id === pastaId) : undefined
  const trilha = caminhoPasta(pastaId, b.pastas)
  const aba = pastaId ? 'projetos' : abaSel
  const buscando = busca.trim() !== ''
  // buscando: procura em todas as pastas; sem busca: só o que está nesta pasta
  const lista = b.projetos.filter((p) => (arquivados ? !p.ativo : p.ativo) && (buscando ? normalizar(p.nome).includes(normalizar(busca.trim())) : (p.pasta_id ?? null) === (pastaId ?? null) || (!pastaId && !!p.pasta_id && !b.pastas.some((x) => x.id === p.pasta_id))))
  const subpastas = buscando || arquivados ? [] : filhas(pastaId ?? null, b.pastas)
  const kits = b.kits.filter((k) => (arquivados ? !k.ativo : k.ativo) && normalizar(k.nome).includes(normalizar(busca.trim())))
  const temArquivados = aba === 'kits' ? b.kits.some((k) => !k.ativo) : b.projetos.some((p) => !p.ativo)

  return (
    <div className="space-y-5">
      {pastaId && (
        <nav className="-mb-2 flex flex-wrap items-center gap-1 text-sm text-slate-500">
          <Link para="/projetos" className="hover:text-slate-800">
            Projetos
          </Link>
          {trilha.slice(0, -1).map((t) => (
            <span key={t.id} className="flex items-center gap-1">
              <ChevronRight className="h-3.5 w-3.5" />
              <Link para={`/projetos/pasta/${t.id}`} className="hover:text-slate-800">
                {t.nome}
              </Link>
            </span>
          ))}
        </nav>
      )}
      <Cabecalho
        titulo={pasta ? pasta.nome : pastaId ? 'Pasta não encontrada' : 'Projetos'}
        descricao={pastaId ? undefined : 'Cada peça que você imprime: foto, arquivos e filamento por cor. Organize em pastas; kits juntam vários projetos num produto só.'}
        acoes={
          aba === 'kits' ? (
            <button className="btn-primary" onClick={() => abrir({ tipo: 'kit' })}>
              <Plus className="h-4 w-4" /> Novo kit
            </button>
          ) : (
            <div className="flex flex-wrap gap-2">
              {pasta && (
                <button className="btn-ghost" onClick={() => abrir({ tipo: 'pasta', pasta })} aria-label="Editar pasta">
                  <Pencil className="h-4 w-4" /> <span className="hidden sm:inline">Editar pasta</span>
                </button>
              )}
              <button className="btn-secondary" onClick={() => abrir({ tipo: 'pasta', paiId: pastaId ?? null })}>
                <FolderPlus className="h-4 w-4" /> Nova pasta
              </button>
              <button className="btn-primary" onClick={() => abrir({ tipo: 'projeto', pastaId: pastaId ?? null })}>
                <Plus className="h-4 w-4" /> Novo projeto
              </button>
            </div>
          )
        }
      />
      <div className={`sm:max-w-xs ${pastaId ? 'hidden' : ''}`}>
        <Segmentado
          valor={aba}
          onChange={setAba}
          opcoes={[
            { value: 'projetos', label: `Projetos (${b.projetos.filter((p) => p.ativo).length})` },
            { value: 'kits', label: `Kits (${b.kits.filter((k) => k.ativo).length})` },
          ]}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder={aba === 'kits' ? 'Buscar kit' : 'Buscar projeto (em todas as pastas)'} value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        {temArquivados && (
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={arquivados} onChange={(e) => setArquivados(e.target.checked)} /> Arquivados
          </label>
        )}
      </div>

      {aba === 'kits' ? (
        kits.length === 0 ? (
          <Vazio icone={Package}>
            {b.kits.length ? 'Nenhum kit encontrado.' : 'Um kit junta dois ou mais projetos vendidos como um produto só (ex.: vaso + pratinho). Cada projeto continua podendo ser vendido separado.'}
          </Vazio>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {kits.map((k) => {
              const r = resumoKit(k.id, b, estoque, produtos)
              const margem = k.preco_venda && r.custo ? (k.preco_venda - r.custo) / k.preco_venda : null
              const vendidos = b.vendaItens.filter((i) => i.kit_id === k.id).reduce((s, i) => s + i.quantidade, 0)
              return (
                <button key={k.id} type="button" onClick={() => abrir({ tipo: 'kit', kit: k })} className="cartao flex cursor-pointer gap-3 text-left transition-colors hover:border-slate-300">
                  <Foto caminho={k.foto ?? b.projetos.find((p) => p.id === r.itens[0]?.projeto_id)?.foto} className="h-20 w-20" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-slate-900">{k.nome}</div>
                    <div className="mt-0.5 text-xs text-slate-500">{r.itens.map((i) => `${i.quantidade}× ${b.projetos.find((p) => p.id === i.projeto_id)?.nome ?? '—'}`).join(' + ')}</div>
                    <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
                      <span className="text-slate-600">
                        Custo <b className="font-medium text-slate-900 tabular-nums">{moeda(r.custo)}</b>
                      </span>
                      {k.preco_venda ? (
                        <span className="text-slate-600">
                          Preço <b className="font-medium text-slate-900 tabular-nums">{moeda(k.preco_venda)}</b>
                          {margem !== null && <span className="text-xs text-emerald-700"> ({percentual(margem)})</span>}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      Dá para montar {r.montaveis} · {vendidos} {vendidos === 1 ? 'vendido' : 'vendidos'}
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        )
      ) : lista.length === 0 && subpastas.length === 0 ? (
        <Vazio icone={pastaId ? Folder : Box}>
          {buscando ? 'Nenhum projeto encontrado.' : pastaId ? 'Pasta vazia. Crie um projeto ou uma pasta aqui dentro, ou mova projetos para cá pelo campo “Pasta” do projeto.' : b.projetos.length ? 'Nenhum projeto aqui.' : 'Crie o primeiro projeto com a foto, os arquivos STL/3MF e o filamento de cada cor.'}
        </Vazio>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {subpastas.map((f) => {
            const n = projetosNaPasta(f.id, b.pastas, b.projetos)
            const nSub = b.pastas.filter((x) => x.pai_id === f.id).length
            return (
              <Link key={f.id} para={`/projetos/pasta/${f.id}`} className="cartao flex items-center gap-3 transition-colors hover:border-slate-300">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                  <Folder className="h-6 w-6" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-slate-900">{f.nome}</div>
                  <div className="text-xs text-slate-500">
                    {n} {n === 1 ? 'projeto' : 'projetos'}
                    {nSub ? ` · ${nSub} ${nSub === 1 ? 'pasta' : 'pastas'}` : ''}
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-slate-400" />
              </Link>
            )
          })}
          {lista.map((p) => {
            const custo = custoMaterialProjeto(p.id, b, estoque)
            const unit = custo.porImpressao / p.unidades_por_impressao
            const pos = produtos.projetos.get(p.id)
            const g = gramasProjeto(p.id, b)
            const margem = p.preco_venda && unit ? (p.preco_venda - unit) / p.preco_venda : null
            return (
              <Link key={p.id} para={`/projetos/${p.id}`} className="cartao flex gap-3 transition-colors hover:border-slate-300">
                <Foto caminho={p.foto} className="h-20 w-20" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-slate-900">{p.nome}</div>
                  {buscando && p.pasta_id && (
                    <div className="flex items-center gap-1 truncate text-xs text-amber-700">
                      <Folder className="h-3 w-3 shrink-0" /> {nomeCaminho(p.pasta_id, b.pastas)}
                    </div>
                  )}
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                    <span>{g ? quantidadeTexto(g, 'g') : 'sem filamento'}</span>
                    <span>·</span>
                    <span>{duracao(p.tempo_min)}</span>
                    {p.unidades_por_impressao > 1 && (
                      <>
                        <span>·</span>
                        <span>{p.unidades_por_impressao} por mesa</span>
                      </>
                    )}
                  </div>
                  <div className="mt-1 flex gap-1">
                    {b.projetoMateriais
                      .filter((m) => m.projeto_id === p.id)
                      .map((m) => (
                        <Cor key={m.id} hex={b.materiais.find((x) => x.id === m.material_id)?.cor_hex} className="h-3 w-3" />
                      ))}
                  </div>
                  <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
                    <span className="text-slate-600">
                      Custo <b className="font-medium text-slate-900 tabular-nums">{moeda(unit)}</b>
                    </span>
                    {p.preco_venda ? (
                      <span className="text-slate-600">
                        Preço <b className="font-medium text-slate-900 tabular-nums">{moeda(p.preco_venda)}</b>
                        {margem !== null && <span className="text-xs text-emerald-700"> ({percentual(margem)})</span>}
                      </span>
                    ) : null}
                    {(pos?.saldo ?? 0) > 0 && <span className="text-xs text-slate-500">{pos!.saldo} em estoque</span>}
                  </div>
                </div>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function ProjetoDetalhe({ id }: { id: string }) {
  const { b, estoque, produtos, abrir } = useI3D()
  const p = b.projetos.find((x) => x.id === id)
  const url = useUrl(p?.foto)
  if (!p)
    return (
      <Vazio icone={Box}>
        Projeto não encontrado.{' '}
        <Link para="/projetos" className="text-azul-700 hover:underline">
          Voltar
        </Link>
      </Vazio>
    )
  const mats = porId(b.materiais)
  const custo = custoMaterialProjeto(p.id, b, estoque)
  const unit = custo.porImpressao / p.unidades_por_impressao
  const pos = produtos.projetos.get(p.id)
  const arquivos = b.arquivos.filter((a) => a.projeto_id === p.id)
  const impressoes = b.impressoes.filter((i) => i.projeto_id === p.id).sort((a, c) => c.data.localeCompare(a.data))
  const falhas = impressoes.filter((i) => tipoImpressao(i, b.tiposImpressao).chave === 'falha').length
  const itens = b.vendaItens.filter((i) => i.projeto_id === p.id)
  const receita = itens.reduce((s, i) => s + i.quantidade * i.preco_unitario, 0)
  const cmv = itens.reduce((s, i) => s + (produtos.cmvItem.get(i.id) ?? 0), 0)
  const vendasIds = new Set(itens.map((i) => i.venda_id))
  const vendas = resultadoVendas(b, produtos).filter((r) => vendasIds.has(r.venda.id))
  const g = gramasProjeto(p.id, b)
  const kitsDoProjeto = b.kits.filter((k) => b.kitItens.some((i) => i.kit_id === k.id && i.projeto_id === p.id))

  async function baixar(caminho: string, nome: string) {
    const u = await urlAssinada(caminho, nome)
    window.location.href = u
  }

  return (
    <div className="space-y-5">
      <Link para={p.pasta_id && b.pastas.some((x) => x.id === p.pasta_id) ? `/projetos/pasta/${p.pasta_id}` : '/projetos'} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-4 w-4" /> {p.pasta_id ? nomeCaminho(p.pasta_id, b.pastas) || 'Projetos' : 'Projetos'}
      </Link>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div className="space-y-3">
          <div className="aspect-square overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
            {url ? <img src={url} alt={p.nome} className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-sm text-slate-400">Sem foto</div>}
          </div>
          <div className="cartao space-y-2">
            <div className="text-sm font-medium text-slate-700">Arquivos</div>
            {arquivos.length === 0 && <p className="text-sm text-slate-500">Nenhum arquivo. Edite o projeto para anexar STL ou 3MF.</p>}
            {arquivos.map((a) => (
              <button key={a.id} className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => baixar(a.caminho, a.nome)}>
                <FileBox className="h-4 w-4 shrink-0 text-slate-500" />
                <span className="min-w-0 flex-1 truncate">{a.nome}</span>
                <Download className="h-4 w-4 shrink-0 text-slate-400" />
              </button>
            ))}
            {p.origem_url && (
              <a href={p.origem_url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-sm text-azul-700 hover:underline">
                <ExternalLink className="h-3.5 w-3.5" /> Página do modelo
              </a>
            )}
            {p.licenca && <p className={`text-xs ${p.licenca === 'Somente uso pessoal' ? 'text-amber-700' : 'text-slate-500'}`}>Licença: {p.licenca}</p>}
          </div>
        </div>

        <div className="min-w-0 space-y-5">
          <Cabecalho
            titulo={p.nome}
            descricao={p.descricao ?? undefined}
            acoes={
              <button className="btn-secondary" onClick={() => abrir({ tipo: 'projeto', projeto: p })}>
                <Pencil className="h-4 w-4" /> Editar
              </button>
            }
          />
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" onClick={() => abrir({ tipo: 'impressao', projetoId: p.id })}>
              <Printer className="h-4 w-4" /> Registrar impressão
            </button>
            <button className="btn-secondary" onClick={() => abrir({ tipo: 'venda', projetoId: p.id })}>
              <Store className="h-4 w-4" /> Vender
            </button>
            <Link para={`/precificacao?projeto=${p.id}`} className="btn-secondary">
              <Calculator className="h-4 w-4" /> Precificar
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Kpi rotulo="Custo de material por peça" valor={moeda(unit)} detalhe={custo.completo ? `${moeda(custo.porImpressao)} por mesa` : 'Falta compra de algum material'} />
            <Kpi rotulo="Preço de venda" valor={p.preco_venda ? moeda(p.preco_venda) : '—'} detalhe={p.preco_venda && unit ? `Margem sobre o material ${percentual((p.preco_venda - unit) / p.preco_venda)}` : 'Defina na precificação'} />
            <Kpi rotulo="Em estoque" valor={`${pos?.saldo ?? 0} un`} detalhe={`${pos?.produzido ?? 0} produzidas · ${pos?.vendido ?? 0} vendidas`} />
            <Kpi rotulo="Lucro bruto nas vendas" valor={moeda(receita - cmv)} tom={receita - cmv > 0 ? 'positivo' : 'neutro'} detalhe={`Receita ${moeda(receita)}`} />
          </div>

          <div className="cartao">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">Filamento por impressão</h2>
              <span className="text-sm text-slate-500">
                {quantidadeTexto(g, 'g')} · {duracao(p.tempo_min)} · {p.unidades_por_impressao} {p.unidades_por_impressao === 1 ? 'peça' : 'peças'} por mesa
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {b.projetoMateriais
                .filter((m) => m.projeto_id === p.id)
                .map((m, i) => {
                  const mat = m.material_id ? mats.get(m.material_id) : undefined
                  const cm = m.material_id ? estoque.materiais.get(m.material_id)?.custoMedio : custoMedioFilamentos(b.materiais, estoque)
                  return (
                    <div key={m.id} className="flex items-center gap-3 py-2 text-sm">
                      <Cor hex={mat?.cor_hex} />
                      <span className="min-w-0 flex-1 truncate text-slate-800">
                        {mat ? rotuloMaterial(mat, b.tipos) : <>Cor {i + 1} <span className="text-slate-500">· filamento escolhido na impressão</span></>}
                      </span>
                      <span className="text-slate-600 tabular-nums">{quantidadeTexto(m.quantidade, mat?.unidade ?? 'g')}</span>
                      <span className="w-24 text-right font-medium text-slate-900 tabular-nums">{cm ? moeda(cm * m.quantidade) : '—'}</span>
                    </div>
                  )
                })}
            </div>
          </div>

          <div className="cartao">
            <h2 className="mb-2 text-base font-semibold text-slate-900">
              Impressões <span className="text-sm font-normal text-slate-500">({impressoes.length}{falhas ? `, ${falhas} com falha` : ''})</span>
            </h2>
            {impressoes.length === 0 && <p className="text-sm text-slate-500">Nenhuma ainda.</p>}
            <div className="divide-y divide-slate-100">
              {impressoes.slice(0, 10).map((i) => (
                <button key={i.id} className="flex w-full cursor-pointer items-center gap-3 py-2 text-left text-sm" onClick={() => abrir({ tipo: 'impressao', impressao: i })}>
                  <span className="w-24 text-slate-500 tabular-nums">{dataBR(i.data)}</span>
                  {(() => {
                    const t = tipoImpressao(i, b.tiposImpressao)
                    return <span className={`min-w-0 flex-1 ${t.vende ? 'text-slate-800' : corTipo(t)}`}>{t.vende ? `${i.quantidade} ${i.quantidade === 1 ? 'peça' : 'peças'}` : t.nome}</span>
                  })()}
                  <span className="text-slate-700 tabular-nums">{moeda(estoque.custoImpressao.get(i.id) ?? 0)}</span>
                </button>
              ))}
            </div>
          </div>

          {kitsDoProjeto.length > 0 && (
            <div className="cartao">
              <h2 className="mb-2 text-base font-semibold text-slate-900">Faz parte dos kits</h2>
              <div className="divide-y divide-slate-100">
                {kitsDoProjeto.map((k) => (
                  <button key={k.id} className="flex w-full cursor-pointer items-center gap-3 py-2 text-left text-sm" onClick={() => abrir({ tipo: 'kit', kit: k })}>
                    <Package className="h-4 w-4 text-slate-400" />
                    <span className="min-w-0 flex-1 truncate text-slate-800">{k.nome}</span>
                    <span className="text-xs text-slate-500">{b.kitItens.find((i) => i.kit_id === k.id && i.projeto_id === p.id)?.quantidade}× no kit</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {vendas.length > 0 && (
            <div className="cartao">
              <h2 className="mb-2 text-base font-semibold text-slate-900">Vendas</h2>
              <div className="divide-y divide-slate-100">
                {vendas.map((r) => (
                  <button key={r.venda.id} className="flex w-full cursor-pointer items-center gap-3 py-2 text-left text-sm" onClick={() => abrir({ tipo: 'venda', venda: r.venda })}>
                    <span className="w-24 text-slate-500 tabular-nums">{dataBR(r.venda.data)}</span>
                    <span className="min-w-0 flex-1 truncate text-slate-800">{r.venda.cliente ?? b.canais.find((c) => c.id === r.venda.canal_id)?.nome}</span>
                    <span className="text-slate-900 tabular-nums">{moeda(r.receitaBruta)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
