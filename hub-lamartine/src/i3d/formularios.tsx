import { useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Camera, FileBox, Paperclip, Plus, Search, Sparkles, Trash2 } from 'lucide-react'
import { Campo, CampoValor, Erro, Modal, Segmentado, Selecao } from '../components/ui'
import { hoje } from '../lib/datas'
import { moeda } from '../lib/formato'
import { opcoesPastas, comDescendentes, nomeCaminho } from '../lib/i3d/pastas'
import { custoDasLinhas, custoMaterialProjeto, custoMedioFilamentos, custoPecaProjeto, partesDoProjeto, duracao, quantidadeTexto, resumoKit, tipoImpressao } from '../lib/i3d/calculos'
import { apagarArquivos, avisarMudanca, enviarArquivo, excluirI3D, reduzirFoto, salvarI3D, substituirFilhos } from '../lib/i3d/dados'
import { distanciaCor, ler3MF, type Info3MF } from '../lib/i3d/tresmf'
import type { ProjetoParte, Pasta, TipoImpressao, Canal, CategoriaMaterial, Compra, Despesa, Equipamento, Impressao, Kit, Material, Projeto, Venda } from '../lib/i3d/tipos'
import { CampoNumero, Cor, EditorMateriais, Foto, corTipo, efeitoTipo, rotuloMaterial, useUrl, type LinhaMaterial } from './comum'
import { CORES_PASTA, Icone, IconePasta, buscarIcones, corPasta, iconeValido } from './icones'
import { porId, useI3D, type FormI3D } from './contexto'

// ------------------------------------------------------------------ base dos formulários

function Rodape({ salvando, onExcluir, onClose, rotulo = 'Salvar', form = 'form-i3d' }: { salvando: boolean; onExcluir?: () => void; onClose: () => void; rotulo?: string; form?: string }) {
  return (
    <>
      {onExcluir && (
        <button type="button" className="btn-ghost mr-auto text-rose-700" onClick={onExcluir} disabled={salvando}>
          <Trash2 className="h-4 w-4" /> Excluir
        </button>
      )}
      <button type="button" className="btn-secondary" onClick={onClose}>
        Cancelar
      </button>
      <button type="submit" form={form} className="btn-primary" disabled={salvando}>
        {salvando ? 'Salvando…' : rotulo}
      </button>
    </>
  )
}

function useEnvio(onClose: () => void) {
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  async function rodar(f: () => Promise<unknown>, fechar = true) {
    setSalvando(true)
    setErro(null)
    try {
      await f()
      if (fechar) onClose()
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    } finally {
      setSalvando(false)
    }
  }
  return { salvando, erro, setErro, rodar }
}

function Grade({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{children}</div>
}

const vazioParaNull = (s: string) => (s.trim() ? s.trim() : null)

/** Abre o formulário certo. */
export function FormulariosI3D({ form, onClose }: { form: FormI3D; onClose: () => void }) {
  switch (form.tipo) {
    case 'compra':
      return <FormCompra compra={form.compra} onClose={onClose} />
    case 'equipamento':
      return <FormEquipamento equipamento={form.equipamento} onClose={onClose} />
    case 'projeto':
      return <FormProjeto projeto={form.projeto} pastaId={form.pastaId} onClose={onClose} />
    case 'pasta':
      return <FormPasta pasta={form.pasta} paiId={form.paiId} onClose={onClose} />
    case 'impressao':
      return <FormImpressao impressao={form.impressao} projetoId={form.projetoId} onClose={onClose} />
    case 'venda':
      return <FormVenda venda={form.venda} projetoId={form.projetoId} kitId={form.kitId} onClose={onClose} />
    case 'kit':
      return <FormKit kit={form.kit} onClose={onClose} />
    case 'despesa':
      return <FormDespesa despesa={form.despesa} onClose={onClose} />
  }
}

// ------------------------------------------------------------------ material (cadastro rápido)

const CORES_RAPIDAS: [string, string][] = [
  ['Preto', '#1a1a1a'],
  ['Branco', '#f5f5f5'],
  ['Cinza', '#8a8d91'],
  ['Grafite', '#3c3f44'],
  ['Prata', '#c0c4c8'],
  ['Bege', '#d8c3a5'],
  ['Creme', '#f3e9d2'],
  ['Natural', '#ece6d6'],
  ['Transparente', '#e8f1f5'],
  ['Vermelho', '#d32f2f'],
  ['Vinho', '#7b1e2b'],
  ['Laranja', '#f57c00'],
  ['Amarelo', '#fbc02d'],
  ['Verde', '#388e3c'],
  ['Verde-claro', '#8bc34a'],
  ['Azul', '#1565c0'],
  ['Azul-claro', '#64b5f6'],
  ['Turquesa', '#26a69a'],
  ['Roxo', '#7b1fa2'],
  ['Lilás', '#b39ddb'],
  ['Rosa', '#ec407a'],
  ['Marrom', '#6d4c41'],
  ['Dourado', '#c9a227'],
  ['Cobre', '#b87333'],
]

export function FormMaterial({ material, categoria = 'filamento', onClose, onSalvo }: { material?: Material; categoria?: CategoriaMaterial; onClose: () => void; onSalvo?: (m: Material) => void }) {
  const { b } = useI3D()
  const [cat, setCat] = useState<CategoriaMaterial>(material?.categoria ?? categoria)
  const [tipoId, setTipoId] = useState(material?.tipo_id ?? b.tipos.find((t) => t.nome === 'PLA')?.id ?? '')
  const [cor, setCor] = useState(material?.cor ?? '')
  const [hex, setHex] = useState(material?.cor_hex ?? '#1a1a1a')
  const [marca, setMarca] = useState(material?.marca ?? '')
  const [nome, setNome] = useState(material?.nome ?? '')
  const [unidade, setUnidade] = useState(material?.unidade ?? (cat === 'filamento' ? 'g' : 'un'))
  const [minimo, setMinimo] = useState<number | null>(material?.estoque_minimo ?? null)
  const [ativo, setAtivo] = useState(material?.ativo ?? true)
  const [novoTipo, setNovoTipo] = useState<string | null>(null)
  const [novaMarca, setNovaMarca] = useState<string | null>(null)
  const { salvando, erro, rodar } = useEnvio(onClose)
  const marcaFinal = (novaMarca ?? marca).trim()
  const opcoesMarca = [
    ...b.marcas.filter((x) => x.ativo || x.nome === marca).map((x) => ({ value: x.nome, label: x.nome })),
    ...(marca && !b.marcas.some((x) => x.nome === marca) ? [{ value: marca, label: marca }] : []),
    { value: '+nova', label: '+ Cadastrar marca…' },
  ]
  // cores próprias já usadas nos seus materiais (ex.: "Azul Horizonte")
  const suasCores = [...new Map(b.materiais.filter((m) => m.cor && m.cor_hex && !CORES_RAPIDAS.some(([n]) => n === m.cor)).map((m) => [m.cor!, m.cor_hex!])).entries()]

  const tipoNome = b.tipos.find((t) => t.id === tipoId)?.nome ?? ''
  const nomeSugerido = cat === 'filamento' ? [tipoNome, cor, marcaFinal].filter(Boolean).join(' ') : nome

  function enviar(e: FormEvent) {
    e.preventDefault()
    rodar(async () => {
      let tipo = cat === 'filamento' ? tipoId || null : null
      if (cat === 'filamento' && novoTipo?.trim()) tipo = (await salvarI3D('i3d_tipos_material', null, { nome: novoTipo.trim() }, false)).id
      if (novaMarca?.trim() && !b.marcas.some((x) => x.nome.toLowerCase() === novaMarca.trim().toLowerCase())) await salvarI3D('i3d_marcas', null, { nome: novaMarca.trim() }, false)
      const nomeFinal = (nome.trim() || nomeSugerido || 'Material').trim()
      const m = await salvarI3D('i3d_materiais', material?.id, {
        nome: nomeFinal,
        categoria: cat,
        tipo_id: tipo,
        cor: cat === 'filamento' ? vazioParaNull(cor) : null,
        cor_hex: cat === 'filamento' ? hex : null,
        marca: vazioParaNull(b.marcas.find((x) => x.nome.toLowerCase() === marcaFinal.toLowerCase())?.nome ?? marcaFinal),
        unidade: cat === 'filamento' ? 'g' : unidade.trim() || 'un',
        estoque_minimo: minimo,
        ativo,
      })
      onSalvo?.(m as unknown as Material)
    })
  }

  return (
    <Modal titulo={material ? 'Editar material' : 'Novo material'} onClose={onClose} rodape={<Rodape salvando={salvando} onClose={onClose} form="form-material" />}>
      <form id="form-material" onSubmit={enviar} className="space-y-4">
        {!material && (
          <Segmentado
            valor={cat}
            onChange={(v) => {
              setCat(v)
              setUnidade(v === 'filamento' ? 'g' : 'un')
            }}
            opcoes={[
              { value: 'filamento', label: 'Filamento' },
              { value: 'insumo', label: 'Outro material' },
            ]}
          />
        )}
        {cat === 'filamento' ? (
          <>
            <Grade>
              <Campo label="Tipo">
                {novoTipo === null ? (
                  <Selecao
                    value={tipoId}
                    onChange={(v) => (v === '+novo' ? setNovoTipo('') : setTipoId(v))}
                    opcoes={[...b.tipos.map((t) => ({ value: t.id, label: t.nome })), { value: '+novo', label: '+ Adicionar tipo…' }]}
                  />
                ) : (
                  <input className="input" autoFocus placeholder="Ex.: PLA-CF, Nylon, PC" value={novoTipo} onChange={(e) => setNovoTipo(e.target.value)} />
                )}
              </Campo>
              <Campo label="Marca (opcional)">
                {novaMarca === null ? (
                  <Selecao value={marca} onChange={(v) => (v === '+nova' ? setNovaMarca('') : setMarca(v))} vazio="Sem marca" opcoes={opcoesMarca} />
                ) : (
                  <input className="input" autoFocus placeholder="Nome da marca (ex.: Voolt3D)" value={novaMarca} onChange={(e) => setNovaMarca(e.target.value)} />
                )}
              </Campo>
            </Grade>
            <Campo label="Cor" dica="Toque numa cor acima ou escreva qualquer outra (ex.: Azul Horizonte) e escolha o tom no quadrado.">
              <div className="flex items-center gap-2">
                <input type="color" className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border border-slate-200 bg-superficie p-1" value={hex} onChange={(e) => setHex(e.target.value)} aria-label="Escolher o tom da cor" />
                <input className="input" value={cor} onChange={(e) => setCor(e.target.value)} placeholder="Nome da cor (qualquer uma)" />
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {[...suasCores, ...CORES_RAPIDAS].map(([n, h]) => (
                  <button
                    key={n}
                    type="button"
                    className={`flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${cor === n ? 'border-azul-500 text-azul-700' : 'border-slate-200 text-slate-600'}`}
                    onClick={() => {
                      setHex(h)
                      setCor(n)
                    }}
                  >
                    <Cor hex={h} className="h-3 w-3" /> {n}
                  </button>
                ))}
              </div>
            </Campo>
            <Campo label="Nome" dica={nome ? undefined : `Se ficar em branco: “${nomeSugerido || '—'}”`}>
              <input className="input" value={nome} onChange={(e) => setNome(e.target.value)} placeholder={nomeSugerido} />
            </Campo>
          </>
        ) : (
          <Grade>
            <Campo label="Nome">
              <input className="input" required autoFocus value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: argola de chaveiro, ímã 10 mm, tinta" />
            </Campo>
            <Campo label="Unidade de controle">
              <input className="input" value={unidade} onChange={(e) => setUnidade(e.target.value)} placeholder="un, g, ml, m" />
            </Campo>
            <Campo label="Marca / modelo (opcional)">
              <input className="input" value={marca} onChange={(e) => setMarca(e.target.value)} />
            </Campo>
          </Grade>
        )}
        <Grade>
          <Campo label="Avisar quando o estoque ficar abaixo de" dica="Opcional. Aparece no painel.">
            <CampoNumero valor={minimo} onChange={setMinimo} sufixo={cat === 'filamento' ? 'g' : unidade} />
          </Campo>
          {material && (
            <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-700">
              <input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} /> Em uso
            </label>
          )}
        </Grade>
        <Erro>{erro}</Erro>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------ fornecedor (escolha + cadastro rápido)

function EscolhaFornecedor({ valor, onChange, novo, setNovo }: { valor: string; onChange: (v: string) => void; novo: string | null; setNovo: (v: string | null) => void }) {
  const { b } = useI3D()
  if (novo !== null)
    return (
      <div className="flex gap-2">
        <input className="input" autoFocus placeholder="Nome do fornecedor" value={novo} onChange={(e) => setNovo(e.target.value)} />
        <button type="button" className="btn-ghost btn-sm" onClick={() => setNovo(null)}>
          Voltar
        </button>
      </div>
    )
  return (
    <Selecao
      value={valor}
      onChange={(v) => (v === '+novo' ? setNovo('') : onChange(v))}
      vazio="Sem fornecedor"
      opcoes={[...b.fornecedores.filter((f) => f.ativo || f.id === valor).map((f) => ({ value: f.id, label: f.nome })), { value: '+novo', label: '+ Novo fornecedor…' }]}
    />
  )
}

async function fornecedorFinal(id: string, novo: string | null) {
  if (novo?.trim()) return (await salvarI3D('i3d_fornecedores', null, { nome: novo.trim() }, false)).id
  return id || null
}

// ------------------------------------------------------------------ compra de materiais

interface LinhaCompra {
  material_id: string
  quantidade: number | null
  valor: number | null
}

function FormCompra({ compra, onClose }: { compra?: Compra; onClose: () => void }) {
  const { b } = useI3D()
  const [data, setData] = useState(compra?.data ?? hoje())
  const [fornecedor, setFornecedor] = useState(compra?.fornecedor_id ?? '')
  const [novoForn, setNovoForn] = useState<string | null>(null)
  const [frete, setFrete] = useState<number | null>(compra?.frete ?? null)
  const [desconto, setDesconto] = useState<number | null>(compra?.desconto ?? null)
  const [obs, setObs] = useState(compra?.observacao ?? '')
  const [linhas, setLinhas] = useState<LinhaCompra[]>(() =>
    compra ? b.compraItens.filter((i) => i.compra_id === compra.id).map((i) => ({ material_id: i.material_id, quantidade: i.quantidade, valor: i.valor })) : [{ material_id: '', quantidade: 1000, valor: null }],
  )
  const [novoMaterial, setNovoMaterial] = useState<number | null>(null)
  const { salvando, erro, setErro, rodar } = useEnvio(onClose)
  const mats = porId(b.materiais)

  const subtotal = linhas.reduce((s, l) => s + (l.valor ?? 0), 0)
  const total = Math.max(0, subtotal + (frete ?? 0) - (desconto ?? 0))
  const custos = custoDasLinhas(
    { frete: frete ?? 0, desconto: desconto ?? 0 },
    linhas.map((l, i) => ({ id: String(i), valor: l.valor ?? 0, quantidade: l.quantidade ?? 0 })),
  )
  const mudar = (i: number, p: Partial<LinhaCompra>) => setLinhas(linhas.map((l, j) => (j === i ? { ...l, ...p } : l)))
  const opcoes = [
    ...b.materiais.filter((m) => m.ativo || linhas.some((l) => l.material_id === m.id)).map((m) => ({ value: m.id, label: m.categoria === 'filamento' ? rotuloMaterial(m, b.tipos) : `${m.nome} (${m.unidade})` })),
    { value: '+novo', label: '+ Cadastrar material…' },
  ]

  function enviar(e: FormEvent) {
    e.preventDefault()
    const validas = linhas.filter((l) => l.material_id && (l.quantidade ?? 0) > 0)
    if (!validas.length) return setErro('Informe ao menos um material com quantidade.')
    if (validas.some((l) => l.valor === null)) return setErro('Informe o valor de cada material.')
    rodar(async () => {
      const forn = await fornecedorFinal(fornecedor, novoForn)
      const c = await salvarI3D('i3d_compras', compra?.id, { data, fornecedor_id: forn, frete: frete ?? 0, desconto: desconto ?? 0, observacao: vazioParaNull(obs) }, false)
      await substituirFilhos('i3d_compra_itens', 'compra_id', c.id, validas.map((l) => ({ material_id: l.material_id, quantidade: l.quantidade!, valor: l.valor! })))
      avisarMudanca()
    })
  }

  return (
    <>
      <Modal
        titulo={compra ? 'Editar compra' : 'Compra de material'}
        onClose={onClose}
        rodape={<Rodape salvando={salvando} onClose={onClose} onExcluir={compra ? () => confirm('Excluir esta compra? O estoque e os custos serão recalculados.') && rodar(() => excluirI3D('i3d_compras', compra.id)) : undefined} />}
      >
        <form id="form-i3d" onSubmit={enviar} className="space-y-4">
          <Grade>
            <Campo label="Data da compra">
              <input type="date" className="input" required value={data} onChange={(e) => setData(e.target.value)} />
            </Campo>
            <Campo label="Fornecedor">
              <EscolhaFornecedor valor={fornecedor} onChange={setFornecedor} novo={novoForn} setNovo={setNovoForn} />
            </Campo>
          </Grade>

          <div className="space-y-3">
            <div className="text-xs font-medium text-slate-600">O que você comprou</div>
            {linhas.map((l, i) => {
              const m = mats.get(l.material_id)
              const custo = custos.get(String(i)) ?? 0
              const unit = l.quantidade ? custo / l.quantidade : 0
              return (
                <div key={i} className="space-y-2 rounded-lg border border-slate-200 p-3">
                  <div className="flex items-center gap-2">
                    <Cor hex={m?.cor_hex} />
                    <div className="min-w-0 flex-1">
                      <Selecao value={l.material_id} onChange={(v) => (v === '+novo' ? setNovoMaterial(i) : mudar(i, { material_id: v }))} opcoes={opcoes} vazio="Escolha o material…" />
                    </div>
                    {linhas.length > 1 && (
                      <button type="button" className="icon-btn" onClick={() => setLinhas(linhas.filter((_, j) => j !== i))} aria-label="Remover">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Campo label={m?.categoria === 'insumo' ? `Quantidade (${m.unidade})` : 'Peso (g)'}>
                      <CampoNumero valor={l.quantidade} onChange={(v) => mudar(i, { quantidade: v })} sufixo={m?.unidade ?? 'g'} />
                    </Campo>
                    <Campo label="Valor pago">
                      <CampoValor valor={l.valor} onChange={(v) => mudar(i, { valor: v })} />
                    </Campo>
                  </div>
                  {(m?.categoria ?? 'filamento') === 'filamento' && (
                    <div className="flex flex-wrap gap-1.5">
                      {[250, 500, 1000, 2000].map((g) => (
                        <button key={g} type="button" className={`cursor-pointer rounded-full border px-2 py-0.5 text-xs ${l.quantidade === g ? 'border-azul-500 text-azul-700' : 'border-slate-200 text-slate-600'}`} onClick={() => mudar(i, { quantidade: g })}>
                          {g >= 1000 ? `${g / 1000} kg` : `${g} g`}
                        </button>
                      ))}
                    </div>
                  )}
                  {unit > 0 && (
                    <div className="text-xs text-slate-500">
                      Custo com frete: <b className="text-slate-700">{moeda(custo)}</b> · {m?.categoria === 'insumo' ? `${moeda(unit)} por ${m.unidade}` : `${moeda(unit * 1000)} por kg`}
                    </div>
                  )}
                </div>
              )
            })}
            <button type="button" className="btn-secondary btn-sm" onClick={() => setLinhas([...linhas, { material_id: '', quantidade: 1000, valor: null }])}>
              <Plus className="h-3.5 w-3.5" /> Outro material
            </button>
          </div>

          <Grade>
            <Campo label="Frete" dica="Rateado entre os itens pelo valor.">
              <CampoValor valor={frete} onChange={setFrete} />
            </Campo>
            <Campo label="Desconto">
              <CampoValor valor={desconto} onChange={setDesconto} />
            </Campo>
          </Grade>
          <Campo label="Observação">
            <input className="input" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Nº do pedido, cupom…" />
          </Campo>
          <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
            <span className="text-slate-600">Total da compra</span>
            <b className="text-base font-semibold text-slate-900 tabular-nums">{moeda(total)}</b>
          </div>
          <Erro>{erro}</Erro>
        </form>
      </Modal>
      {novoMaterial !== null && <FormMaterial onClose={() => setNovoMaterial(null)} onSalvo={(m) => mudar(novoMaterial, { material_id: m.id })} />}
    </>
  )
}

// ------------------------------------------------------------------ equipamento

function FormEquipamento({ equipamento: eq, onClose }: { equipamento?: Equipamento; onClose: () => void }) {
  const [nome, setNome] = useState(eq?.nome ?? '')
  const [tipo, setTipo] = useState(eq?.tipo ?? 'impressora')
  const [valor, setValor] = useState<number | null>(eq?.valor ?? null)
  const [data, setData] = useState(eq?.data_compra ?? hoje())
  const [fornecedor, setFornecedor] = useState(eq?.fornecedor_id ?? '')
  const [novoForn, setNovoForn] = useState<string | null>(null)
  const [potencia, setPotencia] = useState<number | null>(eq?.potencia_w ?? null)
  const [vida, setVida] = useState<number | null>(eq?.vida_util_horas ?? null)
  const [obs, setObs] = useState(eq?.observacao ?? '')
  const [ativo, setAtivo] = useState(eq?.ativo ?? true)
  const { salvando, erro, rodar } = useEnvio(onClose)

  function enviar(e: FormEvent) {
    e.preventDefault()
    rodar(async () => {
      const forn = await fornecedorFinal(fornecedor, novoForn)
      await salvarI3D('i3d_equipamentos', eq?.id, { nome: nome.trim(), tipo, valor: valor ?? 0, data_compra: data, fornecedor_id: forn, potencia_w: potencia, vida_util_horas: vida, observacao: vazioParaNull(obs), ativo })
    })
  }

  return (
    <Modal
      titulo={eq ? 'Editar equipamento' : 'Compra de equipamento'}
      onClose={onClose}
      rodape={<Rodape salvando={salvando} onClose={onClose} onExcluir={eq ? () => confirm('Excluir este equipamento?') && rodar(() => excluirI3D('i3d_equipamentos', eq.id)) : undefined} />}
    >
      <form id="form-i3d" onSubmit={enviar} className="space-y-4">
        <Segmentado
          valor={tipo}
          onChange={setTipo}
          opcoes={[
            { value: 'impressora', label: 'Impressora' },
            { value: 'ferramenta', label: 'Ferramenta' },
            { value: 'acessorio', label: 'Acessório' },
            { value: 'outro', label: 'Outro' },
          ]}
        />
        <Campo label="Nome / modelo">
          <input className="input" required autoFocus value={nome} onChange={(e) => setNome(e.target.value)} placeholder={tipo === 'impressora' ? 'Ex.: Bambu Lab A1 combo' : 'Ex.: secador de filamento, estilete, lixas'} />
        </Campo>
        <Grade>
          <Campo label="Valor pago">
            <CampoValor valor={valor} onChange={setValor} />
          </Campo>
          <Campo label="Data da compra">
            <input type="date" className="input" required value={data} onChange={(e) => setData(e.target.value)} />
          </Campo>
        </Grade>
        <Campo label="Fornecedor">
          <EscolhaFornecedor valor={fornecedor} onChange={setFornecedor} novo={novoForn} setNovo={setNovoForn} />
        </Campo>
        {tipo === 'impressora' && (
          <Grade>
            <Campo label="Consumo médio" dica="Usado no custo de energia. Ex.: A1 ≈ 95 W, P1S ≈ 140 W.">
              <CampoNumero valor={potencia} onChange={setPotencia} sufixo="W" />
            </Campo>
            <Campo label="Vida útil estimada" dica="Para a depreciação por hora. Ex.: 5.000 h.">
              <CampoNumero valor={vida} onChange={setVida} sufixo="h" inteiro />
            </Campo>
          </Grade>
        )}
        {tipo === 'impressora' && valor && vida ? (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
            Depreciação: <b className="text-slate-900">{moeda(valor / vida)}</b> por hora de impressão.
          </p>
        ) : null}
        <Campo label="Observação">
          <input className="input" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Garantia, nº de série…" />
        </Campo>
        {eq && (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} /> Em uso
          </label>
        )}
        <Erro>{erro}</Erro>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------ projeto

interface ParteForm {
  id?: string
  chave: string
  nome: string
  arquivo: string
  horas: number | null
  minutos: number | null
  pecas: number | null
  porProduto: number | null
  linhas: LinhaMaterial[]
}

const novaParte = (n: number): ParteForm => ({ chave: crypto.randomUUID(), nome: `Parte ${n}`, arquivo: '', horas: null, minutos: null, pecas: 1, porProduto: 1, linhas: [] })
const nomeDoArquivo = (n: string) => n.replace(/(\.gcode)?\.3mf$/i, '').replace(/[_-]+/g, ' ').trim() || n

function EditorParte({ parte, numero, arquivos, usada, onChange, onRemover }: { parte: ParteForm; numero: number; arquivos: string[]; usada: boolean; onChange: (v: Partial<ParteForm>) => void; onRemover: () => void }) {
  const { b, estoque } = useI3D()
  const custoMesa = parte.linhas.reduce((s, l) => s + (l.material_id ? (estoque.materiais.get(l.material_id)?.custoMedio ?? 0) : (custoMedioFilamentos(b.materiais, estoque) ?? 0)) * (l.quantidade ?? 0), 0)
  const pecas = Math.max(1, parte.pecas ?? 1)
  const opcoesArq = [...new Set([...arquivos, ...(parte.arquivo ? [parte.arquivo] : [])])].map((a) => ({ value: a, label: a }))
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 p-3">
      <div className="flex items-center gap-2">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">{numero}</span>
        <input className="input" value={parte.nome} onChange={(e) => onChange({ nome: e.target.value })} placeholder="Nome da parte (ex.: Base, Tampa, Perna)" aria-label="Nome da parte" />
        <button
          type="button"
          className="icon-btn"
          onClick={() => (usada ? alert('Esta parte já tem impressões registradas e não pode ser excluída.') : onRemover())}
          aria-label="Remover parte"
          title={usada ? 'Já tem impressões registradas' : 'Remover parte'}
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
      {opcoesArq.length > 0 && (
        <Campo label="Arquivo da parte">
          <Selecao value={parte.arquivo} onChange={(v) => onChange({ arquivo: v })} vazio="—" opcoes={opcoesArq} />
        </Campo>
      )}
      <div className="space-y-2">
        <div className="text-xs font-medium text-slate-600">Filamento de uma mesa desta parte</div>
        <EditorMateriais cores="projeto" linhas={parte.linhas} onChange={(l) => onChange({ linhas: l })} materiais={b.materiais} tipos={b.tipos} />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="col-span-2 sm:col-span-1">
          <Campo label="Tempo da mesa">
            <div className="grid grid-cols-2 gap-1.5">
              <CampoNumero valor={parte.horas} onChange={(v) => onChange({ horas: v })} sufixo="h" inteiro />
              <CampoNumero valor={parte.minutos} onChange={(v) => onChange({ minutos: v })} sufixo="min" inteiro />
            </div>
          </Campo>
        </div>
        <Campo label="Saem por mesa">
          <CampoNumero valor={parte.pecas} onChange={(v) => onChange({ pecas: v })} sufixo="un" inteiro />
        </Campo>
        <Campo label="O produto leva">
          <CampoNumero valor={parte.porProduto} onChange={(v) => onChange({ porProduto: v })} sufixo="un" inteiro />
        </Campo>
      </div>
      {custoMesa > 0 && (
        <p className="text-xs text-slate-500">
          {moeda(custoMesa)} por mesa{pecas > 1 ? ` · ${moeda(custoMesa / pecas)} por peça` : ''} · {moeda((custoMesa / pecas) * Math.max(1, parte.porProduto ?? 1))} por produto
        </p>
      )}
    </div>
  )
}

export const LICENCAS = ['Projeto próprio', 'Uso comercial permitido', 'Somente uso pessoal', 'Verificar licença']

function FormProjeto({ projeto, pastaId, onClose }: { projeto?: Projeto; pastaId?: string | null; onClose: () => void }) {
  const { b, estoque } = useI3D()
  const [nome, setNome] = useState(projeto?.nome ?? '')
  const [descricao, setDescricao] = useState(projeto?.descricao ?? '')
  const [horas, setHoras] = useState<number | null>(projeto?.tempo_min ? Math.floor(projeto.tempo_min / 60) : null)
  const [minutos, setMinutos] = useState<number | null>(projeto?.tempo_min ? projeto.tempo_min % 60 : null)
  const [unidades, setUnidades] = useState<number | null>(projeto?.unidades_por_impressao ?? 1)
  const [pos, setPos] = useState<number | null>(projeto?.pos_processo_min ?? null)
  const [preco, setPreco] = useState<number | null>(projeto?.preco_venda ?? null)
  const [origem, setOrigem] = useState(projeto?.origem_url ?? '')
  const [licenca, setLicenca] = useState(projeto?.licenca ?? '')
  const [pastaSel, setPastaSel] = useState(projeto?.pasta_id ?? pastaId ?? '')
  const [ativo, setAtivo] = useState(projeto?.ativo ?? true)
  const [linhas, setLinhas] = useState<LinhaMaterial[]>(() => (projeto ? b.projetoMateriais.filter((m) => m.projeto_id === projeto.id).map((m) => ({ material_id: m.material_id ?? '', quantidade: m.quantidade })) : []))
  const [foto, setFoto] = useState<{ blob: Blob; url: string } | null>(null)
  const [novos, setNovos] = useState<File[]>([])
  const [removidos, setRemovidos] = useState<string[]>([])
  const [lido, setLido] = useState<{ nome: string; info: Info3MF; aplicado: boolean } | null>(null)
  const partesSalvas = projeto ? partesDoProjeto(projeto.id, b) : []
  const [partes, setPartes] = useState<ParteForm[]>(() =>
    partesSalvas.map((x) => ({
      id: x.id,
      chave: x.id,
      nome: x.nome,
      arquivo: x.arquivo_nome ?? '',
      horas: x.tempo_min ? Math.floor(x.tempo_min / 60) : null,
      minutos: x.tempo_min ? x.tempo_min % 60 : null,
      pecas: x.pecas_por_mesa,
      porProduto: x.por_produto,
      linhas: b.projetoMateriais.filter((m) => m.parte_id === x.id).map((m) => ({ material_id: m.material_id ?? '', quantidade: m.quantidade })),
    })),
  )
  const montar = partes.length > 0
  const partesUsadas = new Set(b.impressoes.map((i) => i.parte_id).filter(Boolean) as string[])
  const [varios3mf, setVarios3mf] = useState<{ nome: string; info: Info3MF }[] | null>(null)
  const [avisoPartes, setAvisoPartes] = useState<string | null>(null)
  const { salvando, erro, setErro, rodar } = useEnvio(onClose)
  const refFoto = useRef<HTMLInputElement>(null)
  const refArq = useRef<HTMLInputElement>(null)
  const existentes = projeto ? b.arquivos.filter((a) => a.projeto_id === projeto.id && !removidos.includes(a.id)) : []

  const tempoMin = (horas ?? 0) * 60 + (minutos ?? 0)
  const custo = useMemo(() => {
    if (partes.length) {
      const ps: ProjetoParte[] = partes.map((x, i) => ({ id: x.chave, projeto_id: 'x', nome: x.nome, ordem: i, tempo_min: null, pecas_por_mesa: Math.max(1, x.pecas ?? 1), por_produto: Math.max(1, x.porProduto ?? 1), arquivo_nome: null }))
      const pm = partes.flatMap((x) => x.linhas.filter((l) => l.quantidade).map((l, i) => ({ id: `${x.chave}-${i}`, projeto_id: 'x', material_id: l.material_id || null, quantidade: l.quantidade!, ordem: i, parte_id: x.chave })))
      return custoMaterialProjeto('x', { projetoMateriais: pm, materiais: b.materiais, partes: ps }, estoque)
    }
    const pm = linhas.filter((l) => l.quantidade).map((l, i) => ({ id: String(i), projeto_id: 'x', material_id: l.material_id || null, quantidade: l.quantidade!, ordem: i }))
    return custoMaterialProjeto('x', { projetoMateriais: pm, materiais: b.materiais }, estoque)
  }, [linhas, partes, estoque, b.materiais])
  // projeto de montar: tempo de UM produto (soma das partes)
  const tempoPartes = Math.round(partes.reduce((s, x) => s + (((x.horas ?? 0) * 60 + (x.minutos ?? 0)) / Math.max(1, x.pecas ?? 1)) * Math.max(1, x.porProduto ?? 1), 0))

  function linhasDo3MF(info: Info3MF): LinhaMaterial[] {
    const usados = new Set<string>()
    const filamentos = b.materiais.filter((m) => m.categoria === 'filamento' && m.ativo)
    const tipoDe = (m: Material) => b.tipos.find((t) => t.id === m.tipo_id)?.nome.toLowerCase() ?? ''
    const novasLinhas = info.filamentos.map((f) => {
      // material cadastrado mais parecido: mesmo tipo e cor próxima
      const cand = filamentos
        .filter((m) => !usados.has(m.id))
        .map((m) => ({ m, d: distanciaCor(m.cor_hex, f.cor) + (f.tipo && tipoDe(m) && tipoDe(m) !== f.tipo.toLowerCase() ? 80 : 0) }))
        .sort((x, y) => x.d - y.d)[0]
      const escolha = cand && cand.d < 90 ? cand.m.id : ''
      if (escolha) usados.add(escolha)
      return { material_id: escolha, quantidade: f.gramas }
    })
    return novasLinhas
  }

  function aplicar(info: Info3MF) {
    if (info.minutos) {
      setHoras(Math.floor(info.minutos / 60))
      setMinutos(info.minutos % 60)
    }
    const novasLinhas = linhasDo3MF(info)
    if (novasLinhas.length) setLinhas(novasLinhas)
    if (info.miniatura && !foto && !projeto?.foto) setFoto({ blob: info.miniatura, url: URL.createObjectURL(info.miniatura) })
  }

  async function escolherArquivos(lista: FileList | null) {
    const arqs = [...(lista ?? [])]
    setNovos((n) => [...n, ...arqs])
    const lidos: { nome: string; info: Info3MF }[] = []
    for (const a of arqs) {
      if (!/\.3mf$/i.test(a.name)) continue
      const info = await ler3MF(a)
      if (info) lidos.push({ nome: a.name, info })
    }
    if (!lidos.length) return
    if (montar) return criarPartes(lidos)
    if (lidos.length > 1) return setVarios3mf(lidos)
    const { nome: n3, info } = lidos[0]
    const vazio = linhas.length === 0 && !tempoMin
    setLido({ nome: n3, info, aplicado: vazio })
    if (vazio) aplicar(info)
  }

  /** Uma parte para cada 3MF (preenche primeiro as partes ainda vazias). */
  function criarPartes(lidos: { nome: string; info: Info3MF }[], base: ParteForm[] = partes) {
    const lista = [...base]
    for (const { nome: arq, info } of lidos) {
      const dados: Partial<ParteForm> = {
        nome: nomeDoArquivo(arq),
        arquivo: arq,
        ...(info.fatiado ? { linhas: linhasDo3MF(info), horas: info.minutos ? Math.floor(info.minutos / 60) : null, minutos: info.minutos ? info.minutos % 60 : null } : {}),
      }
      const vazia = lista.findIndex((x) => !x.arquivo && !x.linhas.some((l) => l.quantidade) && !x.horas && !x.minutos)
      if (vazia >= 0) lista[vazia] = { ...lista[vazia], ...dados, nome: /^Parte \d+$/.test(lista[vazia].nome) ? dados.nome! : lista[vazia].nome }
      else lista.push({ ...novaParte(lista.length + 1), ...dados })
    }
    setPartes(lista)
    const semDados = lidos.filter((l) => !l.info.fatiado).length
    setAvisoPartes(`${lidos.length === 1 ? 'Uma parte preenchida' : `${lidos.length} partes preenchidas`} pelos arquivos. Confira o filamento de cada cor.${semDados ? ` ${semDados} ${semDados === 1 ? 'arquivo não está fatiado' : 'arquivos não estão fatiados'}: informe gramas e tempo à mão.` : ''}`)
    if (lidos.find((l) => l.info.miniatura) && !foto && !projeto?.foto) {
      const mini = lidos.find((l) => l.info.miniatura)!.info.miniatura!
      setFoto({ blob: mini, url: URL.createObjectURL(mini) })
    }
  }

  function ligarMontar() {
    const primeira: ParteForm = { ...novaParte(1), horas, minutos, pecas: unidades ?? 1, linhas: linhas.map((l) => ({ ...l })) }
    setPartes([primeira, novaParte(2)])
    setLido(null)
  }

  function desligarMontar() {
    if (partes.some((x) => x.id && partesUsadas.has(x.id))) return setErro('Este projeto já tem impressões de partes: para deixar de ser de montar, exclua essas impressões primeiro.')
    if (!confirm('Deixar de ser um projeto de montar? Fica só o filamento e o tempo da primeira parte.')) return
    const p0 = partes[0]
    setLinhas(p0.linhas)
    setHoras(p0.horas)
    setMinutos(p0.minutos)
    setUnidades(p0.pecas ?? 1)
    setPartes([])
  }

  function enviar(e: FormEvent) {
    e.preventDefault()
    rodar(async () => {
      const p = await salvarI3D(
        'i3d_projetos',
        projeto?.id,
        {
          nome: nome.trim(),
          descricao: vazioParaNull(descricao),
          tempo_min: (montar ? tempoPartes : tempoMin) || null,
          unidades_por_impressao: montar ? 1 : Math.max(1, unidades ?? 1),
          pos_processo_min: pos ?? 0,
          preco_venda: preco,
          origem_url: vazioParaNull(origem),
          licenca: licenca || null,
          pasta_id: pastaSel || null,
          ativo,
        },
        false,
      )
      const pasta = `projetos/${p.id}`
      if (foto) {
        const reduzida = await reduzirFoto(foto.blob)
        const caminho = await enviarArquivo(pasta, reduzida, reduzida.type === 'image/png' ? 'foto.png' : 'foto.jpg')
        if (projeto?.foto) await apagarArquivos([projeto.foto])
        await salvarI3D('i3d_projetos', p.id, { foto: caminho }, false)
      }
      for (const a of novos) {
        const caminho = await enviarArquivo(pasta, a, a.name)
        await salvarI3D('i3d_projeto_arquivos', null, { projeto_id: p.id, nome: a.name, caminho, tamanho: a.size }, false)
      }
      if (removidos.length) {
        const sair = b.arquivos.filter((a) => removidos.includes(a.id))
        await apagarArquivos(sair.map((a) => a.caminho))
        for (const a of sair) await excluirI3D('i3d_projeto_arquivos', a.id)
      }
      // partes: grava/atualiza as do formulário e exclui as removidas
      const idsParte = new Map<string, string>()
      for (const [i, x] of partes.entries()) {
        const salvo = await salvarI3D(
          'i3d_projeto_partes',
          x.id ?? null,
          { projeto_id: p.id, nome: x.nome.trim() || `Parte ${i + 1}`, ordem: i, tempo_min: (x.horas ?? 0) * 60 + (x.minutos ?? 0) || null, pecas_por_mesa: Math.max(1, x.pecas ?? 1), por_produto: Math.max(1, x.porProduto ?? 1), arquivo_nome: x.arquivo || null },
          false,
        )
        idsParte.set(x.chave, salvo.id)
      }
      for (const x of partesSalvas) if (!partes.some((f) => f.id === x.id)) await excluirI3D('i3d_projeto_partes', x.id)
      const materiais = montar
        ? partes.flatMap((x) => x.linhas.filter((l) => (l.quantidade ?? 0) > 0).map((l) => ({ material_id: l.material_id || null, quantidade: l.quantidade!, parte_id: idsParte.get(x.chave)! })))
        : linhas.filter((l) => (l.quantidade ?? 0) > 0).map((l) => ({ material_id: l.material_id || null, quantidade: l.quantidade!, parte_id: null }))
      await substituirFilhos(
        'i3d_projeto_materiais',
        'projeto_id',
        p.id,
        materiais.map((m, i) => ({ ...m, ordem: i })),
      )
      avisarMudanca()
    })
  }

  async function excluirProjeto() {
    if (!projeto) return
    if (b.impressoes.some((i) => i.projeto_id === projeto.id) || b.vendaItens.some((i) => i.projeto_id === projeto.id)) {
      if (confirm('Este projeto já tem impressões ou vendas e não pode ser excluído. Quer arquivá-lo (deixar de mostrar na lista)?')) rodar(() => salvarI3D('i3d_projetos', projeto.id, { ativo: false }))
      return
    }
    if (!confirm('Excluir este projeto e os arquivos dele?')) return
    rodar(async () => {
      await apagarArquivos([...b.arquivos.filter((a) => a.projeto_id === projeto.id).map((a) => a.caminho), ...(projeto.foto ? [projeto.foto] : [])])
      await excluirI3D('i3d_projetos', projeto.id)
    })
  }

  const porUnidade = (v: number) => v / Math.max(1, unidades ?? 1)

  return (
    <Modal titulo={projeto ? 'Editar projeto' : 'Novo projeto'} onClose={onClose} rodape={<Rodape salvando={salvando} onClose={onClose} onExcluir={projeto ? excluirProjeto : undefined} />}>
      <form id="form-i3d" onSubmit={enviar} className="space-y-4">
        <div className="flex items-start gap-3">
          <button type="button" className="relative cursor-pointer" onClick={() => refFoto.current?.click()} aria-label="Escolher foto">
            <Foto caminho={projeto?.foto} local={foto?.url} className="h-20 w-20" />
            <span className="absolute -right-1 -bottom-1 flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-superficie text-slate-600">
              <Camera className="h-3.5 w-3.5" />
            </span>
          </button>
          <input
            ref={refFoto}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) setFoto({ blob: f, url: URL.createObjectURL(f) })
            }}
          />
          <div className="min-w-0 flex-1 space-y-3">
            <Campo label="Nome do projeto">
              <input className="input" required value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Vaso low poly, chaveiro personalizado" />
            </Campo>
          </div>
        </div>
        <Campo label="Descrição (opcional)">
          <textarea className="input min-h-16" value={descricao} onChange={(e) => setDescricao(e.target.value)} />
        </Campo>
        {b.pastas.length > 0 && (
          <Campo label="Pasta">
            <Selecao value={pastaSel} onChange={setPastaSel} vazio="Sem pasta" opcoes={opcoesPastas(b.pastas)} />
          </Campo>
        )}

        {/* arquivos */}
        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-600">Arquivos (STL, 3MF…)</div>
          {[...existentes.map((a) => ({ chave: a.id, nome: a.nome, tamanho: a.tamanho, remover: () => setRemovidos([...removidos, a.id]) })), ...novos.map((a, i) => ({ chave: `n${i}`, nome: a.name, tamanho: a.size, remover: () => setNovos(novos.filter((_, j) => j !== i)) }))].map((a) => (
            <div key={a.chave} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <FileBox className="h-4 w-4 shrink-0 text-slate-500" />
              <span className="min-w-0 flex-1 truncate text-slate-800">{a.nome}</span>
              {a.tamanho ? <span className="text-xs text-slate-400 tabular-nums">{a.tamanho < 1024 * 1024 ? `${Math.max(1, Math.round(a.tamanho / 1024))} KB` : `${(a.tamanho / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`}</span> : null}
              <button type="button" className="icon-btn h-7 w-7" onClick={a.remover} aria-label={`Remover ${a.nome}`}>
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          <button type="button" className="btn-secondary btn-sm" onClick={() => refArq.current?.click()}>
            <Paperclip className="h-3.5 w-3.5" /> Anexar arquivos
          </button>
          <input ref={refArq} type="file" multiple accept=".stl,.3mf,.step,.stp,.obj,.gcode,model/stl,model/3mf,application/octet-stream" className="hidden" onChange={(e) => escolherArquivos(e.target.files).finally(() => (e.target.value = ''))} />
          {lido && (
            <div className="rounded-lg border border-azul-200 bg-azul-50 px-3 py-2 text-sm text-azul-900">
              <div className="flex items-start gap-2">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="min-w-0 flex-1">
                  {lido.info.fatiado ? (
                    <>
                      Li o <b>{lido.nome}</b>: {duracao(lido.info.minutos)} de impressão, {quantidadeTexto(lido.info.gramas ?? 0, 'g')} em {lido.info.filamentos.length} {lido.info.filamentos.length === 1 ? 'cor' : 'cores'}
                      {lido.info.placas > 1 ? ` (${lido.info.placas} placas)` : ''}.
                      <div className="mt-1 flex flex-wrap gap-2">
                        {lido.info.filamentos.map((f, i) => (
                          <span key={i} className="inline-flex items-center gap-1 text-xs">
                            <Cor hex={f.cor} className="h-3 w-3" /> {f.tipo} {quantidadeTexto(f.gramas ?? 0, 'g')}
                          </span>
                        ))}
                      </div>
                    </>
                  ) : (
                    <>
                      O <b>{lido.nome}</b> não está fatiado, então não traz o peso nem o tempo. Para preencher sozinho, no Bambu Studio/Orca use “Exportar arquivo de placa fatiada (.gcode.3mf)”.
                    </>
                  )}
                  {lido.info.fatiado && !lido.aplicado && (
                    <button
                      type="button"
                      className="btn-primary btn-sm mt-2"
                      onClick={() => {
                        aplicar(lido.info)
                        setLido({ ...lido, aplicado: true })
                      }}
                    >
                      Preencher cores, gramas e tempo
                    </button>
                  )}
                  {lido.aplicado && lido.info.fatiado && <div className="mt-1 text-xs">Preenchido. Confira se cada cor ficou com o filamento certo.</div>}
                </div>
              </div>
            </div>
          )}
        </div>

        {varios3mf && !montar && (
          <div className="rounded-lg border border-azul-200 bg-azul-50 px-3 py-2 text-sm text-azul-900">
            <div className="flex items-start gap-2">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1">
                Você anexou {varios3mf.length} arquivos 3MF. É um projeto de montar, com uma parte em cada arquivo?
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn-primary btn-sm"
                    onClick={() => {
                      criarPartes(varios3mf, [])
                      setVarios3mf(null)
                    }}
                  >
                    Sim, criar uma parte para cada arquivo
                  </button>
                  <button type="button" className="btn-ghost btn-sm" onClick={() => setVarios3mf(null)}>
                    Não
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        <label className="flex items-start gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-700">
          <input type="checkbox" className="mt-0.5" checked={montar} onChange={(e) => (e.target.checked ? ligarMontar() : desligarMontar())} />
          <span>
            <b className="font-medium text-slate-900">É de montar</b>
            <span className="block text-xs text-slate-500">Várias partes impressas separadas (cada uma com seu arquivo, filamento e tempo). O produto fica pronto no estoque quando há todas as partes.</span>
          </span>
        </label>

        {montar ? (
          <div className="space-y-3">
            {avisoPartes && <p className="rounded-lg bg-azul-50 px-3 py-2 text-xs text-azul-900">{avisoPartes}</p>}
            {partes.map((x, i) => (
              <EditorParte
                key={x.chave}
                parte={x}
                numero={i + 1}
                arquivos={[...existentes.map((a) => a.nome), ...novos.map((a) => a.name)]}
                usada={!!x.id && partesUsadas.has(x.id)}
                onChange={(v) => setPartes(partes.map((y) => (y.chave === x.chave ? { ...y, ...v } : y)))}
                onRemover={() => setPartes(partes.filter((y) => y.chave !== x.chave))}
              />
            ))}
            <button type="button" className="btn-secondary btn-sm" onClick={() => setPartes([...partes, novaParte(partes.length + 1)])}>
              <Plus className="h-3.5 w-3.5" /> Adicionar parte
            </button>
            <p className="text-xs text-slate-500">Dica: anexe um 3MF fatiado de cada parte e eu crio as partes com cores, gramas e tempo.</p>
          </div>
        ) : (
        <>
        {/* filamento */}
        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-600">Filamento por impressão (gramas de cada cor)</div>
          <EditorMateriais
            cores="projeto"
            linhas={linhas}
            onChange={setLinhas}
            materiais={b.materiais}
            tipos={b.tipos}
            extra={(l) => {
              if (!l.quantidade) return null
              if (!l.material_id) {
                const media = custoMedioFilamentos(b.materiais, estoque)
                return media ? `≈ ${moeda(media * l.quantidade)} (custo médio do filamento em estoque)` : null
              }
              const cm = estoque.materiais.get(l.material_id)?.custoMedio
              return cm ? `${moeda(cm * l.quantidade)} (custo médio ${moeda(cm * 1000)}/kg)` : 'sem compra registrada'
            }}
          />
        </div>

        <Grade>
          <Campo label="Tempo de impressão">
            <div className="grid grid-cols-2 gap-2">
              <CampoNumero valor={horas} onChange={setHoras} sufixo="h" inteiro />
              <CampoNumero valor={minutos} onChange={setMinutos} sufixo="min" inteiro />
            </div>
          </Campo>
          <Campo label="Peças por impressão" dica="Quantas saem de uma vez na mesa.">
            <CampoNumero valor={unidades} onChange={setUnidades} sufixo="un" inteiro />
          </Campo>
        </Grade>
        </>
        )}

        <Grade>
          <Campo label={montar ? 'Acabamento e montagem por produto' : 'Acabamento por peça'} dica="Tempo seu para tirar suportes, lixar, montar.">
            <CampoNumero valor={pos} onChange={setPos} sufixo="min" inteiro />
          </Campo>
          <Campo label={montar ? 'Preço de venda (por produto)' : 'Preço de venda (por peça)'} dica="Opcional. Use a Precificação para calcular.">
            <CampoValor valor={preco} onChange={setPreco} />
          </Campo>
        </Grade>

        <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
          Custo de material: <b className="text-slate-900">{moeda(custo.porImpressao)}</b> {montar ? 'por produto montado' : 'por impressão'}
          {montar && tempoPartes > 0 && <> · {duracao(tempoPartes)} de impressora por produto</>}
          {!montar && (unidades ?? 1) > 1 && (
            <>
              {' '}
              · <b className="text-slate-900">{moeda(porUnidade(custo.porImpressao))}</b> por peça
            </>
          )}
          {!custo.completo && (montar ? partes.some((x) => x.linhas.some((l) => l.material_id)) : linhas.some((l) => l.material_id)) && <span className="block text-xs text-amber-700">Algum material ainda não tem compra registrada: o custo está incompleto.</span>}
        </div>

        <Grade>
          <Campo label="Link do modelo (opcional)">
            <input className="input" type="url" value={origem} onChange={(e) => setOrigem(e.target.value)} placeholder="MakerWorld, Printables, Thingiverse…" />
          </Campo>
          <Campo label="Licença" dica="Muitos modelos gratuitos não permitem venda.">
            <Selecao value={licenca} onChange={setLicenca} vazio="Não informada" opcoes={LICENCAS.map((l) => ({ value: l, label: l }))} />
          </Campo>
        </Grade>
        {projeto && (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} /> Projeto ativo (aparece nas listas)
          </label>
        )}
        <Erro>{erro}</Erro>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------ impressão (produção)

function FormImpressao({ impressao, projetoId, onClose }: { impressao?: Impressao; projetoId?: string; onClose: () => void }) {
  const { b, estoque } = useI3D()
  const projetos = porId(b.projetos)
  const impressoras = b.equipamentos.filter((e) => e.tipo === 'impressora' && (e.ativo || e.id === impressao?.equipamento_id))
  const [data, setData] = useState(impressao?.data ?? hoje())
  const [projeto, setProjeto] = useState(impressao?.projeto_id ?? projetoId ?? '')
  const [equip, setEquip] = useState(impressao?.equipamento_id ?? impressoras[0]?.id ?? '')
  const [placas, setPlacas] = useState<number | null>(impressao?.placas ?? 1)
  const tiposAtivos = b.tiposImpressao.filter((t) => t.ativo || t.id === impressao?.tipo_id)
  const [tipoId, setTipoId] = useState(() => (impressao ? tipoImpressao(impressao, b.tiposImpressao).id : (b.tiposImpressao.find((t) => t.chave === 'ok')?.id ?? b.tiposImpressao[0]?.id ?? '')))
  const tipo = tipoImpressao({ tipo_id: tipoId || null, resultado: tipoId ? null : 'ok' }, b.tiposImpressao)
  const [novoTipo, setNovoTipo] = useState(false)
  const [qtd, setQtd] = useState<number | null>(impressao?.quantidade ?? null)
  const [tempo, setTempo] = useState<number | null>(impressao?.tempo_min ?? null)
  const [obs, setObs] = useState(impressao?.observacao ?? '')
  const [linhas, setLinhas] = useState<LinhaMaterial[] | null>(() => (impressao ? b.impressaoMateriais.filter((m) => m.impressao_id === impressao.id).map((m) => ({ material_id: m.material_id, quantidade: m.quantidade })) : null))
  const [parteId, setParteId] = useState(impressao?.parte_id ?? '')
  const { salvando, erro, setErro, rodar } = useEnvio(onClose)

  const p = projetos.get(projeto)
  const partes = projeto ? partesDoProjeto(projeto, b) : []
  const parte = partes.find((x) => x.id === parteId)
  const interno = !tipo.vende && tipo.chave !== 'falha'
  const n = Math.max(1, placas ?? 1)
  // enquanto não mexer, o consumo segue o projeto × nº de impressões
  // projeto de montar: uma parte (mesas dela) ou todas as partes (produtos completos)
  const fatorDe = (parteDaLinha: string | null | undefined) => {
    if (!partes.length) return 1
    if (parte) return parteDaLinha === parte.id ? 1 : 0
    const x = partes.find((y) => y.id === parteDaLinha)
    return x ? x.por_produto / (x.pecas_por_mesa || 1) : 0
  }
  const padrao: LinhaMaterial[] = b.projetoMateriais
    .filter((m) => m.projeto_id === projeto && fatorDe(m.parte_id) > 0)
    .map((m) => ({ material_id: m.material_id ?? '', quantidade: Math.round(m.quantidade * fatorDe(m.parte_id) * n * 100) / 100 }))
  const consumo = linhas ?? (projeto ? padrao : [{ material_id: '', quantidade: null }])
  const semPecas = tipo.chave === 'falha' || tipo.chave === 'teste'
  const qtdFinal = qtd ?? (semPecas || !p ? 0 : parte ? parte.pecas_por_mesa * n : (p.unidades_por_impressao ?? 1) * n)
  const tempoBase = parte ? parte.tempo_min : p?.tempo_min
  const tempoFinal = tempo ?? (tempoBase ? tempoBase * n : null)
  const custo = consumo.reduce((s, l) => s + (estoque.materiais.get(l.material_id)?.custoMedio ?? 0) * (l.quantidade ?? 0), 0)
  const mats = porId(b.materiais)
  const faltando = consumo.filter((l) => {
    const pos = estoque.materiais.get(l.material_id)
    const ja = impressao ? b.impressaoMateriais.filter((m) => m.impressao_id === impressao.id && m.material_id === l.material_id).reduce((s, m) => s + m.quantidade, 0) : 0
    return l.material_id && (pos?.saldo ?? 0) + ja < (l.quantidade ?? 0)
  })

  function enviar(e: FormEvent) {
    e.preventDefault()
    if (!projeto && !interno) return setErro('Escolha o projeto.')
    if (!projeto && !obs.trim()) return setErro('Sem projeto, descreva o que foi impresso.')
    const validas = consumo.filter((l) => l.material_id && (l.quantidade ?? 0) > 0)
    if (interno && !validas.length) return setErro('Informe o filamento gasto: é ele que vira custo.')
    const semFilamento = consumo.findIndex((l) => !l.material_id && (l.quantidade ?? 0) > 0)
    if (semFilamento >= 0) return setErro(`Escolha o filamento usado na Cor ${consumo.slice(0, semFilamento + 1).filter((l) => !l.material_id || b.materiais.find((m) => m.id === l.material_id)?.categoria === 'filamento').length}.`)
    rodar(async () => {
      const i = await salvarI3D(
        'i3d_impressoes',
        impressao?.id,
        { data, projeto_id: projeto || null, parte_id: (partes.length && parteId) || null, equipamento_id: equip || null, placas: n, quantidade: qtdFinal, tipo_id: tipo.id || null, resultado: tipo.chave ?? 'outro', tempo_min: tempoFinal, observacao: vazioParaNull(obs) },
        false,
      )
      await substituirFilhos('i3d_impressao_materiais', 'impressao_id', i.id, validas.map((l) => ({ material_id: l.material_id, quantidade: l.quantidade! })))
      avisarMudanca()
    })
  }

  return (
    <>
    <Modal
      titulo={impressao ? 'Editar impressão' : 'Registrar impressão'}
      onClose={onClose}
      rodape={<Rodape salvando={salvando} onClose={onClose} onExcluir={impressao ? () => confirm('Excluir esta impressão? O material volta para o estoque.') && rodar(() => excluirI3D('i3d_impressoes', impressao.id)) : undefined} />}
    >
      <form id="form-i3d" onSubmit={enviar} className="space-y-4">
        <Grade>
          <Campo label="Projeto">
            <Selecao
              value={projeto}
              onChange={(v) => {
                setProjeto(v)
                setParteId('')
                setLinhas(null)
                setTempo(null)
                setQtd(null)
              }}
              vazio={interno ? 'Sem projeto (descreva abaixo)' : 'Escolha…'}
              opcoes={b.projetos.filter((x) => x.ativo || x.id === projeto).map((x) => ({ value: x.id, label: x.nome }))}
            />
          </Campo>
          <Campo label="Data da impressão">
            <input type="date" className="input" required value={data} onChange={(e) => setData(e.target.value)} />
          </Campo>
        </Grade>
        {partes.length > 0 && (
          <Campo label="Parte impressa" dica={parte ? `Vai para o estoque de partes; o produto fica pronto quando houver todas as partes.` : 'Todas as partes de uma vez: conta como produtos completos.'}>
            <Selecao
              value={parteId}
              onChange={(v) => {
                setParteId(v)
                setLinhas(null)
                setTempo(null)
                setQtd(null)
              }}
              vazio="Todas as partes (produto completo)"
              opcoes={partes.map((x) => ({ value: x.id, label: `${x.nome}${x.pecas_por_mesa > 1 ? ` · ${x.pecas_por_mesa} por mesa` : ''}` }))}
            />
          </Campo>
        )}
        <div>
          <div className="mb-1.5 text-xs font-medium text-slate-600">O que foi essa impressão</div>
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-0.5 sm:grid-cols-3">
            {tiposAtivos.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTipoId(t.id)
                  setQtd(null)
                }}
                className={`cursor-pointer rounded-md px-2 py-1.5 text-sm font-medium transition-colors ${tipo.id === t.id ? `bg-superficie shadow-sm ring-1 ring-slate-200 ${corTipo(t)}` : 'text-slate-500 hover:text-slate-800'}`}
              >
                {t.nome}
              </button>
            ))}
            <button type="button" onClick={() => setNovoTipo(true)} className="cursor-pointer rounded-md px-2 py-1.5 text-sm font-medium text-azul-700 hover:bg-superficie">
              + Novo tipo
            </button>
          </div>
        </div>
        <Grade>
          <Campo label="Quantas impressões (mesas)">
            <CampoNumero
              valor={placas}
              onChange={(v) => {
                setPlacas(v)
                setLinhas(null)
                setTempo(null)
                setQtd(null)
              }}
              inteiro
              sufixo="×"
            />
          </Campo>
          {tipo.chave !== 'teste' && (
            <Campo label={parte ? `${tipo.chave === 'falha' ? 'Aproveitadas' : 'Boas'}: ${parte.nome}` : partes.length && tipo.vende ? 'Produtos completos' : tipo.chave === 'falha' ? 'Peças aproveitadas' : tipo.vende ? 'Peças boas' : 'Peças'}>
              <CampoNumero valor={qtdFinal} onChange={setQtd} inteiro sufixo="un" />
            </Campo>
          )}
          <Campo label="Tempo total">
            <CampoNumero valor={tempoFinal} onChange={setTempo} inteiro sufixo="min" />
          </Campo>
          {impressoras.length > 0 && (
            <Campo label="Impressora">
              <Selecao value={equip} onChange={setEquip} vazio="—" opcoes={impressoras.map((x) => ({ value: x.id, label: x.nome }))} />
            </Campo>
          )}
        </Grade>
        {(projeto || interno) && (
          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-600">Filamento gasto (sai do estoque)</div>
            <EditorMateriais cores="impressao" linhas={consumo} onChange={setLinhas} materiais={b.materiais} tipos={b.tipos} />
          </div>
        )}
        {faltando.length > 0 && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Estoque insuficiente de {faltando.map((l) => mats.get(l.material_id)?.nome).join(', ')}. Dá para salvar, mas lance a compra para o custo ficar certo.
          </p>
        )}
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
          Custo de material (estimado): <b className="text-slate-900">{moeda(custo)}</b>
          {qtdFinal > 0 && tipo.vende && <> · {moeda(custo / qtdFinal)} por peça</>}
          <span className="block text-xs">{efeitoTipo(tipo)}</span>
        </div>
        <Campo label={!projeto && interno ? 'O que foi impresso' : 'Observação'}>
          <input
            className="input"
            value={obs}
            onChange={(e) => setObs(e.target.value)}
            placeholder={tipo.chave === 'teste' ? 'Ex.: cubo de calibração, teste de cor' : tipo.chave === 'uso_proprio' ? 'Ex.: suporte de carretel, organizador da bancada' : tipo.chave === 'falha' ? 'Ex.: soltou da mesa, entupiu o bico' : tipo.vende ? '' : 'Ex.: presente de aniversário para…'}
          />
        </Campo>
        <Erro>{erro}</Erro>
      </form>
    </Modal>
      {novoTipo && <FormTipoImpressao onClose={() => setNovoTipo(false)} onCriado={(id) => setTipoId(id)} />}
    </>
  )
}

// ------------------------------------------------------------------ venda

interface LinhaVenda {
  /** "p:<projeto>" ou "k:<kit>" */
  item: string
  quantidade: number | null
  preco: number | null
}

function FormVenda({ venda, projetoId, kitId, onClose }: { venda?: Venda; projetoId?: string; kitId?: string; onClose: () => void }) {
  const { b, estoque, produtos } = useI3D()
  const projetos = porId(b.projetos)
  const kits = porId(b.kits)
  const precoDe = (item: string) => (item.startsWith('k:') ? kits.get(item.slice(2))?.preco_venda : projetos.get(item.slice(2))?.preco_venda) ?? null
  const inicial = kitId ? `k:${kitId}` : projetoId ? `p:${projetoId}` : ''
  const canais = b.canais.filter((c) => c.ativo || c.id === venda?.canal_id)
  const [data, setData] = useState(venda?.data ?? hoje())
  const [canalId, setCanalId] = useState(venda?.canal_id ?? canais[0]?.id ?? '')
  const [cliente, setCliente] = useState(venda?.cliente ?? '')
  const [linhas, setLinhas] = useState<LinhaVenda[]>(() =>
    venda
      ? b.vendaItens.filter((i) => i.venda_id === venda.id).map((i) => ({ item: i.kit_id ? `k:${i.kit_id}` : `p:${i.projeto_id}`, quantidade: i.quantidade, preco: i.preco_unitario }))
      : [{ item: inicial, quantidade: 1, preco: inicial ? precoDe(inicial) : null }],
  )
  const [freteCobrado, setFreteCobrado] = useState<number | null>(venda?.frete_cobrado ?? null)
  const [desconto, setDesconto] = useState<number | null>(venda?.desconto ?? null)
  const [taxas, setTaxas] = useState<number | null>(venda?.taxas ?? null)
  const [impostos, setImpostos] = useState<number | null>(venda?.impostos ?? null)
  const [fretePago, setFretePago] = useState<number | null>(venda?.frete_pago ?? null)
  const [obs, setObs] = useState(venda?.observacao ?? '')
  const { salvando, erro, setErro, rodar } = useEnvio(onClose)

  const canal: Canal | undefined = canais.find((c) => c.id === canalId)
  const marketplace = canal?.tipo === 'marketplace'
  const subtotal = linhas.reduce((s, l) => s + (l.quantidade ?? 0) * (l.preco ?? 0), 0)
  // tarifa fixa do marketplace é por item do anúncio (um kit conta como 1)
  const pecas = linhas.reduce((s, l) => s + (l.quantidade ?? 0), 0)
  // sugestões pelo cadastro do canal (você pode corrigir com o valor real do repasse)
  const taxasSug = canal ? Math.round((subtotal * (canal.comissao_pct + canal.anuncio_pct) / 100 + canal.tarifa_fixa * pecas) * 100) / 100 : 0
  const impostosSug = canal ? Math.round(((subtotal + (freteCobrado ?? 0)) * canal.imposto_pct) / 100 * 100) / 100 : 0
  const taxasFinal = taxas ?? (marketplace ? taxasSug : 0)
  const impostosFinal = impostos ?? impostosSug
  const custoUnit = (item: string) =>
    !item ? 0 : item.startsWith('k:') ? resumoKit(item.slice(2), b, estoque, produtos).custo : custoPecaProjeto(item.slice(2), b, estoque, produtos)
  const custoEst = linhas.reduce((s, l) => s + custoUnit(l.item) * (l.quantidade ?? 0), 0)
  const liquido = subtotal + (freteCobrado ?? 0) - (desconto ?? 0) - taxasFinal - impostosFinal - (fretePago ?? 0)
  const mudar = (i: number, p: Partial<LinhaVenda>) => setLinhas(linhas.map((l, j) => (j === i ? { ...l, ...p } : l)))

  function enviar(e: FormEvent) {
    e.preventDefault()
    const validas = linhas.filter((l) => l.item && (l.quantidade ?? 0) > 0)
    if (!canalId) return setErro('Escolha o canal de venda.')
    if (!validas.length) return setErro('Informe ao menos uma peça vendida.')
    rodar(async () => {
      const v = await salvarI3D(
        'i3d_vendas',
        venda?.id,
        { data, canal_id: canalId, cliente: vazioParaNull(cliente), frete_cobrado: freteCobrado ?? 0, desconto: desconto ?? 0, taxas: taxasFinal, impostos: impostosFinal, frete_pago: fretePago ?? 0, observacao: vazioParaNull(obs) },
        false,
      )
      await substituirFilhos('i3d_venda_itens', 'venda_id', v.id, validas.map((l) => ({
          projeto_id: l.item.startsWith('p:') ? l.item.slice(2) : null,
          kit_id: l.item.startsWith('k:') ? l.item.slice(2) : null,
          quantidade: Math.round(l.quantidade!),
          preco_unitario: l.preco ?? 0,
        })),
      )
      avisarMudanca()
    })
  }

  return (
    <Modal
      titulo={venda ? 'Editar venda' : 'Nova venda'}
      onClose={onClose}
      rodape={<Rodape salvando={salvando} onClose={onClose} onExcluir={venda ? () => confirm('Excluir esta venda? As peças voltam ao estoque.') && rodar(() => excluirI3D('i3d_vendas', venda.id)) : undefined} />}
    >
      <form id="form-i3d" onSubmit={enviar} className="space-y-4">
        <Grade>
          <Campo label="Data da venda">
            <input type="date" className="input" required value={data} onChange={(e) => setData(e.target.value)} />
          </Campo>
          <Campo label="Canal">
            <Selecao value={canalId} onChange={setCanalId} opcoes={canais.map((c) => ({ value: c.id, label: c.nome }))} />
          </Campo>
        </Grade>
        <Campo label="Cliente (opcional)">
          <input className="input" value={cliente} onChange={(e) => setCliente(e.target.value)} />
        </Campo>
        <div className="space-y-3">
          <div className="text-xs font-medium text-slate-600">O que foi vendido</div>
          {linhas.map((l, i) => {
            const ehKit = l.item.startsWith('k:')
            const pos = !ehKit && l.item ? produtos.projetos.get(l.item.slice(2)) : undefined
            const rk = ehKit ? resumoKit(l.item.slice(2), b, estoque, produtos) : null
            const ativosP = b.projetos.filter((x) => x.ativo || `p:${x.id}` === l.item)
            const ativosK = b.kits.filter((x) => x.ativo || `k:${x.id}` === l.item)
            return (
              <div key={i} className="space-y-2 rounded-lg border border-slate-200 p-3">
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <Selecao
                      value={l.item}
                      onChange={(v) => mudar(i, { item: v, preco: l.preco ?? precoDe(v) })}
                      vazio="Escolha o projeto ou kit…"
                      opcoes={[...ativosK.map((x) => ({ value: `k:${x.id}`, label: `Kit: ${x.nome}` })), ...ativosP.map((x) => ({ value: `p:${x.id}`, label: x.nome }))]}
                    />
                  </div>
                  {linhas.length > 1 && (
                    <button type="button" className="icon-btn" onClick={() => setLinhas(linhas.filter((_, j) => j !== i))} aria-label="Remover">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Campo label="Quantidade">
                    <CampoNumero valor={l.quantidade} onChange={(v) => mudar(i, { quantidade: v })} inteiro sufixo="un" />
                  </Campo>
                  <Campo label={ehKit ? 'Preço por kit' : 'Preço por peça'}>
                    <CampoValor valor={l.preco} onChange={(v) => mudar(i, { preco: v })} />
                  </Campo>
                </div>
                {l.item && !ehKit && (
                  <div className="text-xs text-slate-500">
                    Em estoque: {pos?.saldo ?? 0} un{pos?.custoMedio ? ` · custo médio ${moeda(pos.custoMedio)}/un` : ''}
                  </div>
                )}
                {rk && (
                  <div className="text-xs text-slate-500">
                    {rk.itens.map((k) => `${k.quantidade}× ${projetos.get(k.projeto_id)?.nome ?? '—'}`).join(' + ')} · dá para montar {rk.montaveis} {rk.montaveis === 1 ? 'kit' : 'kits'} · custo {moeda(rk.custo)}/kit
                  </div>
                )}
              </div>
            )
          })}
          <button type="button" className="btn-secondary btn-sm" onClick={() => setLinhas([...linhas, { item: '', quantidade: 1, preco: null }])}>
            <Plus className="h-3.5 w-3.5" /> Outro item
          </button>
        </div>
        <Grade>
          <Campo label="Frete cobrado do cliente">
            <CampoValor valor={freteCobrado} onChange={setFreteCobrado} />
          </Campo>
          <Campo label="Desconto dado">
            <CampoValor valor={desconto} onChange={setDesconto} />
          </Campo>
        </Grade>
        <details className="rounded-lg border border-slate-200 px-3 py-2" open={marketplace || Boolean(venda?.taxas || venda?.impostos || venda?.frete_pago)}>
          <summary className="cursor-pointer text-sm font-medium text-slate-700">Taxas, impostos e frete pago</summary>
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Campo label="Comissão e tarifas do marketplace" dica={marketplace && taxas === null ? `Sugerido pelo cadastro do canal: ${moeda(taxasSug)}` : undefined}>
              <CampoValor valor={taxasFinal} onChange={setTaxas} />
            </Campo>
            <Campo label="Impostos sobre a venda" dica={canal?.imposto_pct ? `${canal.imposto_pct}% do canal` : 'Ex.: DAS do Simples, se vender com CNPJ.'}>
              <CampoValor valor={impostosFinal} onChange={setImpostos} />
            </Campo>
            <Campo label="Frete pago por você">
              <CampoValor valor={fretePago} onChange={setFretePago} />
            </Campo>
          </div>
        </details>
        <Campo label="Observação">
          <input className="input" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Nº do pedido, forma de pagamento…" />
        </Campo>
        <div className="space-y-1 rounded-lg bg-slate-50 px-3 py-2 text-sm">
          <div className="flex justify-between text-slate-600">
            <span>Você recebe (líquido)</span>
            <b className="text-slate-900 tabular-nums">{moeda(liquido)}</b>
          </div>
          <div className="flex justify-between text-slate-600">
            <span>Custo das peças (estimado)</span>
            <span className="tabular-nums">{moeda(custoEst)}</span>
          </div>
          <div className="flex justify-between font-medium">
            <span>Lucro da venda</span>
            <span className={`tabular-nums ${liquido - custoEst >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{moeda(liquido - custoEst)}</span>
          </div>
        </div>
        <Erro>{erro}</Erro>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------ despesa geral

function FormDespesa({ despesa, onClose }: { despesa?: Despesa; onClose: () => void }) {
  const { b } = useI3D()
  const [data, setData] = useState(despesa?.data ?? hoje())
  const [tipo, setTipo] = useState(despesa?.tipo_id ?? b.tiposDespesa[0]?.id ?? '')
  const [novoTipo, setNovoTipo] = useState<string | null>(null)
  const [descricao, setDescricao] = useState(despesa?.descricao ?? '')
  const [valor, setValor] = useState<number | null>(despesa?.valor ?? null)
  const [canal, setCanal] = useState(despesa?.canal_id ?? '')
  const [obs, setObs] = useState(despesa?.observacao ?? '')
  const { salvando, erro, setErro, rodar } = useEnvio(onClose)

  function enviar(e: FormEvent) {
    e.preventDefault()
    if (!valor) return setErro('Informe o valor.')
    rodar(async () => {
      let t = tipo
      if (novoTipo?.trim()) t = (await salvarI3D('i3d_tipos_despesa', null, { nome: novoTipo.trim() }, false)).id
      const nomeTipo = b.tiposDespesa.find((x) => x.id === t)?.nome ?? novoTipo ?? ''
      await salvarI3D('i3d_despesas', despesa?.id, { data, tipo_id: t, descricao: descricao.trim() || nomeTipo, valor, canal_id: canal || null, observacao: vazioParaNull(obs) })
    })
  }

  return (
    <Modal
      titulo={despesa ? 'Editar despesa' : 'Nova despesa'}
      onClose={onClose}
      rodape={<Rodape salvando={salvando} onClose={onClose} onExcluir={despesa ? () => confirm('Excluir esta despesa?') && rodar(() => excluirI3D('i3d_despesas', despesa.id)) : undefined} />}
    >
      <form id="form-i3d" onSubmit={enviar} className="space-y-4">
        <Grade>
          <Campo label="Tipo de despesa">
            {novoTipo === null ? (
              <Selecao value={tipo} onChange={(v) => (v === '+novo' ? setNovoTipo('') : setTipo(v))} opcoes={[...b.tiposDespesa.map((t) => ({ value: t.id, label: t.nome })), { value: '+novo', label: '+ Novo tipo…' }]} />
            ) : (
              <input className="input" autoFocus placeholder="Nome do tipo" value={novoTipo} onChange={(e) => setNovoTipo(e.target.value)} />
            )}
          </Campo>
          <Campo label="Data">
            <input type="date" className="input" required value={data} onChange={(e) => setData(e.target.value)} />
          </Campo>
          <Campo label="Valor">
            <CampoValor valor={valor} onChange={setValor} autoFocus={!despesa} />
          </Campo>
          <Campo label="Canal (opcional)" dica="Para ver o custo de cada marketplace.">
            <Selecao value={canal} onChange={setCanal} vazio="Geral" opcoes={b.canais.map((c) => ({ value: c.id, label: c.nome }))} />
          </Campo>
        </Grade>
        <Campo label="Descrição">
          <input className="input" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: Shopee Ads dezembro, caixas 15×15" />
        </Campo>
        <Campo label="Observação">
          <input className="input" value={obs} onChange={(e) => setObs(e.target.value)} />
        </Campo>
        <Erro>{erro}</Erro>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------ kit

interface LinhaKit {
  projeto_id: string
  quantidade: number | null
}

function FormKit({ kit, onClose }: { kit?: Kit; onClose: () => void }) {
  const { b, estoque, produtos } = useI3D()
  const [nome, setNome] = useState(kit?.nome ?? '')
  const [descricao, setDescricao] = useState(kit?.descricao ?? '')
  const [preco, setPreco] = useState<number | null>(kit?.preco_venda ?? null)
  const [ativo, setAtivo] = useState(kit?.ativo ?? true)
  const [linhas, setLinhas] = useState<LinhaKit[]>(() =>
    kit ? b.kitItens.filter((k) => k.kit_id === kit.id).map((k) => ({ projeto_id: k.projeto_id, quantidade: k.quantidade })) : [{ projeto_id: '', quantidade: 1 }, { projeto_id: '', quantidade: 1 }],
  )
  const [foto, setFoto] = useState<{ blob: Blob; url: string } | null>(null)
  const refFoto = useRef<HTMLInputElement>(null)
  const { salvando, erro, setErro, rodar } = useEnvio(onClose)
  const mudar = (i: number, p: Partial<LinhaKit>) => setLinhas(linhas.map((l, j) => (j === i ? { ...l, ...p } : l)))
  const validas = linhas.filter((l) => l.projeto_id && (l.quantidade ?? 0) > 0)
  const custo = validas.reduce((s, l) => s + custoPecaProjeto(l.projeto_id, b, estoque, produtos) * (l.quantidade ?? 0), 0)
  const opcoes = b.projetos.filter((p) => p.ativo || linhas.some((l) => l.projeto_id === p.id)).map((p) => ({ value: p.id, label: p.nome }))
  // preço dos componentes vendidos separados, para comparar
  const separado = validas.reduce((s, l) => s + (b.projetos.find((p) => p.id === l.projeto_id)?.preco_venda ?? 0) * (l.quantidade ?? 0), 0)

  function enviar(e: FormEvent) {
    e.preventDefault()
    if (!validas.length) return setErro('Escolha ao menos um projeto para o kit.')
    rodar(async () => {
      const k = await salvarI3D('i3d_kits', kit?.id, { nome: nome.trim(), descricao: vazioParaNull(descricao), preco_venda: preco, ativo }, false)
      if (foto) {
        const reduzida = await reduzirFoto(foto.blob)
        const caminho = await enviarArquivo(`kits/${k.id}`, reduzida, 'foto.jpg')
        if (kit?.foto) await apagarArquivos([kit.foto])
        await salvarI3D('i3d_kits', k.id, { foto: caminho }, false)
      }
      await substituirFilhos('i3d_kit_itens', 'kit_id', k.id, validas.map((l, i) => ({ projeto_id: l.projeto_id, quantidade: Math.round(l.quantidade!), ordem: i })))
      avisarMudanca()
    })
  }

  async function excluirKit() {
    if (!kit) return
    if (b.vendaItens.some((i) => i.kit_id === kit.id)) {
      if (confirm('Este kit já tem vendas e não pode ser excluído. Quer arquivá-lo?')) rodar(() => salvarI3D('i3d_kits', kit.id, { ativo: false }))
      return
    }
    if (!confirm('Excluir este kit? Os projetos continuam cadastrados.')) return
    rodar(async () => {
      if (kit.foto) await apagarArquivos([kit.foto])
      await excluirI3D('i3d_kits', kit.id)
    })
  }

  return (
    <Modal titulo={kit ? 'Editar kit' : 'Novo kit'} onClose={onClose} rodape={<Rodape salvando={salvando} onClose={onClose} onExcluir={kit ? excluirKit : undefined} />}>
      <form id="form-i3d" onSubmit={enviar} className="space-y-4">
        <div className="flex items-start gap-3">
          <button type="button" className="relative cursor-pointer" onClick={() => refFoto.current?.click()} aria-label="Escolher foto">
            <Foto caminho={kit?.foto} local={foto?.url} className="h-20 w-20" />
            <span className="absolute -right-1 -bottom-1 flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-superficie text-slate-600">
              <Camera className="h-3.5 w-3.5" />
            </span>
          </button>
          <input
            ref={refFoto}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) setFoto({ blob: f, url: URL.createObjectURL(f) })
            }}
          />
          <div className="min-w-0 flex-1">
            <Campo label="Nome do kit">
              <input className="input" required value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Kit vaso + pratinho" />
            </Campo>
          </div>
        </div>
        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-600">Projetos que formam o kit</div>
          {linhas.map((l, i) => (
            <div key={i} className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <Selecao value={l.projeto_id} onChange={(v) => mudar(i, { projeto_id: v })} vazio="Escolha o projeto…" opcoes={opcoes} />
              </div>
              <div className="w-24 shrink-0">
                <CampoNumero valor={l.quantidade} onChange={(v) => mudar(i, { quantidade: v })} inteiro sufixo="un" />
              </div>
              <button type="button" className="icon-btn" onClick={() => setLinhas(linhas.filter((_, j) => j !== i))} aria-label="Remover">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          <button type="button" className="btn-secondary btn-sm" onClick={() => setLinhas([...linhas, { projeto_id: '', quantidade: 1 }])}>
            <Plus className="h-3.5 w-3.5" /> Outro projeto
          </button>
          {!b.projetos.length && <p className="text-xs text-slate-500">Cadastre os projetos primeiro; o kit é montado com eles.</p>}
        </div>
        <Campo label="Preço de venda do kit" dica={separado > 0 ? `Vendidos separados: ${moeda(separado)}` : 'Use a Precificação para calcular.'}>
          <CampoValor valor={preco} onChange={setPreco} />
        </Campo>
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
          Custo de material do kit: <b className="text-slate-900">{moeda(custo)}</b>
          {preco ? (
            <>
              {' '}
              · margem sobre o material <b className="text-slate-900">{Math.round(((preco - custo) / preco) * 100)}%</b>
            </>
          ) : null}
        </div>
        <Campo label="Descrição (opcional)">
          <textarea className="input min-h-16" value={descricao} onChange={(e) => setDescricao(e.target.value)} />
        </Campo>
        {kit && (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} /> Kit ativo
          </label>
        )}
        <Erro>{erro}</Erro>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------ tipo de impressão

export function FormTipoImpressao({ tipo, onClose, onCriado }: { tipo?: TipoImpressao; onClose: () => void; onCriado?: (id: string) => void }) {
  const { b } = useI3D()
  const [nome, setNome] = useState(tipo?.nome ?? '')
  const [vende, setVende] = useState(tipo?.vende ?? false)
  const [contaCusto, setContaCusto] = useState(tipo?.conta_custo ?? true)
  const [ativo, setAtivo] = useState(tipo?.ativo ?? true)
  const { salvando, erro, rodar } = useEnvio(onClose)
  // os tipos que vêm prontos não mudam de "vende" (o de venda é o único que gera peças)
  const fixo = !!tipo?.chave
  const vendeFinal = fixo ? tipo!.vende : vende
  const previa: TipoImpressao = { id: '', nome: nome.trim() || 'este tipo', vende: vendeFinal, conta_custo: contaCusto, chave: tipo?.chave ?? null, ordem: 0, ativo: true }

  function enviar(e: FormEvent) {
    e.preventDefault()
    rodar(async () => {
      const t = await salvarI3D('i3d_tipos_impressao', tipo?.id, {
        nome: nome.trim(),
        vende: vendeFinal,
        conta_custo: vendeFinal ? true : contaCusto,
        ativo,
        ...(tipo ? {} : { ordem: Math.max(4, ...b.tiposImpressao.map((x) => x.ordem)) + 1 }),
      })
      onCriado?.(t.id)
    })
  }

  function excluir() {
    if (!tipo || fixo) return
    if (b.impressoes.some((i) => i.tipo_id === tipo.id)) {
      if (confirm('Este tipo já tem impressões e não pode ser excluído. Quer desativá-lo?')) rodar(() => salvarI3D('i3d_tipos_impressao', tipo.id, { ativo: false }))
      return
    }
    if (confirm(`Excluir o tipo “${tipo.nome}”?`)) rodar(() => excluirI3D('i3d_tipos_impressao', tipo.id))
  }

  return (
    <Modal titulo={tipo ? 'Editar tipo de impressão' : 'Novo tipo de impressão'} onClose={onClose} rodape={<Rodape salvando={salvando} onClose={onClose} form="form-tipo-imp" onExcluir={tipo && !fixo ? excluir : undefined} />}>
      <form id="form-tipo-imp" onSubmit={enviar} className="space-y-4">
        <Campo label="Nome">
          <input className="input" required value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Presente, Brinde, Amostra, Doação" autoFocus={!tipo} />
        </Campo>
        <div>
          <div className="mb-1.5 text-xs font-medium text-slate-600">As peças vão ser vendidas?</div>
          {fixo ? (
            <p className="text-sm text-slate-600">{tipo!.vende ? 'Sim (tipo padrão, não muda).' : 'Não (tipo padrão, não muda).'}</p>
          ) : (
            <Segmentado
              valor={vende ? 'sim' : 'nao'}
              onChange={(v) => setVende(v === 'sim')}
              opcoes={[
                { value: 'sim', label: 'Sim, vão para venda' },
                { value: 'nao', label: 'Não' },
              ]}
            />
          )}
        </div>
        {!vendeFinal && (
          <div>
            <div className="mb-1.5 text-xs font-medium text-slate-600">Contabilizar o filamento como custo/despesa na DRE?</div>
            <Segmentado
              valor={contaCusto ? 'sim' : 'nao'}
              onChange={(v) => setContaCusto(v === 'sim')}
              opcoes={[
                { value: 'sim', label: 'Sim, é custo da operação' },
                { value: 'nao', label: 'Não, fica fora' },
              ]}
            />
          </div>
        )}
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">{efeitoTipo(previa)} Em qualquer caso, o filamento sai do estoque.</p>
        {tipo && (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} /> Tipo ativo (aparece ao registrar impressão)
          </label>
        )}
        <Erro>{erro}</Erro>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------ pasta de projetos

function FormPasta({ pasta, paiId, onClose }: { pasta?: Pasta; paiId?: string | null; onClose: () => void }) {
  const { b } = useI3D()
  const [nome, setNome] = useState(pasta?.nome ?? '')
  const [pai, setPai] = useState(pasta ? (pasta.pai_id ?? '') : (paiId ?? ''))
  const [cor, setCor] = useState(pasta?.cor ?? CORES_PASTA[0].id)
  const [icone, setIcone] = useState(pasta?.icone ?? '')
  const [visual, setVisual] = useState<'icone' | 'foto'>(pasta?.foto ? 'foto' : 'icone')
  const [foto, setFoto] = useState<{ blob: Blob; url: string } | null>(null)
  const [tirarFoto, setTirarFoto] = useState(false)
  const [termo, setTermo] = useState('')
  const refFoto = useRef<HTMLInputElement>(null)
  const urlAtual = useUrl(pasta?.foto && !tirarFoto ? pasta.foto : null)
  const { salvando, erro, rodar } = useEnvio(onClose)
  // não dá para pôr a pasta dentro dela mesma nem de uma subpasta dela
  const opcoes = opcoesPastas(b.pastas, pasta ? comDescendentes(pasta.id, b.pastas) : new Set())
  const resultados = useMemo(() => buscarIcones(termo), [termo])
  const salvos = b.icones.map((i) => i.icone).filter(iconeValido)
  const temFoto = visual === 'foto' && (foto || urlAtual)
  const c = corPasta(cor)

  function enviar(e: FormEvent) {
    e.preventDefault()
    rodar(async () => {
      const valores: Record<string, unknown> = { nome: nome.trim(), pai_id: pai || null, cor, icone: icone || null }
      const usarFoto = visual === 'foto'
      if (!usarFoto || tirarFoto) valores.foto = null
      const p = await salvarI3D('i3d_pastas', pasta?.id, valores, false)
      if (usarFoto && foto) {
        const reduzida = await reduzirFoto(foto.blob, 800)
        const caminho = await enviarArquivo(`pastas/${p.id}`, reduzida, reduzida.type === 'image/png' ? 'capa.png' : 'capa.jpg')
        await salvarI3D('i3d_pastas', p.id, { foto: caminho }, false)
      }
      // foto antiga trocada ou removida: apaga do armazenamento
      if (pasta?.foto && (!usarFoto || tirarFoto || foto)) await apagarArquivos([pasta.foto])
      // guarda o ícone para usar em outras pastas
      if (icone && !b.icones.some((i) => i.icone === icone)) await salvarI3D('i3d_icones', null, { icone }, false)
      avisarMudanca()
    })
  }

  function escolherFoto(arq: File | undefined) {
    if (!arq) return
    setFoto({ blob: arq, url: URL.createObjectURL(arq) })
    setTirarFoto(false)
  }

  async function esquecerIcone(nomeIcone: string) {
    const salvo = b.icones.find((i) => i.icone === nomeIcone)
    if (salvo && confirm('Tirar este ícone da lista de ícones guardados? As pastas que já usam continuam com ele.')) await excluirI3D('i3d_icones', salvo.id)
  }

  const grade = (lista: string[], podeEsquecer = false) => (
    <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8">
      {lista.map((n) => (
        <button
          key={n}
          type="button"
          title={n}
          onClick={() => setIcone(icone === n ? '' : n)}
          onContextMenu={podeEsquecer ? (e) => (e.preventDefault(), void esquecerIcone(n)) : undefined}
          className={`flex aspect-square items-center justify-center rounded-lg border transition-colors ${icone === n ? 'border-transparent' : 'border-slate-200 text-slate-600 hover:bg-slate-100'}`}
          style={icone === n ? { background: c.fundo, color: c.cor, outline: `2px solid ${c.cor}` } : undefined}
        >
          <Icone nome={n} tamanho={20} />
        </button>
      ))}
    </div>
  )

  function excluir() {
    if (!pasta) return
    const sub = b.pastas.filter((p) => p.pai_id === pasta.id)
    const projs = b.projetos.filter((p) => p.pasta_id === pasta.id)
    const destino = pasta.pai_id ? `a pasta “${nomeCaminho(pasta.pai_id, b.pastas)}”` : 'fora de pastas'
    if (sub.length || projs.length) {
      const partes = [projs.length ? `${projs.length} ${projs.length === 1 ? 'projeto' : 'projetos'}` : '', sub.length ? `${sub.length} ${sub.length === 1 ? 'pasta' : 'pastas'}` : ''].filter(Boolean).join(' e ')
      if (!confirm(`A pasta “${pasta.nome}” tem ${partes}. Excluir a pasta e mover o conteúdo para ${destino}? Nenhum projeto é apagado.`)) return
    } else if (!confirm(`Excluir a pasta “${pasta.nome}”?`)) return
    rodar(async () => {
      for (const p of sub) await salvarI3D('i3d_pastas', p.id, { pai_id: pasta.pai_id }, false)
      for (const p of projs) await salvarI3D('i3d_projetos', p.id, { pasta_id: pasta.pai_id }, false)
      await excluirI3D('i3d_pastas', pasta.id)
      if (window.location.pathname.endsWith(`/pasta/${pasta.id}`)) window.history.back()
    })
  }

  return (
    <Modal titulo={pasta ? 'Editar pasta' : 'Nova pasta'} onClose={onClose} rodape={<Rodape salvando={salvando} onClose={onClose} form="form-pasta" onExcluir={pasta ? excluir : undefined} />}>
      <form id="form-pasta" onSubmit={enviar} className="space-y-4">
        <div className="flex items-end gap-3">
          {temFoto ? (
            <img src={foto?.url ?? urlAtual ?? ''} alt="" className="h-16 w-16 shrink-0 rounded-xl object-cover" />
          ) : (
            <IconePasta pasta={{ cor, icone, foto: null }} className="h-16 w-16" tamanho={30} />
          )}
          <div className="min-w-0 flex-1">
            <Campo label="Nome da pasta">
              <input className="input" required autoFocus={!pasta} value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Católicos, Séries, Chaveiros" />
            </Campo>
          </div>
        </div>
        <Campo label="Dentro de">
          <Selecao value={pai} onChange={setPai} vazio="Projetos (fica no topo)" opcoes={opcoes} />
        </Campo>

        <div className="space-y-3">
          <Segmentado
            valor={visual}
            onChange={setVisual}
            opcoes={[
              { value: 'icone', label: 'Ícone e cor' },
              { value: 'foto', label: 'Foto' },
            ]}
          />
          {visual === 'foto' ? (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-secondary btn-sm" onClick={() => refFoto.current?.click()}>
                <Camera className="h-3.5 w-3.5" /> {temFoto ? 'Trocar foto' : 'Escolher foto'}
              </button>
              {temFoto && (
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => {
                    setFoto(null)
                    setTirarFoto(true)
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Remover foto
                </button>
              )}
              <input ref={refFoto} type="file" accept="image/*" className="hidden" onChange={(e) => escolherFoto(e.target.files?.[0])} />
              {!temFoto && <p className="w-full text-xs text-slate-500">Sem foto, a pasta mostra o ícone e a cor.</p>}
            </div>
          ) : (
            <>
              <div>
                <div className="mb-1.5 text-xs font-medium text-slate-600">Cor</div>
                <div className="flex flex-wrap gap-2">
                  {CORES_PASTA.map((k) => (
                    <button
                      key={k.id}
                      type="button"
                      title={k.nome}
                      aria-label={k.nome}
                      onClick={() => setCor(k.id)}
                      className="h-8 w-8 rounded-full border border-slate-200"
                      style={{ background: k.fundo, boxShadow: cor === k.id ? `0 0 0 2px var(--color-superficie, #fff), 0 0 0 4px ${k.cor}` : undefined }}
                    >
                      <span className="mx-auto block h-3 w-3 rounded-full" style={{ background: k.cor }} />
                    </button>
                  ))}
                </div>
              </div>
              {salvos.length > 0 && (
                <div>
                  <div className="mb-1.5 text-xs font-medium text-slate-600">Seus ícones</div>
                  {grade(salvos, true)}
                </div>
              )}
              <div>
                <Campo label="Procurar ícone" dica="Digite o que quer (ex.: cruz, estrela, carro, gato, série) e toque no ícone. Ele fica guardado em “Seus ícones”.">
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input className="input pl-9" value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="Ex.: cruz" />
                  </div>
                </Campo>
                {termo.trim().length >= 2 && <div className="mt-2">{resultados.length ? grade(resultados) : <p className="text-xs text-slate-500">Nenhum ícone para “{termo}”. Tente outra palavra (ou em inglês).</p>}</div>}
              </div>
            </>
          )}
        </div>
        <Erro>{erro}</Erro>
      </form>
    </Modal>
  )
}
