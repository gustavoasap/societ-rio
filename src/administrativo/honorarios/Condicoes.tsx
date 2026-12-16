import { useMemo, useState } from 'react'
import { AlertTriangle, Check, Download, FileSpreadsheet, FileUp, Handshake, ListChecks, Plus, Save, Trash2, Undo2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { formatarData } from '../../lib/format'
import { baixarArquivo, gerarXlsxAbas, TIPO_XLSX, type AbaPlanilha } from '../../lib/planilha'
import { lerPlanilhaArquivo } from '../../lib/planilhaSimples'
import { CampoData, CampoMes } from '../../components/CampoData'
import { Field, Modal } from '../../components/ui'
import {
  DIA_CORTE,
  fimPeriodo,
  mesesEntre,
  mesHoje,
  resolverCondicao,
  somarMes,
  type ClienteHon,
  type CondicaoCliente,
  type PeriodoParceiro,
  type PlanoParceiro,
} from './calculo'
import { mesCurto, nomeMes, valorTexto } from './util'
import { analisarCondicoes, type LinhaCond, type NivelCond } from './condImport'

const cod = (n: number) => String(n).padStart(3, '0')
const formatarCnpj = (c: string | null) => (c && c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : (c ?? ''))
/** Valor da condição no select: '' = não informada, 'sem' = sem cobertura (caução), ou o id do plano. */
const SEM = 'sem'
const valorCond = (c: CondicaoCliente | undefined) => (!c ? '' : (c.plano_id ?? SEM))

/** Mensalidade que o parceiro deve pagar num mês (para o relatório do boleto). */
export interface ItemParceiro {
  mes: string
  cliente: ClienteHon
  parcela: number
  total: number
  /** null = cliente sem honorário cadastrado no mês */
  valor: number | null
  situacao: string
  recebidoEm: string | null
}

type Aba = 'clientes' | 'planos' | 'relatorio'

/** "Detalhar condições": planos de isenção de cada parceiro, condição de cada cliente (em lote) e o que cobrar do parceiro por mês. */
export function DetalharCondicoes({
  clientes,
  parceiros,
  planos,
  condicoes,
  periodosManuais,
  itensParceiro,
  onClose,
  onSalvo,
}: {
  clientes: ClienteHon[]
  parceiros: { id: string; nome: string }[]
  planos: PlanoParceiro[]
  condicoes: CondicaoCliente[]
  periodosManuais: PeriodoParceiro[]
  itensParceiro: (parceiroId: string, meses: string[]) => ItemParceiro[]
  onClose: () => void
  onSalvo: () => void
}) {
  const [aba, setAba] = useState<Aba>(planos.length ? 'clientes' : 'planos')
  const [erro, setErro] = useState<string | null>(null)
  return (
    <Modal
      title="Detalhar condições"
      subtitulo={`Planos de isenção por parceiro e caução. Aberto do dia ${DIA_CORTE} em diante, a mensalidade começa no mês seguinte.`}
      onClose={onClose}
      largura="max-w-7xl"
    >
      <div className="flex flex-wrap items-end gap-1 border-b border-slate-200">
        {(
          [
            { id: 'clientes', label: 'Condição dos clientes', icone: ListChecks },
            { id: 'planos', label: 'Planos dos parceiros', icone: Handshake },
            { id: 'relatorio', label: 'A receber do parceiro', icone: FileSpreadsheet },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            onClick={() => setAba(t.id)}
            className={`-mb-px flex cursor-pointer items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-bold transition ${aba === t.id ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
          >
            <t.icone className="h-4 w-4" />
            {t.label}
          </button>
        ))}
      </div>
      {erro && (
        <p className="flex items-center justify-between gap-3 rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600">
          {erro}
          <button className="cursor-pointer text-xs underline" onClick={() => setErro(null)}>
            fechar
          </button>
        </p>
      )}
      {aba === 'clientes' && (
        <CondicoesClientes
          clientes={clientes}
          parceiros={parceiros}
          planos={planos}
          condicoes={condicoes}
          periodosManuais={periodosManuais}
          setErro={setErro}
          onSalvo={onSalvo}
        />
      )}
      {aba === 'planos' && <Planos parceiros={parceiros} planos={planos} condicoes={condicoes} setErro={setErro} onSalvo={onSalvo} />}
      {aba === 'relatorio' && <ReceberParceiro parceiros={parceiros} planos={planos} periodosManuais={periodosManuais} itensParceiro={itensParceiro} />}
    </Modal>
  )
}

function CondicoesClientes({
  clientes,
  parceiros,
  planos,
  condicoes,
  periodosManuais,
  setErro,
  onSalvo,
}: {
  clientes: ClienteHon[]
  parceiros: { id: string; nome: string }[]
  planos: PlanoParceiro[]
  condicoes: CondicaoCliente[]
  periodosManuais: PeriodoParceiro[]
  setErro: (e: string | null) => void
  onSalvo: () => void
}) {
  const nomeParceiro = useMemo(() => new Map(parceiros.map((p) => [p.id, p.nome])), [parceiros])
  const planoPorId = useMemo(() => new Map(planos.map((p) => [p.id, p])), [planos])
  const condPorCliente = useMemo(() => new Map(condicoes.map((c) => [c.cliente_id, c])), [condicoes])
  const comManual = useMemo(() => new Set(periodosManuais.map((p) => p.cliente_id)), [periodosManuais])
  // Alterações ainda não salvas
  const [novaCond, setNovaCond] = useState<Map<string, string>>(new Map())
  const [novaAbertura, setNovaAbertura] = useState<Map<string, string>>(new Map())
  const [selecao, setSelecao] = useState<Set<string>>(new Set())
  const [busca, setBusca] = useState('')
  const [fParceiro, setFParceiro] = useState('')
  const [fCond, setFCond] = useState('')
  const [lote, setLote] = useState('')
  const [aviso, setAviso] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [importando, setImportando] = useState(false)

  const condDe = (id: string) => (novaCond.has(id) ? novaCond.get(id)! : valorCond(condPorCliente.get(id)))
  const aberturaDe = (c: ClienteHon) => (novaAbertura.has(c.id) ? novaAbertura.get(c.id)! : (c.data_abertura ?? ''))
  /** Planos que o cliente pode usar: só os ativos do parceiro dele (e o atual, mesmo se desativado). */
  const planosDo = (c: ClienteHon) => planos.filter((p) => p.parceiro_id === c.parceiro_id && (p.ativo || condDe(c.id) === p.id))

  const lista = useMemo(() => {
    const t = busca.trim().toLowerCase()
    const dig = t.replace(/\D/g, '')
    return clientes.filter((c) => {
      if (c.status === 'encerrado') return false
      if (fParceiro === '-' ? c.parceiro_id : fParceiro && c.parceiro_id !== fParceiro) return false
      const v = novaCond.has(c.id) ? novaCond.get(c.id)! : valorCond(condPorCliente.get(c.id))
      if (fCond === 'sem_info' && v) return false
      if (fCond === 'com' && !v) return false
      if (fCond === 'caucao' && v !== SEM) return false
      if (fCond === 'plano' && (!v || v === SEM)) return false
      if (!t) return true
      return c.razao_social.toLowerCase().includes(t) || cod(c.codigo).includes(t) || (dig.length >= 3 && (c.cnpj ?? '').includes(dig))
    })
  }, [clientes, busca, fParceiro, fCond, novaCond, condPorCliente])

  const alterados = new Set([...novaCond.keys(), ...novaAbertura.keys()])
  const todosMarcados = lista.length > 0 && lista.every((c) => selecao.has(c.id))

  function definir(id: string, v: string) {
    setNovaCond((m) => {
      const n = new Map(m)
      if (v === valorCond(condPorCliente.get(id))) n.delete(id)
      else n.set(id, v)
      return n
    })
  }

  function aplicarLote() {
    if (!lote || !selecao.size) return
    const plano = lote !== SEM && lote !== '-' ? planoPorId.get(lote) : null
    let aplicados = 0
    const pulados: string[] = []
    for (const id of selecao) {
      const c = clientes.find((x) => x.id === id)
      if (!c) continue
      if (plano && c.parceiro_id !== plano.parceiro_id) {
        pulados.push(c.razao_social)
        continue
      }
      definir(id, lote === '-' ? '' : lote)
      aplicados++
    }
    setAviso(
      `${aplicados} cliente(s) alterado(s).` +
        (pulados.length
          ? ` ${pulados.length} ignorado(s) porque o parceiro na Base de Clientes não é a ${nomeParceiro.get(plano!.parceiro_id)}: ${pulados.slice(0, 5).join(', ')}${pulados.length > 5 ? '...' : ''}`
          : '') +
        ' Clique em Salvar para gravar.',
    )
    setSelecao(new Set())
  }

  async function salvar() {
    setSalvando(true)
    setErro(null)
    const upserts: CondicaoCliente[] = []
    const remover: string[] = []
    for (const [id, v] of novaCond) {
      if (!v) remover.push(id)
      else upserts.push({ cliente_id: id, plano_id: v === SEM ? null : v, observacao: condPorCliente.get(id)?.observacao ?? null })
    }
    for (const [id, d] of novaAbertura) {
      const { error } = await supabase
        .from('adm_clientes')
        .update({ data_abertura: d || null })
        .eq('id', id)
      if (error) {
        setSalvando(false)
        return setErro(`Data de abertura: ${error.message}`)
      }
    }
    if (upserts.length) {
      const { error } = await supabase
        .from('adm_hon_condicao')
        .upsert(
          upserts.map((u) => ({ ...u, atualizado_em: new Date().toISOString() })),
          { onConflict: 'cliente_id' },
        )
      if (error) {
        setSalvando(false)
        return setErro(error.message)
      }
    }
    if (remover.length) {
      const { error } = await supabase.from('adm_hon_condicao').delete().in('cliente_id', remover)
      if (error) {
        setSalvando(false)
        return setErro(error.message)
      }
    }
    setSalvando(false)
    setNovaCond(new Map())
    setNovaAbertura(new Map())
    setAviso(`${alterados.size} cliente(s) salvo(s).`)
    onSalvo()
  }

  const opcoesLote = (
    <>
      <option value="">Aplicar aos marcados...</option>
      <option value={SEM}>Sem cobertura (caução = 1ª mensalidade)</option>
      {parceiros
        .filter((p) => planos.some((x) => x.parceiro_id === p.id && x.ativo))
        .map((p) => (
          <optgroup key={p.id} label={p.nome}>
            {planos
              .filter((x) => x.parceiro_id === p.id && x.ativo)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.nome} ({x.meses} {x.meses === 1 ? 'mês' : 'meses'})
                </option>
              ))}
          </optgroup>
        ))}
      <option value="-">Remover condição</option>
    </>
  )

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <input className="input min-w-56 flex-1" placeholder="Buscar cliente, código ou CNPJ" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <select className="input w-auto" value={fParceiro} onChange={(e) => setFParceiro(e.target.value)}>
          <option value="">Todos os parceiros</option>
          {parceiros.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nome}
            </option>
          ))}
          <option value="-">Sem parceiro</option>
        </select>
        <select className="input w-auto" value={fCond} onChange={(e) => setFCond(e.target.value)}>
          <option value="">Todas as condições</option>
          <option value="sem_info">Condição não informada</option>
          <option value="com">Com condição</option>
          <option value="plano">Plano do parceiro</option>
          <option value="caucao">Sem cobertura (caução)</option>
        </select>
        <button className="btn-secondary" onClick={() => baixarModelo(parceiros, planos)}>
          <Download className="h-4 w-4" />
          Baixar modelo
        </button>
        <button className="btn-primary from-emerald-500 to-emerald-600" onClick={() => setImportando(true)}>
          <FileUp className="h-4 w-4" />
          Importar Excel
        </button>
      </div>
      {importando && (
        <ImportarCondicoes
          clientes={clientes}
          parceiros={parceiros}
          planos={planos}
          condicoes={condicoes}
          onClose={() => setImportando(false)}
          onSalvo={onSalvo}
        />
      )}

      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
        <span className="text-sm font-semibold text-slate-700">{selecao.size} marcado(s)</span>
        <select className="input w-auto min-w-72" value={lote} onChange={(e) => setLote(e.target.value)}>
          {opcoesLote}
        </select>
        <button className="btn-secondary" disabled={!lote || !selecao.size} onClick={aplicarLote}>
          <ListChecks className="h-4 w-4" />
          Aplicar
        </button>
        <span className="ml-auto flex items-center gap-2">
          {alterados.size > 0 && (
            <button
              className="btn-secondary"
              onClick={() => {
                setNovaCond(new Map())
                setNovaAbertura(new Map())
                setAviso(null)
              }}
            >
              <Undo2 className="h-4 w-4" />
              Descartar
            </button>
          )}
          <button className="btn-primary" disabled={!alterados.size || salvando} onClick={salvar}>
            <Save className="h-4 w-4" />
            {salvando ? 'Salvando...' : `Salvar ${alterados.size || ''} alteração(ões)`}
          </button>
        </span>
      </div>
      {aviso && <p className="rounded-xl bg-sky-50 px-4 py-2.5 text-sm text-sky-800">{aviso}</p>}

      <div className="max-h-[55vh] overflow-auto rounded-2xl bg-white ring-1 ring-slate-200/70">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-white text-left text-[0.6875rem] font-bold tracking-wide text-slate-400 uppercase">
            <tr className="border-b border-slate-100">
              <th className="w-8 py-2.5 pl-4">
                <input
                  type="checkbox"
                  checked={todosMarcados}
                  onChange={() => setSelecao(todosMarcados ? new Set() : new Set(lista.map((c) => c.id)))}
                  aria-label="Marcar todos"
                />
              </th>
              <th className="px-2 py-2.5">Cliente</th>
              <th className="px-2 py-2.5">Parceiro</th>
              <th className="px-2 py-2.5">Data de abertura</th>
              <th className="px-2 py-2.5">Condição</th>
              <th className="px-2 py-2.5">Parceiro / caução cobre</th>
              <th className="py-2.5 pr-4 pl-2">Cliente paga a partir de</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lista.map((c) => {
              const v = condDe(c.id)
              const abertura = aberturaDe(c)
              const plano = v && v !== SEM ? (planoPorId.get(v) ?? null) : null
              const r = v ? resolverCondicao({ cliente_id: c.id, plano_id: v === SEM ? null : v, observacao: null }, plano, abertura) : null
              const mudou = alterados.has(c.id)
              const opcoesCliente = planosDo(c)
              return (
                <tr key={c.id} className={mudou ? 'bg-amber-50/60' : ''}>
                  <td className="py-2 pl-4">
                    <input
                      type="checkbox"
                      checked={selecao.has(c.id)}
                      onChange={() =>
                        setSelecao((s) => {
                          const n = new Set(s)
                          if (n.has(c.id)) n.delete(c.id)
                          else n.add(c.id)
                          return n
                        })
                      }
                      aria-label={`Marcar ${c.razao_social}`}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <span className="font-mono text-xs text-slate-400">{cod(c.codigo)}</span>{' '}
                    <span className="font-semibold text-slate-800">{c.razao_social}</span>
                    {comManual.has(c.id) && (
                      <div className="text-[0.6875rem] text-amber-700" title="O período cadastrado em Parceiros tem prioridade sobre o plano">
                        tem período cadastrado em Parceiros
                      </div>
                    )}
                  </td>
                  <td className="px-2 py-2 text-xs font-semibold text-violet-700">
                    {c.parceiro_id ? nomeParceiro.get(c.parceiro_id) : <span className="text-slate-400">—</span>}
                  </td>
                  <td className="w-36 px-2 py-2">
                    <CampoData
                      value={abertura}
                      className="input py-1 text-xs"
                      onChange={(d) =>
                        setNovaAbertura((m) => {
                          const n = new Map(m)
                          if ((d || '') === (c.data_abertura ?? '')) n.delete(c.id)
                          else n.set(c.id, d)
                          return n
                        })
                      }
                    />
                  </td>
                  <td className="px-2 py-2">
                    <select className="input py-1 text-xs" value={v} onChange={(e) => definir(c.id, e.target.value)}>
                      <option value="">— não informada —</option>
                      <option value={SEM}>Sem cobertura (caução)</option>
                      {opcoesCliente.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nome} ({p.meses} {p.meses === 1 ? 'mês' : 'meses'})
                        </option>
                      ))}
                    </select>
                    {!c.parceiro_id && <div className="mt-0.5 text-[0.6875rem] text-slate-400">sem parceiro na Base: só caução</div>}
                    {c.parceiro_id && !opcoesCliente.length && (
                      <div className="mt-0.5 text-[0.6875rem] text-slate-400">parceiro sem plano cadastrado</div>
                    )}
                  </td>
                  <td className="px-2 py-2 text-xs whitespace-nowrap">
                    {!v ? (
                      <span className="text-slate-300">—</span>
                    ) : !r ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        informe a abertura
                      </span>
                    ) : r.periodo ? (
                      <span className="font-semibold text-violet-700">
                        {nomeParceiro.get(r.periodo.parceiro_id)}: {mesCurto(r.primeiroMes)}
                        {r.periodo.meses > 1 && ` a ${mesCurto(fimPeriodo(r.periodo))}`}
                      </span>
                    ) : (
                      <span className="font-semibold text-sky-700">Caução: {mesCurto(r.mesCaucao!)}</span>
                    )}
                    {r && abertura && Number(abertura.slice(8, 10)) >= DIA_CORTE && (
                      <div className="text-[0.6875rem] text-slate-400">aberto após dia {DIA_CORTE}: {mesCurto(abertura.slice(0, 7))} não conta</div>
                    )}
                  </td>
                  <td className="py-2 pr-4 pl-2 font-bold whitespace-nowrap text-slate-800">{r ? mesCurto(r.clientePagaDe) : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!lista.length && <p className="p-8 text-center text-sm text-slate-400">Nenhum cliente encontrado.</p>}
      </div>
      <p className="text-xs text-slate-500">
        Plano do parceiro: o parceiro paga os N primeiros meses e o cliente passa a pagar no mês seguinte. Sem cobertura: o caução pago na abertura é a 1ª
        mensalidade. Em ambos, empresa aberta do dia {DIA_CORTE} ao fim do mês começa a contar no mês seguinte. A data de abertura alterada aqui é gravada na
        Base de Clientes.
      </p>
    </>
  )
}

function Planos({
  parceiros,
  planos,
  condicoes,
  setErro,
  onSalvo,
}: {
  parceiros: { id: string; nome: string }[]
  planos: PlanoParceiro[]
  condicoes: CondicaoCliente[]
  setErro: (e: string | null) => void
  onSalvo: () => void
}) {
  const padrao = parceiros.find((p) => /way/i.test(p.nome))?.id ?? parceiros[0]?.id ?? ''
  const [parceiro, setParceiro] = useState(padrao)
  const [meses, setMeses] = useState('3')
  const [nome, setNome] = useState('')
  const [salvando, setSalvando] = useState(false)
  const uso = useMemo(() => {
    const m = new Map<string, number>()
    for (const c of condicoes) if (c.plano_id) m.set(c.plano_id, (m.get(c.plano_id) ?? 0) + 1)
    return m
  }, [condicoes])
  const n = Number(meses)
  const nomeP = parceiros.find((p) => p.id === parceiro)?.nome ?? ''
  const sugestao = Number.isInteger(n) && n > 0 ? `${nomeP} - ${n} ${n === 1 ? 'mês' : 'meses'}` : ''

  async function incluir() {
    if (!parceiro) return setErro('Escolha o parceiro.')
    if (!Number.isInteger(n) || n < 1 || n > 120) return setErro('Informe o número de meses de isenção (1 a 120).')
    const nomeFinal = nome.trim() || sugestao
    // Pode haver mais de um plano com os mesmos meses; o que não pode é repetir o nome no mesmo parceiro
    if (planos.some((p) => p.parceiro_id === parceiro && p.nome.trim().toLowerCase() === nomeFinal.toLowerCase()))
      return setErro(`A ${nomeP} já tem um plano chamado "${nomeFinal}". Dê outro nome para diferenciar (ex.: "${nomeP} - ${n} meses - Promoção").`)
    setSalvando(true)
    const { error } = await supabase.from('adm_hon_plano').insert({ parceiro_id: parceiro, nome: nomeFinal, meses: n })
    setSalvando(false)
    if (error) return setErro(error.message)
    setNome('')
    setErro(null)
    onSalvo()
  }

  async function alternar(p: PlanoParceiro) {
    const { error } = await supabase.from('adm_hon_plano').update({ ativo: !p.ativo }).eq('id', p.id)
    if (error) setErro(error.message)
    onSalvo()
  }

  async function excluir(p: PlanoParceiro) {
    if (uso.get(p.id)) return setErro(`O plano "${p.nome}" está em uso por ${uso.get(p.id)} cliente(s). Desative-o para não aparecer mais nas opções.`)
    if (!confirm(`Excluir o plano "${p.nome}"?`)) return
    const { error } = await supabase.from('adm_hon_plano').delete().eq('id', p.id)
    if (error) setErro(error.message)
    onSalvo()
  }

  return (
    <>
      <div className="grid gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200/70 sm:grid-cols-6">
        <Field label="Parceiro *" className="sm:col-span-2">
          <select className="input" value={parceiro} onChange={(e) => setParceiro(e.target.value)}>
            {parceiros.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Meses de isenção *">
          <input className="input" inputMode="numeric" value={meses} onChange={(e) => setMeses(e.target.value.replace(/\D/g, '').slice(0, 3))} />
        </Field>
        <Field label="Nome do plano" className="sm:col-span-2">
          <input className="input" value={nome} onChange={(e) => setNome(e.target.value)} placeholder={sugestao || 'Ex.: Way Group - 3 meses'} />
        </Field>
        <div className="flex items-end">
          <button className="btn-primary w-full justify-center" onClick={incluir} disabled={salvando}>
            <Plus className="h-4 w-4" />
            Incluir plano
          </button>
        </div>
        <p className="text-xs text-slate-500 sm:col-span-6">
          O plano vale só para os clientes do parceiro escolhido (o parceiro vem da Base de Clientes). "Sem cobertura (caução)" já existe para todos.
        </p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {parceiros
          .filter((p) => planos.some((x) => x.parceiro_id === p.id))
          .map((p) => (
            <div key={p.id} className="rounded-2xl bg-white ring-1 ring-slate-200/70">
              <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-2.5 font-bold text-violet-800">
                <Handshake className="h-4 w-4" />
                {p.nome}
              </div>
              <ul className="divide-y divide-slate-100">
                {planos
                  .filter((x) => x.parceiro_id === p.id)
                  .sort((a, b) => a.meses - b.meses)
                  .map((x) => (
                    <li key={x.id} className={`flex items-center gap-3 px-4 py-2 text-sm ${x.ativo ? '' : 'opacity-50'}`}>
                      <span className="flex-1">
                        <b className="text-slate-800">{x.nome}</b>
                        <span className="ml-2 text-slate-500">
                          {x.meses} {x.meses === 1 ? 'mês' : 'meses'} · {uso.get(x.id) ?? 0} cliente(s)
                        </span>
                      </span>
                      <button className="btn-secondary btn-sm" onClick={() => alternar(x)}>
                        {x.ativo ? 'Desativar' : 'Reativar'}
                      </button>
                      <button className="icon-btn hover:text-rose-600" onClick={() => excluir(x)} title="Excluir plano" aria-label="Excluir plano">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
      </div>
      {!planos.length && <p className="p-6 text-center text-sm text-slate-400">Nenhum plano cadastrado. Cadastre os planos de cada parceiro acima.</p>}
    </>
  )
}

function ReceberParceiro({
  parceiros,
  planos,
  periodosManuais,
  itensParceiro,
}: {
  parceiros: { id: string; nome: string }[]
  planos: PlanoParceiro[]
  periodosManuais: PeriodoParceiro[]
  itensParceiro: (parceiroId: string, meses: string[]) => ItemParceiro[]
}) {
  const comCobertura = parceiros.filter((p) => planos.some((x) => x.parceiro_id === p.id) || periodosManuais.some((x) => x.parceiro_id === p.id))
  const [parceiro, setParceiro] = useState((comCobertura.find((p) => /way/i.test(p.nome)) ?? comCobertura[0] ?? parceiros[0])?.id ?? '')
  const [de, setDe] = useState(mesHoje())
  const [ate, setAte] = useState(somarMes(mesHoje(), 5))
  const nome = parceiros.find((p) => p.id === parceiro)?.nome ?? ''
  const meses = useMemo(() => (de <= ate ? mesesEntre(de, ate) : []), [de, ate])
  const itens = useMemo(() => (parceiro ? itensParceiro(parceiro, meses) : []), [itensParceiro, parceiro, meses])
  const grupos = useMemo(
    () =>
      meses
        .map((m) => {
          const ls = itens.filter((i) => i.mes === m).sort((a, b) => a.cliente.codigo - b.cliente.codigo)
          return { mes: m, itens: ls, total: ls.reduce((s, i) => s + (i.valor ?? 0), 0) }
        })
        .filter((g) => g.itens.length),
    [meses, itens],
  )
  const total = grupos.reduce((s, g) => s + g.total, 0)
  const semValor = itens.filter((i) => i.valor === null).length

  function exportar() {
    const linhaItem = (i: ItemParceiro) => [
      cod(i.cliente.codigo),
      i.cliente.razao_social,
      formatarCnpj(i.cliente.cnpj),
      i.cliente.data_abertura ?? '',
      `${i.parcela}/${i.total}`,
      i.valor,
    ]
    const colunas: AbaPlanilha['colunas'] = [
      { titulo: 'Cód.', largura: 7 },
      { titulo: 'Razão social', largura: 42 },
      { titulo: 'CNPJ', largura: 20 },
      { titulo: 'Data de abertura', tipo: 'data', largura: 14 },
      { titulo: 'Parcela', largura: 9 },
      { titulo: 'Valor', tipo: 'moeda', largura: 14 },
    ]
    const abas: AbaPlanilha[] = [
      {
        aba: 'Resumo',
        colunas: [
          { titulo: 'Competência', largura: 20 },
          { titulo: 'Clientes', tipo: 'numero', largura: 10 },
          { titulo: 'Valor', tipo: 'moeda', largura: 16 },
        ],
        linhas: grupos.map((g) => [nomeMes(g.mes), g.itens.length, g.total]),
        total: ['TOTAL', itens.length, total],
      },
      {
        aba: 'Todos os meses',
        colunas: [{ titulo: 'Competência', largura: 12 }, ...colunas],
        linhas: grupos.flatMap((g) => g.itens.map((i) => [mesCurto(g.mes), ...linhaItem(i)])),
        total: ['TOTAL', '', `${itens.length} mensalidade(s)`, '', '', '', total],
      },
      ...grupos.map((g) => ({
        aba: mesCurto(g.mes).replace('/', '-'),
        colunas,
        linhas: g.itens.map(linhaItem),
        total: ['', `TOTAL ${nomeMes(g.mes).toUpperCase()} (${g.itens.length} clientes)`, '', '', '', g.total],
      })),
    ]
    baixarArquivo(
      `mensalidades-${nome.toLowerCase().replace(/\W+/g, '-')}-${de}-a-${ate}.xlsx`,
      gerarXlsxAbas(abas) as Uint8Array<ArrayBuffer>,
      TIPO_XLSX,
    )
  }

  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Parceiro">
          <select className="input w-auto min-w-56" value={parceiro} onChange={(e) => setParceiro(e.target.value)}>
            {parceiros.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </select>
        </Field>
        <Field label="De">
          <CampoMes value={de} onChange={setDe} />
        </Field>
        <Field label="Até">
          <CampoMes value={ate} onChange={setAte} />
        </Field>
        <button className="btn-primary ml-auto from-emerald-500 to-emerald-600" onClick={exportar} disabled={!grupos.length}>
          <FileSpreadsheet className="h-4 w-4" />
          Excel para o parceiro
        </button>
      </div>
      <div className="grid grid-cols-3 gap-3">
        {[
          { r: `A receber da ${nome || 'parceiro'}`, v: valorTexto(total) },
          { r: 'Meses com mensalidade', v: String(grupos.length) },
          { r: 'Mensalidades', v: String(itens.length) },
        ].map((k) => (
          <div key={k.r} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/70">
            <div className="text-xs font-medium text-slate-500">{k.r}</div>
            <div className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">{k.v}</div>
          </div>
        ))}
      </div>
      {semValor > 0 && (
        <p className="rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
          {semValor} mensalidade(s) de cliente sem honorário cadastrado no mês (valor zerado). Cadastre o honorário na Base de Clientes.
        </p>
      )}
      <div className="max-h-[55vh] space-y-3 overflow-auto">
        {grupos.map((g) => (
          <div key={g.mes} className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200/70">
            <div className="flex items-center justify-between bg-violet-50 px-4 py-2 text-sm font-bold text-violet-800">
              <span>{nomeMes(g.mes).replace(/^./, (x) => x.toUpperCase())}</span>
              <span className="tabular-nums">
                {g.itens.length} cliente(s) · {valorTexto(g.total)}
              </span>
            </div>
            <table className="w-full text-sm">
              <thead className="text-left text-[0.6875rem] font-bold tracking-wide text-slate-400 uppercase">
                <tr className="border-b border-slate-100">
                  <th className="py-2 pr-2 pl-4">Cliente</th>
                  <th className="px-2 py-2">CNPJ</th>
                  <th className="px-2 py-2">Data de abertura</th>
                  <th className="px-2 py-2 text-center">Parcela</th>
                  <th className="px-2 py-2">Situação</th>
                  <th className="py-2 pr-4 pl-2 text-right">Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {g.itens.map((i) => (
                  <tr key={i.cliente.id}>
                    <td className="py-1.5 pr-2 pl-4">
                      <span className="font-mono text-xs text-slate-400">{cod(i.cliente.codigo)}</span>{' '}
                      <span className="font-semibold text-slate-800">{i.cliente.razao_social}</span>
                    </td>
                    <td className="px-2 py-1.5 font-mono text-xs text-slate-500">{formatarCnpj(i.cliente.cnpj)}</td>
                    <td className="px-2 py-1.5 font-bold whitespace-nowrap text-slate-800">
                      {i.cliente.data_abertura ? (
                        <>
                          {formatarData(i.cliente.data_abertura)}
                          {Number(i.cliente.data_abertura.slice(8, 10)) >= DIA_CORTE && (
                            <span className="ml-1 text-[0.6875rem] font-semibold text-slate-400">após dia {DIA_CORTE}</span>
                          )}
                        </>
                      ) : (
                        <span className="text-xs font-semibold text-amber-700">não informada</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-center text-xs font-bold text-violet-700 tabular-nums">
                      {i.parcela}/{i.total}
                    </td>
                    <td className="px-2 py-1.5 text-xs text-slate-500">
                      {i.situacao}
                      {i.recebidoEm && ` em ${formatarData(i.recebidoEm)}`}
                    </td>
                    <td className="py-1.5 pr-4 pl-2 text-right font-semibold tabular-nums">
                      {i.valor === null ? <span className="text-amber-700">sem honorário</span> : valorTexto(i.valor)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
        {!grupos.length && <p className="p-8 text-center text-sm text-slate-400">Nenhuma mensalidade da {nome} no período.</p>}
      </div>
      {grupos.length > 0 && (
        <div className="flex justify-end rounded-2xl bg-slate-900 px-5 py-3 text-white">
          <span className="font-bold">
            Total {mesCurto(de)} a {mesCurto(ate)}: {valorTexto(total)}
          </span>
        </div>
      )}
    </>
  )
}

/** Modelo da planilha de importação: CNPJ, Parceiro e Plano, com os planos cadastrados numa aba de consulta. */
function baixarModelo(parceiros: { id: string; nome: string }[], planos: PlanoParceiro[]) {
  const nome = new Map(parceiros.map((p) => [p.id, p.nome]))
  const arq = gerarXlsxAbas([
    {
      aba: 'Condições',
      colunas: [
        { titulo: 'CNPJ', largura: 20 },
        { titulo: 'Parceiro', largura: 28 },
        { titulo: 'Plano', largura: 28 },
      ],
      linhas: [],
    },
    {
      aba: 'Planos cadastrados',
      colunas: [
        { titulo: 'Parceiro', largura: 28 },
        { titulo: 'Plano (nome)', largura: 32 },
        { titulo: 'Meses', tipo: 'numero', largura: 8 },
      ],
      linhas: [
        ...[...planos]
          .filter((p) => p.ativo)
          .sort((a, b) => (nome.get(a.parceiro_id) ?? '').localeCompare(nome.get(b.parceiro_id) ?? '') || a.meses - b.meses)
          .map((p) => [nome.get(p.parceiro_id) ?? '', p.nome, p.meses]),
        ['(qualquer)', 'Sem cobertura', 0],
      ],
    },
    {
      aba: 'Instruções',
      colunas: [{ titulo: 'Como preencher', largura: 110 }],
      linhas: [
        ['Preencha a aba "Condições": uma linha por empresa. Só a primeira aba é lida.'],
        ['CNPJ: com ou sem pontuação (se o Excel tirar o zero da frente, o sistema completa).'],
        ['Parceiro: nome do parceiro como cadastrado (pode ser parte do nome, ex.: "Way"). Em branco = parceiro da Base de Clientes.'],
        ['Plano: o nome do plano, ou só o número de meses (ex.: 3), ou "Sem cobertura" (o caução é a 1ª mensalidade; dispensa o parceiro).'],
        ['Se o parceiro tiver mais de um plano com os mesmos meses, informe o nome do plano (veja a aba "Planos cadastrados").'],
        ['O plano precisa ser do parceiro do cliente na Base de Clientes. Cliente sem parceiro na Base recebe o parceiro da planilha.'],
        [`Regra do dia ${DIA_CORTE}: empresa aberta do dia ${DIA_CORTE} ao fim do mês começa a contar no mês seguinte (usa a data de abertura da Base).`],
      ],
    },
  ])
  baixarArquivo('modelo-condicoes-honorarios.xlsx', arq as Uint8Array<ArrayBuffer>, TIPO_XLSX)
}

function ImportarCondicoes({
  clientes,
  parceiros,
  planos,
  condicoes,
  onClose,
  onSalvo,
}: {
  clientes: ClienteHon[]
  parceiros: { id: string; nome: string }[]
  planos: PlanoParceiro[]
  condicoes: CondicaoCliente[]
  onClose: () => void
  onSalvo: () => void
}) {
  const [arquivo, setArquivo] = useState('')
  const [itens, setItens] = useState<LinhaCond[]>([])
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [feito, setFeito] = useState<number | null>(null)
  const nomeParceiro = new Map(parceiros.map((p) => [p.id, p.nome]))
  const importaveis = itens.filter((i) => i.nivel !== 'erro' && !i.semMudanca && i.cliente)
  const conta = (n: string) => itens.filter((i) => i.nivel === n).length

  async function ler(f: File) {
    setErro(null)
    setFeito(null)
    setArquivo(f.name)
    try {
      const linhas = await lerPlanilhaArquivo(f)
      const r = analisarCondicoes(linhas, clientes, parceiros, planos, condicoes)
      if (!r.length) setErro('Nenhuma linha encontrada na primeira aba da planilha.')
      setItens(r)
    } catch (e) {
      setErro(`Não foi possível ler a planilha: ${(e as Error).message}`)
    }
  }

  async function importar() {
    setSalvando(true)
    setErro(null)
    for (const i of importaveis.filter((x) => x.gravarParceiro && x.parceiroId)) {
      const { error } = await supabase
        .from('adm_clientes')
        .update({ parceiro_id: i.parceiroId, sem_parceiro: false })
        .eq('id', i.cliente!.id)
      if (error) {
        setSalvando(false)
        return setErro(`Parceiro de ${i.cliente!.razao_social}: ${error.message}`)
      }
    }
    const atual = new Map(condicoes.map((c) => [c.cliente_id, c]))
    const regs = importaveis.map((i) => ({
      cliente_id: i.cliente!.id,
      plano_id: i.semCobertura ? null : i.plano!.id,
      observacao: atual.get(i.cliente!.id)?.observacao ?? null,
      atualizado_em: new Date().toISOString(),
    }))
    for (let k = 0; k < regs.length; k += 200) {
      const { error } = await supabase.from('adm_hon_condicao').upsert(regs.slice(k, k + 200), { onConflict: 'cliente_id' })
      if (error) {
        setSalvando(false)
        return setErro(error.message)
      }
    }
    setSalvando(false)
    setFeito(regs.length)
    setItens([])
    onSalvo()
  }

  const cor: Record<NivelCond, string> = { ok: 'text-emerald-700', advertencia: 'text-amber-700', erro: 'text-rose-600' }
  return (
    <Modal
      title="Importar condições por Excel"
      subtitulo="Planilha com CNPJ, Parceiro e Plano"
      onClose={onClose}
      largura="max-w-6xl"
      footer={
        <>
          <button className="btn-secondary mr-auto" onClick={() => baixarModelo(parceiros, planos)}>
            <Download className="h-4 w-4" />
            Baixar modelo de planilha
          </button>
          <button className="btn-secondary" onClick={onClose}>
            Fechar
          </button>
          {itens.length > 0 && (
            <button className="btn-primary" onClick={importar} disabled={salvando || !importaveis.length}>
              <Check className="h-4 w-4" />
              {salvando ? 'Importando...' : `Importar ${importaveis.length} cliente(s)`}
            </button>
          )}
        </>
      }
    >
      {erro && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600">{erro}</p>}
      {feito !== null && (
        <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">
          {feito} condição(ões) importada(s). Elas já aparecem na aba Condição dos clientes e no Controle de Honorários.
        </p>
      )}
      <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-white p-5 text-center hover:border-brand-400">
        <FileUp className="h-8 w-8 text-brand-500" />
        <span className="text-sm font-semibold text-slate-700">{arquivo || 'Escolha a planilha (.xlsx ou .csv)'}</span>
        <span className="text-xs text-slate-500">Colunas: CNPJ, Parceiro e Plano (nome do plano, número de meses ou "Sem cobertura")</span>
        <input
          type="file"
          accept=".xlsx,.csv,.txt"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) ler(f)
            e.target.value = ''
          }}
        />
      </label>
      {itens.length > 0 && (
        <>
          <div className="flex flex-wrap gap-4 text-sm font-semibold">
            <span className="text-emerald-700">{conta('ok')} OK</span>
            <span className="text-amber-700">{conta('advertencia')} com advertência (importadas)</span>
            <span className="text-rose-600">{conta('erro')} com erro (não importadas)</span>
            <span className="text-slate-500">{itens.filter((i) => i.semMudanca).length} já iguais (sem mudança)</span>
          </div>
          <div className="max-h-[50vh] overflow-auto rounded-2xl bg-white ring-1 ring-slate-200/70">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white text-left text-[0.6875rem] font-bold tracking-wide text-slate-400 uppercase">
                <tr className="border-b border-slate-100">
                  <th className="py-2 pr-2 pl-4">Linha</th>
                  <th className="px-2 py-2">CNPJ</th>
                  <th className="px-2 py-2">Cliente</th>
                  <th className="px-2 py-2">Data de abertura</th>
                  <th className="px-2 py-2">Condição</th>
                  <th className="py-2 pr-4 pl-2">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {itens.map((i) => (
                  <tr key={i.linha}>
                    <td className="py-1.5 pr-2 pl-4 text-xs text-slate-400">{i.linha}</td>
                    <td className="px-2 py-1.5 font-mono text-xs text-slate-500">{formatarCnpj(i.cnpj)}</td>
                    <td className="px-2 py-1.5">
                      {i.cliente ? (
                        <>
                          <span className="font-mono text-xs text-slate-400">{cod(i.cliente.codigo)}</span>{' '}
                          <span className="font-semibold text-slate-800">{i.cliente.razao_social}</span>
                        </>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 font-bold whitespace-nowrap text-slate-800">
                      {i.cliente?.data_abertura ? formatarData(i.cliente.data_abertura) : <span className="text-xs text-amber-700">não informada</span>}
                    </td>
                    <td className="px-2 py-1.5 text-xs">
                      {i.semCobertura ? (
                        <span className="font-semibold text-sky-700">Sem cobertura (caução)</span>
                      ) : i.plano ? (
                        <span className="font-semibold text-violet-700">
                          {nomeParceiro.get(i.plano.parceiro_id)}: {i.plano.nome}
                        </span>
                      ) : (
                        <span className="text-slate-500">
                          {i.parceiroTexto || '—'} / {i.planoTexto || '—'}
                        </span>
                      )}
                    </td>
                    <td className={`py-1.5 pr-4 pl-2 text-xs ${cor[i.nivel]}`}>
                      <b>{i.semMudanca ? 'Sem mudança' : i.nivel === 'ok' ? 'OK' : i.nivel === 'erro' ? 'Erro' : 'Advertência'}</b>
                      {i.motivos.length > 0 && <div>{i.motivos.join(' · ')}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  )
}
