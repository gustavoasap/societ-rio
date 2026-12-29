import { useState, type FormEvent } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { Cabecalho, Campo, CampoValor, Erro, Modal, Segmentado } from '../../components/ui'
import { moeda } from '../../lib/formato'
import { quantidadeTexto } from '../../lib/i3d/calculos'
import { excluirI3D, salvarConfigI3D, salvarI3D, type TabelaI3D } from '../../lib/i3d/dados'
import type { Canal, Fornecedor, Material, TipoImpressao } from '../../lib/i3d/tipos'
import { CampoNumero, Cor, corTipo, rotuloMaterial } from '../comum'
import { useI3D } from '../contexto'
import { FormMaterial, FormTipoImpressao } from '../formularios'

type Aba = 'materiais' | 'fornecedores' | 'canais' | 'tipos' | 'custos'

export function Cadastros() {
  const [aba, setAba] = useState<Aba>('materiais')
  return (
    <div className="space-y-5">
      <Cabecalho titulo="Cadastros" descricao="Materiais, fornecedores, canais de venda, tipos e os parâmetros de custo da precificação." />
      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <div className="min-w-[34rem] sm:max-w-2xl">
          <Segmentado
            valor={aba}
            onChange={setAba}
            opcoes={[
              { value: 'materiais', label: 'Materiais' },
              { value: 'fornecedores', label: 'Fornecedores' },
              { value: 'canais', label: 'Canais' },
              { value: 'tipos', label: 'Tipos e marcas' },
              { value: 'custos', label: 'Custos' },
            ]}
          />
        </div>
      </div>
      {aba === 'materiais' && <Materiais />}
      {aba === 'fornecedores' && <Fornecedores />}
      {aba === 'canais' && <Canais />}
      {aba === 'tipos' && <Tipos />}
      {aba === 'custos' && <Custos />}
    </div>
  )
}

function Lista({ children }: { children: React.ReactNode }) {
  return <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-superficie">{children}</div>
}

// ------------------------------------------------------------------ materiais

function Materiais() {
  const { b, estoque } = useI3D()
  const [edit, setEdit] = useState<Material | 'filamento' | 'insumo' | null>(null)
  const grupo = (cat: 'filamento' | 'insumo') => b.materiais.filter((m) => m.categoria === cat)
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" onClick={() => setEdit('filamento')}>
          <Plus className="h-4 w-4" /> Filamento
        </button>
        <button className="btn-secondary" onClick={() => setEdit('insumo')}>
          <Plus className="h-4 w-4" /> Outro material
        </button>
      </div>
      {(['filamento', 'insumo'] as const).map((cat) =>
        grupo(cat).length ? (
          <section key={cat} className="space-y-2">
            <h2 className="text-sm font-medium text-slate-500">{cat === 'filamento' ? 'Filamentos' : 'Outros materiais (insumos)'}</h2>
            <Lista>
              {grupo(cat).map((m) => (
                <button key={m.id} className={`flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 ${m.ativo ? '' : 'opacity-60'}`} onClick={() => setEdit(m)}>
                  <Cor hex={m.cor_hex} className="h-5 w-5" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900">{rotuloMaterial(m, b.tipos)}</span>
                    <span className="block text-xs text-slate-500">
                      {[m.marca, m.estoque_minimo !== null ? `mínimo ${quantidadeTexto(m.estoque_minimo, m.unidade)}` : null, m.ativo ? null : 'fora de uso'].filter(Boolean).join(' · ') || m.unidade}
                    </span>
                  </span>
                  <span className="text-sm text-slate-600 tabular-nums">{quantidadeTexto(estoque.materiais.get(m.id)?.saldo ?? 0, m.unidade)}</span>
                </button>
              ))}
            </Lista>
          </section>
        ) : null,
      )}
      {!b.materiais.length && <p className="text-sm text-slate-500">Nenhum material. Cadastre aqui ou direto na primeira compra.</p>}
      {edit && <FormMaterial material={typeof edit === 'string' ? undefined : edit} categoria={typeof edit === 'string' ? edit : undefined} onClose={() => setEdit(null)} />}
    </div>
  )
}

// ------------------------------------------------------------------ fornecedores

function Fornecedores() {
  const { b } = useI3D()
  const [edit, setEdit] = useState<Fornecedor | 'novo' | null>(null)
  const compras = (id: string) => b.compras.filter((c) => c.fornecedor_id === id).length + b.equipamentos.filter((e) => e.fornecedor_id === id).length
  return (
    <div className="space-y-4">
      <button className="btn-primary" onClick={() => setEdit('novo')}>
        <Plus className="h-4 w-4" /> Fornecedor
      </button>
      {b.fornecedores.length === 0 ? (
        <p className="text-sm text-slate-500">Nenhum fornecedor ainda.</p>
      ) : (
        <Lista>
          {b.fornecedores.map((f) => (
            <button key={f.id} className={`flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 ${f.ativo ? '' : 'opacity-60'}`} onClick={() => setEdit(f)}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-slate-900">{f.nome}</span>
                <span className="block truncate text-xs text-slate-500">{[f.contato, f.site].filter(Boolean).join(' · ') || '—'}</span>
              </span>
              <span className="text-xs text-slate-500">{compras(f.id)} compras</span>
            </button>
          ))}
        </Lista>
      )}
      {edit && <FormFornecedor fornecedor={edit === 'novo' ? undefined : edit} onClose={() => setEdit(null)} />}
    </div>
  )
}

function FormFornecedor({ fornecedor: f, onClose }: { fornecedor?: Fornecedor; onClose: () => void }) {
  const [nome, setNome] = useState(f?.nome ?? '')
  const [contato, setContato] = useState(f?.contato ?? '')
  const [site, setSite] = useState(f?.site ?? '')
  const [obs, setObs] = useState(f?.observacao ?? '')
  const [ativo, setAtivo] = useState(f?.ativo ?? true)
  const [erro, setErro] = useState<string | null>(null)
  const nulo = (s: string) => s.trim() || null
  async function enviar(e: FormEvent) {
    e.preventDefault()
    try {
      await salvarI3D('i3d_fornecedores', f?.id, { nome: nome.trim(), contato: nulo(contato), site: nulo(site), observacao: nulo(obs), ativo })
      onClose()
    } catch (x) {
      setErro(x instanceof Error ? x.message : String(x))
    }
  }
  return (
    <Modal
      titulo={f ? 'Editar fornecedor' : 'Novo fornecedor'}
      onClose={onClose}
      rodape={
        <>
          {f && (
            <BotaoExcluir
              tabela="i3d_fornecedores"
              id={f.id}
              onFeito={onClose}
              onErro={setErro}
            />
          )}
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" form="form-forn">
            Salvar
          </button>
        </>
      }
    >
      <form id="form-forn" onSubmit={enviar} className="space-y-4">
        <Campo label="Nome">
          <input className="input" required autoFocus value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Loja oficial Bambu, Voolt3D, Mercado Livre – loja X" />
        </Campo>
        <Campo label="Contato (WhatsApp, e-mail)">
          <input className="input" value={contato} onChange={(e) => setContato(e.target.value)} />
        </Campo>
        <Campo label="Site ou loja">
          <input className="input" value={site} onChange={(e) => setSite(e.target.value)} />
        </Campo>
        <Campo label="Observação">
          <input className="input" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Prazo de entrega, cupons, qualidade…" />
        </Campo>
        {f && (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} /> Ativo
          </label>
        )}
        <Erro>{erro}</Erro>
      </form>
    </Modal>
  )
}

function BotaoExcluir({ tabela, id, onFeito, onErro }: { tabela: TabelaI3D; id: string; onFeito: () => void; onErro: (e: string) => void }) {
  return (
    <button
      type="button"
      className="btn-ghost mr-auto text-rose-700"
      onClick={async () => {
        if (!confirm('Excluir?')) return
        try {
          await excluirI3D(tabela, id)
          onFeito()
        } catch (e) {
          onErro(e instanceof Error ? e.message : String(e))
        }
      }}
    >
      <Trash2 className="h-4 w-4" /> Excluir
    </button>
  )
}

// ------------------------------------------------------------------ canais de venda

function Canais() {
  const { b } = useI3D()
  const [edit, setEdit] = useState<Canal | 'novo' | null>(null)
  return (
    <div className="space-y-4">
      <button className="btn-primary" onClick={() => setEdit('novo')}>
        <Plus className="h-4 w-4" /> Canal de venda
      </button>
      <Lista>
        {b.canais.map((c) => (
          <button key={c.id} className={`flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 ${c.ativo ? '' : 'opacity-60'}`} onClick={() => setEdit(c)}>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-slate-900">{c.nome}</span>
              <span className="block truncate text-xs text-slate-500">
                {c.tipo === 'avulsa'
                  ? 'Venda direta'
                  : `Marketplace · comissão ${c.comissao_pct}%${c.tarifa_fixa ? ` + ${moeda(c.tarifa_fixa)}/item` : ''}${c.anuncio_pct ? ` · anúncios ${c.anuncio_pct}%` : ''}${c.imposto_pct ? ` · imposto ${c.imposto_pct}%` : ''}`}
              </span>
            </span>
            <Pencil className="h-4 w-4 text-slate-400" />
          </button>
        ))}
      </Lista>
      <p className="text-sm text-slate-500">
        Para vender em marketplace com CNPJ, cadastre cada um (Shopee, Mercado Livre, Elo7, Amazon…) com a comissão, a tarifa fixa por item, o percentual médio que você investe em anúncios e a alíquota de imposto. A
        precificação e a venda usam esses valores como sugestão.
      </p>
      {edit && <FormCanal canal={edit === 'novo' ? undefined : edit} onClose={() => setEdit(null)} />}
    </div>
  )
}

function FormCanal({ canal: c, onClose }: { canal?: Canal; onClose: () => void }) {
  const [nome, setNome] = useState(c?.nome ?? '')
  const [tipo, setTipo] = useState(c?.tipo ?? 'marketplace')
  const [comissao, setComissao] = useState<number | null>(c?.comissao_pct ?? null)
  const [tarifa, setTarifa] = useState<number | null>(c?.tarifa_fixa ?? null)
  const [anuncio, setAnuncio] = useState<number | null>(c?.anuncio_pct ?? null)
  const [imposto, setImposto] = useState<number | null>(c?.imposto_pct ?? null)
  const [ativo, setAtivo] = useState(c?.ativo ?? true)
  const [erro, setErro] = useState<string | null>(null)
  async function enviar(e: FormEvent) {
    e.preventDefault()
    try {
      await salvarI3D('i3d_canais', c?.id, { nome: nome.trim(), tipo, comissao_pct: comissao ?? 0, tarifa_fixa: tarifa ?? 0, anuncio_pct: anuncio ?? 0, imposto_pct: imposto ?? 0, ativo })
      onClose()
    } catch (x) {
      setErro(x instanceof Error ? x.message : String(x))
    }
  }
  return (
    <Modal
      titulo={c ? 'Editar canal' : 'Novo canal de venda'}
      onClose={onClose}
      rodape={
        <>
          {c && <BotaoExcluir tabela="i3d_canais" id={c.id} onFeito={onClose} onErro={setErro} />}
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" form="form-canal">
            Salvar
          </button>
        </>
      }
    >
      <form id="form-canal" onSubmit={enviar} className="space-y-4">
        <Segmentado
          valor={tipo}
          onChange={setTipo}
          opcoes={[
            { value: 'marketplace', label: 'Marketplace' },
            { value: 'avulsa', label: 'Venda direta' },
          ]}
        />
        <Campo label="Nome">
          <input className="input" required autoFocus value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Shopee, Mercado Livre, Instagram" />
        </Campo>
        <div className="grid grid-cols-2 gap-4">
          <Campo label="Comissão">
            <CampoNumero valor={comissao} onChange={setComissao} sufixo="%" />
          </Campo>
          <Campo label="Tarifa fixa por item">
            <CampoValor valor={tarifa} onChange={setTarifa} />
          </Campo>
          <Campo label="Anúncios (média)">
            <CampoNumero valor={anuncio} onChange={setAnuncio} sufixo="%" />
          </Campo>
          <Campo label="Imposto sobre a venda">
            <CampoNumero valor={imposto} onChange={setImposto} sufixo="%" />
          </Campo>
        </div>
        {c && (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} /> Ativo
          </label>
        )}
        <Erro>{erro}</Erro>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------ tipos (filamento e despesa)

function Tipos() {
  const { b } = useI3D()
  return (
    <div className="space-y-6">
      <TiposImpressao />
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
      <ListaTipos titulo="Tipos de filamento" tabela="i3d_tipos_material" itens={b.tipos} placeholder="Ex.: PLA-CF, Nylon, PC" />
      <ListaTipos
        titulo="Marcas"
        tabela="i3d_marcas"
        itens={b.marcas}
        placeholder="Ex.: Voolt3D, Bambu, eSun"
        aoRenomear={async (antigo, novo) => {
          // os materiais guardam o nome da marca: renomeia junto
          for (const m of b.materiais.filter((x) => x.marca === antigo)) await salvarI3D('i3d_materiais', m.id, { marca: novo }, false)
        }}
      />
      <ListaTipos titulo="Tipos de despesa" tabela="i3d_tipos_despesa" itens={b.tiposDespesa} placeholder="Ex.: Brindes, Fotos de produto" />
      </div>
    </div>
  )
}

function TiposImpressao() {
  const { b } = useI3D()
  const [form, setForm] = useState<{ tipo?: TipoImpressao } | null>(null)
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium text-slate-500">Tipos de impressão</h2>
          <p className="text-xs text-slate-400">Diga se as peças vão ser vendidas e, se não, se o filamento conta como custo na DRE.</p>
        </div>
        <button className="btn-primary btn-sm shrink-0" onClick={() => setForm({})}>
          <Plus className="h-3.5 w-3.5" /> Novo tipo
        </button>
      </div>
      <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-superficie">
        {b.tiposImpressao.map((t) => (
          <button key={t.id} className="flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50" onClick={() => setForm({ tipo: t })}>
            <span className="min-w-0 flex-1">
              <span className={`block text-sm font-medium ${t.ativo ? corTipo(t) : 'text-slate-400 line-through'}`}>{t.nome}</span>
              <span className="block text-xs text-slate-500">
                {t.vende ? 'Vai para venda (estoque de peças prontas)' : t.conta_custo ? 'Não vende · filamento entra como custo na DRE' : 'Não vende · fora do resultado'}
                {t.chave ? ' · padrão' : ''}
              </span>
            </span>
            <Pencil className="h-4 w-4 text-slate-400" />
          </button>
        ))}
      </div>
      {form && <FormTipoImpressao tipo={form.tipo} onClose={() => setForm(null)} />}
    </section>
  )
}

function ListaTipos({
  titulo,
  tabela,
  itens,
  placeholder,
  aoRenomear,
}: {
  titulo: string
  tabela: TabelaI3D
  itens: { id: string; nome: string }[]
  placeholder: string
  aoRenomear?: (antigo: string, novo: string) => Promise<void>
}) {
  const [novo, setNovo] = useState('')
  const [editando, setEditando] = useState<{ id: string; nome: string } | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const tentar = async (f: () => Promise<unknown>) => {
    setErro(null)
    try {
      await f()
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium text-slate-500">{titulo}</h2>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (novo.trim()) tentar(() => salvarI3D(tabela, null, { nome: novo.trim() }).then(() => setNovo('')))
        }}
      >
        <input className="input" value={novo} onChange={(e) => setNovo(e.target.value)} placeholder={placeholder} />
        <button className="btn-primary shrink-0">
          <Plus className="h-4 w-4" /> Adicionar
        </button>
      </form>
      <Erro>{erro}</Erro>
      <Lista>
        {itens.map((t) => (
          <div key={t.id} className="flex items-center gap-2 px-4 py-2">
            {editando?.id === t.id ? (
              <form
                className="flex flex-1 gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  tentar(async () => {
                    await aoRenomear?.(t.nome, editando.nome.trim())
                    await salvarI3D(tabela, t.id, { nome: editando.nome.trim() })
                    setEditando(null)
                  })
                }}
              >
                <input className="input" autoFocus value={editando.nome} onChange={(e) => setEditando({ ...editando, nome: e.target.value })} />
                <button className="btn-primary btn-sm">Salvar</button>
              </form>
            ) : (
              <>
                <span className="min-w-0 flex-1 truncate text-sm text-slate-800">{t.nome}</span>
                <button className="icon-btn h-8 w-8" onClick={() => setEditando(t)} aria-label={`Renomear ${t.nome}`}>
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button className="icon-btn h-8 w-8" onClick={() => confirm(`Excluir “${t.nome}”?`) && tentar(() => excluirI3D(tabela, t.id))} aria-label={`Excluir ${t.nome}`}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        ))}
      </Lista>
    </section>
  )
}

// ------------------------------------------------------------------ parâmetros de custo

function Custos() {
  const { b } = useI3D()
  const [c, setC] = useState(b.config)
  const [ok, setOk] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const set = (k: keyof typeof c) => (v: number | null) => setC({ ...c, [k]: v ?? 0 })
  return (
    <form
      className="cartao max-w-2xl space-y-4"
      onSubmit={async (e) => {
        e.preventDefault()
        try {
          await salvarConfigI3D(c)
          setOk(true)
          setTimeout(() => setOk(false), 2500)
        } catch (x) {
          setErro(x instanceof Error ? x.message : String(x))
        }
      }}
    >
      <p className="text-sm text-slate-600">Valores usados na precificação. A potência e a vida útil de cada impressora ficam no cadastro do equipamento (Compras → Equipamentos).</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Campo label="Preço da energia" dica="Veja na conta de luz: valor total ÷ kWh.">
          <CampoNumero valor={c.kwh} onChange={set('kwh')} sufixo="R$/kWh" />
        </Campo>
        <Campo label="Valor da sua hora de trabalho" dica="Acabamento, montagem, embalagem.">
          <CampoValor valor={c.mao_obra_hora} onChange={set('mao_obra_hora')} />
        </Campo>
        <Campo label="Margem de lucro padrão" dica="Sobre o preço de venda.">
          <CampoNumero valor={c.margem_pct} onChange={set('margem_pct')} sufixo="%" />
        </Campo>
        <Campo label="Reserva para falhas" dica="Acrescenta X% ao filamento de cada peça.">
          <CampoNumero valor={c.falha_pct} onChange={set('falha_pct')} sufixo="%" />
        </Campo>
        <Campo label="Embalagem por peça">
          <CampoValor valor={c.embalagem} onChange={set('embalagem')} />
        </Campo>
      </div>
      <Erro>{erro}</Erro>
      <div className="flex items-center gap-3">
        <button className="btn-primary">Salvar</button>
        {ok && <span className="text-sm text-emerald-700">Salvo.</span>}
      </div>
    </form>
  )
}
