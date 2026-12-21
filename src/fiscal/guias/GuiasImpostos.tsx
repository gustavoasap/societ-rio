// Guias de Imposto, Relatórios de Apuração e Notas Fiscais emitidas (Departamento Fiscal), em abas.
// Envio em lote com identificação da empresa pelo CNPJ do PDF/XML; consulta por cliente e mês, com download
// de cada arquivo ou de todos num .zip. Arquivos no bucket `guias-impostos`, registros em `fis_guias`.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Calculator, Download, FileArchive, FileCode2, FileText, House, Loader2, LogOut, Pencil, Receipt, Trash2, Upload } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Link } from '../../lib/rotas'
import { comRetentativa } from '../../lib/retentar'
import { baixarArquivo } from '../../lib/planilha'
import { BuscaCliente } from '../../components/BuscaCliente'
import { Modal } from '../../components/ui'
import { competenciaAnterior, formatarCnpj, MODELOS_NOTA, nomeCompetencia, TRIBUTOS_SUGERIDOS, type EmpresaBase, type TipoDoc } from './leitura'
import { chavePeriodo, lerChavePeriodo, MESES_POR, NOME_TIPO as NOME_PERIODO, periodo, periodoDaData, periodosDoAno, type Periodo, type TipoPeriodo } from '../../contabil/fornecedores/conciliacao'
import { baixarGuia, CAMPOS, excluirGuia, tamanhoArquivo, zipGuias, type Guia } from './dados'
import { CampoCompetencia, CampoValor, EnviarGuias } from './EnviarGuias'

interface Empresa extends EmpresaBase {
  status: string | null
}

const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const br = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—')
const doEndereco = (chave: string) => new URLSearchParams(window.location.search).get(chave)
const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const ehXml = (nome: string) => /\.xml$/i.test(nome)

const ABAS: { tipo: TipoDoc; nome: string; icone: typeof Receipt; arquivoZip: string }[] = [
  { tipo: 'guia', nome: 'Guias', icone: Receipt, arquivoZip: 'Guias' },
  { tipo: 'relatorio', nome: 'Relatórios de Apuração', icone: Calculator, arquivoZip: 'Relatorios de apuracao' },
  { tipo: 'nota', nome: 'Notas Fiscais emitidas', icone: FileText, arquivoZip: 'Notas fiscais' },
]
const TIPOS_PERIODO: TipoPeriodo[] = ['mes', 'bimestre', 'trimestre', 'semestre', 'ano']

const ehTipo = (s: string | null): s is TipoDoc => s === 'guia' || s === 'relatorio' || s === 'nota'

export function GuiasImpostos({ session }: { session: Session }) {
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [clienteId, setClienteId] = useState(() => doEndereco('empresa') ?? '')
  // Mesmo seletor de período da Conciliação de Fornecedores (mês, bimestre, trimestre, semestre ou ano)
  const [per, setPer] = useState<Periodo>(() => lerChavePeriodo(doEndereco('periodo')) ?? periodoDaData('mes', `${competenciaAnterior()}-01`))
  const compIni = per.ini.slice(0, 7)
  const compFim = per.fim.slice(0, 7)
  const [todosMeses, setTodosMeses] = useState(() => doEndereco('todos') === '1')
  const [aba, setAba] = useState<TipoDoc>(() => {
    const a = doEndereco('aba')
    return ehTipo(a) ? a : 'guia'
  })
  const [docs, setDocs] = useState<Guia[]>([])
  const [meses, setMeses] = useState<Record<string, number>>({})
  const [resumo, setResumo] = useState<{ cliente_id: string; tipo: TipoDoc }[]>([])
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [enviar, setEnviar] = useState(false)
  const [editar, setEditar] = useState<Guia | null>(null)
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set())
  const [zipando, setZipando] = useState<string | null>(null)
  const pedido = useRef(0)

  useEffect(() => {
    comRetentativa(() => Promise.all([supabase.rpc('fech_empresas', { p_departamento: 'fiscal' })])).then(([{ data, error }]) => {
      if (error) setErro(error.message)
      setEmpresas((data as Empresa[]) ?? [])
    })
  }, [])

  // empresa, mês, aba e "todos os meses" no endereço (F5 volta para a mesma tela)
  useEffect(() => {
    const q = new URLSearchParams()
    if (clienteId) q.set('empresa', clienteId)
    q.set('periodo', chavePeriodo(per))
    q.set('aba', aba)
    if (todosMeses) q.set('todos', '1')
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?${q}`)
  }, [clienteId, per, todosMeses, aba])

  const carregar = useCallback(async () => {
    const n = ++pedido.current
    setCarregando(true)
    setErro(null)
    if (!clienteId) {
      // Sem empresa: resumo do mês (quais empresas já têm arquivos)
      const { data, error } = await supabase.from('fis_guias').select('cliente_id, tipo').gte('competencia', compIni).lte('competencia', compFim).limit(20000)
      if (n !== pedido.current) return
      setCarregando(false)
      if (error) return setErro(error.message)
      setResumo((data as { cliente_id: string; tipo: TipoDoc }[]) ?? [])
      setDocs([])
      return
    }
    let q = supabase.from('fis_guias').select(CAMPOS).eq('cliente_id', clienteId)
    if (!todosMeses) q = q.gte('competencia', compIni).lte('competencia', compFim)
    const [lista, todos] = await Promise.all([
      q.order('competencia', { ascending: false }).order('tributo').order('numero').order('created_at'),
      supabase.from('fis_guias').select('competencia').eq('cliente_id', clienteId).limit(20000),
    ])
    if (n !== pedido.current) return
    setCarregando(false)
    if (lista.error || todos.error) return setErro((lista.error ?? todos.error)!.message)
    setDocs((lista.data as Guia[]) ?? [])
    const m: Record<string, number> = {}
    for (const r of (todos.data as { competencia: string }[]) ?? []) m[r.competencia] = (m[r.competencia] ?? 0) + 1
    setMeses(m)
    setSelecionados(new Set())
  }, [clienteId, compIni, compFim, todosMeses])

  useEffect(() => {
    void Promise.resolve().then(carregar)
  }, [carregar])

  const empresa = empresas.find((e) => e.id === clienteId) ?? null
  const mostrarTodos = todosMeses && !!clienteId
  const anos = useMemo(() => {
    const atual = new Date().getFullYear()
    const s = new Set<number>([atual, atual - 1, per.ano])
    for (const m of Object.keys(meses)) s.add(Number(m.slice(0, 4)))
    return [...s].sort()
  }, [meses, per.ano])
  const codigo = (e: EmpresaBase) => String(e.codigo).padStart(3, '0')
  const contagem = (t: TipoDoc) => docs.filter((d) => d.tipo === t).length
  const daAba = useMemo(() => docs.filter((d) => d.tipo === aba), [docs, aba])
  // Nas notas, PDF e XML da mesma nota contam o valor uma vez só
  const total = useMemo(() => {
    if (aba !== 'nota') return daAba.reduce((t, g) => t + (g.valor ?? 0), 0)
    const vistos = new Map<string, number>()
    for (const g of daAba) if (g.valor !== null) vistos.set(g.numero ? `${g.tributo}|${g.numero}` : g.id, g.valor)
    return [...vistos.values()].reduce((t, v) => t + v, 0)
  }, [daAba, aba])

  const porMes = useMemo(() => {
    const r: { competencia: string; itens: Guia[] }[] = []
    for (const g of daAba) {
      let grupo = r.find((x) => x.competencia === g.competencia)
      if (!grupo) r.push((grupo = { competencia: g.competencia, itens: [] }))
      grupo.itens.push(g)
    }
    return r
  }, [daAba])

  async function baixarZip(lista: Guia[]) {
    if (!lista.length || !empresa) return
    setZipando(`0/${lista.length}`)
    try {
      const zip = await zipGuias(lista, (k) => setZipando(`${k}/${lista.length}`))
      const nomePer = todosMeses ? 'todos os meses' : per.curto.replace('/', '-')
      const nomeAba = ABAS.find((a) => a.tipo === aba)!.arquivoZip
      baixarArquivo(`${nomeAba} - ${codigo(empresa)} ${empresa.razao_social} - ${nomePer}.zip`.replace(/[\\/:*?"<>|]+/g, ' '), zip, 'application/zip')
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
    setZipando(null)
  }

  async function excluir(g: Guia) {
    if (!confirm(`Excluir "${g.nome}"? O arquivo é apagado do portal.`)) return
    try {
      await excluirGuia(g)
      carregar()
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
  }
  const baixar = (g: Guia) => baixarGuia(g).catch((e) => setErro(e instanceof Error ? e.message : String(e)))
  const marcar = (ids: string[], sim: boolean) =>
    setSelecionados((s) => {
      const n = new Set(s)
      for (const id of ids) {
        if (sim) n.add(id)
        else n.delete(id)
      }
      return n
    })

  const resumoPorEmpresa = useMemo(() => {
    const m = new Map<string, Record<TipoDoc, number>>()
    for (const r of resumo) {
      const x = m.get(r.cliente_id) ?? { guia: 0, relatorio: 0, nota: 0 }
      x[r.tipo]++
      m.set(r.cliente_id, x)
    }
    return m
  }, [resumo])
  const ativas = empresas.filter((e) => !/encerrad|baixad|inativ/i.test(e.status ?? ''))
  const semArquivo = ativas.filter((e) => !resumoPorEmpresa.has(e.id))

  const cartao = 'rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]'
  const th = 'px-2 py-2'
  const listaSelecionada = daAba.filter((g) => selecionados.has(g.id))

  const acoes = (g: Guia) => (
    <>
      <button className="icon-btn" title="Baixar" onClick={() => baixar(g)}>
        <Download className="h-4 w-4" />
      </button>
      <button className="icon-btn" title="Corrigir empresa, mês, aba..." onClick={() => setEditar(g)}>
        <Pencil className="h-4 w-4" />
      </button>
      <button className="icon-btn text-rose-600" title="Excluir" onClick={() => excluir(g)}>
        <Trash2 className="h-4 w-4" />
      </button>
    </>
  )
  const caixa = (ids: string[]) => <input type="checkbox" checked={ids.length > 0 && ids.every((id) => selecionados.has(id))} onChange={(e) => marcar(ids, e.target.checked)} />

  function tabela(itens: Guia[]) {
    if (aba === 'nota') {
      // PDF e XML da mesma nota na mesma linha (os dados do XML têm preferência)
      const notas: { chave: string; arquivos: Guia[] }[] = []
      for (const g of itens) {
        const chave = g.numero ? `${g.tributo}|${g.numero}` : g.id
        const n = notas.find((x) => x.chave === chave)
        if (n) n.arquivos.push(g)
        else notas.push({ chave, arquivos: [g] })
      }
      const campo = <K extends 'numero' | 'emissao' | 'contraparte' | 'valor'>(arqs: Guia[], k: K): Guia[K] | null => {
        const tem = (a: Guia) => a[k] !== null && a[k] !== ''
        return (arqs.find((a) => ehXml(a.nome) && tem(a)) ?? arqs.find(tem))?.[k] ?? null
      }
      return (
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-[0.68rem] font-semibold tracking-wide text-slate-500 uppercase">
            <tr>
              <th className="w-8 px-3 py-2">{caixa(itens.map((g) => g.id))}</th>
              <th className={th}>Nº</th>
              <th className={th}>Modelo</th>
              <th className={th}>Emissão</th>
              <th className={th}>Destinatário / tomador</th>
              <th className={`${th} text-right`}>Valor</th>
              <th className={th}>Arquivos</th>
            </tr>
          </thead>
          <tbody>
            {notas.map((n) => {
              const valor = campo(n.arquivos, 'valor')
              return (
                <tr key={n.chave} className="border-t border-slate-100 align-top">
                  <td className="px-3 py-2">{caixa(n.arquivos.map((g) => g.id))}</td>
                  <td className="px-2 py-2 font-semibold text-slate-800">{campo(n.arquivos, 'numero') ?? '—'}</td>
                  <td className="px-2 py-2">{n.arquivos[0].tributo || '—'}</td>
                  <td className="px-2 py-2 whitespace-nowrap">{br(campo(n.arquivos, 'emissao'))}</td>
                  <td className="max-w-[18rem] truncate px-2 py-2 text-slate-600">{campo(n.arquivos, 'contraparte') ?? '—'}</td>
                  <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{valor === null ? '—' : moeda(valor)}</td>
                  <td className="px-2 py-2">
                    <div className="flex flex-col gap-1">
                      {n.arquivos.map((g) => (
                        <div key={g.id} className="flex items-center gap-1">
                          <span className={`rounded px-1.5 py-0.5 text-[0.65rem] font-bold ${ehXml(g.nome) ? 'bg-sky-50 text-sky-700' : 'bg-rose-50 text-rose-700'}`}>{ehXml(g.nome) ? 'XML' : 'PDF'}</span>
                          <button className="max-w-[16rem] truncate text-left text-brand-700 hover:underline" title={`Baixar ${g.nome}`} onClick={() => baixar(g)}>
                            {g.nome}
                          </button>
                          <span className="ml-auto whitespace-nowrap">{acoes(g)}</span>
                        </div>
                      ))}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )
    }
    return (
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-left text-[0.68rem] font-semibold tracking-wide text-slate-500 uppercase">
          <tr>
            <th className="w-8 px-3 py-2">{caixa(itens.map((g) => g.id))}</th>
            <th className={th}>{aba === 'guia' ? 'Tributo' : 'Apuração'}</th>
            <th className={th}>Arquivo</th>
            {aba === 'guia' && <th className={th}>Vencimento</th>}
            <th className={`${th} text-right`}>Valor</th>
            <th className={th}>Enviado em</th>
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {itens.map((g) => (
            <tr key={g.id} className="border-t border-slate-100">
              <td className="px-3 py-2">{caixa([g.id])}</td>
              <td className="px-2 py-2 font-semibold text-slate-800">{g.tributo || '—'}</td>
              <td className="max-w-[24rem] px-2 py-2">
                <button className="max-w-full truncate text-left text-brand-700 hover:underline" title="Baixar" onClick={() => baixar(g)}>
                  {g.nome}
                </button>
                <div className="text-[0.7rem] text-slate-400">{tamanhoArquivo(g.tamanho)}</div>
              </td>
              {aba === 'guia' && <td className="px-2 py-2 whitespace-nowrap">{br(g.vencimento)}</td>}
              <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{g.valor === null ? '—' : moeda(g.valor)}</td>
              <td className="px-2 py-2 text-xs whitespace-nowrap text-slate-500">{quando(g.created_at)}</td>
              <td className="px-3 py-2 text-right whitespace-nowrap">{acoes(g)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    )
  }

  return (
    <div className="min-h-screen">
      <div className="relative overflow-hidden bg-gradient-to-br from-asap-950 via-asap-900 to-asap-700 text-white">
        <div className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-brand-500/25 blur-3xl" />
        <header className="relative flex w-full max-w-none items-center gap-4 px-3 py-4 sm:px-4 md:px-6 lg:px-8">
          <Link para="/" aria-label="Ir para a página inicial do portal">
            <img src="/logo-asap.png" alt="ASAP Assessoria Contábil" className="h-9 w-auto sm:h-10" />
          </Link>
          <Link para="/" className="btn btn-sm bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20">
            <House className="h-4 w-4" />
            <span className="hidden sm:inline">Página inicial</span>
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-sm text-white/70 md:inline">{session.user.email}</span>
            <button className="btn btn-sm bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20" onClick={() => supabase.auth.signOut()} title="Sair">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>
        <div className="relative w-full max-w-none px-3 pt-4 pb-8 sm:px-4 md:px-6 lg:px-8">
          <p className="text-sm font-medium text-cyan-300">
            <Link para="/" className="hover:underline">
              Página inicial
            </Link>{' '}
            ›{' '}
            <Link para="/d/fiscal" className="hover:underline">
              Fiscal
            </Link>{' '}
            · Guias de Imposto, Apurações e Notas
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">Guias de Imposto, Apurações e Notas</h1>
          <p className="mt-1 text-sm text-white/60">
            Envie vários PDFs e XMLs de uma vez: o portal lê o CNPJ, identifica a empresa, separa em guias, relatórios de apuração e notas fiscais e guarda no mês. Escolha o cliente e o mês para ver e baixar.
          </p>
        </div>
      </div>

      <main className="w-full max-w-none space-y-5 px-3 py-6 sm:px-4 md:px-6 lg:px-8">
        <section className={cartao}>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Cliente</span>
              <BuscaCliente itens={empresas} value={clienteId} onChange={setClienteId} vazio="Todas (resumo do mês)" />
            </div>
            <div className="flex items-end">
              <button className="btn-primary btn-sm h-[2.6rem]" onClick={() => setEnviar(true)}>
                <Upload className="h-4 w-4" /> Enviar arquivos
              </button>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <div className="flex rounded-xl bg-slate-100 p-1">
              {TIPOS_PERIODO.map((t) => (
                <button
                  key={t}
                  className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${!mostrarTodos && per.tipo === t ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                  onClick={() => {
                    setTodosMeses(false)
                    setPer(periodoDaData(t, per.ini))
                  }}
                >
                  {NOME_PERIODO[t]}
                </button>
              ))}
              {clienteId && (
                <button
                  className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${mostrarTodos ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                  onClick={() => setTodosMeses(true)}
                  title="Todos os meses desta empresa"
                >
                  Todos
                </button>
              )}
            </div>
            {!mostrarTodos && per.tipo !== 'ano' && (
              <select className="input w-auto cursor-pointer py-1.5" value={per.n} onChange={(e) => setPer(periodo(per.tipo, per.ano, Number(e.target.value)))} aria-label="Período">
                {periodosDoAno(per.tipo, per.ano).map((p) => (
                  <option key={p.n} value={p.n}>
                    {per.tipo === 'mes' ? p.rotulo.split(' de ')[0] : p.rotulo.replace(` de ${p.ano}`, '')}
                  </option>
                ))}
              </select>
            )}
            {!mostrarTodos && (
              <select className="input w-auto cursor-pointer py-1.5" value={per.ano} onChange={(e) => setPer(periodo(per.tipo, Number(e.target.value), Math.min(per.n, 12 / MESES_POR[per.tipo])))} aria-label="Ano">
                {anos.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            )}
            <h2 className="text-lg font-bold text-slate-800">{mostrarTodos ? 'Todos os meses' : per.rotulo}</h2>
          </div>
          {empresa && (
            <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-slate-500">
              <span>
                CNPJ: <b className="text-slate-700">{formatarCnpj(empresa.cnpj)}</b>
              </span>
              {Object.keys(meses).length > 0 && (
                <span className="flex flex-wrap items-center gap-1">
                  Meses com arquivos:
                  {Object.keys(meses)
                    .sort()
                    .reverse()
                    .slice(0, 18)
                    .map((m) => (
                      <button
                        key={m}
                        className={`rounded-lg px-2 py-0.5 font-semibold ring-1 ${!mostrarTodos && per.tipo === 'mes' && m === compIni ? 'bg-brand-600 text-white ring-brand-600' : 'bg-slate-50 text-slate-600 ring-slate-200 hover:bg-slate-100'}`}
                        onClick={() => {
                          setTodosMeses(false)
                          setPer(periodoDaData('mes', `${m}-01`))
                        }}
                      >
                        {m.slice(5)}/{m.slice(0, 4)} ({meses[m]})
                      </button>
                    ))}
                </span>
              )}
            </div>
          )}
        </section>

        {erro && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium whitespace-pre-line text-rose-600">{erro}</p>}

        {carregando && (
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando...
          </div>
        )}

        {!clienteId && !carregando && (
          <section className={cartao}>
            <h2 className="text-base font-bold text-slate-800">Resumo — {per.rotulo}</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {resumoPorEmpresa.size} empresa(s) com arquivos salvos · {semArquivo.length} empresa(s) ativa(s) sem nenhum arquivo no período. Clique numa empresa para abrir.
            </p>
            <div className="mt-4 grid gap-5 lg:grid-cols-2">
              <div>
                <h3 className="mb-2 text-xs font-semibold tracking-wide text-emerald-700 uppercase">Com arquivos</h3>
                <ul className="max-h-[28rem] divide-y divide-slate-100 overflow-y-auto rounded-xl ring-1 ring-slate-100">
                  {empresas
                    .filter((e) => resumoPorEmpresa.has(e.id))
                    .map((e) => {
                      const x = resumoPorEmpresa.get(e.id)!
                      return (
                        <li key={e.id}>
                          <button className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => setClienteId(e.id)}>
                            <span className="flex-1 truncate">
                              {codigo(e)} - {e.razao_social}
                            </span>
                            <span className="text-xs whitespace-nowrap text-slate-500">
                              {x.guia} guia(s) · {x.relatorio} apuração(ões) · {x.nota} nota(s)
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  {!resumoPorEmpresa.size && <li className="px-3 py-4 text-center text-sm text-slate-400">Nenhum arquivo salvo neste período.</li>}
                </ul>
              </div>
              <div>
                <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">Sem arquivos no período</h3>
                <ul className="max-h-[28rem] divide-y divide-slate-100 overflow-y-auto rounded-xl ring-1 ring-slate-100">
                  {semArquivo.map((e) => (
                    <li key={e.id}>
                      <button className="w-full truncate px-3 py-2 text-left text-sm text-slate-600 hover:bg-slate-50" onClick={() => setClienteId(e.id)}>
                        {codigo(e)} - {e.razao_social}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        )}

        {clienteId && !carregando && (
          <section className={cartao}>
            <div className="-mx-5 -mt-5 mb-4 flex flex-wrap gap-1 border-b border-slate-100 px-3 pt-2">
              {ABAS.map((a) => {
                const Icone = a.icone
                const ativa = a.tipo === aba
                return (
                  <button
                    key={a.tipo}
                    className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition ${ativa ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
                    onClick={() => {
                      setAba(a.tipo)
                      setSelecionados(new Set())
                    }}
                  >
                    <Icone className="h-4 w-4" /> {a.nome}
                    <span className={`rounded-full px-2 py-0.5 text-xs ${ativa ? 'bg-brand-50 text-brand-700' : 'bg-slate-100 text-slate-500'}`}>{contagem(a.tipo)}</span>
                  </button>
                )
              })}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-base font-bold text-slate-800">{mostrarTodos ? 'Todos os meses' : per.rotulo}</h2>
              <span className="text-xs text-slate-500">
                {daAba.length} arquivo(s)
                {total > 0 && <> · total {moeda(total)}</>}
              </span>
              <div className="ml-auto flex flex-wrap gap-2">
                {listaSelecionada.length > 0 && (
                  <button className="btn-secondary btn-sm" disabled={!!zipando} onClick={() => baixarZip(listaSelecionada)}>
                    <FileArchive className="h-4 w-4" /> Baixar selecionados ({listaSelecionada.length})
                  </button>
                )}
                <button className="btn-primary btn-sm" disabled={!daAba.length || !!zipando} onClick={() => baixarZip(daAba)}>
                  {zipando ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileArchive className="h-4 w-4" />}
                  {zipando ? `Preparando ${zipando}...` : 'Baixar todos (.zip)'}
                </button>
              </div>
            </div>

            {!daAba.length && (
              <div className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-white/60 p-10 text-center text-sm text-slate-500">
                {aba === 'nota' ? <FileCode2 className="mx-auto mb-2 h-8 w-8 text-slate-300" /> : <Receipt className="mx-auto mb-2 h-8 w-8 text-slate-300" />}
                Nada salvo em {ABAS.find((a) => a.tipo === aba)!.nome} {mostrarTodos ? 'para esta empresa' : `em ${per.rotulo}`}.
              </div>
            )}

            {porMes.map((gr) => (
              <div key={gr.competencia} className="mt-4">
                {(mostrarTodos || per.tipo !== 'mes') && <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">{nomeCompetencia(gr.competencia)}</h3>}
                <div className="overflow-x-auto rounded-xl ring-1 ring-slate-100">{tabela(gr.itens)}</div>
              </div>
            ))}
          </section>
        )}
      </main>

      {enviar && <EnviarGuias empresas={empresas} competenciaPadrao={compIni} tipoPadrao={aba} onClose={() => setEnviar(false)} onSalvou={carregar} />}
      {editar && (
        <EditarDocumento
          doc={editar}
          empresas={empresas}
          onClose={() => setEditar(null)}
          onSalvou={() => {
            setEditar(null)
            carregar()
          }}
        />
      )}
    </div>
  )
}

function EditarDocumento({ doc, empresas, onClose, onSalvou }: { doc: Guia; empresas: EmpresaBase[]; onClose: () => void; onSalvou: () => void }) {
  const [d, setD] = useState({ ...doc })
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const nota = d.tipo === 'nota'
  async function salvar() {
    if (!d.cliente_id || !/^\d{4}-\d{2}$/.test(d.competencia)) return setErro('Informe a empresa e a competência.')
    setSalvando(true)
    const { error } = await supabase
      .from('fis_guias')
      .update({
        cliente_id: d.cliente_id,
        competencia: d.competencia,
        tipo: d.tipo,
        tributo: d.tributo.trim(),
        vencimento: nota ? null : d.vencimento || null,
        valor: d.valor,
        numero: nota ? d.numero?.trim() || null : null,
        emissao: nota ? d.emissao || null : null,
        contraparte: nota ? d.contraparte?.trim() || null : null,
      })
      .eq('id', d.id)
    setSalvando(false)
    if (error) return setErro(error.code === '23505' ? 'Este mesmo arquivo já está salvo na empresa escolhida.' : error.message)
    onSalvou()
  }
  const rotulo = 'mb-1.5 block text-xs font-semibold text-slate-600'
  return (
    <Modal
      title="Corrigir arquivo"
      subtitulo={doc.nome}
      onClose={onClose}
      largura="max-w-2xl"
      footer={
        <>
          <button className="btn-secondary btn-sm" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary btn-sm" disabled={salvando} onClick={salvar}>
            {salvando && <Loader2 className="h-4 w-4 animate-spin" />} Salvar
          </button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <span className={rotulo}>Empresa</span>
          <BuscaCliente itens={empresas} value={d.cliente_id} onChange={(id) => setD({ ...d, cliente_id: id })} />
        </div>
        <label>
          <span className={rotulo}>Competência</span>
          <CampoCompetencia valor={d.competencia} onChange={(c) => setD({ ...d, competencia: c })} />
        </label>
        <label>
          <span className={rotulo}>Aba</span>
          <select className="input py-2" value={d.tipo} onChange={(e) => setD({ ...d, tipo: e.target.value as TipoDoc })}>
            {ABAS.map((a) => (
              <option key={a.tipo} value={a.tipo}>
                {a.nome}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={rotulo}>{nota ? 'Modelo' : 'Tributo'}</span>
          <input className="input py-2" list="editar-tributos" value={d.tributo} onChange={(e) => setD({ ...d, tributo: e.target.value })} />
          <datalist id="editar-tributos">
            {(nota ? MODELOS_NOTA : TRIBUTOS_SUGERIDOS).map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </label>
        {nota ? (
          <>
            <label>
              <span className={rotulo}>Número</span>
              <input className="input py-2" value={d.numero ?? ''} onChange={(e) => setD({ ...d, numero: e.target.value })} />
            </label>
            <label>
              <span className={rotulo}>Emissão</span>
              <input type="date" className="input py-2" value={d.emissao ?? ''} onChange={(e) => setD({ ...d, emissao: e.target.value || null })} />
            </label>
            <label>
              <span className={rotulo}>Destinatário / tomador</span>
              <input className="input py-2" value={d.contraparte ?? ''} onChange={(e) => setD({ ...d, contraparte: e.target.value })} />
            </label>
          </>
        ) : (
          <label>
            <span className={rotulo}>Vencimento</span>
            <input type="date" className="input py-2" value={d.vencimento ?? ''} onChange={(e) => setD({ ...d, vencimento: e.target.value || null })} />
          </label>
        )}
        <label>
          <span className={rotulo}>Valor</span>
          <CampoValor valor={d.valor} onChange={(v) => setD({ ...d, valor: v })} />
        </label>
        {doc.cnpj_lido && <p className="self-end text-xs text-slate-500">CNPJ lido no arquivo: {formatarCnpj(doc.cnpj_lido)}</p>}
      </div>
      {erro && <p className="rounded-xl bg-rose-50 px-4 py-2 text-sm text-rose-600">{erro}</p>}
    </Modal>
  )
}
