import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  AlertTriangle,
  BookOpen,
  Calculator,
  FileSpreadsheet,
  FileUp,
  History,
  House,
  Lock,
  LogOut,
  RefreshCw,
  Save,
  Trash2,
  Unlock,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Link } from '../../lib/rotas'
import { comRetentativa } from '../../lib/retentar'
import { baixarArquivo, TIPO_XLSX } from '../../lib/planilha'
import { BuscaCliente } from '../../components/BuscaCliente'
import { CampoMes } from '../../components/CampoData'
import {
  calcularCmv,
  configPadrao,
  creditosDoRegime,
  estoqueFinalDe,
  mesmoEstoque,
  normalizarConfig,
  type ArquivoCmv,
  type ConfigCmv,
  type EstoqueNcm,
  type LinhaCmv,
  type MovCmv,
  type OrigemEI,
  type ResultadoCmv,
} from './calculo'
import { lerRelatorioCmv } from './relatorio'
import { planilhaCmv } from './exportar'
import { AbaArquivos, AbaCfops, AbaEstoque, AbaNotas, AbaParceiros, AbaResultado } from './abas'
import { BASE_LEGAL, NOME_REGIME, ORIGEM_EI, fmtCnpj, fmtMoeda, mesCurto, nomeMes, somarMes } from './util'

interface Empresa {
  id: string
  codigo: number
  razao_social: string
  cnpj: string | null
  status: string
  regime_tributario: string | null
}

interface Matriz extends Empresa {
  filiais: Empresa[]
}

interface Registro {
  id: string
  cliente_id: string
  competencia: string
  status: 'aberta' | 'fechada'
  arquivos: ArquivoCmv[]
  movimento: MovCmv[]
  estoque_inicial: EstoqueNcm[]
  origem_estoque_inicial: OrigemEI
  config: Partial<ConfigCmv>
  resultado: LinhaCmv[]
  ei_valor: number
  compras_valor: number
  ef_valor: number
  cmv_valor: number
  receita_valor: number
  observacao: string | null
  updated_at: string
}

type Resumo = Pick<Registro, 'id' | 'competencia' | 'status' | 'ei_valor' | 'compras_valor' | 'ef_valor' | 'cmv_valor' | 'receita_valor' | 'origem_estoque_inicial' | 'updated_at'>

interface Rascunho {
  id: string | null
  status: 'aberta' | 'fechada'
  arquivos: ArquivoCmv[]
  movimento: MovCmv[]
  estoque: EstoqueNcm[]
  origem: OrigemEI
  config: ConfigCmv
  observacao: string
}

type Aba = 'resultado' | 'notas' | 'cfops' | 'parceiros' | 'estoque' | 'arquivos' | 'legislacao'

const mesAnterior = () => somarMes(`${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`, -1)
const dataComp = (mes: string) => `${mes}-01`

/** Agrupa as empresas pela raiz do CNPJ: a matriz (0001) representa o grupo; filiais são consolidadas nela. */
function agruparMatrizes(lista: Empresa[]): Matriz[] {
  const grupos = new Map<string, Empresa[]>()
  const avulsas: Matriz[] = []
  for (const e of lista) {
    const c = (e.cnpj ?? '').replace(/\D/g, '')
    if (c.length !== 14) {
      avulsas.push({ ...e, filiais: [] })
      continue
    }
    const g = grupos.get(c.slice(0, 8)) ?? []
    g.push(e)
    grupos.set(c.slice(0, 8), g)
  }
  const matrizes = [...grupos.values()].map((g) => {
    const ord = [...g].sort((a, b) => (a.cnpj ?? '').slice(8, 12).localeCompare((b.cnpj ?? '').slice(8, 12)))
    const m = ord.find((x) => x.cnpj?.slice(8, 12) === '0001') ?? ord[0]
    return { ...m, filiais: ord.filter((x) => x.id !== m.id) }
  })
  return [...matrizes, ...avulsas].sort((a, b) => a.codigo - b.codigo)
}

function registroParaSalvar(clienteId: string, mes: string, r: Rascunho, res: ResultadoCmv) {
  return {
    cliente_id: clienteId,
    competencia: dataComp(mes),
    status: r.status,
    arquivos: r.arquivos,
    movimento: r.movimento,
    estoque_inicial: r.estoque,
    origem_estoque_inicial: r.origem,
    config: r.config,
    resultado: res.linhas,
    ei_valor: res.totais.eiV,
    compras_valor: res.totais.liqV,
    ef_valor: res.totais.efV,
    cmv_valor: res.totais.cmv,
    receita_valor: res.totais.receita,
    observacao: r.observacao || null,
  }
}

/** Junta as linhas de um arquivo ao movimento do mês, trocando o arquivo anterior do mesmo registro e estabelecimento. */
function juntarArquivo(r: Pick<Rascunho, 'arquivos' | 'movimento'>, arquivo: ArquivoCmv, linhas: MovCmv[]) {
  const trocados = new Set(r.arquivos.filter((a) => a.t === arquivo.t && a.cnpj === arquivo.cnpj).map((a) => a.id))
  return {
    arquivos: [...r.arquivos.filter((a) => !trocados.has(a.id)), arquivo],
    movimento: [...r.movimento.filter((m) => !trocados.has(m.arq)), ...linhas],
    trocou: trocados.size > 0,
  }
}

export function Cmv({ session }: { session: Session }) {
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [clienteId, setClienteId] = useState('')
  const [mes, setMes] = useState(mesAnterior)
  const [historico, setHistorico] = useState<Resumo[]>([])
  const [rascunho, setRascunho] = useState<Rascunho | null>(null)
  const [efAnterior, setEfAnterior] = useState<EstoqueNcm[] | null>(null)
  const [sujo, setSujo] = useState(false)
  const [aba, setAba] = useState<Aba>('resultado')
  const [carregando, setCarregando] = useState(false)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const arquivoRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    comRetentativa(() => Promise.all([supabase.rpc('fech_empresas', { p_departamento: 'contabil' })])).then(([{ data, error }]) => {
      if (error) setErro(error.message)
      setEmpresas((data as Empresa[]) ?? [])
    })
  }, [])

  const matrizes = useMemo(() => agruparMatrizes(empresas), [empresas])
  const matriz = matrizes.find((m) => m.id === clienteId) ?? null
  const regime = matriz?.regime_tributario ?? null

  const carregarHistorico = useCallback(async (id: string) => {
    const { data, error } = await supabase
      .from('cmv_apuracoes')
      .select('id, competencia, status, ei_valor, compras_valor, ef_valor, cmv_valor, receita_valor, origem_estoque_inicial, updated_at')
      .eq('cliente_id', id)
      .order('competencia', { ascending: false })
    if (error) setErro(error.message)
    setHistorico((data as Resumo[]) ?? [])
  }, [])

  const carregarApuracao = useCallback(
    async (id: string, m: string, reg: string | null) => {
      setCarregando(true)
      setErro(null)
      setAviso(null)
      const [atual, anterior, ultima] = await Promise.all([
        supabase.from('cmv_apuracoes').select('*').eq('cliente_id', id).eq('competencia', dataComp(m)).maybeSingle(),
        supabase.from('cmv_apuracoes').select('resultado').eq('cliente_id', id).eq('competencia', dataComp(somarMes(m, -1))).maybeSingle(),
        supabase.from('cmv_apuracoes').select('config').eq('cliente_id', id).lt('competencia', dataComp(m)).order('competencia', { ascending: false }).limit(1).maybeSingle(),
      ])
      const falha = atual.error ?? anterior.error ?? ultima.error
      if (falha) setErro(falha.message)
      const ef = anterior.data ? estoqueFinalDe((anterior.data as { resultado: LinhaCmv[] }).resultado ?? []) : null
      setEfAnterior(ef)
      const r = atual.data as Registro | null
      if (r) {
        setRascunho({
          id: r.id,
          status: r.status,
          arquivos: r.arquivos ?? [],
          movimento: r.movimento ?? [],
          estoque: r.estoque_inicial ?? [],
          origem: r.origem_estoque_inicial,
          config: normalizarConfig(r.config, reg),
          observacao: r.observacao ?? '',
        })
      } else {
        // Novo mês: estoque inicial = estoque final do mês anterior; filtros herdados da última apuração
        const herdada = (ultima.data as { config: Partial<ConfigCmv> } | null)?.config
        setRascunho({
          id: null,
          status: 'aberta',
          arquivos: [],
          movimento: [],
          estoque: ef ?? [],
          origem: ef ? 'anterior' : 'nenhum',
          config: herdada ? normalizarConfig(herdada, reg) : configPadrao(reg),
          observacao: '',
        })
      }
      setSujo(false)
      setCarregando(false)
    },
    [],
  )

  useEffect(() => {
    if (!clienteId) {
      setHistorico([])
      setRascunho(null)
      return
    }
    carregarHistorico(clienteId)
  }, [clienteId, carregarHistorico])

  useEffect(() => {
    if (clienteId && mes) carregarApuracao(clienteId, mes, regime)
  }, [clienteId, mes, regime, carregarApuracao])

  const res = useMemo(() => (rascunho ? calcularCmv(rascunho.movimento, rascunho.estoque, rascunho.config) : null), [rascunho])
  const bloqueado = rascunho?.status === 'fechada'
  const eiDesatualizado = Boolean(rascunho && rascunho.origem === 'anterior' && efAnterior && !mesmoEstoque(rascunho.estoque, efAnterior))

  function mudar(p: Partial<Rascunho>) {
    setRascunho((r) => (r ? { ...r, ...p } : r))
    setSujo(true)
  }

  function trocar(acao: () => void) {
    if (sujo && !confirm('Há alterações não salvas nesta apuração. Descartar?')) return
    acao()
  }

  async function salvar(r = rascunho, status?: 'aberta' | 'fechada') {
    if (!r || !clienteId) return null
    const alvo = status ? { ...r, status } : r
    const calc = calcularCmv(alvo.movimento, alvo.estoque, alvo.config)
    setOcupado('Salvando...')
    const { data, error } = await supabase
      .from('cmv_apuracoes')
      .upsert(registroParaSalvar(clienteId, mes, alvo, calc), { onConflict: 'cliente_id,competencia' })
      .select('id')
      .single()
    setOcupado(null)
    if (error) {
      setErro(error.message)
      return null
    }
    setRascunho({ ...alvo, id: (data as { id: string }).id })
    setSujo(false)
    carregarHistorico(clienteId)
    return (data as { id: string }).id
  }

  /** Refaz as apurações abertas em ordem: o estoque inicial de cada mês passa a ser o final do mês anterior. */
  async function recalcularSequencia() {
    if (!clienteId) return
    setOcupado('Recalculando os meses em sequência...')
    const { data, error } = await supabase.from('cmv_apuracoes').select('*').eq('cliente_id', clienteId).order('competencia')
    if (error) {
      setOcupado(null)
      setErro(error.message)
      return
    }
    let ef: EstoqueNcm[] | null = null
    let compAnt: string | null = null
    let refeitas = 0
    for (const a of (data as Registro[]) ?? []) {
      const comp = a.competencia.slice(0, 7)
      const seguido = compAnt !== null && somarMes(compAnt, 1) === comp
      if (a.status === 'fechada') {
        ef = estoqueFinalDe(a.resultado ?? [])
        compAnt = comp
        continue
      }
      let estoque = a.estoque_inicial ?? []
      let origem = a.origem_estoque_inicial
      if (seguido && ef && origem !== 'manual') {
        estoque = ef
        origem = 'anterior'
      }
      const config = normalizarConfig(a.config, regime)
      const calc = calcularCmv(a.movimento ?? [], estoque, config)
      const r: Rascunho = { id: a.id, status: a.status, arquivos: a.arquivos ?? [], movimento: a.movimento ?? [], estoque, origem, config, observacao: a.observacao ?? '' }
      const { error: e2 } = await supabase.from('cmv_apuracoes').update(registroParaSalvar(clienteId, comp, r, calc)).eq('id', a.id)
      if (e2) {
        setErro(`${mesCurto(comp)}: ${e2.message}`)
        break
      }
      refeitas++
      ef = estoqueFinalDe(calc.linhas)
      compAnt = comp
    }
    setOcupado(null)
    setAviso(`${refeitas} apuração(ões) recalculada(s) em sequência. Meses fechados foram mantidos.`)
    await carregarHistorico(clienteId)
    await carregarApuracao(clienteId, mes, regime)
  }

  async function importar(arquivos: FileList | null) {
    if (!arquivos?.length || !rascunho || !matriz) return
    setErro(null)
    setAviso(null)
    let r = { ...rascunho }
    const outrosMeses = new Map<string, { arquivo: ArquivoCmv; linhas: MovCmv[] }[]>()
    const avisos: string[] = []
    const raiz = (matriz.cnpj ?? '').slice(0, 8)
    for (const f of Array.from(arquivos)) {
      try {
        setOcupado(`Lendo ${f.name}...`)
        const lido = lerRelatorioCmv(new Uint8Array(await f.arrayBuffer()), f.name, crypto.randomUUID())
        if (raiz && lido.arquivo.cnpj && lido.arquivo.cnpj.slice(0, 8) !== raiz) {
          if (!confirm(`${f.name}: o CNPJ do relatório (${fmtCnpj(lido.arquivo.cnpj)} — ${lido.arquivo.empresa}) não é desta empresa nem de filial dela. Importar mesmo assim?`)) continue
        }
        const porMes = new Map<string, MovCmv[]>()
        for (const { comp, ...l } of lido.linhas) porMes.set(comp, [...(porMes.get(comp) ?? []), l])
        const doMes = porMes.get(mes) ?? []
        if (doMes.length || !porMes.size) {
          const j = juntarArquivo(r, { ...lido.arquivo, competencias: [mes] }, doMes)
          r = { ...r, arquivos: j.arquivos, movimento: j.movimento }
          if (j.trocou) avisos.push(`${f.name}: substituiu o registro de ${lido.arquivo.t === 'E' ? 'entradas' : 'saídas'} importado antes para este estabelecimento.`)
        }
        for (const [comp, linhas] of porMes) if (comp !== mes) outrosMeses.set(comp, [...(outrosMeses.get(comp) ?? []), { arquivo: { ...lido.arquivo, competencias: [comp] }, linhas }])
        if (!doMes.length && porMes.size) avisos.push(`${f.name}: não tem movimento em ${mesCurto(mes)}.`)
        avisos.push(...lido.avisos.map((a) => `${f.name}: ${a}`))
      } catch (e) {
        avisos.push(`${f.name}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    setOcupado(null)
    const novoRascunho = r
    setRascunho(novoRascunho)
    setSujo(true)
    setAba('resultado')

    if (outrosMeses.size) {
      const lista = [...outrosMeses.keys()].sort()
      if (confirm(`Os arquivos também têm movimento de ${lista.map(mesCurto).join(', ')}.\n\nGravar esses meses também (cria ou atualiza a apuração de cada mês) e recalcular tudo em sequência?`)) {
        const salvo = await salvar(novoRascunho)
        if (!salvo) return
        setOcupado('Gravando os outros meses...')
        for (const comp of lista) {
          const { data: ex, error } = await supabase.from('cmv_apuracoes').select('*').eq('cliente_id', clienteId).eq('competencia', dataComp(comp)).maybeSingle()
          if (error) {
            setErro(error.message)
            break
          }
          const e = ex as Registro | null
          if (e?.status === 'fechada') {
            avisos.push(`${mesCurto(comp)} está fechado e não foi alterado.`)
            continue
          }
          let base: Rascunho = e
            ? { id: e.id, status: e.status, arquivos: e.arquivos ?? [], movimento: e.movimento ?? [], estoque: e.estoque_inicial ?? [], origem: e.origem_estoque_inicial, config: normalizarConfig(e.config, regime), observacao: e.observacao ?? '' }
            : { id: null, status: 'aberta', arquivos: [], movimento: [], estoque: [], origem: 'nenhum', config: novoRascunho.config, observacao: '' }
          for (const x of outrosMeses.get(comp)!) {
            const j = juntarArquivo(base, x.arquivo, x.linhas)
            base = { ...base, arquivos: j.arquivos, movimento: j.movimento }
          }
          const { error: e2 } = await supabase
            .from('cmv_apuracoes')
            .upsert(registroParaSalvar(clienteId, comp, base, calcularCmv(base.movimento, base.estoque, base.config)), { onConflict: 'cliente_id,competencia' })
          if (e2) {
            setErro(`${mesCurto(comp)}: ${e2.message}`)
            break
          }
        }
        setOcupado(null)
        await recalcularSequencia()
      } else avisos.push(`Movimento de ${lista.map(mesCurto).join(', ')} ignorado (só ${mesCurto(mes)} foi importado).`)
    }
    if (avisos.length) setAviso(avisos.join('\n'))
  }

  async function excluir() {
    if (!rascunho?.id || !confirm(`Excluir a apuração de CMV de ${nomeMes(mes)}? O movimento importado e os filtros deste mês serão apagados.`)) return
    const { error } = await supabase.from('cmv_apuracoes').delete().eq('id', rascunho.id)
    if (error) return setErro(error.message)
    await carregarHistorico(clienteId)
    await carregarApuracao(clienteId, mes, regime)
  }

  function exportar() {
    if (!rascunho || !res || !matriz) return
    const dados = planilhaCmv({
      empresa: matriz.razao_social,
      cnpj: fmtCnpj(matriz.cnpj),
      competencia: mes,
      status: rascunho.status,
      res,
      movimento: rascunho.movimento,
      estoque: rascunho.estoque,
      origem: rascunho.origem,
      config: rascunho.config,
    })
    baixarArquivo(`CMV ${String(matriz.codigo).padStart(3, '0')} - ${matriz.razao_social} - ${mes}.xlsx`, dados, TIPO_XLSX)
  }

  const t = res?.totais
  const lucro = t ? t.receita - t.cmv : 0
  const qtdNotas = rascunho ? new Set(rascunho.movimento.filter((m) => m.nota).map((m) => `${m.t}|${m.nota}|${m.doc}`)).size : 0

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
            <Link para="/d/contabil" className="hover:underline">
              Contábil
            </Link>{' '}
            · Calculadora de CMV
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">Calculadora de CMV</h1>
          <p className="mt-1 text-sm text-white/60">Custo médio ponderado por NCM, a partir dos registros de entradas e saídas. Apuração mensal, salva por empresa.</p>
        </div>
      </div>

      <main className="w-full max-w-none space-y-5 px-3 py-6 sm:px-4 md:px-6 lg:px-8">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Empresa (filiais consolidadas na matriz)</span>
              <BuscaCliente itens={matrizes} value={clienteId} onChange={(id) => trocar(() => setClienteId(id))} />
            </div>
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Competência</span>
              <CampoMes value={mes} onChange={(m) => trocar(() => setMes(m))} />
            </div>
          </div>
          {matriz && (
            <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-500">
              <span>
                CNPJ: <b className="text-slate-700">{fmtCnpj(matriz.cnpj)}</b>
              </span>
              <span>
                Regime: <b className="text-slate-700">{regime ? NOME_REGIME[regime] : 'não informado na Base de Clientes'}</b>
              </span>
              {matriz.filiais.length > 0 && (
                <span>
                  Filiais consolidadas: <b className="text-slate-700">{matriz.filiais.map((f) => `${f.cnpj?.slice(8, 12)} (${String(f.codigo).padStart(3, '0')})`).join(', ')}</b>
                </span>
              )}
            </div>
          )}
        </section>

        {erro && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium whitespace-pre-line text-rose-600">{erro}</p>}
        {aviso && (
          <div className="flex items-start gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm whitespace-pre-line text-amber-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="flex-1">{aviso}</span>
            <button className="text-xs font-semibold hover:underline" onClick={() => setAviso(null)}>
              Fechar
            </button>
          </div>
        )}
        {ocupado && <p className="rounded-xl bg-brand-50 px-4 py-3 text-sm font-medium text-brand-700">{ocupado}</p>}

        {!clienteId && (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-10 text-center text-sm text-slate-500">
            <Calculator className="mx-auto mb-2 h-8 w-8 text-slate-300" />
            Escolha a empresa e a competência para abrir ou criar a apuração do CMV.
          </div>
        )}

        {clienteId && carregando && <p className="text-sm text-slate-400">Carregando apuração...</p>}

        {clienteId && !carregando && rascunho && res && t && (
          <>
            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-slate-800 first-letter:uppercase">CMV de {nomeMes(mes)}</h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${bloqueado ? 'bg-slate-100 text-slate-600 ring-slate-200' : rascunho.id ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-amber-50 text-amber-700 ring-amber-200'}`}
                >
                  {bloqueado ? 'Fechada' : rascunho.id ? 'Aberta' : 'Nova (não salva)'}
                </span>
                {sujo && <span className="text-xs font-semibold text-amber-600">Alterações não salvas</span>}
                <div className="ml-auto flex flex-wrap gap-2">
                  {!bloqueado && (
                    <>
                      <input ref={arquivoRef} type="file" accept=".xlsx" multiple className="hidden" onChange={(e) => importar(e.target.files).finally(() => (e.target.value = ''))} />
                      <button className="btn-secondary btn-sm" onClick={() => arquivoRef.current?.click()} disabled={!!ocupado}>
                        <FileUp className="h-4 w-4" /> Importar registros (.xlsx)
                      </button>
                      <button className={sujo ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'} onClick={() => salvar()} disabled={!!ocupado}>
                        <Save className="h-4 w-4" /> Salvar
                      </button>
                    </>
                  )}
                  {rascunho.id && (
                    <button className="btn-secondary btn-sm" onClick={() => salvar(rascunho, bloqueado ? 'aberta' : 'fechada')} disabled={!!ocupado}>
                      {bloqueado ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />} {bloqueado ? 'Reabrir' : 'Fechar mês'}
                    </button>
                  )}
                  <button className="btn-secondary btn-sm" onClick={exportar} disabled={!rascunho.movimento.length && !rascunho.estoque.length}>
                    <FileSpreadsheet className="h-4 w-4" /> Excel
                  </button>
                  {rascunho.id && !bloqueado && (
                    <button className="btn-danger btn-sm" onClick={excluir}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              {eiDesatualizado && (
                <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
                  <AlertTriangle className="h-4 w-4" />O estoque final de {mesCurto(somarMes(mes, -1))} mudou depois que esta apuração foi feita.
                  {!bloqueado && (
                    <button className="btn-secondary btn-sm ml-auto" onClick={() => mudar({ estoque: efAnterior!, origem: 'anterior' })}>
                      Atualizar estoque inicial
                    </button>
                  )}
                </div>
              )}
              {!rascunho.movimento.length && (
                <div className="mb-4 rounded-xl border border-dashed border-slate-300 px-4 py-3 text-sm text-slate-500">
                  Importe o <b>Registro de Entradas — Detalhado</b> e o <b>Registro de Saídas — Detalhado</b> do mês (Excel), da matriz e das filiais. Se o arquivo
                  tiver vários meses, a calculadora oferece gravar cada mês na sua apuração.
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
                <Cartao titulo="Estoque inicial" valor={t.eiV} sub={ORIGEM_EI[rascunho.origem]} />
                <Cartao titulo="(+) Compras líquidas" valor={t.liqV} sub={`${fmtMoeda(t.compV)} − dev. ${fmtMoeda(t.devCompV)}`} />
                <Cartao titulo="(−) Estoque final" valor={t.efV} sub={`${res.linhas.filter((l) => l.efQ > 0).length} NCM com saldo`} />
                <Cartao titulo="(=) CMV" valor={t.cmv} destaque />
                <Cartao titulo="Receita líquida" valor={t.receita} sub="vendas − devoluções de venda" />
                <Cartao titulo="Lucro bruto" valor={lucro} sub={t.receita ? `margem ${((lucro / t.receita) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : 'sem receita'} />
              </div>

              <div className="mt-3 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700">
                <b>Detalhamento:</b> CMV = Estoque inicial {fmtMoeda(t.eiV)} + Compras líquidas {fmtMoeda(t.liqV)} − Estoque final {fmtMoeda(t.efV)} ={' '}
                <b>{fmtMoeda(t.cmv)}</b>
                <div className="mt-1 text-xs text-slate-500">
                  Custo de compra = produtos − desconto + frete + seguro + outras despesas + IPI + ICMS-ST
                  {rascunho.config.deduzir.icms || rascunho.config.deduzir.pis || rascunho.config.deduzir.cofins
                    ? ` − créditos de ${[rascunho.config.deduzir.icms && 'ICMS', rascunho.config.deduzir.pis && 'PIS', rascunho.config.deduzir.cofins && 'COFINS'].filter(Boolean).join(', ')}`
                    : ' (sem créditos: ICMS, PIS e COFINS ficam no custo)'}
                  . Custo médio ponderado por NCM. Fora do cálculo: {res.ignorados.cfops} linha(s) por CFOP, {res.ignorados.parceiros} por fornecedor/cliente e{' '}
                  {res.ignorados.notas} por nota.
                </div>
                <Creditos config={rascunho.config} regime={regime} bloqueado={bloqueado} onConfig={(c) => mudar({ config: c })} />
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
              <div className="mb-4 flex gap-1 overflow-x-auto border-b border-slate-200">
                {(
                  [
                    ['resultado', `CMV por NCM (${res.linhas.length})`],
                    ['notas', `Notas de compra (${qtdNotas})`],
                    ['cfops', 'CFOPs'],
                    ['parceiros', `Fornecedores/clientes${rascunho.config.parceirosExcluidos.length ? ` (${rascunho.config.parceirosExcluidos.length} fora)` : ''}`],
                    ['estoque', `Estoque inicial (${rascunho.estoque.length})`],
                    ['arquivos', `Arquivos (${rascunho.arquivos.length})`],
                    ['legislacao', 'Legislação'],
                  ] as [Aba, string][]
                ).map(([k, rot]) => (
                  <button
                    key={k}
                    className={`-mb-px cursor-pointer border-b-2 px-3 py-2 text-sm font-semibold whitespace-nowrap ${aba === k ? 'border-brand-500 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
                    onClick={() => setAba(k)}
                  >
                    {rot}
                  </button>
                ))}
              </div>
              {aba === 'resultado' && <AbaResultado res={res} />}
              {aba === 'notas' && <AbaNotas movimento={rascunho.movimento} config={rascunho.config} bloqueado={bloqueado} onConfig={(c) => mudar({ config: c })} />}
              {aba === 'cfops' && <AbaCfops movimento={rascunho.movimento} config={rascunho.config} bloqueado={bloqueado} onConfig={(c) => mudar({ config: c })} />}
              {aba === 'parceiros' && <AbaParceiros movimento={rascunho.movimento} config={rascunho.config} bloqueado={bloqueado} onConfig={(c) => mudar({ config: c })} />}
              {aba === 'estoque' && (
                <AbaEstoque
                  estoque={rascunho.estoque}
                  origem={rascunho.origem}
                  anterior={efAnterior ? somarMes(mes, -1) : null}
                  bloqueado={bloqueado}
                  onMudar={(e) => mudar({ estoque: e, origem: 'manual' })}
                  onPuxarAnterior={() => efAnterior && mudar({ estoque: efAnterior, origem: 'anterior' })}
                />
              )}
              {aba === 'arquivos' && (
                <AbaArquivos
                  arquivos={rascunho.arquivos}
                  movimento={rascunho.movimento}
                  matrizCnpj={matriz?.cnpj ?? ''}
                  bloqueado={bloqueado}
                  onRemover={(id) => mudar({ arquivos: rascunho.arquivos.filter((a) => a.id !== id), movimento: rascunho.movimento.filter((m) => m.arq !== id) })}
                />
              )}
              {aba === 'legislacao' && <Legislacao />}
              <label className="mt-4 block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-600">Observações da apuração</span>
                <textarea className="input h-16" disabled={bloqueado} value={rascunho.observacao} onChange={(e) => mudar({ observacao: e.target.value })} />
              </label>
            </section>

            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800">
                  <History className="h-4 w-4 text-brand-600" /> Apurações salvas
                </h3>
                {historico.length > 1 && (
                  <button className="btn-secondary btn-sm ml-auto" onClick={() => trocar(() => recalcularSequencia())} disabled={!!ocupado}>
                    <RefreshCw className="h-4 w-4" /> Recalcular meses em sequência
                  </button>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-[0.6875rem] tracking-wide text-slate-500 uppercase">
                      <th className="px-2 py-2 text-left">Competência</th>
                      <th className="px-2 py-2 text-right">Estoque inicial</th>
                      <th className="px-2 py-2 text-right">Compras líq.</th>
                      <th className="px-2 py-2 text-right">Estoque final</th>
                      <th className="px-2 py-2 text-right">CMV</th>
                      <th className="px-2 py-2 text-right">Receita líq.</th>
                      <th className="px-2 py-2 text-left">Situação</th>
                      <th className="px-2 py-2 text-left">Atualizada</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historico.map((h, i) => {
                      const comp = h.competencia.slice(0, 7)
                      const ant = historico[i + 1]
                      const quebra = ant && somarMes(ant.competencia.slice(0, 7), 1) === comp && Math.abs(Number(ant.ef_valor) - Number(h.ei_valor)) > 0.01
                      return (
                        <tr
                          key={h.id}
                          className={`cursor-pointer border-b border-slate-100 hover:bg-slate-50 ${comp === mes ? 'bg-brand-50/60 font-semibold' : ''}`}
                          onClick={() => trocar(() => setMes(comp))}
                        >
                          <td className="px-2 py-1.5">{mesCurto(comp)}</td>
                          <td className={`px-2 py-1.5 text-right tabular-nums ${quebra ? 'text-amber-600' : ''}`} title={quebra ? 'Diferente do estoque final do mês anterior' : undefined}>
                            {fmtMoeda(Number(h.ei_valor))}
                            {quebra && ' ⚠'}
                          </td>
                          <td className="px-2 py-1.5 text-right tabular-nums">{fmtMoeda(Number(h.compras_valor))}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums">{fmtMoeda(Number(h.ef_valor))}</td>
                          <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{fmtMoeda(Number(h.cmv_valor))}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums">{fmtMoeda(Number(h.receita_valor))}</td>
                          <td className="px-2 py-1.5">{h.status === 'fechada' ? 'Fechada' : 'Aberta'}</td>
                          <td className="px-2 py-1.5 text-xs text-slate-500">{new Date(h.updated_at).toLocaleString('pt-BR')}</td>
                        </tr>
                      )
                    })}
                    {!historico.length && (
                      <tr>
                        <td colSpan={8} className="px-2 py-4 text-center text-slate-400">
                          Nenhuma apuração salva para esta empresa.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  )
}

function Cartao({ titulo, valor, sub, destaque }: { titulo: string; valor: number; sub?: ReactNode; destaque?: boolean }) {
  return (
    <div className={`rounded-xl p-3 ring-1 ${destaque ? 'bg-gradient-to-br from-brand-600 to-brand-500 text-white ring-brand-500' : 'bg-white ring-slate-200'}`}>
      <div className={`text-[0.6875rem] font-semibold tracking-wide uppercase ${destaque ? 'text-white/80' : 'text-slate-400'}`}>{titulo}</div>
      <div className={`mt-1 text-lg font-extrabold tabular-nums ${destaque ? '' : 'text-slate-900'}`}>{fmtMoeda(valor)}</div>
      {sub && <div className={`mt-0.5 truncate text-xs ${destaque ? 'text-white/70' : 'text-slate-500'}`}>{sub}</div>}
    </div>
  )
}

function Creditos({ config, regime, bloqueado, onConfig }: { config: ConfigCmv; regime: string | null; bloqueado: boolean; onConfig: (c: ConfigCmv) => void }) {
  const [aberto, setAberto] = useState(false)
  const regra = regime === 'real' ? 'Lucro Real: credita ICMS, PIS e COFINS' : regime === 'presumido' ? 'Lucro Presumido: credita só o ICMS (PIS/COFINS cumulativos ficam no custo)' : regime === 'simples' || regime === 'mei' ? 'Simples Nacional: sem crédito — todos os tributos da compra viram custo' : 'Regime não informado: sem crédito'
  return (
    <div className="mt-2 text-xs text-slate-500">
      <span>
        Créditos: <b className="text-slate-700">{config.deduzirManual ? 'ajustados manualmente' : regra}</b>
      </span>
      {!bloqueado && (
        <button className="ml-2 font-semibold text-brand-600 hover:underline" onClick={() => setAberto((a) => !a)}>
          {aberto ? 'ocultar' : 'ajustar'}
        </button>
      )}
      {aberto && !bloqueado && (
        <div className="mt-2 flex flex-wrap items-center gap-4">
          {(['icms', 'pis', 'cofins'] as const).map((k) => (
            <label key={k} className="flex cursor-pointer items-center gap-1.5">
              <input type="checkbox" checked={config.deduzir[k]} onChange={(e) => onConfig({ ...config, deduzir: { ...config.deduzir, [k]: e.target.checked }, deduzirManual: true })} />
              Tirar {k.toUpperCase()} do custo
            </label>
          ))}
          {config.deduzirManual && (
            <button className="font-semibold text-brand-600 hover:underline" onClick={() => onConfig({ ...config, deduzir: creditosDoRegime(regime), deduzirManual: false })}>
              Voltar à regra do regime
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function Legislacao() {
  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-600">
        Método: <b>custo médio ponderado mensal por NCM</b> (inventário periódico). Custo médio = (EI + compras líquidas) ÷ (qtd EI + qtd compras líquidas); EF =
        saldo em quantidade × custo médio; CMV = EI + compras líquidas − EF.
      </p>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {BASE_LEGAL.map((b) => (
          <li key={b.sigla} className="flex gap-3 px-3 py-2 text-sm">
            <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
            <div>
              <a href={b.url} target="_blank" rel="noreferrer" className="font-semibold text-brand-700 hover:underline">
                {b.sigla}
              </a>
              <div className="text-xs text-slate-500">{b.texto}</div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
