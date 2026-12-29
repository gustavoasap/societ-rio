import { useState, type DragEvent, type MouseEvent } from 'react'
import { ArrowLeft, Box, Check, CheckSquare, ChevronRight, Folder, FolderInput, FolderPlus, X, Calculator, Download, ExternalLink, FileBox, Package, Pencil, Plus, Printer, Search, Store } from 'lucide-react'
import { Cabecalho, Erro, Modal, Segmentado, Vazio } from '../../components/ui'
import { dataBR, moeda, percentual } from '../../lib/formato'
import { custoMaterialProjeto, duracao, gramasProjeto, quantidadeTexto, resultadoVendas, resumoKit, tipoImpressao, custoMedioFilamentos, partesDoProjeto } from '../../lib/i3d/calculos'
import { avisarMudanca, salvarI3D, urlAssinada } from '../../lib/i3d/dados'
import { Link } from '../../lib/rotas'
import { Cor, Foto, Kpi, corTipo, rotuloMaterial, useUrl } from '../comum'
import { porId, useI3D } from '../contexto'
import { IconePasta } from '../icones'
import { caminhoPasta, comDescendentes, filhas, nomeCaminho, opcoesPastas, projetosNaPasta } from '../../lib/i3d/pastas'
import type { Pasta } from '../../lib/i3d/tipos'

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

  // seleção para mover (toque) e arrastar (computador)
  const [selecionando, setSelecionando] = useState(false)
  const [sel, setSel] = useState<{ projetos: Set<string>; pastas: Set<string> }>({ projetos: new Set(), pastas: new Set() })
  const [moverAberto, setMoverAberto] = useState(false)
  const [alvoDrop, setAlvoDrop] = useState<string | null>(null)
  const [movendo, setMovendo] = useState(false)
  const [erroMover, setErroMover] = useState<string | null>(null)
  const nSel = sel.projetos.size + sel.pastas.size
  const sairSelecao = () => {
    setSelecionando(false)
    setSel({ projetos: new Set(), pastas: new Set() })
  }
  function alternar(tipo: 'projetos' | 'pastas', id: string) {
    setSel((s) => {
      const novo = new Set(s[tipo])
      if (novo.has(id)) novo.delete(id)
      else novo.add(id)
      return { ...s, [tipo]: novo }
    })
  }
  const clicarCartao = (tipo: 'projetos' | 'pastas', id: string) => (e: MouseEvent) => {
    if (!selecionando) return
    e.preventDefault()
    alternar(tipo, id)
  }

  /** Pastas que não podem receber o que está sendo movido (a própria pasta e as de dentro dela). */
  const bloqueadas = (pastas: Iterable<string>) => {
    const out = new Set<string>()
    for (const id of pastas) for (const d of comDescendentes(id, b.pastas)) out.add(d)
    return out
  }

  async function mover(destino: string | null, itens: { projetos: string[]; pastas: string[] }) {
    if (destino && bloqueadas(itens.pastas).has(destino)) return setErroMover('Uma pasta não pode ir para dentro dela mesma.')
    setMovendo(true)
    setErroMover(null)
    try {
      for (const id of itens.projetos) if ((b.projetos.find((p) => p.id === id)?.pasta_id ?? null) !== destino) await salvarI3D('i3d_projetos', id, { pasta_id: destino }, false)
      for (const id of itens.pastas) if ((b.pastas.find((p) => p.id === id)?.pai_id ?? null) !== destino) await salvarI3D('i3d_pastas', id, { pai_id: destino }, false)
      avisarMudanca()
      setMoverAberto(false)
      sairSelecao()
    } catch (e) {
      setErroMover(e instanceof Error ? e.message : 'Não foi possível mover.')
    } finally {
      setMovendo(false)
    }
  }

  // arrastar: leva o item arrastado (ou toda a seleção, se ele estiver selecionado)
  const TIPO_ARRASTO = 'application/x-i3d-mover'
  const iniciarArrasto = (tipo: 'projetos' | 'pastas', id: string) => (e: DragEvent) => {
    const itens = sel[tipo].has(id) ? { projetos: [...sel.projetos], pastas: [...sel.pastas] } : { projetos: tipo === 'projetos' ? [id] : [], pastas: tipo === 'pastas' ? [id] : [] }
    e.dataTransfer.setData(TIPO_ARRASTO, JSON.stringify(itens))
    e.dataTransfer.effectAllowed = 'move'
  }
  const alvo = (destino: string | null) => ({
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(TIPO_ARRASTO)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      setAlvoDrop(destino ?? 'raiz')
    },
    onDragLeave: () => setAlvoDrop((a) => (a === (destino ?? 'raiz') ? null : a)),
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      setAlvoDrop(null)
      const dado = e.dataTransfer.getData(TIPO_ARRASTO)
      if (dado) void mover(destino, JSON.parse(dado))
    },
  })
  const realce = (destino: string | null) => (alvoDrop === (destino ?? 'raiz') ? 'ring-2 ring-blue-500 bg-amber-50' : '')
  const kits = b.kits.filter((k) => (arquivados ? !k.ativo : k.ativo) && normalizar(k.nome).includes(normalizar(busca.trim())))
  const temArquivados = aba === 'kits' ? b.kits.some((k) => !k.ativo) : b.projetos.some((p) => !p.ativo)

  return (
    <div className={`space-y-5 ${selecionando ? 'pb-20' : ''}`}>
      {pastaId && (
        <nav className="-mb-2 flex flex-wrap items-center gap-1 text-sm text-slate-500">
          <Link para="/projetos" className={`rounded px-1 hover:text-slate-800 ${realce(null)}`} {...alvo(null)}>
            Projetos
          </Link>
          {trilha.slice(0, -1).map((t) => (
            <span key={t.id} className="flex items-center gap-1">
              <ChevronRight className="h-3.5 w-3.5" />
              <Link para={`/projetos/pasta/${t.id}`} className={`rounded px-1 hover:text-slate-800 ${realce(t.id)}`} {...alvo(t.id)}>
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
        {aba === 'projetos' && (lista.length > 0 || subpastas.length > 0) && (
          <button type="button" className={selecionando ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'} onClick={() => (selecionando ? sairSelecao() : setSelecionando(true))}>
            {selecionando ? <X className="h-3.5 w-3.5" /> : <CheckSquare className="h-3.5 w-3.5" />} {selecionando ? 'Cancelar' : 'Selecionar'}
          </button>
        )}
      </div>
      {aba === 'projetos' && !selecionando && b.pastas.length > 0 && lista.length > 0 && (
        <p className="-mt-2 hidden text-xs text-slate-500 lg:block">Dica: arraste um projeto para cima de uma pasta para movê-lo.</p>
      )}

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
              <Link
                key={f.id}
                para={`/projetos/pasta/${f.id}`}
                onClick={clicarCartao('pastas', f.id)}
                draggable
                onDragStart={iniciarArrasto('pastas', f.id)}
                {...alvo(f.id)}
                className={`cartao flex items-center gap-3 transition-colors hover:border-slate-300 ${realce(f.id)} ${sel.pastas.has(f.id) ? 'border-blue-500 bg-blue-50/50' : ''}`}
              >
                {selecionando && <Marca marcado={sel.pastas.has(f.id)} />}
                <IconePasta pasta={f} className="h-12 w-12" />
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
              <Link
                key={p.id}
                para={`/projetos/${p.id}`}
                onClick={clicarCartao('projetos', p.id)}
                draggable
                onDragStart={iniciarArrasto('projetos', p.id)}
                className={`cartao flex gap-3 transition-colors hover:border-slate-300 ${sel.projetos.has(p.id) ? 'border-blue-500 bg-blue-50/50' : ''}`}
              >
                {selecionando && <Marca marcado={sel.projetos.has(p.id)} />}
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

      {selecionando && (
        <div className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md items-center gap-2 rounded-2xl border border-slate-200 bg-superficie p-2 pl-4 shadow-lg lg:bottom-6">
          <span className="flex-1 text-sm text-slate-700">{nSel ? `${nSel} ${nSel === 1 ? 'selecionado' : 'selecionados'}` : 'Toque nos itens para selecionar'}</span>
          <button type="button" className="btn-primary btn-sm" disabled={!nSel} onClick={() => setMoverAberto(true)}>
            <FolderInput className="h-3.5 w-3.5" /> Mover para…
          </button>
        </div>
      )}
      {moverAberto && (
        <MoverPara
          pastas={b.pastas}
          bloqueadas={bloqueadas(sel.pastas)}
          atual={pastaId ?? null}
          movendo={movendo}
          erro={erroMover}
          onNovaPasta={() => abrir({ tipo: 'pasta', paiId: pastaId ?? null })}
          onEscolher={(d) => void mover(d, { projetos: [...sel.projetos], pastas: [...sel.pastas] })}
          onClose={() => setMoverAberto(false)}
        />
      )}
    </div>
  )
}

function Marca({ marcado }: { marcado: boolean }) {
  return (
    <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center self-center rounded-md border ${marcado ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white'}`}>
      {marcado && <Check className="h-3.5 w-3.5" />}
    </span>
  )
}

function MoverPara({
  pastas,
  bloqueadas,
  atual,
  movendo,
  erro,
  onEscolher,
  onNovaPasta,
  onClose,
}: {
  pastas: Pasta[]
  bloqueadas: Set<string>
  atual: string | null
  movendo: boolean
  erro: string | null
  onEscolher: (destino: string | null) => void
  onNovaPasta: () => void
  onClose: () => void
}) {
  const opcoes = [{ value: '', label: 'Projetos (fora de pastas)' }, ...opcoesPastas(pastas, bloqueadas)]
  return (
    <Modal titulo="Mover para…" onClose={onClose}>
      <div className="space-y-1">
        {opcoes.map((o) => {
          const aqui = (o.value || null) === atual
          return (
            <button
              key={o.value || 'raiz'}
              type="button"
              disabled={movendo}
              onClick={() => onEscolher(o.value || null)}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm text-slate-800 hover:bg-slate-100 disabled:opacity-50"
            >
              {o.value ? <Folder className="h-4 w-4 shrink-0 text-amber-600" /> : <Box className="h-4 w-4 shrink-0 text-slate-500" />}
              <span className="flex-1 whitespace-pre">{o.label}</span>
              {aqui && <span className="text-xs text-slate-400">pasta atual</span>}
            </button>
          )
        })}
        <button type="button" className="btn-ghost btn-sm mt-2" onClick={onNovaPasta}>
          <FolderPlus className="h-3.5 w-3.5" /> Nova pasta
        </button>
        <Erro>{erro}</Erro>
      </div>
    </Modal>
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
  const partes = partesDoProjeto(p.id, b)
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
            <Kpi rotulo={partes.length ? 'Custo de material por produto' : 'Custo de material por peça'} valor={moeda(unit)} detalhe={!custo.completo ? 'Falta compra de algum material' : partes.length ? `Soma de ${partes.length} partes` : `${moeda(custo.porImpressao)} por mesa`} />
            <Kpi rotulo="Preço de venda" valor={p.preco_venda ? moeda(p.preco_venda) : '—'} detalhe={p.preco_venda && unit ? `Margem sobre o material ${percentual((p.preco_venda - unit) / p.preco_venda)}` : 'Defina na precificação'} />
            <Kpi rotulo="Em estoque" valor={`${pos?.saldo ?? 0} un`} detalhe={`${pos?.produzido ?? 0} produzidas · ${pos?.vendido ?? 0} vendidas`} />
            <Kpi rotulo="Lucro bruto nas vendas" valor={moeda(receita - cmv)} tom={receita - cmv > 0 ? 'positivo' : 'neutro'} detalhe={`Receita ${moeda(receita)}`} />
          </div>

          {partes.length > 0 ? (
            <div className="cartao">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900">Partes para montar</h2>
                <span className="text-sm text-slate-500">
                  {quantidadeTexto(g, 'g')} · {duracao(p.tempo_min)} por produto
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {partes.map((pt, n) => {
                  const pp = produtos.partes.get(pt.id)
                  return (
                    <div key={pt.id} className="py-2.5">
                      <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center self-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-600">{n + 1}</span>
                        <span className="font-medium text-slate-900">{pt.nome}</span>
                        <span className="text-xs text-slate-500">
                          {duracao(pt.tempo_min)} por mesa · {pt.pecas_por_mesa} por mesa · produto leva {pt.por_produto}
                          {pt.arquivo_nome ? ` · ${pt.arquivo_nome}` : ''}
                        </span>
                        <span className={`ml-auto text-xs ${(pp?.saldo ?? 0) > 0 ? 'font-medium text-azul-700' : 'text-slate-400'}`}>{pp?.saldo ?? 0} aguardando montagem</span>
                      </div>
                      <div className="mt-1 pl-7">
                        {b.projetoMateriais
                          .filter((m) => m.projeto_id === p.id && m.parte_id === pt.id)
                          .map((m, i) => {
                  const mat = m.material_id ? mats.get(m.material_id) : undefined
                  const cm = m.material_id ? estoque.materiais.get(m.material_id)?.custoMedio : custoMedioFilamentos(b.materiais, estoque)
                  return (
                    <div key={m.id} className="flex items-center gap-3 py-1.5 text-sm">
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
                  )
                })}
              </div>
            </div>
          ) : (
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
          )}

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
                    const pt = partes.find((x) => x.id === i.parte_id)
                    return (
                      <span className={`min-w-0 flex-1 ${t.vende ? 'text-slate-800' : corTipo(t)}`}>
                        {t.vende ? `${i.quantidade} ${pt ? pt.nome.toLowerCase() : i.quantidade === 1 ? (partes.length ? 'produto completo' : 'peça') : partes.length ? 'produtos completos' : 'peças'}` : t.nome}
                        {!t.vende && pt ? ` · ${pt.nome}` : ''}
                      </span>
                    )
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
