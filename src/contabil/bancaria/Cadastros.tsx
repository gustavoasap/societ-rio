// Cadastros da Conciliação Bancária: plano de contas e históricos padrão (únicos para todas as empresas),
// lançamentos padrão (regras) e contas bancárias da empresa.
import { useMemo, useRef, useState } from 'react'
import { FileUp, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { lerPlanilhaArquivo } from '../../lib/planilhaSimples'
import { Modal } from '../../components/ui'
import { CampoCodigo } from './CampoCodigo'
import type { Catalogo } from './catalogo'
import { inserirEmLotes } from './dados'
import { NOMES_BANCOS } from './extrato'
import { detectarMapaHistorico, detectarMapaPlano, lerHistoricos, lerPlano, novasContas, novosHistoricos, semAcento, type MapaHistorico, type MapaPlano } from './plano'
import { complementoDaRegra, lerModoComplemento, montarComplemento, type ModoComplemento } from './lancamentos'
import type { ContaBancaria, NaturezaRegra, Regra } from './tipos'

export type AbaCadastro = 'plano' | 'historicos' | 'regras' | 'contas'

const NOMES_ABA: Record<AbaCadastro, string> = { plano: 'Plano de contas', historicos: 'Históricos padrão', regras: 'Lançamentos padrão', contas: 'Contas bancárias' }
const NOMES_NATUREZA: Record<NaturezaRegra, string> = { C: 'Recebimentos (entradas)', D: 'Pagamentos (saídas)', A: 'Entradas e saídas' }

const letra = (i: number) => String.fromCharCode(65 + i)

export function ModalCadastros({
  aba: abaInicial,
  catalogo,
  clienteId,
  empresaNome,
  regras,
  contas,
  onClose,
  recarregarCatalogo,
  recarregarEmpresa,
  editarRegra,
}: {
  aba: AbaCadastro
  catalogo: Catalogo
  clienteId: string
  empresaNome: string
  regras: Regra[]
  contas: ContaBancaria[]
  onClose: () => void
  recarregarCatalogo: () => Promise<void>
  recarregarEmpresa: () => Promise<void>
  editarRegra: (r: Partial<Regra> | null) => void
}) {
  const [aba, setAba] = useState<AbaCadastro>(abaInicial)
  return (
    <Modal title="Cadastros da conciliação bancária" subtitulo="Plano de contas e históricos valem para todas as empresas; lançamentos padrão e contas bancárias são da empresa escolhida." onClose={onClose} largura="max-w-6xl">
      <div className="flex flex-wrap gap-1 rounded-2xl bg-white p-1 ring-1 ring-slate-200">
        {(Object.keys(NOMES_ABA) as AbaCadastro[]).map((a) => (
          <button
            key={a}
            className={`cursor-pointer rounded-xl px-4 py-2 text-sm font-semibold transition ${aba === a ? 'bg-asap-900 text-white' : 'text-slate-500 hover:bg-slate-100'}`}
            onClick={() => setAba(a)}
            disabled={!clienteId && (a === 'contas' || a === 'regras')}
          >
            {NOMES_ABA[a]}
            {a === 'plano' && <span className="ml-1.5 text-xs opacity-60">{catalogo.plano.length}</span>}
            {a === 'historicos' && <span className="ml-1.5 text-xs opacity-60">{catalogo.historicos.length}</span>}
            {a === 'regras' && <span className="ml-1.5 text-xs opacity-60">{regras.length}</span>}
            {a === 'contas' && <span className="ml-1.5 text-xs opacity-60">{contas.length}</span>}
          </button>
        ))}
      </div>
      {aba === 'plano' && <AbaPlano catalogo={catalogo} recarregar={recarregarCatalogo} />}
      {aba === 'historicos' && <AbaHistoricos catalogo={catalogo} recarregar={recarregarCatalogo} />}
      {aba === 'regras' && <AbaRegras catalogo={catalogo} regras={regras} clienteId={clienteId} empresaNome={empresaNome} recarregar={recarregarEmpresa} editar={editarRegra} />}
      {aba === 'contas' && <AbaContas catalogo={catalogo} contas={contas} clienteId={clienteId} recarregar={recarregarEmpresa} />}
    </Modal>
  )
}

// ------------------------------------------------------------------------------------------------
// Importação de plano / históricos com conferência das colunas
// ------------------------------------------------------------------------------------------------

function SeletorColuna({ rotulo, valor, colunas, onChange }: { rotulo: string; valor: number; colunas: string[]; onChange: (i: number) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-slate-600">{rotulo}</span>
      <select className="input cursor-pointer py-1.5 text-sm" value={valor} onChange={(e) => onChange(Number(e.target.value))}>
        <option value={-1}>— não tem —</option>
        {colunas.map((c, i) => (
          <option key={i} value={i}>
            {letra(i)}: {c || '(sem título)'}
          </option>
        ))}
      </select>
    </label>
  )
}

export function Importador<M extends { cabecalho: number }>({
  titulo,
  explicacao,
  detectar,
  campos,
  ler,
  gravar,
  semConferir,
}: {
  titulo: string
  explicacao: string
  detectar: (l: string[][]) => M
  campos: { chave: keyof M; rotulo: string }[]
  ler: (l: string[][], m: M) => { total: number; novos: number; avisos: string[]; exemplo: string[][] }
  gravar: (l: string[][], m: M, nome: string) => Promise<number>
  /** Não sabe de antemão quantos são novos (confere ao gravar). */
  semConferir?: boolean
}) {
  const [linhas, setLinhas] = useState<string[][] | null>(null)
  const [mapa, setMapa] = useState<M | null>(null)
  const [nome, setNome] = useState('')
  const [gravando, setGravando] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const ref = useRef<HTMLInputElement>(null)

  async function abrir(f: File | undefined) {
    if (!f) return
    setMsg(null)
    try {
      const l = await lerPlanilhaArquivo(f)
      setLinhas(l)
      setMapa(detectar(l))
      setNome(f.name)
    } catch (e) {
      setMsg(`Não consegui ler o arquivo: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const res = useMemo(() => (linhas && mapa ? ler(linhas, mapa) : null), [linhas, mapa, ler])
  const colunas = useMemo(() => {
    if (!linhas || !mapa) return []
    const n = Math.max(0, ...linhas.slice(0, 50).map((l) => l.length))
    const cab = mapa.cabecalho >= 0 ? linhas[mapa.cabecalho] : []
    return Array.from({ length: n }, (_, i) => cab[i] ?? linhas.find((l) => l[i]?.trim())?.[i]?.slice(0, 30) ?? '')
  }, [linhas, mapa])

  async function confirmar() {
    if (!linhas || !mapa) return
    setGravando(true)
    try {
      const n = await gravar(linhas, mapa, nome)
      setMsg(n ? `${n} registro(s) novo(s) incluído(s).` : 'Nada novo: tudo o que está no arquivo já estava cadastrado.')
      setLinhas(null)
    } catch (e) {
      setMsg(`Erro ao gravar: ${e instanceof Error ? e.message : String(e)}`)
    }
    setGravando(false)
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-bold text-slate-800">{titulo}</h3>
          <p className="text-xs text-slate-500">{explicacao}</p>
        </div>
        <input ref={ref} type="file" accept=".xlsx,.csv,.txt" className="hidden" onChange={(e) => abrir(e.target.files?.[0]).finally(() => (e.target.value = ''))} />
        <button className="btn-primary btn-sm" onClick={() => ref.current?.click()}>
          <FileUp className="h-4 w-4" /> Importar arquivo
        </button>
      </div>
      {msg && <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{msg}</p>}
      {linhas && mapa && res && (
        <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
          <p className="text-xs text-slate-500">
            Arquivo <b>{nome}</b>. Confira as colunas (detectadas automaticamente):
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {campos.map((c) => (
              <SeletorColuna key={String(c.chave)} rotulo={c.rotulo} valor={mapa[c.chave] as number} colunas={colunas} onChange={(i) => setMapa({ ...mapa, [c.chave]: i })} />
            ))}
          </div>
          {res.avisos.map((a) => (
            <p key={a} className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {a}
            </p>
          ))}
          {res.exemplo.length > 0 && (
            <div className="overflow-x-auto rounded-xl ring-1 ring-slate-200">
              <table className="w-full text-xs">
                <tbody>
                  {res.exemplo.map((l, i) => (
                    <tr key={i} className="border-t border-slate-100 first:border-0">
                      {l.map((c, j) => (
                        <td key={j} className="px-2 py-1 whitespace-nowrap text-slate-600">
                          {c}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-slate-600">
              {semConferir ? (
                <>
                  <b className="text-emerald-700">{res.total} lido(s)</b> · os que já estiverem cadastrados ficam como estão
                </>
              ) : (
                <>
                  {res.total} lido(s) · <b className="text-emerald-700">{res.novos} novo(s)</b> · {res.total - res.novos} já cadastrado(s) (ficam como estão)
                </>
              )}
            </span>
            <button className="btn-primary btn-sm ml-auto" disabled={!res.novos || gravando} onClick={confirmar}>
              {gravando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} {semConferir ? `Importar ${res.total}` : `Incluir ${res.novos} novo(s)`}
            </button>
            <button className="btn-secondary btn-sm" onClick={() => setLinhas(null)}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------------------------------------
// Plano de contas
// ------------------------------------------------------------------------------------------------

function AbaPlano({ catalogo, recarregar }: { catalogo: Catalogo; recarregar: () => Promise<void> }) {
  const [busca, setBusca] = useState('')
  const [nova, setNova] = useState({ reduzido: '', classificacao: '', descricao: '', tipo: 'A' as 'A' | 'S' })
  const [erro, setErro] = useState<string | null>(null)
  const lerP = useMemo(
    () => (l: string[][], m: MapaPlano) => {
      const r = lerPlano(l, m)
      const novas = novasContas(catalogo.plano, r.contas)
      return { total: r.contas.length, novos: novas.length, avisos: r.avisos, exemplo: r.contas.slice(0, 5).map((c) => [c.classificacao, c.reduzido, c.descricao, c.tipo === 'S' ? 'Sintética' : 'Analítica']) }
    },
    [catalogo.plano],
  )
  const lista = useMemo(() => {
    const t = semAcento(busca)
    const d = t.replace(/\D/g, '')
    return catalogo.plano
      .filter((c) => !t || c.reduzido === t || (d && c.classificacao.replace(/\D/g, '').startsWith(d) && /^[\d.]+$/.test(t)) || semAcento(c.descricao).includes(t))
      .slice(0, 300)
  }, [catalogo.plano, busca])

  async function incluir() {
    setErro(null)
    if (!nova.reduzido.trim() || !nova.descricao.trim()) return setErro('Informe ao menos o código reduzido e a descrição.')
    if (catalogo.conta(nova.reduzido.trim())) return setErro('Já existe uma conta com esse código reduzido.')
    const { error } = await supabase.from('cb_plano_contas').insert({ ...nova, reduzido: nova.reduzido.trim(), classificacao: nova.classificacao.trim(), descricao: nova.descricao.trim() })
    if (error) return setErro(error.message)
    setNova({ reduzido: '', classificacao: '', descricao: '', tipo: 'A' })
    await recarregar()
  }

  async function excluir(id?: string) {
    if (!id || !confirm('Excluir esta conta do plano? Lançamentos já classificados com ela continuam com o código.')) return
    const { error } = await supabase.from('cb_plano_contas').delete().eq('id', id)
    if (error) return setErro(error.message)
    await recarregar()
  }

  return (
    <div className="space-y-4">
      <Importador<MapaPlano>
        titulo="Importar plano de contas"
        explicacao="Excel ou CSV exportado do sistema contábil, com o código reduzido, a classificação (código completo) e a descrição. Importar de novo só acrescenta as contas novas."
        detectar={detectarMapaPlano}
        campos={[
          { chave: 'classificacao', rotulo: 'Classificação (código completo)' },
          { chave: 'reduzido', rotulo: 'Código reduzido' },
          { chave: 'descricao', rotulo: 'Descrição' },
          { chave: 'tipo', rotulo: 'Tipo (A/S) — opcional' },
        ]}
        ler={lerP}
        gravar={async (l, m) => {
          const novas = novasContas(catalogo.plano, lerPlano(l, m).contas)
          await inserirEmLotes('cb_plano_contas', novas)
          await recarregar()
          return novas.length
        }}
      />
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="grid gap-2 sm:grid-cols-[8rem_10rem_minmax(0,1fr)_8rem_auto]">
          <input className="input py-1.5 text-sm" placeholder="Reduzido" value={nova.reduzido} onChange={(e) => setNova({ ...nova, reduzido: e.target.value })} />
          <input className="input py-1.5 text-sm" placeholder="Classificação" value={nova.classificacao} onChange={(e) => setNova({ ...nova, classificacao: e.target.value })} />
          <input className="input py-1.5 text-sm" placeholder="Descrição da conta" value={nova.descricao} onChange={(e) => setNova({ ...nova, descricao: e.target.value })} />
          <select className="input cursor-pointer py-1.5 text-sm" value={nova.tipo} onChange={(e) => setNova({ ...nova, tipo: e.target.value as 'A' | 'S' })}>
            <option value="A">Analítica</option>
            <option value="S">Sintética</option>
          </select>
          <button className="btn-secondary btn-sm" onClick={incluir}>
            <Plus className="h-4 w-4" /> Incluir conta
          </button>
        </div>
        {erro && <p className="mt-2 text-sm text-rose-600">{erro}</p>}
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 p-3">
          <input className="input py-1.5 text-sm" placeholder="Buscar por código reduzido, classificação ou nome" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <div className="max-h-[28rem] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-3 py-2">Classificação</th>
                <th className="px-3 py-2 text-right">Reduzido</th>
                <th className="px-3 py-2">Descrição</th>
                <th className="px-3 py-2">Tipo</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {lista.map((c) => (
                <tr key={c.id ?? c.reduzido} className={`border-t border-slate-100 ${c.tipo === 'S' ? 'font-semibold text-slate-800' : 'text-slate-600'}`}>
                  <td className="px-3 py-1.5 tabular-nums">{c.classificacao}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{c.reduzido}</td>
                  <td className="px-3 py-1.5">{c.descricao}</td>
                  <td className="px-3 py-1.5 text-xs">{c.tipo === 'S' ? 'Sintética' : 'Analítica'}</td>
                  <td className="px-2">
                    <button className="icon-btn" title="Excluir" onClick={() => excluir(c.id)}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
              {!lista.length && (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-slate-400">
                    {catalogo.plano.length ? 'Nenhuma conta encontrada.' : 'Plano de contas ainda não importado.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------------------------------------
// Históricos padrão
// ------------------------------------------------------------------------------------------------

function AbaHistoricos({ catalogo, recarregar }: { catalogo: Catalogo; recarregar: () => Promise<void> }) {
  const [busca, setBusca] = useState('')
  const [novo, setNovo] = useState({ codigo: '', descricao: '' })
  const [erro, setErro] = useState<string | null>(null)
  const lerH = useMemo(
    () => (l: string[][], m: MapaHistorico) => {
      const r = lerHistoricos(l, m)
      const novos = novosHistoricos(catalogo.historicos, r.historicos)
      return { total: r.historicos.length, novos: novos.length, avisos: r.avisos, exemplo: r.historicos.slice(0, 5).map((h) => [h.codigo, h.descricao]) }
    },
    [catalogo.historicos],
  )
  const lista = useMemo(() => {
    const t = semAcento(busca)
    return catalogo.historicos.filter((h) => !t || h.codigo.startsWith(t) || semAcento(h.descricao).includes(t)).slice(0, 300)
  }, [catalogo.historicos, busca])

  async function incluir() {
    setErro(null)
    if (!novo.codigo.trim() || !novo.descricao.trim()) return setErro('Informe o código e a descrição.')
    if (catalogo.historico(novo.codigo.trim())) return setErro('Já existe um histórico com esse código.')
    const { error } = await supabase.from('cb_historicos').insert({ codigo: novo.codigo.trim(), descricao: novo.descricao.trim() })
    if (error) return setErro(error.message)
    setNovo({ codigo: '', descricao: '' })
    await recarregar()
  }

  async function excluir(id?: string) {
    if (!id || !confirm('Excluir este histórico padrão?')) return
    const { error } = await supabase.from('cb_historicos').delete().eq('id', id)
    if (error) return setErro(error.message)
    await recarregar()
  }

  return (
    <div className="space-y-4">
      <Importador<MapaHistorico>
        titulo="Importar históricos padrão"
        explicacao="Excel ou CSV com o código e a descrição do histórico. Importar de novo não duplica: só entram os códigos que ainda não existiam."
        detectar={detectarMapaHistorico}
        campos={[
          { chave: 'codigo', rotulo: 'Código' },
          { chave: 'descricao', rotulo: 'Descrição' },
        ]}
        ler={lerH}
        gravar={async (l, m) => {
          const novos = novosHistoricos(catalogo.historicos, lerHistoricos(l, m).historicos)
          await inserirEmLotes('cb_historicos', novos)
          await recarregar()
          return novos.length
        }}
      />
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="grid gap-2 sm:grid-cols-[8rem_minmax(0,1fr)_auto]">
          <input className="input py-1.5 text-sm" placeholder="Código" value={novo.codigo} onChange={(e) => setNovo({ ...novo, codigo: e.target.value })} />
          <input className="input py-1.5 text-sm" placeholder="Descrição do histórico" value={novo.descricao} onChange={(e) => setNovo({ ...novo, descricao: e.target.value })} />
          <button className="btn-secondary btn-sm" onClick={incluir}>
            <Plus className="h-4 w-4" /> Incluir histórico
          </button>
        </div>
        {erro && <p className="mt-2 text-sm text-rose-600">{erro}</p>}
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 p-3">
          <input className="input py-1.5 text-sm" placeholder="Buscar por código ou descrição" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <div className="max-h-[28rem] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="w-24 px-3 py-2 text-right">Código</th>
                <th className="px-3 py-2">Descrição</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {lista.map((h) => (
                <tr key={h.id ?? h.codigo} className="border-t border-slate-100 text-slate-600">
                  <td className="px-3 py-1.5 text-right tabular-nums">{h.codigo}</td>
                  <td className="px-3 py-1.5">{h.descricao}</td>
                  <td className="px-2">
                    <button className="icon-btn" title="Excluir" onClick={() => excluir(h.id)}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
              {!lista.length && (
                <tr>
                  <td colSpan={3} className="px-3 py-8 text-center text-slate-400">
                    {catalogo.historicos.length ? 'Nenhum histórico encontrado.' : 'Históricos ainda não importados.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------------------------------------
// Lançamentos padrão (regras)
// ------------------------------------------------------------------------------------------------

function AbaRegras({
  catalogo,
  regras,
  clienteId,
  empresaNome,
  recarregar,
  editar,
}: {
  catalogo: Catalogo
  regras: Regra[]
  clienteId: string
  empresaNome: string
  recarregar: () => Promise<void>
  editar: (r: Partial<Regra> | null) => void
}) {
  const [busca, setBusca] = useState('')
  const lista = regras
    .filter((r) => !busca || semAcento(`${r.nome} ${r.texto}`).includes(semAcento(busca)))
    .sort((a, b) => Number(b.cliente_id === clienteId) - Number(a.cliente_id === clienteId) || a.texto.localeCompare(b.texto))

  async function excluir(r: Regra) {
    if (!confirm(`Excluir o lançamento padrão "${r.nome || r.texto}"? Os movimentos já classificados continuam como estão.`)) return
    const { error } = await supabase.from('cb_regras').delete().eq('id', r.id)
    if (error) return alert(error.message)
    await recarregar()
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <p className="min-w-0 flex-1 text-xs text-slate-500">
          Ao importar o extrato, cada movimento cuja descrição tiver o trecho cadastrado já vem classificado com a conta, o histórico e o complemento do lançamento padrão. Os da empresa
          ({empresaNome}) valem antes dos gerais (todas as empresas).
        </p>
        <input className="input w-60 py-1.5 text-sm" placeholder="Buscar" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <button className="btn-primary btn-sm" onClick={() => editar({ cliente_id: clienteId })}>
          <Plus className="h-4 w-4" /> Novo lançamento padrão
        </button>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="px-3 py-2">Quando a descrição tiver</th>
              <th className="px-3 py-2">Movimento</th>
              <th className="px-3 py-2">Conta</th>
              <th className="px-3 py-2">Histórico</th>
              <th className="px-3 py-2">Complemento</th>
              <th className="px-3 py-2">Vale para</th>
              <th className="w-20" />
            </tr>
          </thead>
          <tbody>
            {lista.map((r) => (
              <tr key={r.id} className={`border-t border-slate-100 ${r.ativo ? 'text-slate-700' : 'text-slate-400 line-through'}`}>
                <td className="px-3 py-2">
                  <b>{r.texto}</b>
                  {r.nome && <div className="text-xs text-slate-400">{r.nome}</div>}
                </td>
                <td className="px-3 py-2 text-xs">{NOMES_NATUREZA[r.natureza]}</td>
                <td className="px-3 py-2">
                  <b className="tabular-nums">{r.conta}</b> <span className="text-xs text-slate-500">{catalogo.conta(r.conta)?.descricao ?? (r.conta ? '(não está no plano)' : '')}</span>
                </td>
                <td className="px-3 py-2">
                  <b className="tabular-nums">{r.historico}</b> <span className="text-xs text-slate-500">{catalogo.historico(r.historico)?.descricao}</span>
                </td>
                <td className="px-3 py-2 text-xs">
                  {r.complemento ? r.complemento.replace(/\{descri[cç][aã]o\}/gi, '[descrição do extrato]') : <i className="text-slate-400">descrição do extrato</i>}
                  {r.tem_nf && <span className="ml-1 rounded bg-amber-100 px-1.5 text-amber-800">Tem NF</span>}
                </td>
                <td className="px-3 py-2 text-xs">{r.cliente_id ? 'Esta empresa' : r.clientes?.length ? `${r.clientes.length} empresa(s) escolhida(s)` : 'Todas as empresas'}</td>
                <td className="px-2 whitespace-nowrap">
                  <button className="icon-btn" title="Editar" onClick={() => editar(r)}>
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button className="icon-btn" title="Excluir" onClick={() => excluir(r)}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
            {!lista.length && (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-slate-400">
                  Nenhum lançamento padrão. Dica: na tabela de movimentos, use o botão ✦ de uma linha para criar a partir dela.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export interface EmpresaRef {
  id: string
  codigo: number
  razao_social: string
}

const CAIXA = 'h-5 w-5 shrink-0 cursor-pointer accent-brand-600'
const NOMES_MODO: Record<ModoComplemento, string> = {
  descricao: 'Só a descrição do extrato',
  texto_antes: 'Meu texto + descrição do extrato',
  texto_depois: 'Descrição do extrato + meu texto',
  so_texto: 'Só o meu texto',
}

type Escopo = 'empresa' | 'escolhidas' | 'todas'

/** Formulário do lançamento padrão (novo, editar ou criado a partir de um movimento). */
export function ModalRegra({
  inicial,
  catalogo,
  clienteId,
  empresas,
  exemplo,
  onClose,
  onSalvo,
}: {
  inicial: Partial<Regra>
  catalogo: Catalogo
  clienteId: string
  empresas: EmpresaRef[]
  /** Descrição de um movimento, para mostrar como fica o complemento. */
  exemplo?: string
  onClose: () => void
  onSalvo: (r: Regra, aplicar: boolean) => void
}) {
  const comp = lerModoComplemento(inicial.complemento ?? '')
  const escopoInicial: Escopo = !inicial.id || inicial.cliente_id ? 'empresa' : inicial.clientes?.length ? 'escolhidas' : 'todas'
  const [r, setR] = useState({
    nome: inicial.nome ?? '',
    texto: inicial.texto ?? '',
    natureza: inicial.natureza ?? ('A' as NaturezaRegra),
    conta: inicial.conta ?? '',
    historico: inicial.historico ?? '',
    modo: comp.modo,
    textoComp: comp.texto,
    tem_nf: inicial.tem_nf ?? false,
    ativo: inicial.ativo ?? true,
  })
  const [escopo, setEscopo] = useState<Escopo>(escopoInicial)
  const [escolhidas, setEscolhidas] = useState<Set<string>>(() => new Set(inicial.clientes?.length ? inicial.clientes : clienteId ? [clienteId] : []))
  const [buscaEmp, setBuscaEmp] = useState('')
  const [aplicar, setAplicar] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const empresaAtual = empresas.find((e) => e.id === clienteId)
  const rotuloEmp = (e: EmpresaRef) => `${String(e.codigo).padStart(3, '0')} - ${e.razao_social}`

  const listaEmp = useMemo(() => {
    const t = semAcento(buscaEmp)
    return empresas.filter((e) => !t || semAcento(rotuloEmp(e)).includes(t)).sort((a, b) => Number(escolhidas.has(b.id)) - Number(escolhidas.has(a.id)) || a.codigo - b.codigo)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empresas, buscaEmp])

  async function salvar() {
    setErro(null)
    if (!r.texto.trim()) return setErro('Informe o trecho que identifica o movimento na descrição do extrato.')
    if (!r.conta) return setErro('Escolha a conta.')
    if (r.modo !== 'descricao' && !r.textoComp.trim()) return setErro('Escreva o texto do complemento (ou escolha "Só a descrição do extrato").')
    if (escopo === 'escolhidas' && !escolhidas.size) return setErro('Marque ao menos uma empresa.')
    setSalvando(true)
    const linha = {
      cliente_id: escopo === 'empresa' ? clienteId : null,
      clientes: escopo === 'escolhidas' ? [...escolhidas] : [],
      nome: r.nome.trim(),
      texto: r.texto.trim(),
      natureza: r.natureza,
      conta: r.conta,
      historico: r.historico,
      complemento: montarComplemento(r.modo, r.textoComp),
      tem_nf: r.tem_nf,
      ativo: r.ativo,
    }
    const q = inicial.id ? supabase.from('cb_regras').update(linha).eq('id', inicial.id).select() : supabase.from('cb_regras').insert(linha).select()
    const { data, error } = await q
    setSalvando(false)
    if (error) return setErro(error.message)
    const salva = (data as Regra[])[0]
    onSalvo({ ...salva, clientes: salva.clientes ?? [] }, aplicar)
  }

  const conta = catalogo.conta(r.conta)
  const hist = catalogo.historico(r.historico)
  const previa = complementoDaRegra({ complemento: montarComplemento(r.modo, r.textoComp) }, exemplo || 'PIX RECEBIDO CLIENTE EXEMPLO LTDA')
  const rotulo = 'mb-1.5 block text-sm font-semibold text-slate-700'
  return (
    <Modal
      title={inicial.id ? 'Editar lançamento padrão' : 'Novo lançamento padrão'}
      subtitulo="Classifica automaticamente, ao importar o extrato, os movimentos de um mesmo cliente, fornecedor ou tipo (ex.: tarifas)."
      onClose={onClose}
      largura="max-w-4xl"
      footer={
        <>
          <label className="mr-auto flex cursor-pointer items-center gap-2.5 text-sm text-slate-700">
            <input type="checkbox" className={CAIXA} checked={aplicar} onChange={(e) => setAplicar(e.target.checked)} /> Aplicar agora nos movimentos que ainda estão sem conta
          </label>
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" onClick={salvar} disabled={salvando}>
            {salvando && <Loader2 className="h-4 w-4 animate-spin" />} Salvar
          </button>
        </>
      }
    >
      <div className="space-y-5 rounded-2xl bg-white p-5 ring-1 ring-slate-200">
        <label className="block">
          <span className={rotulo}>Quando a descrição do extrato tiver</span>
          <input className="input py-2.5 text-base" value={r.texto} autoFocus onChange={(e) => setR({ ...r, texto: e.target.value })} placeholder="Ex.: MERCADO LIVRE; 12.345.678/0001-90" />
          <span className="mt-1 block text-xs text-slate-500">Separe por ";" para aceitar mais de um trecho (basta um aparecer). CNPJ/CPF é comparado só pelos números. Maiúsculas e acentos não importam.</span>
        </label>
        <div className="grid gap-5 sm:grid-cols-2">
          <label className="block">
            <span className={rotulo}>Nome (opcional)</span>
            <input className="input py-2.5 text-base" value={r.nome} onChange={(e) => setR({ ...r, nome: e.target.value })} placeholder="Ex.: Cliente ABC" />
          </label>
          <label className="block">
            <span className={rotulo}>Movimentos</span>
            <select className="input cursor-pointer py-2.5 text-base" value={r.natureza} onChange={(e) => setR({ ...r, natureza: e.target.value as NaturezaRegra })}>
              {(Object.keys(NOMES_NATUREZA) as NaturezaRegra[]).map((n) => (
                <option key={n} value={n}>
                  {NOMES_NATUREZA[n]}
                </option>
              ))}
            </select>
          </label>
          <div>
            <span className={rotulo}>Conta (contrapartida do banco)</span>
            <CampoCodigo
              valor={r.conta}
              onChange={(v) => setR({ ...r, conta: v })}
              buscar={catalogo.buscarConta}
              resolver={catalogo.resolverConta}
              placeholder="Reduzido, classificação ou nome"
              className="input py-2.5 text-base"
            />
            <span className="mt-1 block truncate text-sm text-slate-600">{conta ? `${conta.classificacao} · ${conta.descricao}` : ' '}</span>
          </div>
          <div>
            <span className={rotulo}>Histórico padrão</span>
            <CampoCodigo valor={r.historico} onChange={(v) => setR({ ...r, historico: v })} buscar={catalogo.buscarHistorico} resolver={catalogo.resolverHistorico} placeholder="Código ou descrição" className="input py-2.5 text-base" />
            <span className="mt-1 block truncate text-sm text-slate-600">{hist?.descricao ?? (r.historico ? '' : 'Vazio = histórico padrão da conta bancária')}</span>
          </div>
        </div>

        <div>
          <span className={rotulo}>Complemento do histórico</span>
          <div className="grid gap-2 sm:grid-cols-2">
            {(Object.keys(NOMES_MODO) as ModoComplemento[]).map((m) => (
              <label key={m} className={`flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm ring-1 ${r.modo === m ? 'bg-brand-50 font-semibold text-brand-800 ring-brand-300' : 'text-slate-700 ring-slate-200'}`}>
                <input type="radio" className={CAIXA} checked={r.modo === m} onChange={() => setR({ ...r, modo: m })} /> {NOMES_MODO[m]}
              </label>
            ))}
          </div>
          {r.modo !== 'descricao' && (
            <input
              className="input mt-2 py-2.5 text-base"
              value={r.textoComp}
              onChange={(e) => setR({ ...r, textoComp: e.target.value })}
              placeholder={r.modo === 'texto_antes' ? 'Ex.: Recebimento de vendas -' : r.modo === 'texto_depois' ? 'Ex.: - ref. vendas Amazon' : 'Ex.: Tarifa bancária'}
            />
          )}
          <p className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600">
            Fica assim: <b className="text-slate-800">{previa || '—'}</b>
            {r.tem_nf && <span className="text-slate-500"> - NF 1234</span>}
          </p>
        </div>

        <div className="flex flex-wrap gap-x-8 gap-y-3">
          <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700">
            <input type="checkbox" className={CAIXA} checked={r.tem_nf} onChange={(e) => setR({ ...r, tem_nf: e.target.checked })} /> Tem NF (pede o número da nota no lançamento)
          </label>
          <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700">
            <input type="checkbox" className={CAIXA} checked={r.ativo} onChange={(e) => setR({ ...r, ativo: e.target.checked })} /> Ativo
          </label>
        </div>

        <div>
          <span className={rotulo}>Vale para</span>
          <div className="grid gap-2 sm:grid-cols-3">
            {(
              [
                ['empresa', `Só esta empresa${empresaAtual ? ` (${String(empresaAtual.codigo).padStart(3, '0')})` : ''}`],
                ['escolhidas', 'Empresas que eu escolher'],
                ['todas', 'Todas as empresas'],
              ] as [Escopo, string][]
            ).map(([v, t]) => (
              <label key={v} className={`flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm ring-1 ${escopo === v ? 'bg-brand-50 font-semibold text-brand-800 ring-brand-300' : 'text-slate-700 ring-slate-200'}`}>
                <input type="radio" className={CAIXA} checked={escopo === v} onChange={() => setEscopo(v)} /> {t}
              </label>
            ))}
          </div>
          {escopo === 'escolhidas' && (
            <div className="mt-2 rounded-xl ring-1 ring-slate-200">
              <div className="flex items-center gap-2 border-b border-slate-100 p-2">
                <input className="input flex-1 py-2" placeholder="Buscar empresa por código ou nome" value={buscaEmp} onChange={(e) => setBuscaEmp(e.target.value)} />
                <span className="text-sm font-semibold whitespace-nowrap text-brand-700">{escolhidas.size} marcada(s)</span>
                <button className="text-xs font-semibold text-slate-500 hover:underline" onClick={() => setEscolhidas(new Set())}>
                  Desmarcar todas
                </button>
              </div>
              <div className="max-h-64 overflow-y-auto p-1">
                {listaEmp.map((e) => (
                  <label key={e.id} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
                    <input
                      type="checkbox"
                      className={CAIXA}
                      checked={escolhidas.has(e.id)}
                      onChange={(ev) =>
                        setEscolhidas((s) => {
                          const n = new Set(s)
                          if (ev.target.checked) n.add(e.id)
                          else n.delete(e.id)
                          return n
                        })
                      }
                    />
                    {rotuloEmp(e)}
                  </label>
                ))}
                {!listaEmp.length && <p className="p-3 text-center text-sm text-slate-400">Nenhuma empresa encontrada.</p>}
              </div>
            </div>
          )}
        </div>
        {erro && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-600">{erro}</p>}
      </div>
    </Modal>
  )
}

// ------------------------------------------------------------------------------------------------
// Contas bancárias da empresa
// ------------------------------------------------------------------------------------------------

export const nomeContaBancaria = (c: ContaBancaria) =>
  c.apelido || [c.banco_nome || (c.banco_codigo ? `Banco ${c.banco_codigo}` : 'Banco'), c.agencia && `ag. ${c.agencia}`, c.conta && `c/c ${c.conta}`].filter(Boolean).join(' · ')

function AbaContas({ catalogo, contas, clienteId, recarregar }: { catalogo: Catalogo; contas: ContaBancaria[]; clienteId: string; recarregar: () => Promise<void> }) {
  const [editando, setEditando] = useState<Partial<ContaBancaria> | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  async function salvar() {
    if (!editando) return
    setErro(null)
    const b = NOMES_BANCOS.find((x) => x.codigo === editando.banco_codigo)
    const linha = {
      cliente_id: clienteId,
      banco_codigo: editando.banco_codigo ?? '',
      banco_nome: editando.banco_nome || b?.nome || '',
      agencia: (editando.agencia ?? '').trim(),
      conta: (editando.conta ?? '').trim(),
      conta_contabil: editando.conta_contabil ?? '',
      historico_credito: editando.historico_credito ?? '',
      historico_debito: editando.historico_debito ?? '',
      apelido: (editando.apelido ?? '').trim(),
    }
    const { error } = editando.id ? await supabase.from('cb_contas_bancarias').update(linha).eq('id', editando.id) : await supabase.from('cb_contas_bancarias').insert(linha)
    if (error) return setErro(error.message.includes('duplicate') ? 'Já existe essa conta bancária para a empresa.' : error.message)
    setEditando(null)
    await recarregar()
  }

  async function excluir(c: ContaBancaria) {
    if (!confirm(`Excluir a conta ${nomeContaBancaria(c)}? TODOS os movimentos importados dela serão apagados.`)) return
    const { error } = await supabase.from('cb_contas_bancarias').delete().eq('id', c.id)
    if (error) return setErro(error.message)
    await recarregar()
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <p className="min-w-0 flex-1 text-xs text-slate-500">
          Cada conta bancária da empresa aponta para a sua conta no plano (código reduzido): ela vai no <b>débito</b> dos créditos do extrato e no <b>crédito</b> dos débitos do extrato. Os
          históricos padrão daqui são sugeridos quando nenhum lançamento padrão se aplica.
        </p>
        <button className="btn-primary btn-sm" onClick={() => setEditando({})}>
          <Plus className="h-4 w-4" /> Nova conta bancária
        </button>
      </div>
      {erro && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-600">{erro}</p>}
      {editando && <FormContaBancaria valor={editando} onChange={setEditando} catalogo={catalogo} onSalvar={salvar} onCancelar={() => setEditando(null)} />}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="px-3 py-2">Banco</th>
              <th className="px-3 py-2">Agência / conta</th>
              <th className="px-3 py-2">Conta contábil</th>
              <th className="px-3 py-2">Hist. entradas</th>
              <th className="px-3 py-2">Hist. saídas</th>
              <th className="w-20" />
            </tr>
          </thead>
          <tbody>
            {contas.map((c) => (
              <tr key={c.id} className="border-t border-slate-100 text-slate-700">
                <td className="px-3 py-2">
                  <b>{c.apelido || c.banco_nome}</b>
                  <div className="text-xs text-slate-400">
                    {c.banco_codigo} {c.apelido && c.banco_nome}
                  </div>
                </td>
                <td className="px-3 py-2 tabular-nums">
                  {c.agencia || '—'} / {c.conta || '—'}
                </td>
                <td className="px-3 py-2">
                  {c.conta_contabil ? (
                    <>
                      <b className="tabular-nums">{c.conta_contabil}</b> <span className="text-xs text-slate-500">{catalogo.conta(c.conta_contabil)?.descricao}</span>
                    </>
                  ) : (
                    <span className="text-xs font-semibold text-rose-600">Falta informar</span>
                  )}
                </td>
                <td className="px-3 py-2 text-xs">
                  {c.historico_credito} {catalogo.historico(c.historico_credito)?.descricao}
                </td>
                <td className="px-3 py-2 text-xs">
                  {c.historico_debito} {catalogo.historico(c.historico_debito)?.descricao}
                </td>
                <td className="px-2 whitespace-nowrap">
                  <button className="icon-btn" title="Editar" onClick={() => setEditando(c)}>
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button className="icon-btn" title="Excluir" onClick={() => excluir(c)}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
            {!contas.length && (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-slate-400">
                  Nenhuma conta bancária. Ela é criada também ao importar o primeiro extrato.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function FormContaBancaria({
  valor,
  onChange,
  catalogo,
  onSalvar,
  onCancelar,
}: {
  valor: Partial<ContaBancaria>
  onChange: (v: Partial<ContaBancaria>) => void
  catalogo: Catalogo
  onSalvar?: () => void
  onCancelar?: () => void
}) {
  const conta = catalogo.conta(valor.conta_contabil ?? '')
  return (
    <div className="grid gap-3 rounded-2xl border border-brand-200 bg-brand-50/40 p-4 sm:grid-cols-2 lg:grid-cols-4">
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-slate-600">Banco</span>
        <select
          className="input cursor-pointer"
          value={valor.banco_codigo ?? ''}
          onChange={(e) => onChange({ ...valor, banco_codigo: e.target.value, banco_nome: NOMES_BANCOS.find((b) => b.codigo === e.target.value)?.nome ?? valor.banco_nome ?? '' })}
        >
          <option value="">—</option>
          {valor.banco_codigo && !NOMES_BANCOS.some((b) => b.codigo === valor.banco_codigo) && <option value={valor.banco_codigo}>{valor.banco_nome || valor.banco_codigo}</option>}
          {NOMES_BANCOS.map((b) => (
            <option key={b.codigo} value={b.codigo}>
              {b.codigo} - {b.nome}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-slate-600">Agência</span>
        <input className="input" value={valor.agencia ?? ''} onChange={(e) => onChange({ ...valor, agencia: e.target.value })} />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-slate-600">Conta</span>
        <input className="input" value={valor.conta ?? ''} onChange={(e) => onChange({ ...valor, conta: e.target.value })} />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-slate-600">Apelido (opcional)</span>
        <input className="input" value={valor.apelido ?? ''} onChange={(e) => onChange({ ...valor, apelido: e.target.value })} placeholder="Ex.: Itaú movimento" />
      </label>
      <div className="sm:col-span-2">
        <span className="mb-1 block text-xs font-semibold text-slate-600">Conta contábil do banco (plano de contas)</span>
        <CampoCodigo
          valor={valor.conta_contabil ?? ''}
          onChange={(v) => onChange({ ...valor, conta_contabil: v })}
          buscar={catalogo.buscarConta}
          resolver={catalogo.resolverConta}
          placeholder="Reduzido, classificação ou nome (ex.: 88, 1.1.1.02.003, Itaú)"
          className="input"
        />
        <span className="mt-1 block truncate text-xs text-slate-500">{conta ? `${conta.classificacao} ${conta.descricao}` : ' '}</span>
      </div>
      <div>
        <span className="mb-1 block text-xs font-semibold text-slate-600">Histórico padrão das entradas</span>
        <CampoCodigo
          valor={valor.historico_credito ?? ''}
          onChange={(v) => onChange({ ...valor, historico_credito: v })}
          buscar={catalogo.buscarHistorico}
          resolver={catalogo.resolverHistorico}
          className="input"
          placeholder="Código"
        />
        <span className="mt-1 block truncate text-xs text-slate-500">{catalogo.historico(valor.historico_credito ?? '')?.descricao ?? ' '}</span>
      </div>
      <div>
        <span className="mb-1 block text-xs font-semibold text-slate-600">Histórico padrão das saídas</span>
        <CampoCodigo
          valor={valor.historico_debito ?? ''}
          onChange={(v) => onChange({ ...valor, historico_debito: v })}
          buscar={catalogo.buscarHistorico}
          resolver={catalogo.resolverHistorico}
          className="input"
          placeholder="Código"
        />
        <span className="mt-1 block truncate text-xs text-slate-500">{catalogo.historico(valor.historico_debito ?? '')?.descricao ?? ' '}</span>
      </div>
      {onSalvar && (
        <div className="flex justify-end gap-2 sm:col-span-2 lg:col-span-4">
          <button className="btn-secondary btn-sm" onClick={onCancelar}>
            Cancelar
          </button>
          <button className="btn-primary btn-sm" onClick={onSalvar}>
            Salvar conta bancária
          </button>
        </div>
      )}
    </div>
  )
}
