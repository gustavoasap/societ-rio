import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  AlertTriangle,
  BookOpen,
  Calculator,
  FileText,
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
  devolverNota,
  linhasDaNota,
  receberNota,
  creditosDoRegime,
  encadearMeses,
  estoqueFinalDe,
  mesmoEstoque,
  normalizarConfig,
  conferirMes,
  conferirParIntercompany,
  linhasParaCeder,
  notasRecebidas,
  receberIntercompany,
  removerIntercompany,
  type EmpresaIntercompany,
  type BaixasEmpresa,
  mesmasBaixas,
  pendenciasDoResultado,
  type Pendencia,
  produtosVendidos,
  type ArquivoCmv,
  type ConfigCmv,
  type EstoqueNcm,
  type LinhaCmv,
  type MovCmv,
  type OrigemEI,
  type ResultadoCmv,
  type ResumoNota,
  type MovMes,
} from './calculo'
import { lerRelatorioCmv } from './relatorio'
import { planilhaCmv } from './exportar'
import { DetalheCtx, AbaArquivos, AbaCfops, AbaEstoque, AbaEstoqueFinal, AbaNotas, AbaParceiros, AbaResultado, AbaVinculos, type CfopEmpresa } from './abas'
import { Modal } from '../../components/ui'
import { RelatorioAnual, RelatorioMensal, type EmpresaRelatorio, type MesAnual } from './Relatorio'
import { CONTAS_PADRAO, gerarLancamento, ultimoDia, type ContasLancamento } from './lancamento'
import { TrazerNotaModal, type EmpresaOrigem, type OrigemCarregada } from './Intercompany'
import modeloLancamentosUrl from './modelo-lancamentos.xlsx?url'
import { BASE_LEGAL, NOME_REGIME, ORIGEM_EI, fmtCnpj, fmtMoeda, mesCurto, nomeMes, somarMes } from './util'
import { NomeFerramenta } from '../../portal/NomeFerramenta'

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

type Resumo = Pick<Registro, 'id' | 'competencia' | 'status' | 'arquivos' | 'resultado' | 'ei_valor' | 'compras_valor' | 'ef_valor' | 'cmv_valor' | 'receita_valor' | 'origem_estoque_inicial' | 'updated_at'>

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

type Aba = 'resultado' | 'estoqueFinal' | 'vinculos' | 'notas' | 'cfops' | 'parceiros' | 'estoque' | 'arquivos' | 'legislacao'

const ABAS: Aba[] = ['resultado', 'estoqueFinal', 'vinculos', 'notas', 'cfops', 'parceiros', 'estoque', 'arquivos', 'legislacao']

/** Empresa, mês e aba ficam no endereço (?empresa=…&mes=AAAA-MM&aba=…): o F5 volta para a mesma tela. */
function lerEndereco() {
  const q = new URLSearchParams(window.location.search)
  const mes = q.get('mes') ?? ''
  const aba = q.get('aba') as Aba | null
  return { empresa: q.get('empresa') ?? '', mes: /^\d{4}-\d{2}$/.test(mes) ? mes : '', aba: aba && ABAS.includes(aba) ? aba : null }
}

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

function rascunhoDe(a: Registro, regime: string | null): Rascunho {
  return {
    id: a.id,
    status: a.status,
    arquivos: a.arquivos ?? [],
    movimento: a.movimento ?? [],
    estoque: a.estoque_inicial ?? [],
    origem: a.origem_estoque_inicial,
    config: normalizarConfig(a.config, regime),
    observacao: a.observacao ?? '',
  }
}

/** Filtros e vínculos que passam para os meses seguintes (notas desconsideradas e movidas são de cada mês). */
const configSeguinte = (deste: ConfigCmv, dele: ConfigCmv): ConfigCmv => ({
  ...dele,
  cfops: deste.cfops,
  parceirosExcluidos: deste.parceirosExcluidos,
  vinculos: deste.vinculos,
  estoqueDeOutra: deste.estoqueDeOutra,
  produtosExcluidos: deste.produtosExcluidos,
  deduzir: deste.deduzir,
  deduzirManual: deste.deduzirManual,
})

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
  const [clienteId, setClienteId] = useState(() => lerEndereco().empresa)
  const [mes, setMes] = useState(() => lerEndereco().mes || mesAnterior())
  const [historico, setHistorico] = useState<Resumo[]>([])
  const [rascunho, setRascunho] = useState<Rascunho | null>(null)
  // apuração anterior mais recente: o estoque final dela é o estoque inicial deste mês
  const [anterior, setAnterior] = useState<{ comp: string; ef: EstoqueNcm[] } | null>(null)
  const [sujo, setSujo] = useState(false)

  // F5 ou fechar a aba com alterações não salvas: o navegador pergunta antes
  useEffect(() => {
    if (!sujo) return
    const avisar = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', avisar)
    return () => window.removeEventListener('beforeunload', avisar)
  }, [sujo])
  const [aba, setAba] = useState<Aba>(() => lerEndereco().aba ?? 'resultado')
  const [relatorio, setRelatorio] = useState<null | { modo: 'escolher' } | { modo: 'mensal' } | { modo: 'anual'; ano: string; meses: MesAnual[] }>(null)
  const [anoRelatorio, setAnoRelatorio] = useState('')
  const [trazendo, setTrazendo] = useState(false)
  const [paresQuebrados, setParesQuebrados] = useState<ReturnType<typeof conferirParIntercompany>>([])
  const [baixasDesatualizadas, setBaixasDesatualizadas] = useState<{ codigo: number; nome: string }[]>([])
  const [versaoPar, setVersaoPar] = useState(0)
  const [cargas, setCargas] = useState(0) // conta cada mês carregado (dispara a conferência do par intercompany)
  const rascunhoRef = useRef<Rascunho | null>(null)
  const [lancando, setLancando] = useState<null | { contas: ContasLancamento; periodo: 'mes' | 'ano' }>(null)
  const [chaveDetalhe, setChaveDetalhe] = useState(0) // reabre o detalhamento pedido pela conferência do mês

  // guarda a tela no endereço (sem criar entrada nova no histórico do navegador)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    if (clienteId) q.set('empresa', clienteId)
    else q.delete('empresa')
    if (aba !== 'resultado' && aba !== 'estoqueFinal') q.delete('ncm')
    q.set('mes', mes)
    q.set('aba', aba)
    const novo = `${window.location.pathname}?${q.toString()}`
    if (novo !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(window.history.state, '', novo)
  }, [clienteId, mes, aba])
  const [aplicarSeguintes, setAplicarSeguintes] = useState(true)
  const [cfopsEmpresa, setCfopsEmpresa] = useState<CfopEmpresa[] | null>(null)
  const [entradasEmpresa, setEntradasEmpresa] = useState<MovMes[] | null>(null)
  const pedido = useRef(0)
  const avisoAoAbrir = useRef<string | null>(null) // aviso que deve sobreviver à troca de mês
  const [movendo, setMovendo] = useState<{ nota: ResumoNota; destino: string } | null>(null)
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
      .select('id, competencia, status, arquivos, resultado, ei_valor, compras_valor, ef_valor, cmv_valor, receita_valor, origem_estoque_inicial, updated_at')
      .eq('cliente_id', id)
      .order('competencia', { ascending: false })
    if (error) setErro(error.message)
    setHistorico((data as Resumo[]) ?? [])
  }, [])

  const carregarApuracao = useCallback(
    async (id: string, m: string, reg: string | null) => {
      const n = ++pedido.current
      setCarregando(true)
      setErro(null)
      setAviso(avisoAoAbrir.current)
      avisoAoAbrir.current = null
      const [atual, ant] = await Promise.all([
        supabase.from('cmv_apuracoes').select('*').eq('cliente_id', id).eq('competencia', dataComp(m)).maybeSingle(),
        supabase.from('cmv_apuracoes').select('competencia, resultado, config').eq('cliente_id', id).lt('competencia', dataComp(m)).order('competencia', { ascending: false }).limit(1).maybeSingle(),
      ])
      if (n !== pedido.current) return // já pediram outro mês/empresa
      const falha = atual.error ?? ant.error
      if (falha) setErro(falha.message)
      const pa = ant.data as { competencia: string; resultado: LinhaCmv[]; config: Partial<ConfigCmv> } | null
      const prev = pa ? { comp: pa.competencia.slice(0, 7), ef: estoqueFinalDe(pa.resultado ?? []) } : null
      setAnterior(prev)
      const r = atual.data as Registro | null
      let sujar = false
      if (r) {
        // estoque inicial = estoque final do mês anterior, sempre (só a primeira apuração tem inventário próprio)
        let estoque = r.estoque_inicial ?? []
        let origem = r.origem_estoque_inicial
        if (prev && r.status === 'aberta' && (!mesmoEstoque(estoque, prev.ef) || origem !== 'anterior')) {
          estoque = prev.ef
          origem = 'anterior'
          sujar = true
          setAviso(`O estoque inicial foi atualizado para o estoque final de ${mesCurto(prev.comp)}. Salve para gravar.`)
        }
        setRascunho({
          id: r.id,
          status: r.status,
          arquivos: r.arquivos ?? [],
          movimento: r.movimento ?? [],
          estoque,
          origem,
          config: normalizarConfig(r.config, reg),
          observacao: r.observacao ?? '',
        })
      } else {
        // Novo mês: estoque inicial = estoque final do mês anterior; filtros herdados da última apuração
        setRascunho({
          id: null,
          status: 'aberta',
          arquivos: [],
          movimento: [],
          estoque: prev?.ef ?? [],
          origem: prev ? 'anterior' : 'nenhum',
          config: pa ? normalizarConfig(pa.config, reg) : configPadrao(reg),
          observacao: '',
        })
      }
      setSujo(sujar)
      setCarregando(false)
      setCargas((c) => c + 1)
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

  // confere o par das notas intercompany com a outra empresa sempre que o mês é aberto (e depois de trazer/desfazer)
  useEffect(() => {
    const r = rascunhoRef.current
    if (carregando || !r || !clienteId) return
    const alvos = new Map<string, { cliente: string; comp: string }>()
    const baixas = calcularCmv(r.movimento, r.estoque, r.config).baixasParaOutras ?? {}
    for (const y of new Set([...Object.keys(baixas), ...(r.config.estoqueDeOutra ?? []).map((x) => x.empresa.cliente)])) alvos.set(`${y}|${mes}`, { cliente: y, comp: mes })
    for (const d of Object.values(r.config.notasCedidas ?? {})) alvos.set(`${d.cliente}|${d.comp}`, d)
    for (const o of notasRecebidas(r.movimento).values()) alvos.set(`${o.cliente}|${o.comp}`, o)
    if (!alvos.size) {
      setParesQuebrados([])
      setBaixasDesatualizadas([])
      return
    }
    let vivo = true
    ;(async () => {
      const dados = new Map<string, { movimento: MovCmv[]; cfg: ConfigCmv } | null>()
      for (const a of alvos.values()) {
        const { data } = await supabase.from('cmv_apuracoes').select('movimento, config').eq('cliente_id', a.cliente).eq('competencia', dataComp(a.comp)).maybeSingle()
        const x = data as { movimento: MovCmv[]; config: Partial<ConfigCmv> } | null
        dados.set(`${a.cliente}|${a.comp}`, x ? { movimento: x.movimento ?? [], cfg: normalizarConfig(x.config, null) } : null)
      }
      if (vivo)
        setBaixasDesatualizadas(
          [...new Set([...Object.keys(baixas), ...(r.config.estoqueDeOutra ?? []).map((x) => x.empresa.cliente)])]
            .filter((y) => !mesmasBaixas(baixas[y], dados.get(`${y}|${mes}`)?.cfg.baixasDeOutras?.[clienteId]))
            .map((y) => ({ codigo: empresaPorId(y)?.codigo ?? 0, nome: empresaPorId(y)?.razao_social ?? '' })),
        )
      if (vivo) setParesQuebrados(conferirParIntercompany({ cliente: clienteId, comp: mes, movimento: r.movimento, cfg: r.config }, (c, comp) => dados.get(`${c}|${comp}`) ?? null))
    })()
    return () => {
      vivo = false
    }
  }, [cargas, clienteId, mes, versaoPar, carregando])

  useEffect(() => {
    if (clienteId && mes) carregarApuracao(clienteId, mes, regime)
  }, [clienteId, mes, regime, carregarApuracao])

  const res = useMemo(() => (rascunho ? calcularCmv(rascunho.movimento, rascunho.estoque, rascunho.config) : null), [rascunho])
  // mês seguinte fechado trava este mês: mexer aqui mudaria o estoque inicial dele
  const posteriorFechado = historico.find((h) => h.competencia.slice(0, 7) > mes && h.status === 'fechada')
  const bloqueado = rascunho?.status === 'fechada' || Boolean(posteriorFechado)
  const primeiro = !anterior
  const lacuna = anterior && somarMes(anterior.comp, 1) !== mes ? anterior.comp : null

  /** Ao escolher a empresa, abre o último mês com movimento (ou o mês anterior ao atual, se não houver apuração). */
  async function escolherEmpresa(id: string) {
    setClienteId(id)
    setCfopsEmpresa(null)
    setEntradasEmpresa(null)
    if (!id) return
    const { data } = await supabase
      .from('cmv_apuracoes')
      .select('competencia')
      .eq('cliente_id', id)
      .or('compras_valor.neq.0,receita_valor.neq.0')
      .order('competencia', { ascending: false })
      .limit(1)
      .maybeSingle()
    const ultima = (data as { competencia: string } | null)?.competencia.slice(0, 7)
    if (ultima) setMes(ultima)
  }

  /** CFOPs de todos os meses da empresa (aba CFOPs). */
  const carregarCfopsEmpresa = useCallback(async (id: string) => {
    const { data, error } = await supabase.from('cmv_apuracoes').select('competencia, movimento').eq('cliente_id', id)
    if (error) return setErro(error.message)
    const m = new Map<string, CfopEmpresa>()
    const entradas: MovMes[] = []
    for (const a of (data as { competencia: string; movimento: MovCmv[] }[]) ?? []) {
      entradas.push(...(a.movimento ?? []).filter((x) => x.t === 'E').map((x) => ({ ...x, comp: a.competencia.slice(0, 7) })))
      const comp = a.competencia.slice(0, 7)
      for (const x of a.movimento ?? []) {
        const c = m.get(x.cfop) ?? { cfop: x.cfop, t: x.t, meses: [], itens: 0, valor: 0 }
        if (!c.meses.includes(comp)) c.meses.push(comp)
        c.itens += x.n
        c.valor += x.valor
        m.set(x.cfop, c)
      }
    }
    setEntradasEmpresa(entradas)
    setCfopsEmpresa([...m.values()].map((c) => ({ ...c, meses: c.meses.sort(), valor: Math.round(c.valor * 100) / 100 })))
  }, [])

  useEffect(() => {
    // CFOPs e compras de todos os meses (aba CFOPs, catálogo dos vínculos e sugestões do detalhamento)
    if (clienteId) carregarCfopsEmpresa(clienteId)
  }, [clienteId, historico, carregarCfopsEmpresa])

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
    if (!alvo.id && historico.some((h) => h.competencia.slice(0, 7) > mes)) {
      const primeiraDepois = [...historico].reverse().find((h) => h.competencia.slice(0, 7) > mes)!
      if (!anterior && primeiraDepois.origem_estoque_inicial === 'manual' && !confirm(`Já existe apuração a partir de ${mesCurto(primeiraDepois.competencia.slice(0, 7))} com estoque inicial informado manualmente. Ao salvar ${mesCurto(mes)}, o estoque inicial dos meses seguintes passa a vir desta apuração. Continuar?`)) return null
    }
    const calc = calcularCmv(alvo.movimento, alvo.estoque, alvo.config)
    setOcupado('Salvando...')
    const { data, error } = await supabase
      .from('cmv_apuracoes')
      .upsert(registroParaSalvar(clienteId, mes, alvo, calc), { onConflict: 'cliente_id,competencia' })
      .select('id')
      .single()
    if (error) {
      setOcupado(null)
      setErro(error.message)
      return null
    }
    setRascunho({ ...alvo, id: (data as { id: string }).id })
    setSujo(false)
    const avisos = await propagar(aplicarSeguintes ? alvo.config : undefined)
    avisos.push(...(await sincronizarBaixas()))
    setOcupado(null)
    if (avisos.length) setAviso(avisos.join('\n'))
    await carregarHistorico(clienteId)
    return (data as { id: string }).id
  }

  /**
   * Refaz os meses abertos em ordem para que o estoque inicial de cada um seja o estoque final do anterior.
   * Roda sozinho depois de salvar, importar ou excluir. Devolve os avisos (lacunas, meses fechados que não batem).
   */
  const propagar = (configDeste?: ConfigCmv) => propagarEmpresa(clienteId, regime, mes, configDeste)

  /** Recalcula em sequência os meses abertos de uma empresa (esta ou a do outro lado de uma nota intercompany). */
  async function propagarEmpresa(cli: string, reg: string | null, mesRef: string, configDeste?: ConfigCmv): Promise<string[]> {
    const { data, error } = await supabase.from('cmv_apuracoes').select('*').eq('cliente_id', cli).order('competencia')
    if (error) return [error.message]
    const regs = (data as Registro[]) ?? []
    // filtros e vínculos deste mês aplicados aos meses seguintes abertos
    // filtros e vínculos deste mês aplicados a todos os meses abertos depois do último mês fechado
    const ultimaFechada = regs.filter((a) => a.status === 'fechada').map((a) => a.competencia.slice(0, 7)).sort().pop() ?? ''
    const configs = regs.map((a) => {
      const c = normalizarConfig(a.config, reg)
      const comp = a.competencia.slice(0, 7)
      return configDeste && comp !== mesRef && comp > ultimaFechada && a.status === 'aberta' ? configSeguinte(configDeste, c) : c
    })
    const enc = encadearMeses(
      regs.map((a, i) => ({
        comp: a.competencia.slice(0, 7),
        movimento: a.movimento ?? [],
        estoque: a.estoque_inicial ?? [],
        config: configs[i],
        fechada: a.status === 'fechada',
        resultado: a.resultado ?? [],
      })),
    )
    const avisos: string[] = []
    const dif = (x: number, y: number) => Math.abs(Number(x) - y) > 0.005
    for (const e of enc) {
      avisos.push(...e.avisos.map((t) => `${mesCurto(e.comp)}: ${t}`))
      const ia = regs.findIndex((x) => x.competencia.slice(0, 7) === e.comp)
      const a = regs[ia]
      if (!e.res) continue
      const t = e.res.totais
      const mudou =
        JSON.stringify(normalizarConfig(a.config, reg)) !== JSON.stringify(configs[ia]) ||
        a.origem_estoque_inicial !== e.origem ||
        !mesmoEstoque(a.estoque_inicial ?? [], e.estoque) ||
        dif(a.ei_valor, t.eiV) || dif(a.compras_valor, t.liqV) || dif(a.ef_valor, t.efV) || dif(a.cmv_valor, t.cmv) || dif(a.receita_valor, t.receita)
      if (!mudou) continue
      const r: Rascunho = { ...rascunhoDe(a, reg), estoque: e.estoque, origem: e.origem, config: configs[ia] }
      const { error: e2 } = await supabase.from('cmv_apuracoes').update(registroParaSalvar(cli, e.comp, r, e.res)).eq('id', a.id)
      if (e2) {
        avisos.push(`${mesCurto(e.comp)}: ${e2.message}`)
        break
      }
      if (e.comp !== mesRef) avisos.push(`${mesCurto(e.comp)} recalculado.`)
    }
    return avisos
  }

  async function recalcularSequencia() {
    if (!clienteId) return
    setOcupado('Recalculando os meses em sequência...')
    const avisos = await propagar()
    setOcupado(null)
    setAviso(avisos.length ? avisos.join('\n') : 'Todos os meses conferidos: o estoque inicial de cada um é o estoque final do anterior.')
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
        // o mês aberto só é gravado se recebeu movimento (ou já existia): não cria apuração vazia
        const gravarAtual = novoRascunho.movimento.length > 0 || Boolean(novoRascunho.id)
        if (gravarAtual && !(await salvar(novoRascunho))) return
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
            ? rascunhoDe(e, regime)
            : { id: null, status: 'aberta', arquivos: [], movimento: [], estoque: [], origem: 'nenhum', config: { ...novoRascunho.config, notasExcluidas: [], notasMovidas: {} }, observacao: '' }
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
        avisos.push(...(await propagar()))
        setOcupado(null)
        await carregarHistorico(clienteId)
        if (!gravarAtual) {
          setSujo(false)
          avisos.unshift(`Arquivos gravados de ${mesCurto(lista[0])} a ${mesCurto(lista[lista.length - 1])}. Abrindo ${mesCurto(lista[0])}.`)
          avisoAoAbrir.current = avisos.join('\n')
          setMes(lista[0])
          return
        } else await carregarApuracao(clienteId, mes, regime)
      } else avisos.push(`Movimento de ${lista.map(mesCurto).join(', ')} ignorado (só ${mesCurto(mes)} foi importado).`)
    }
    if (avisos.length) setAviso(avisos.join('\n'))
  }

  /** Lê (ou cria) a apuração de outro mês para gravar a nota movida. */
  async function apuracaoDe(comp: string): Promise<Rascunho | string> {
    const { data, error } = await supabase.from('cmv_apuracoes').select('*').eq('cliente_id', clienteId).eq('competencia', dataComp(comp)).maybeSingle()
    if (error) return error.message
    const e = data as Registro | null
    if (e?.status === 'fechada') return `${mesCurto(comp)} está fechado. Reabra o mês antes de mover notas para ele ou dele.`
    return e ? rascunhoDe(e, regime) : { id: null, status: 'aberta', arquivos: [], movimento: [], estoque: [], origem: 'nenhum', config: { ...rascunho!.config, notasExcluidas: [], notasMovidas: {} }, observacao: '' }
  }

  async function gravarOutroMes(comp: string, r: Rascunho) {
    const { error } = await supabase
      .from('cmv_apuracoes')
      .upsert(registroParaSalvar(clienteId, comp, r, calcularCmv(r.movimento, r.estoque, r.config)), { onConflict: 'cliente_id,competencia' })
    return error?.message ?? null
  }

  /** Leva a nota para outra competência: sai deste mês (fica registrada) e entra no destino. */
  async function moverNota(nota: ResumoNota, destino: string) {
    if (!rascunho || destino === mes) return
    const linhas = linhasDaNota(rascunho.movimento, nota.chave)
    if (!linhas.length) return setErro('A nota não está no movimento deste mês.')
    setOcupado(`Levando a nota ${nota.nota} para ${mesCurto(destino)}...`)
    const dest = await apuracaoDe(destino)
    if (typeof dest === 'string') {
      setOcupado(null)
      return setErro(dest)
    }
    const falha = await gravarOutroMes(destino, { ...dest, movimento: receberNota(dest.movimento, linhas, mes) })
    if (falha) {
      setOcupado(null)
      return setErro(falha)
    }
    await salvar({ ...rascunho, config: { ...rascunho.config, notasMovidas: { ...rascunho.config.notasMovidas, [nota.chave]: destino } } })
    setAviso(`Nota ${nota.nota} (${nota.nome}) passa a ser considerada em ${mesCurto(destino)}. Os meses foram recalculados em sequência.`)
  }

  /** Desfaz a mudança de competência (a partir do mês de origem ou do de destino). */
  async function desfazerMovimento(nota: ResumoNota) {
    if (!rascunho) return
    const origem = nota.movidaPara ? mes : nota.veioDe
    const destino = nota.movidaPara ?? mes
    if (!origem) return
    setOcupado('Desfazendo a mudança de competência...')
    let atual = rascunho
    const outro = origem === mes ? destino : origem
    const r = await apuracaoDe(outro)
    if (typeof r === 'string') {
      setOcupado(null)
      return setErro(r)
    }
    const semNota = (c: ConfigCmv) => {
      const m = { ...(c.notasMovidas ?? {}) }
      delete m[nota.chave]
      return { ...c, notasMovidas: m }
    }
    const outroNovo = origem === mes ? { ...r, movimento: devolverNota(r.movimento, nota.chave, origem) } : { ...r, config: semNota(r.config) }
    atual = origem === mes ? { ...atual, config: semNota(atual.config) } : { ...atual, movimento: devolverNota(atual.movimento, nota.chave, origem) }
    const falha = r.id || origem !== mes ? await gravarOutroMes(outro, outroNovo) : null
    if (falha) {
      setOcupado(null)
      return setErro(falha)
    }
    await salvar(atual)
    setAviso(`Nota ${nota.nota} voltou para ${mesCurto(origem)}.`)
  }

  async function excluir() {
    if (!rascunho?.id || !confirm(`Excluir a apuração de CMV de ${nomeMes(mes)}? O movimento importado e os filtros deste mês serão apagados.`)) return
    const { error } = await supabase.from('cmv_apuracoes').delete().eq('id', rascunho.id)
    if (error) return setErro(error.message)
    const avisos = await propagar()
    if (avisos.length) setAviso(avisos.join('\n'))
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

  /** Linhas do lançamento: o mês aberto (valor da tela) ou todos os meses gravados do ano. */
  function linhasLancamento(periodo: 'mes' | 'ano') {
    // sem lançamento de valor zero
    if (periodo === 'mes') return res && res.totais.cmv > 0 ? [{ competencia: mes, valor: res.totais.cmv }] : []
    const ano = mes.slice(0, 4)
    return [...historico]
      .filter((h) => h.competencia.startsWith(ano))
      .sort((a, b) => a.competencia.localeCompare(b.competencia))
      .map((h) => ({ competencia: h.competencia.slice(0, 7), valor: h.competencia.slice(0, 7) === mes && res ? res.totais.cmv : Number(h.cmv_valor) }))
      .filter((l) => l.valor > 0)
  }

  async function baixarLancamento() {
    if (!lancando || !matriz) return
    try {
      const modelo = new Uint8Array(await (await fetch(modeloLancamentosUrl)).arrayBuffer())
      const linhas = linhasLancamento(lancando.periodo)
      const arq = gerarLancamento(modelo, linhas, lancando.contas) as Uint8Array<ArrayBuffer>
      const quando = lancando.periodo === 'mes' ? `${mes.slice(5, 7)}-${mes.slice(0, 4)}` : mes.slice(0, 4)
      baixarArquivo(`Lancamento CMV ${String(matriz.codigo).padStart(3, '0')} - ${matriz.razao_social} - ${quando}.xlsx`, arq, TIPO_XLSX)
      try {
        localStorage.setItem('cmv-contas-lancamento', JSON.stringify(lancando.contas))
      } catch {
        /* sem armazenamento */
      }
      setLancando(null)
    } catch (e) {
      setErro(`Não foi possível gerar o lançamento: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  async function abrirAnual(ano: string) {
    setOcupado(`Carregando as apurações de ${ano}...`)
    const { data, error } = await supabase
      .from('cmv_apuracoes')
      .select('competencia, status, resultado, arquivos, ei_valor, compras_valor, ef_valor, cmv_valor, receita_valor')
      .eq('cliente_id', clienteId)
      .gte('competencia', `${ano}-01-01`)
      .lte('competencia', `${ano}-12-01`)
      .order('competencia')
    setOcupado(null)
    if (error) return setErro(error.message)
    setRelatorio({ modo: 'anual', ano, meses: (data as MesAnual[]) ?? [] })
  }

  rascunhoRef.current = rascunho

  /**
   * Vendas com estoque de outra empresa: grava em cada empresa dona do estoque, mês a mês, a baixa das vendas feitas por esta
   * (e tira as que não existem mais) e recalcula a sequência de lá. O CMV fica lá; aqui, só a receita.
   */
  async function sincronizarBaixas(): Promise<string[]> {
    if (!matriz) return []
    const { data, error } = await supabase.from('cmv_apuracoes').select('competencia, movimento, estoque_inicial, config').eq('cliente_id', clienteId)
    if (error) return [error.message]
    const desejado = new Map<string, Map<string, BaixasEmpresa>>()
    const envolvidas = new Set<string>()
    for (const a of (data as { competencia: string; movimento: MovCmv[]; estoque_inicial: EstoqueNcm[]; config: Partial<ConfigCmv> }[]) ?? []) {
      const cfg = normalizarConfig(a.config, regime)
      for (const r of cfg.estoqueDeOutra ?? []) envolvidas.add(r.empresa.cliente)
      for (const [y, b] of Object.entries(calcularCmv(a.movimento ?? [], a.estoque_inicial ?? [], cfg).baixasParaOutras ?? {})) {
        envolvidas.add(y)
        const m = desejado.get(y) ?? new Map<string, BaixasEmpresa>()
        m.set(a.competencia.slice(0, 7), { codigo: matriz.codigo, nome: matriz.razao_social, itens: b.itens })
        desejado.set(y, m)
      }
    }
    // empresas que ainda guardam baixas desta (regra removida): também precisam ser limpas
    const { data: comBaixas } = await supabase.from('cmv_apuracoes').select('cliente_id, baixas:config->baixasDeOutras').neq('cliente_id', clienteId)
    for (const r of (comBaixas as { cliente_id: string; baixas?: Record<string, BaixasEmpresa> | null; config?: Partial<ConfigCmv> }[]) ?? []) {
      const b = r.baixas ?? r.config?.baixasDeOutras
      if (b && b[clienteId]?.itens?.length) envolvidas.add(r.cliente_id)
    }
    const avisos: string[] = []
    for (const y of envolvidas) {
      const ey = empresaPorId(y)
      const rot = `Empresa ${String(ey?.codigo ?? '').padStart(3, '0')}`
      const regY = ey?.regime_tributario ?? null
      const { data: rowsY, error: e2 } = await supabase.from('cmv_apuracoes').select('id, competencia, status, config').eq('cliente_id', y).order('competencia')
      if (e2) {
        avisos.push(`${rot}: ${e2.message}`)
        continue
      }
      const linhasY = (rowsY as { id: string; competencia: string; status: 'aberta' | 'fechada'; config: Partial<ConfigCmv> }[]) ?? []
      const quer = desejado.get(y) ?? new Map<string, BaixasEmpresa>()
      let primeiro: string | null = null
      for (const row of linhasY) {
        const comp = row.competencia.slice(0, 7)
        const atual = row.config?.baixasDeOutras?.[clienteId]
        const alvo = quer.get(comp)
        if (mesmasBaixas(atual, alvo)) continue
        if (row.status === 'fechada') {
          avisos.push(`${rot} · ${mesCurto(comp)} está fechado: a baixa das vendas desta empresa não foi atualizada lá (reabra o mês e salve aqui de novo).`)
          continue
        }
        const baixas = { ...(row.config?.baixasDeOutras ?? {}) }
        if (alvo) baixas[clienteId] = alvo
        else delete baixas[clienteId]
        const { error: e3 } = await supabase.from('cmv_apuracoes').update({ config: { ...(row.config ?? {}), baixasDeOutras: baixas } }).eq('id', row.id)
        if (e3) avisos.push(`${rot} · ${mesCurto(comp)}: ${e3.message}`)
        else if (!primeiro || comp < primeiro) primeiro = comp
      }
      // mês sem apuração na dona do estoque: cria, para a baixa não se perder
      for (const [comp, alvo] of quer) {
        if (linhasY.some((r) => r.competencia.slice(0, 7) === comp)) continue
        const anteriorY = [...linhasY].reverse().find((r) => r.competencia.slice(0, 7) < comp)
        const base = normalizarConfig(anteriorY?.config, regY)
        const cfg: ConfigCmv = { ...base, notasExcluidas: [], notasMovidas: {}, ajustesItens: {}, notasCedidas: {}, baixasDeOutras: { [clienteId]: alvo } }
        const r: Rascunho = { id: null, status: 'aberta', arquivos: [], movimento: [], estoque: [], origem: 'nenhum', config: cfg, observacao: '' }
        const { error: e4 } = await supabase.from('cmv_apuracoes').upsert(registroParaSalvar(y, comp, r, calcularCmv([], [], cfg)), { onConflict: 'cliente_id,competencia' })
        if (e4) avisos.push(`${rot} · ${mesCurto(comp)}: ${e4.message}`)
        else {
          avisos.push(`${rot} · ${mesCurto(comp)}: apuração criada para receber a baixa (importe os registros dessa empresa nesse mês).`)
          if (!primeiro || comp < primeiro) primeiro = comp
        }
      }
      if (primeiro) {
        avisos.push(`${rot}: baixas das vendas desta empresa atualizadas a partir de ${mesCurto(primeiro)} e meses recalculados.`)
        await propagarEmpresa(y, regY, primeiro)
      }
    }
    return avisos
  }

  // ---- nota intercompany (comprada por outra empresa, vendida por esta)
  const empresaPorId = (id: string) => empresas.find((e) => e.id === id) ?? null
  const euIc = (): EmpresaIntercompany | null => (matriz ? { cliente: clienteId, codigo: matriz.codigo, nome: matriz.razao_social, comp: mes } : null)

  /** Apuração de outra empresa num mês (para o par intercompany). */
  async function apuracaoOutra(cliente: string, comp: string) {
    const { data, error } = await supabase.from('cmv_apuracoes').select('id, status, movimento, config').eq('cliente_id', cliente).eq('competencia', dataComp(comp)).maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) return null
    const r = data as { id: string; status: 'aberta' | 'fechada'; movimento: MovCmv[]; config: Partial<ConfigCmv> }
    return { id: r.id, status: r.status, movimento: r.movimento ?? [], config: normalizarConfig(r.config, empresaPorId(cliente)?.regime_tributario ?? null) }
  }

  async function mesFechadoDepois(cliente: string, comp: string) {
    const { data } = await supabase.from('cmv_apuracoes').select('competencia').eq('cliente_id', cliente).eq('status', 'fechada').gte('competencia', dataComp(comp)).limit(1)
    return ((data as { competencia: string }[]) ?? [])[0]?.competencia.slice(0, 7) ?? null
  }

  /** Traz notas de compra de outra empresa: primeiro entram aqui, depois saem de lá (cada nota conta uma única vez). */
  async function trazerIntercompany(emp: EmpresaOrigem, compO: string, origem: OrigemCarregada, notas: ResumoNota[]) {
    const eu = euIc()
    if (!rascunho || !eu) return
    setTrazendo(false)
    try {
      const fech = await mesFechadoDepois(emp.id, compO)
      if (fech) return setErro(`A empresa ${String(emp.codigo).padStart(3, '0')} tem o mês ${mesCurto(fech)} fechado: reabra os meses dela a partir de ${mesCurto(compO)} para ceder a nota.`)
      setOcupado('Trazendo a nota e recalculando as duas empresas...')
      const orig: EmpresaIntercompany = { cliente: emp.id, codigo: emp.codigo, nome: emp.razao_social, comp: compO }
      let mov = rascunho.movimento
      for (const n of notas) mov = receberIntercompany(mov, linhasParaCeder(origem.movimento, n.chave), orig)
      // 1) entra nesta empresa (se a 2ª etapa falhar, a conferência aponta e corrige)
      if (!(await salvar({ ...rascunho, movimento: mov }))) return
      // 2) sai da empresa de origem
      const cfgO: ConfigCmv = { ...origem.config, notasCedidas: { ...(origem.config.notasCedidas ?? {}), ...Object.fromEntries(notas.map((n) => [n.chave, eu])) } }
      const { error } = await supabase.from('cmv_apuracoes').update({ config: cfgO }).eq('id', origem.id)
      if (error) throw new Error(error.message)
      const avisosO = await propagarEmpresa(emp.id, emp.regime_tributario, compO)
      setOcupado(null)
      setAviso(
        [
          `${notas.length} nota(s) trazida(s) da empresa ${String(emp.codigo).padStart(3, '0')} (${mesCurto(compO)}): entraram no CMV desta empresa e saíram do CMV de lá. As duas empresas foram recalculadas.`,
          ...avisosO.map((a) => `Empresa ${String(emp.codigo).padStart(3, '0')} · ${a}`),
        ].join('\n'),
      )
    } catch (e) {
      setOcupado(null)
      setErro(`Nota intercompany: ${e instanceof Error ? e.message : String(e)}`)
    }
    setVersaoPar((v) => v + 1)
  }

  /** Desfaz a nota intercompany (a partir de qualquer uma das duas empresas). */
  async function desfazerIntercompany(n: ResumoNota) {
    const eu = euIc()
    if (!rascunho || !eu) return
    try {
      if (n.veioDeEmpresa) {
        const o = n.veioDeEmpresa
        const outra = await apuracaoOutra(o.cliente, o.comp)
        if (outra?.status === 'fechada') return setErro(`O mês ${mesCurto(o.comp)} da empresa ${String(o.codigo).padStart(3, '0')} está fechado: reabra-o para desfazer.`)
        setOcupado('Devolvendo a nota à empresa de origem...')
        if (outra) {
          const ced = { ...(outra.config.notasCedidas ?? {}) }
          delete ced[n.chave]
          const { error } = await supabase.from('cmv_apuracoes').update({ config: { ...outra.config, notasCedidas: ced } }).eq('id', outra.id)
          if (error) throw new Error(error.message)
          await propagarEmpresa(o.cliente, empresaPorId(o.cliente)?.regime_tributario ?? null, o.comp)
        }
        await salvar({ ...rascunho, movimento: removerIntercompany(rascunho.movimento, n.chave, o) })
        setAviso(`NF ${n.nota} voltou para a empresa ${String(o.codigo).padStart(3, '0')}. As duas empresas foram recalculadas.`)
      } else if (n.cedidaPara) {
        const d = n.cedidaPara
        const outra = await apuracaoOutra(d.cliente, d.comp)
        if (outra?.status === 'fechada') return setErro(`O mês ${mesCurto(d.comp)} da empresa ${String(d.codigo).padStart(3, '0')} está fechado: reabra-o para desfazer.`)
        setOcupado('Trazendo a nota de volta...')
        if (outra) {
          const { error } = await supabase.from('cmv_apuracoes').update({ movimento: removerIntercompany(outra.movimento, n.chave, eu) }).eq('id', outra.id)
          if (error) throw new Error(error.message)
          await propagarEmpresa(d.cliente, empresaPorId(d.cliente)?.regime_tributario ?? null, d.comp)
        }
        const ced = { ...(rascunho.config.notasCedidas ?? {}) }
        delete ced[n.chave]
        await salvar({ ...rascunho, config: { ...rascunho.config, notasCedidas: ced } })
        setAviso(`NF ${n.nota} voltou para esta empresa e saiu da empresa ${String(d.codigo).padStart(3, '0')}. As duas empresas foram recalculadas.`)
      }
    } catch (e) {
      setErro(`Nota intercompany: ${e instanceof Error ? e.message : String(e)}`)
    }
    setOcupado(null)
    setVersaoPar((v) => v + 1)
  }

  /** Corrige o par intercompany quebrado (nota contada duas vezes ou nenhuma). */
  async function corrigirIntercompany() {
    const eu = euIc()
    if (!rascunho || !eu) return
    if (baixasDesatualizadas.length && !paresQuebrados.length) {
      // baixas na dona do estoque: salva (se houver alteração) ou só sincroniza
      setOcupado('Atualizando a baixa de estoque na outra empresa...')
      const avisos = sujo ? null : await sincronizarBaixas()
      if (sujo) await salvar()
      setOcupado(null)
      if (avisos?.length) setAviso(avisos.join('\n'))
      setVersaoPar((v) => v + 1)
      return
    }
    if (!paresQuebrados.length) return
    setOcupado('Corrigindo as notas intercompany nas duas empresas...')
    let atual = rascunho
    try {
      for (const p of paresQuebrados) {
        const outra = await apuracaoOutra(p.empresa.cliente, p.empresa.comp)
        if (outra?.status === 'fechada') throw new Error(`o mês ${mesCurto(p.empresa.comp)} da empresa ${String(p.empresa.codigo).padStart(3, '0')} está fechado`)
        const regOutra = empresaPorId(p.empresa.cliente)?.regime_tributario ?? null
        if (p.problema === 'falta_na_origem' && outra) {
          // a nota está aqui e continua lá: marca como cedida lá
          const { error } = await supabase
            .from('cmv_apuracoes')
            .update({ config: { ...outra.config, notasCedidas: { ...(outra.config.notasCedidas ?? {}), [p.chave]: eu } } })
            .eq('id', outra.id)
          if (error) throw new Error(error.message)
          await propagarEmpresa(p.empresa.cliente, regOutra, p.empresa.comp)
        } else if (p.problema === 'falta_no_destino') {
          const linhas = linhasParaCeder(atual.movimento, p.chave)
          if (outra && linhas.length) {
            // cedida aqui e não chegou lá: reenvia
            const { error } = await supabase.from('cmv_apuracoes').update({ movimento: receberIntercompany(outra.movimento, linhas, eu) }).eq('id', outra.id)
            if (error) throw new Error(error.message)
            await propagarEmpresa(p.empresa.cliente, regOutra, p.empresa.comp)
          } else {
            // sem apuração lá: a nota volta a contar aqui
            const ced = { ...(atual.config.notasCedidas ?? {}) }
            delete ced[p.chave]
            atual = { ...atual, config: { ...atual.config, notasCedidas: ced } }
          }
        }
      }
      if (atual !== rascunho) await salvar(atual)
      setAviso('Notas intercompany corrigidas: cada nota conta uma única vez entre as duas empresas.')
    } catch (e) {
      setErro(`Não foi possível corrigir: ${e instanceof Error ? e.message : String(e)}`)
    }
    setOcupado(null)
    setVersaoPar((v) => v + 1)
  }

  const empresaRelatorio: EmpresaRelatorio | null = matriz
    ? { codigo: matriz.codigo, razao_social: matriz.razao_social, cnpj: matriz.cnpj, regime, filiais: matriz.filiais.map((f) => ({ cnpj: f.cnpj, codigo: f.codigo })) }
    : null
  if (relatorio?.modo === 'mensal' && empresaRelatorio && rascunho && res)
    return (
      <RelatorioMensal
        empresa={empresaRelatorio}
        sujo={sujo}
        d={{ competencia: mes, status: rascunho.status, res, movimento: rascunho.movimento, estoque: rascunho.estoque, origem: rascunho.origem, config: rascunho.config, arquivos: rascunho.arquivos, observacao: rascunho.observacao }}
        onVoltar={() => setRelatorio(null)}
      />
    )
  if (relatorio?.modo === 'anual' && empresaRelatorio)
    return <RelatorioAnual empresa={empresaRelatorio} ano={relatorio.ano} meses={relatorio.meses} onVoltar={() => setRelatorio(null)} />

  const anosRelatorio = [...new Set([...historico.map((h) => h.competencia.slice(0, 4)), mes.slice(0, 4)])].sort().reverse()
  const t = res?.totais
  const lucro = t ? t.receita - t.cmv : 0
  const pendVinculo = rascunho && res ? produtosVendidos(rascunho.movimento, rascunho.config, res).filter((p) => p.situacao === 'sem_compra' || p.situacao === 'negativo' || p.situacao === 'kit').length : 0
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
            · <NomeFerramenta padrao="Calculadora de CMV" />
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl"><NomeFerramenta padrao="Calculadora de CMV" /></h1>
          <p className="mt-1 text-sm text-white/60">Custo médio ponderado por NCM, a partir dos registros de entradas e saídas. Apuração mensal, salva por empresa.</p>
        </div>
      </div>

      <main className="w-full max-w-none space-y-5 px-3 py-6 sm:px-4 md:px-6 lg:px-8">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Empresa (filiais consolidadas na matriz)</span>
              <BuscaCliente itens={matrizes} value={clienteId} onChange={(id) => trocar(() => escolherEmpresa(id))} />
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
                      {historico.some((h) => h.competencia.slice(0, 7) !== mes) && (
                        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600" title="CFOPs, fornecedores/clientes, produtos desconsiderados, kits/vínculos e créditos deste mês passam para os demais meses abertos (notas desconsideradas e movidas continuam de cada mês)">
                          <input type="checkbox" checked={aplicarSeguintes} onChange={(e) => setAplicarSeguintes(e.target.checked)} />
                          Aplicar filtros e vínculos a todos os meses abertos
                        </label>
                      )}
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
                  <button
                    className="btn-secondary btn-sm"
                    onClick={() => {
                      let contas = CONTAS_PADRAO
                      try {
                        contas = { ...CONTAS_PADRAO, ...JSON.parse(localStorage.getItem('cmv-contas-lancamento') ?? '{}') }
                      } catch {
                        /* usa o padrão */
                      }
                      setLancando({ contas, periodo: 'mes' })
                    }}
                    title="Planilha de importação do lançamento contábil do CMV"
                  >
                    <BookOpen className="h-4 w-4" /> Lançamento contábil
                  </button>
                  <button
                    className="btn-secondary btn-sm"
                    onClick={() => {
                      setAnoRelatorio(mes.slice(0, 4))
                      setRelatorio({ modo: 'escolher' })
                    }}
                  >
                    <FileText className="h-4 w-4" /> Relatório PDF
                  </button>
                  {rascunho.id && !bloqueado && (
                    <button className="btn-danger btn-sm" onClick={excluir}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              {posteriorFechado && rascunho.status !== 'fechada' && (
                <div className="mb-4 flex items-center gap-2 rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-700">
                  <Lock className="h-4 w-4" />
                  {mesCurto(posteriorFechado.competencia.slice(0, 7))} está fechado. Para alterar este mês, reabra antes os meses seguintes (o estoque final daqui é o
                  inicial deles).
                </div>
              )}
              {lacuna && (
                <div className="mb-4 flex items-center gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
                  <AlertTriangle className="h-4 w-4" />
                  Falta a apuração de {mesCurto(somarMes(lacuna, 1))}
                  {somarMes(lacuna, 1) !== somarMes(mes, -1) ? ` a ${mesCurto(somarMes(mes, -1))}` : ''}. O estoque inicial veio de {mesCurto(lacuna)} — importe os meses que
                  faltam para manter a sequência.
                </div>
              )}
              {!rascunho.movimento.length && (
                <div className="mb-4 rounded-xl border border-dashed border-slate-300 px-4 py-3 text-sm text-slate-500">
                  Importe o <b>Registro de Entradas — Detalhado</b> e o <b>Registro de Saídas — Detalhado</b> do mês (Excel), da matriz e das filiais. Se o arquivo
                  tiver vários meses, a calculadora oferece gravar cada mês na sua apuração.
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
                <Cartao titulo="Estoque inicial" valor={t.eiV} sub={anterior ? `= estoque final de ${mesCurto(anterior.comp)}` : ORIGEM_EI[rascunho.origem]} />
                <Cartao titulo="(+) Compras líquidas" valor={t.liqV} sub={`${fmtMoeda(t.compV)} − dev. ${fmtMoeda(t.devCompV)}`} />
                <Cartao onClick={() => setAba('estoqueFinal')} titulo="(−) Estoque final" valor={t.efV} sub={`${res.linhas.filter((l) => l.efQ > 0).length} NCM com saldo`} />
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
                  . Custo médio ponderado por NCM. Fora do cálculo: {res.ignorados.cfops} linha(s) por CFOP, {res.ignorados.parceiros} por fornecedor/cliente,{' '}
                  {res.ignorados.notas} por nota
                  {res.ignorados.produtos > 0 && `, ${res.ignorados.produtos} por produto desconsiderado (receita de ${fmtMoeda(res.ignorados.receitaProdutos)} fora)`}.
                </div>
                <Creditos config={rascunho.config} regime={regime} bloqueado={bloqueado} onConfig={(c) => mudar({ config: c })} />
              </div>
              <ConferenciaMes
                pendencias={conferirMes(res, rascunho.movimento, rascunho.config, {
                  arquivos: rascunho.arquivos,
                  eiDiferenteDoAnterior: Boolean(anterior && rascunho.origem === 'anterior' && !mesmoEstoque(rascunho.estoque, anterior.ef)),
                  mesFaltando: lacuna ? mesCurto(somarMes(lacuna, 1)) : null,
                  paresIntercompany: paresQuebrados,
                  baixasDesatualizadas,
                })}
                onCorrigirIntercompany={bloqueado ? undefined : () => trocar(() => corrigirIntercompany())}
                descricao={(ncm) => res.linhas.find((l) => l.ncm === ncm)?.desc ?? ''}
                onAba={(a) => setAba(a)}
                onNcm={(ncm) => {
                  const q = new URLSearchParams(window.location.search)
                  q.set('ncm', ncm)
                  window.history.replaceState(window.history.state, '', `${window.location.pathname}?${q.toString()}`)
                  setAba('resultado')
                  setChaveDetalhe((n) => n + 1)
                }}
              />
            </section>

            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
              <div className="mb-4 flex gap-1 overflow-x-auto border-b border-slate-200">
                {(
                  [
                    ['resultado', `CMV por NCM (${res.linhas.length})`],
                    ['estoqueFinal', `Estoque final por NCM (${res.linhas.filter((l) => l.efQ !== 0).length})`],
                    ['vinculos', `Kits e vínculos${pendVinculo ? ` (${pendVinculo} p/ conferir)` : ''}`],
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
              <DetalheCtx.Provider
                value={{
                  outrosMeses: entradasEmpresa ?? [],
                  competencia: mes,
                  primeiroMes: !anterior,
                  res,
                  irAba: (a) => setAba(a),
                  irMes: (m) => trocar(() => setMes(m)),
                }}
              >
              {aba === 'resultado' && (
                <AbaResultado key={chaveDetalhe} res={res} movimento={rascunho.movimento} config={rascunho.config} bloqueado={bloqueado} onConfig={(c) => mudar({ config: c })} />
              )}
              {aba === 'estoqueFinal' && (
                <AbaEstoqueFinal res={res} competencia={mes} movimento={rascunho.movimento} config={rascunho.config} bloqueado={bloqueado} onConfig={(c) => mudar({ config: c })} />
              )}
              </DetalheCtx.Provider>
              {aba === 'notas' && (
                <AbaNotas
                  movimento={rascunho.movimento}
                  config={rascunho.config}
                  bloqueado={bloqueado}
                  onConfig={(c) => mudar({ config: c })}
                  onMover={(n) => setMovendo({ nota: n, destino: somarMes(mes, 1) })}
                  onDesfazer={(n) => trocar(() => desfazerMovimento(n))}
                  onDesfazerIntercompany={(n) => trocar(() => desfazerIntercompany(n))}
                />
              )}
              {aba === 'vinculos' && (
                <AbaVinculos
                  empresas={matrizes.filter((m) => m.id !== clienteId)}
                  movimento={rascunho.movimento}
                  entradasEmpresa={entradasEmpresa}
                  estoque={rascunho.estoque} config={rascunho.config} res={res} bloqueado={bloqueado} onConfig={(c) => mudar({ config: c })} />
              )}
              {aba === 'cfops' && <AbaCfops movimento={rascunho.movimento} config={rascunho.config} empresa={cfopsEmpresa} bloqueado={bloqueado} onConfig={(c) => mudar({ config: c })} />}
              {aba === 'parceiros' && <AbaParceiros movimento={rascunho.movimento} config={rascunho.config} bloqueado={bloqueado} onConfig={(c) => mudar({ config: c })} />}
              {aba === 'estoque' && (
                <AbaEstoque
                  estoque={rascunho.estoque}
                  origem={rascunho.origem}
                  anterior={anterior?.comp ?? null}
                  bloqueado={bloqueado || !primeiro}
                  onMudar={(e) => mudar({ estoque: e, origem: 'manual' })}
                />
              )}
              {aba === 'arquivos' && (
                <AbaArquivos
                  arquivos={rascunho.arquivos}
                  movimento={rascunho.movimento}
                  config={rascunho.config}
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

            <VisaoMensal historico={historico} mes={mes} ocupado={!!ocupado} onAbrir={(c) => trocar(() => setMes(c))} onRecalcular={() => trocar(() => recalcularSequencia())} />
          </>
        )}
      </main>
      {trazendo && matriz && (
        <TrazerNotaModal
          empresas={matrizes.filter((m) => m.id !== clienteId)}
          mesDestino={mes}
          nomeDestino={`${String(matriz.codigo).padStart(3, '0')} - ${matriz.razao_social}`}
          onClose={() => setTrazendo(false)}
          onTrazer={(emp, comp, origem, notas) => trazerIntercompany(emp, comp, origem, notas)}
        />
      )}
      {lancando && rascunho && res && (
        <Modal
          title="Exportar lançamento contábil"
          subtitulo={`${matriz?.razao_social ?? ''} · planilha de importação de lançamentos`}
          largura="max-w-3xl"
          onClose={() => setLancando(null)}
          footer={
            <>
              <button className="btn-secondary" onClick={() => setLancando(null)}>
                Cancelar
              </button>
              <button className="btn-primary" onClick={baixarLancamento} disabled={!linhasLancamento(lancando.periodo).length}>
                <FileSpreadsheet className="h-4 w-4" /> Baixar planilha
              </button>
            </>
          }
        >
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex cursor-pointer items-center gap-2">
              <input type="radio" checked={lancando.periodo === 'mes'} onChange={() => setLancando({ ...lancando, periodo: 'mes' })} /> Só {mesCurto(mes)}
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="radio" checked={lancando.periodo === 'ano'} onChange={() => setLancando({ ...lancando, periodo: 'ano' })} /> Todos os meses apurados de {mes.slice(0, 4)} (uma linha por mês)
            </label>
          </div>
          <div className="grid grid-cols-3 gap-3">
            {(
              [
                ['debito', 'Conta débito (CMV)'],
                ['credito', 'Conta crédito (Estoque)'],
                ['historico', 'Histórico'],
              ] as const
            ).map(([k, rot]) => (
              <label key={k} className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-600">{rot}</span>
                <input className="input" value={lancando.contas[k]} onChange={(e) => setLancando({ ...lancando, contas: { ...lancando.contas, [k]: e.target.value.trim() } })} />
              </label>
            ))}
          </div>
          <div className="overflow-x-auto rounded-xl bg-white ring-1 ring-slate-200">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-[0.6875rem] text-slate-500 uppercase">
                <tr>
                  <th className="px-3 py-2 text-left">Data</th>
                  <th className="px-3 py-2 text-left">Conta</th>
                  <th className="px-3 py-2 text-right">Valor</th>
                  <th className="px-3 py-2 text-right">Débito</th>
                  <th className="px-3 py-2 text-right">Crédito</th>
                  <th className="px-3 py-2 text-right">Histórico</th>
                </tr>
              </thead>
              <tbody>
                {linhasLancamento(lancando.periodo).map((l) => (
                  <tr key={l.competencia} className="border-t border-slate-100">
                    <td className="px-3 py-1.5">{ultimoDia(l.competencia).split('-').reverse().join('/')}</td>
                    <td className="px-3 py-1.5">{mesCurto(l.competencia)}</td>
                    <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{fmtMoeda(l.valor)}</td>
                    <td className="px-3 py-1.5 text-right">{lancando.contas.debito}</td>
                    <td className="px-3 py-1.5 text-right">{lancando.contas.credito}</td>
                    <td className="px-3 py-1.5 text-right">{lancando.contas.historico}</td>
                  </tr>
                ))}
                {!linhasLancamento(lancando.periodo).length && (
                  <tr>
                    <td colSpan={6} className="px-3 py-4 text-center text-slate-400">
                      Sem CMV a lançar {lancando.periodo === 'mes' ? `em ${mesCurto(mes)}` : `em ${mes.slice(0, 4)}`} (valor zero).
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500">
            Meses com CMV zero não geram lançamento. Data = último dia do mês · Conta = mês/ano (MM/AAAA) · Valor = CMV do mês. Mesmo layout da planilha de importação (Data, Conta, Valor, Débito, Crédito,
            Histórico, SCP, Departamento, Documento, CNPJ). As contas ficam lembradas neste navegador.
            {sujo && <span className="font-semibold text-amber-700"> Há alterações não salvas: o valor do mês aberto é o da tela — salve a apuração antes de lançar.</span>}
            {rascunho.status === 'aberta' && !sujo && <span className="text-amber-700"> A apuração está aberta; feche o mês depois de lançar para não mudar o valor.</span>}
          </p>
        </Modal>
      )}
      {relatorio?.modo === 'escolher' && (
        <Modal
          title="Relatório em PDF"
          subtitulo={matriz?.razao_social}
          largura="max-w-lg"
          onClose={() => setRelatorio(null)}
        >
          <div className="space-y-3">
            <button className="w-full cursor-pointer rounded-xl bg-white p-4 text-left ring-1 ring-slate-200 hover:ring-brand-400" onClick={() => setRelatorio({ modo: 'mensal' })}>
              <div className="font-bold text-slate-800">Relatório mensal — {nomeMes(mes)}</div>
              <div className="text-xs text-slate-500">Resumo e fórmula, critérios e filtros, CMV por NCM, memória de cálculo, estoque final, notas de compra, conferência do mês e base legal.</div>
            </button>
            <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
              <div className="font-bold text-slate-800">Relatório anual</div>
              <div className="text-xs text-slate-500">Resumo do ano, evolução mês a mês (valores e quantidade), CMV do ano por NCM, estoque final, pendências por mês e anexo com cada mês.</div>
              <div className="mt-2 flex items-center gap-2">
                <select className="input w-auto py-2" value={anoRelatorio} onChange={(e) => setAnoRelatorio(e.target.value)}>
                  {anosRelatorio.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
                <button className="btn-primary btn-sm" onClick={() => abrirAnual(anoRelatorio)} disabled={!!ocupado}>
                  Abrir relatório de {anoRelatorio}
                </button>
              </div>
            </div>
          </div>
        </Modal>
      )}
      {movendo && (
        <Modal
          title={`Mudar a competência da nota ${movendo.nota.nota}`}
          subtitulo={`${movendo.nota.nome} · escriturada em ${mesCurto(mes)}`}
          largura="max-w-lg"
          onClose={() => setMovendo(null)}
          footer={
            <>
              <button className="btn-secondary" onClick={() => setMovendo(null)}>
                Cancelar
              </button>
              <button
                className="btn-primary"
                disabled={movendo.destino === mes}
                onClick={() => {
                  const m = movendo
                  setMovendo(null)
                  trocar(() => moverNota(m.nota, m.destino))
                }}
              >
                Considerar em {mesCurto(movendo.destino)}
              </button>
            </>
          }
        >
          <p className="text-sm text-slate-600">
            A nota sai do CMV de {mesCurto(mes)} e entra no de {mesCurto(movendo.destino)} (a apuração do mês de destino é criada, se ainda não existir). Os meses são
            recalculados em sequência. Dá para desfazer pela aba Notas.
          </p>
          <div>
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">Competência em que a nota deve ser considerada</span>
            <CampoMes value={movendo.destino} onChange={(d) => setMovendo({ ...movendo, destino: d })} />
          </div>
        </Modal>
      )}
    </div>
  )
}

/** Conferência do mês: inconsistências que deixam o CMV errado (erro) ou pedem conferência (atenção). */
function ConferenciaMes({
  pendencias,
  descricao,
  onAba,
  onNcm,
  onCorrigirIntercompany,
}: {
  pendencias: Pendencia[]
  descricao: (ncm: string) => string
  onAba: (a: Aba) => void
  onNcm: (ncm: string) => void
  onCorrigirIntercompany?: () => void
}) {
  const [aberta, setAberta] = useState<string | null>(null)
  const erros = pendencias.filter((p) => p.gravidade === 'erro').length
  if (!pendencias.length)
    return (
      <div className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800 ring-1 ring-emerald-200">
        <span className="text-base">✓</span> Conferência do mês: nenhuma inconsistência encontrada (sem saída sem estoque, devolução sem compra, produto sem custo ou registro faltando).
      </div>
    )
  return (
    <div className={`mt-3 rounded-xl px-4 py-3 ring-1 ${erros ? 'bg-rose-50/60 ring-rose-200' : 'bg-amber-50/60 ring-amber-200'}`}>
      <div className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-800">
        <AlertTriangle className={`h-4 w-4 ${erros ? 'text-rose-600' : 'text-amber-600'}`} />
        Conferência do mês: {erros ? `${erros} inconsistência(s) que afetam o CMV` : 'nenhum erro'}
        {pendencias.length - erros > 0 && `, ${pendencias.length - erros} ponto(s) para conferir`}
      </div>
      <ul className="space-y-1.5">
        {pendencias.map((p) => (
          <li key={p.id} className="rounded-lg bg-white/80 px-3 py-2 text-sm ring-1 ring-black/5">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-2 py-0.5 text-[0.65rem] font-bold uppercase ${p.gravidade === 'erro' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'}`}>
                {p.gravidade === 'erro' ? 'Erro' : 'Conferir'}
              </span>
              <span className="font-semibold text-slate-800">{p.titulo}</span>
              <div className="ml-auto flex gap-1.5">
                {p.ncms.length > 0 && (
                  <button className="btn-ghost btn-sm" onClick={() => setAberta(aberta === p.id ? null : p.id)}>
                    {aberta === p.id ? 'Ocultar NCMs' : `Ver ${p.ncms.length} NCM(s)`}
                  </button>
                )}
                {p.acao === 'corrigir_intercompany' && onCorrigirIntercompany ? (
                  <button className="btn-primary btn-sm" onClick={onCorrigirIntercompany}>
                    Corrigir
                  </button>
                ) : (
                  <button className="btn-secondary btn-sm" onClick={() => onAba(p.aba)}>
                    Resolver
                  </button>
                )}
              </div>
            </div>
            <div className="mt-0.5 text-xs text-slate-600">{p.detalhe}</div>
            {aberta === p.id && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {p.ncms.map((n) => (
                  <button key={n} className="rounded-md bg-slate-100 px-2 py-1 text-left text-xs hover:bg-brand-50 hover:text-brand-800" onClick={() => onNcm(n)} title="Abrir o detalhamento deste NCM">
                    <span className="font-mono font-semibold">{n.length === 8 ? `${n.slice(0, 4)}.${n.slice(4, 6)}.${n.slice(6)}` : n}</span>{' '}
                    <span className="text-slate-500">{descricao(n).slice(0, 35)}</span> ›
                  </button>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

function VisaoMensal({ historico, mes, ocupado, onAbrir, onRecalcular }: { historico: Resumo[]; mes: string; ocupado: boolean; onAbrir: (c: string) => void; onRecalcular: () => void }) {
  const [modo, setModo] = useState<'valor' | 'qtd'>(() => {
    try {
      return localStorage.getItem('cmv-visao-mensal') === 'qtd' ? 'qtd' : 'valor'
    } catch {
      return 'valor'
    }
  })
  const escolher = (m: 'valor' | 'qtd') => {
    setModo(m)
    try {
      localStorage.setItem('cmv-visao-mensal', m)
    } catch {
      /* sem armazenamento: só não lembra a escolha */
    }
  }
  const ord = [...historico].sort((a, b) => a.competencia.localeCompare(b.competencia))
  const soma = (f: (h: Resumo) => number) => ord.reduce((s, h) => s + Number(f(h)), 0)
  const th = 'px-2 py-2 text-right'
  const td = 'px-2 py-1.5 text-right tabular-nums'
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800">
          <History className="h-4 w-4 text-brand-600" /> Visão mensal
        </h3>
        <span className="text-xs text-slate-500">O estoque inicial de cada mês é o estoque final do mês anterior. Clique no mês para abrir.</span>
        <div className="ml-auto inline-flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold" role="tablist" aria-label="Ver a visão mensal em">
          {(
            [
              ['valor', 'Valores'],
              ['qtd', 'Quantidade'],
            ] as const
          ).map(([k, rot]) => (
            <button
              key={k}
              role="tab"
              aria-selected={modo === k}
              className={`cursor-pointer rounded-md px-3 py-1.5 ${modo === k ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
              onClick={() => escolher(k)}
            >
              {rot}
            </button>
          ))}
        </div>
        {ord.length > 1 && (
          <button className="btn-secondary btn-sm" onClick={onRecalcular} disabled={ocupado}>
            <RefreshCw className="h-4 w-4" /> Conferir e recalcular a sequência
          </button>
        )}
      </div>
      {modo === 'qtd' ? (
        <TabelaQtdMensal ord={ord} mes={mes} onAbrir={onAbrir} />
      ) : (
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-[0.6875rem] tracking-wide text-slate-500 uppercase">
              <th className="px-2 py-2 text-left">Competência</th>
              <th className={th}>Estoque inicial</th>
              <th className="px-2 py-2 text-center">EI = EF anterior</th>
              <th className="px-2 py-2 text-center">Arquivos</th>
              <th className="px-2 py-2 text-center" title="NCMs com saída sem estoque ou devolução sem compra">
                Pendências
              </th>
              <th className={th}>(+) Compras líq.</th>
              <th className={th}>(−) Estoque final</th>
              <th className={th}>(=) CMV</th>
              <th className={th}>Receita líq.</th>
              <th className={th}>Lucro bruto</th>
              <th className={th}>Margem</th>
              <th className="px-2 py-2 text-left">Situação</th>
            </tr>
          </thead>
          <tbody>
            {ord.map((h, i) => {
              const comp = h.competencia.slice(0, 7)
              const ant = ord[i - 1]
              const falta = ant && somarMes(ant.competencia.slice(0, 7), 1) !== comp
              const bate = !ant || Math.abs(Number(ant.ef_valor) - Number(h.ei_valor)) <= 0.01
              const lucro = Number(h.receita_valor) - Number(h.cmv_valor)
              return (
                <tr key={h.id} className={`cursor-pointer border-b border-slate-100 hover:bg-slate-50 ${comp === mes ? 'bg-brand-50/60 font-semibold' : ''}`} onClick={() => onAbrir(comp)}>
                  <td className="px-2 py-1.5">{mesCurto(comp)}</td>
                  <td className={td}>{fmtMoeda(Number(h.ei_valor))}</td>
                  <td className="px-2 py-1.5 text-center text-xs">
                    {!ant ? (
                      <span className="text-slate-400">{h.origem_estoque_inicial === 'manual' ? 'inventário inicial' : 'primeiro mês'}</span>
                    ) : bate && !falta ? (
                      <span className="font-semibold text-emerald-600">✓ {mesCurto(ant.competencia.slice(0, 7))}</span>
                    ) : (
                      <span className="font-semibold text-amber-600">⚠ {falta ? 'falta mês anterior' : 'não bate — recalcule'}</span>
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-center text-xs" title={(h.arquivos ?? []).map((x) => `${x.t === 'E' ? 'Entradas' : 'Saídas'}: ${x.nome}`).join('\n')}>
                    {(h.arquivos ?? []).length ? (
                      `${(h.arquivos ?? []).filter((x) => x.t === 'E').length ? 'E' : ''}${(h.arquivos ?? []).filter((x) => x.t === 'E').length && (h.arquivos ?? []).filter((x) => x.t === 'S').length ? ' + ' : ''}${(h.arquivos ?? []).filter((x) => x.t === 'S').length ? 'S' : ''}`
                    ) : (
                      <span className="text-amber-600">nenhum</span>
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-center text-xs">
                    <BadgePendencias h={h} />
                  </td>
                  <td className={td}>{fmtMoeda(Number(h.compras_valor))}</td>
                  <td className={td}>{fmtMoeda(Number(h.ef_valor))}</td>
                  <td className={`${td} font-semibold`}>{fmtMoeda(Number(h.cmv_valor))}</td>
                  <td className={td}>{fmtMoeda(Number(h.receita_valor))}</td>
                  <td className={td}>{fmtMoeda(lucro)}</td>
                  <td className={td}>{Number(h.receita_valor) ? `${((lucro / Number(h.receita_valor)) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : '—'}</td>
                  <td className="px-2 py-1.5">{h.status === 'fechada' ? 'Fechada' : 'Aberta'}</td>
                </tr>
              )
            })}
            {!ord.length && (
              <tr>
                <td colSpan={13} className="px-2 py-4 text-center text-slate-400">
                  Nenhuma apuração salva para esta empresa.
                </td>
              </tr>
            )}
          </tbody>
          {ord.length > 1 && (
            <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-bold">
              <tr>
                <td className="px-2 py-1.5">Período</td>
                <td className={td}>{fmtMoeda(Number(ord[0].ei_valor))}</td>
                <td />
                <td />
                <td />
                <td className={td}>{fmtMoeda(soma((h) => h.compras_valor))}</td>
                <td className={td}>{fmtMoeda(Number(ord[ord.length - 1].ef_valor))}</td>
                <td className={td}>{fmtMoeda(soma((h) => h.cmv_valor))}</td>
                <td className={td}>{fmtMoeda(soma((h) => h.receita_valor))}</td>
                <td className={td}>{fmtMoeda(soma((h) => h.receita_valor) - soma((h) => h.cmv_valor))}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      )}
    </section>
  )
}

function BadgePendencias({ h }: { h: Resumo }) {
  const n = pendenciasDoResultado(h.resultado ?? [])
  const semArquivo = !(h.arquivos ?? []).length
  if (!n && !semArquivo) return <span className="font-semibold text-emerald-600">✓ ok</span>
  return (
    <span className="font-semibold text-rose-600" title="Abra o mês para ver a conferência">
      ⚠ {semArquivo ? 'sem arquivos' : `${n} NCM`}
    </span>
  )
}

/** Visão mensal em quantidade (soma das unidades de todos os NCMs). */
function TabelaQtdMensal({ ord, mes, onAbrir }: { ord: Resumo[]; mes: string; onAbrir: (c: string) => void }) {
  const th = 'px-2 py-2 text-right'
  const td = 'px-2 py-1.5 text-right tabular-nums'
  const q = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })
  const tot = (h: Resumo) => {
    const ls = h.resultado ?? []
    const s = (f: (l: LinhaCmv) => number) => ls.reduce((a, l) => a + (f(l) || 0), 0)
    return {
      ei: s((l) => l.eiQ),
      compras: s((l) => l.compQ),
      devCompra: s((l) => l.devCompQ),
      liq: s((l) => l.liqQ),
      vendas: s((l) => l.vendQ),
      devVenda: s((l) => l.devVendQ),
      saidas: s((l) => l.saidaQ),
      ef: s((l) => l.efQ),
      semEstoque: s((l) => l.semEstoqueQ ?? 0),
      ncmsSaldo: ls.filter((l) => l.efQ > 0).length,
    }
  }
  const linhas = ord.map((h) => ({ h, t: tot(h) }))
  const soma = (f: (t: ReturnType<typeof tot>) => number) => linhas.reduce((a, x) => a + f(x.t), 0)
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-[0.6875rem] tracking-wide text-slate-500 uppercase">
            <th className="px-2 py-2 text-left">Competência</th>
            <th className={th}>Estoque inicial</th>
            <th className="px-2 py-2 text-center">EI = EF anterior</th>
            <th className="px-2 py-2 text-center">Pendências</th>
            <th className={th}>(+) Compras</th>
            <th className={th}>(−) Dev. compra</th>
            <th className={th}>(=) Compras líq.</th>
            <th className={th}>Vendas</th>
            <th className={th}>(−) Dev. venda</th>
            <th className={th}>(−) Saídas líq.</th>
            <th className={th}>(=) Estoque final</th>
            <th className={th}>NCMs com saldo</th>
            <th className={th} title="Unidades que saíram além do disponível (o estoque foi zerado, não fica negativo)">
              Saída sem estoque
            </th>
          </tr>
        </thead>
        <tbody>
          {linhas.map(({ h, t }, i) => {
            const comp = h.competencia.slice(0, 7)
            const ant = linhas[i - 1]
            const falta = ant && somarMes(ant.h.competencia.slice(0, 7), 1) !== comp
            const bate = !ant || Math.abs(ant.t.ef - t.ei) <= 0.001
            return (
              <tr key={h.id} className={`cursor-pointer border-b border-slate-100 hover:bg-slate-50 ${comp === mes ? 'bg-brand-50/60 font-semibold' : ''}`} onClick={() => onAbrir(comp)}>
                <td className="px-2 py-1.5">{mesCurto(comp)}</td>
                <td className={td}>{q(t.ei)}</td>
                <td className="px-2 py-1.5 text-center text-xs">
                  {!ant ? (
                    <span className="text-slate-400">{h.origem_estoque_inicial === 'manual' ? 'inventário inicial' : 'primeiro mês'}</span>
                  ) : bate && !falta ? (
                    <span className="font-semibold text-emerald-600">✓ {mesCurto(ant.h.competencia.slice(0, 7))}</span>
                  ) : (
                    <span className="font-semibold text-amber-600">⚠ {falta ? 'falta mês anterior' : 'não bate — recalcule'}</span>
                  )}
                </td>
                <td className="px-2 py-1.5 text-center text-xs">
                  <BadgePendencias h={h} />
                </td>
                <td className={td}>{q(t.compras)}</td>
                <td className={`${td} ${t.devCompra ? 'text-rose-600' : 'text-slate-400'}`}>{t.devCompra ? q(t.devCompra) : '—'}</td>
                <td className={td}>{q(t.liq)}</td>
                <td className={td}>{q(t.vendas)}</td>
                <td className={`${td} ${t.devVenda ? '' : 'text-slate-400'}`}>{t.devVenda ? q(t.devVenda) : '—'}</td>
                <td className={td}>{q(t.saidas)}</td>
                <td className={`${td} font-semibold`}>{q(t.ef)}</td>
                <td className={td}>{t.ncmsSaldo}</td>
                <td className={`${td} ${t.semEstoque ? 'font-semibold text-amber-600' : 'text-slate-400'}`}>{t.semEstoque ? q(t.semEstoque) : '—'}</td>
              </tr>
            )
          })}
          {!linhas.length && (
            <tr>
              <td colSpan={12} className="px-2 py-4 text-center text-slate-400">
                Nenhuma apuração salva para esta empresa.
              </td>
            </tr>
          )}
        </tbody>
        {linhas.length > 1 && (
          <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-bold">
            <tr>
              <td className="px-2 py-1.5">Período</td>
              <td className={td}>{q(linhas[0].t.ei)}</td>
              <td />
              <td />
              <td className={td}>{q(soma((t) => t.compras))}</td>
              <td className={td}>{q(soma((t) => t.devCompra))}</td>
              <td className={td}>{q(soma((t) => t.liq))}</td>
              <td className={td}>{q(soma((t) => t.vendas))}</td>
              <td className={td}>{q(soma((t) => t.devVenda))}</td>
              <td className={td}>{q(soma((t) => t.saidas))}</td>
              <td className={td}>{q(linhas[linhas.length - 1].t.ef)}</td>
              <td />
              <td className={td}>{q(soma((t) => t.semEstoque))}</td>
            </tr>
          </tfoot>
        )}
      </table>
      <p className="mt-2 text-xs text-slate-500">
        Soma das unidades de todos os NCMs (unidades diferentes — caixa, peça, unidade — entram somadas). Estoque final = estoque inicial + compras líquidas − saídas
        líquidas; quando sai mais do que havia, o estoque é zerado e a diferença aparece em “Saída sem estoque”.
      </p>
    </div>
  )
}

function Cartao({ titulo, valor, sub, destaque, onClick }: { titulo: string; valor: number; sub?: ReactNode; destaque?: boolean; onClick?: () => void }) {
  return (
    <div
      onClick={onClick}
      title={onClick ? 'Ver o estoque final por NCM' : undefined}
      className={`${onClick ? 'cursor-pointer hover:ring-brand-300' : ''} rounded-xl p-3 ring-1 ${destaque ? 'bg-gradient-to-br from-brand-600 to-brand-500 text-white ring-brand-500' : 'bg-white ring-slate-200'}`}>
      <div className={`text-[0.6875rem] font-semibold tracking-wide uppercase ${destaque ? 'text-white/80' : 'text-slate-400'}`}>{titulo}</div>
      <div className={`mt-1 text-lg font-extrabold tabular-nums ${destaque ? '' : 'text-slate-900'}`}>{fmtMoeda(valor)}</div>
      {sub && <div className={`mt-0.5 truncate text-xs ${destaque ? 'text-white/70' : 'text-slate-500'}`}>{sub}</div>}
    </div>
  )
}

function Creditos({ config, regime, bloqueado, onConfig }: { config: ConfigCmv; regime: string | null; bloqueado: boolean; onConfig: (c: ConfigCmv) => void }) {
  const [aberto, setAberto] = useState(false)
  const regra = regime === 'real' ? 'Lucro Real: credita ICMS, PIS e COFINS' : regime === 'presumido' ? 'Lucro Presumido: credita só o ICMS (PIS/COFINS cumulativos ficam no custo)' : regime?.startsWith('simples') || regime === 'mei' ? 'Simples Nacional: sem crédito — todos os tributos da compra viram custo' : 'Regime não informado: sem crédito'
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
