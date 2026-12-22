import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CloudOff,
  Download,
  Eye,
  EyeOff,
  FileUp,
  History,
  House,
  Info,
  Landmark,
  Loader2,
  LogOut,
  Receipt,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Link } from '../../lib/rotas'
import { comRetentativa } from '../../lib/retentar'
import { gravarTela, parametrosDaTela } from '../../lib/lembrarTela'
import { marcarVisto } from './links'
import { baixarArquivo, gerarXlsx, TIPO_XLSX } from '../../lib/planilha'
import { BuscaCliente } from '../../components/BuscaCliente'
import { Modal } from '../../components/ui'
import { fmtCnpj, fmtMoeda } from '../cmv/util'
import { CampoCodigo } from './CampoCodigo'
import { ModalCadastros, ModalRegra, nomeContaBancaria, type AbaCadastro } from './Cadastros'
import { useCatalogo } from './catalogo'
import {
  atualizarMovimentos,
  baixarNotas,
  carregarContasBancarias,
  carregarContasNotas,
  carregarExcecoes,
  carregarFontesFornecedores,
  carregarHistoricos,
  carregarMovimentos,
  carregarNotasAbertas,
  carregarPlano,
  carregarRegras,
  carregarSaldos,
  carregarVinculados,
  classificarLote,
  excluirMovimentos,
  faixaDeDatas,
  fecharSaldo,
  incluirExcecao,
  movimentosPendentes,
  resumoSemConta,
  ultimaData,
  type Classificacao,
  type SaldoConta,
} from './dados'
import { completarCnpjs, contaDoTipo, docsDeFornecedores, docsDeNotas, montarBaixa, sugerirTodas, type Baixa, type FonteFornecedores, type MovVinculado, type SugestaoNota } from './documentos'
import { ModalBaixa, ModalSugestoes } from './ModalBaixa'
import { ModalNotas, type AbaNotas } from './ModalNotas'
import { ModalExtratos } from './ModalExtratos'
import { ModalSaldo } from './ModalSaldo'
import { gerarArquivoLancamentos } from './exportar'
import { ModalImportar } from './ModalImportar'
import {
  complementoDaRegra,
  complementoFinal,
  dataBr,
  deslocar,
  linhasExportacao,
  NOMES_PERIODO,
  partidas,
  pendencias,
  periodoDe,
  regraPara,
  rotuloPeriodo,
  sugerirTextoRegra,
  type Periodo,
  type TipoPeriodo,
  combinaBusca,
} from './lancamentos'
import type { ContaBancaria, ContaNota, ContaPlano, Excecao, Historico, Movimento, Nota, Regra, TipoNota } from './tipos'
import { NomeFerramenta } from '../../portal/NomeFerramenta'

interface Empresa {
  id: string
  codigo: number
  razao_social: string
  cnpj: string | null
}

type FiltroStatus = 'todos' | 'pendentes' | 'classificados' | 'exportar' | 'exportados' | 'desconsiderados' | 'cliente'
const STATUS: FiltroStatus[] = ['todos', 'pendentes', 'classificados', 'exportar', 'exportados', 'desconsiderados', 'cliente']
const POR_PAGINA = 100
const TIPOS: TipoPeriodo[] = ['dia', 'semana', 'mes', 'bimestre', 'trimestre', 'semestre', 'ano', 'livre']
const hoje = () => new Date().toISOString().slice(0, 10)

function lerEndereco() {
  const q = parametrosDaTela('conciliacao-bancaria')
  const tipo = q.get('tipo') as TipoPeriodo | null
  const ini = q.get('ini')
  const fim = q.get('fim')
  const per = tipo && TIPOS.includes(tipo) && ini && /^\d{4}-\d{2}-\d{2}$/.test(ini) ? (tipo === 'livre' ? { tipo, ini, fim: fim ?? ini } : periodoDe(tipo, ini)) : null
  const st = q.get('status') as FiltroStatus | null
  const nat = q.get('nat')
  return {
    empresa: q.get('empresa') ?? '',
    per,
    status: st && STATUS.includes(st) ? st : 'todos',
    nat: nat === 'C' || nat === 'D' ? nat : '',
    busca: q.get('busca') ?? '',
    cp: q.get('cp') ?? '',
    conta: q.get('conta') ?? '',
  }
}

type EstadoSalvar = { s: 'ok'; quando: string } | { s: 'pendente' } | { s: 'erro'; msg: string }

export function ConciliacaoBancaria({ session }: { session: Session }) {
  const inicial = useRef(lerEndereco())
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [clienteId, setClienteId] = useState(inicial.current.empresa)
  const [plano, setPlano] = useState<ContaPlano[]>([])
  const [historicos, setHistoricos] = useState<Historico[]>([])
  const [contas, setContas] = useState<ContaBancaria[]>([])
  const [regras, setRegras] = useState<Regra[]>([])
  const [movs, setMovs] = useState<Movimento[]>([])
  const [per, setPer] = useState<Periodo>(inicial.current.per ?? periodoDe('mes', hoje()))
  const [filtroConta, setFiltroConta] = useState(inicial.current.conta)
  const [filtroStatus, setFiltroStatus] = useState<FiltroStatus>(inicial.current.status)
  const [filtroNat, setFiltroNat] = useState<'' | 'C' | 'D'>(inicial.current.nat as '' | 'C' | 'D')
  const [busca, setBusca] = useState(inicial.current.busca)
  const [filtroCp, setFiltroCp] = useState(inicial.current.cp)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [salvar, setSalvar] = useState<EstadoSalvar>({ s: 'ok', quando: '' })
  const [importando, setImportando] = useState(false)
  const [cadastros, setCadastros] = useState<AbaCadastro | null>(null)
  const [regraEdit, setRegraEdit] = useState<Partial<Regra> | null>(null)
  const [exemploRegra, setExemploRegra] = useState<string | undefined>()
  const [pagina, setPagina] = useState(0)
  const [semConta, setSemConta] = useState<{ n: number; ini: string | null; fim: string | null } | null>(null)
  const [exportando, setExportando] = useState(false)
  // notas para baixa (relatório importado + Conciliação de Fornecedores)
  const [notas, setNotas] = useState<Nota[]>([])
  const [fontesForn, setFontesForn] = useState<FonteFornecedores[]>([])
  const [vinculados, setVinculados] = useState<MovVinculado[]>([])
  const [contasNotas, setContasNotas] = useState<ContaNota[]>([])
  const [excecoes, setExcecoes] = useState<Excecao[]>([])
  const [baixaMov, setBaixaMov] = useState<Movimento | null>(null)
  const [modalNotas, setModalNotas] = useState<AbaNotas | null>(null)
  const [extratos, setExtratos] = useState(false)
  const [saldos, setSaldos] = useState<SaldoConta[]>([])
  const [verSaldo, setVerSaldo] = useState(false)
  const [revisarSugestoes, setRevisarSugestoes] = useState(false)
  const catalogo = useCatalogo(plano, historicos)
  const pendentes = useRef(new Map<string, Partial<Movimento>>())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pedido = useRef(0)

  // empresas (Base de Clientes) e catálogo (plano + históricos)
  const recarregarCatalogo = useCallback(async () => {
    try {
      const [p, h] = await Promise.all([carregarPlano(), carregarHistoricos()])
      setPlano(p)
      setHistoricos(h)
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
  }, [])
  useEffect(() => {
    comRetentativa(() => Promise.all([supabase.rpc('fech_empresas', { p_departamento: 'contabil' })])).then(([{ data, error }]) => {
      if (error) setErro(error.message)
      setEmpresas((data as Empresa[]) ?? [])
    })
    recarregarCatalogo()
  }, [recarregarCatalogo])

  // viu as respostas do cliente aqui: some o aviso da página inicial
  useEffect(() => {
    if (clienteId && filtroStatus === 'cliente') marcarVisto(clienteId).catch(() => {})
  }, [clienteId, filtroStatus])

  // empresa e período no endereço (F5 volta para a mesma tela)
  useEffect(() => {
    const q = new URLSearchParams()
    if (clienteId) q.set('empresa', clienteId)
    q.set('tipo', per.tipo)
    q.set('ini', per.ini)
    if (per.tipo === 'livre') q.set('fim', per.fim)
    if (filtroStatus !== 'todos') q.set('status', filtroStatus)
    if (filtroNat) q.set('nat', filtroNat)
    if (busca.trim()) q.set('busca', busca)
    if (filtroCp.trim()) q.set('cp', filtroCp)
    if (filtroConta) q.set('conta', filtroConta)
    gravarTela('conciliacao-bancaria', q)
  }, [clienteId, per, filtroStatus, filtroNat, busca, filtroCp, filtroConta])

  const recarregarEmpresa = useCallback(async () => {
    if (!clienteId) return
    try {
      const [c, r] = await Promise.all([carregarContasBancarias(clienteId), carregarRegras(clienteId)])
      setContas(c)
      setRegras(r)
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
  }, [clienteId])

  const recarregarNotas = useCallback(async () => {
    if (!clienteId) return
    try {
      const [n, f, v, c, e] = await Promise.all([carregarNotasAbertas(clienteId), carregarFontesFornecedores(clienteId), carregarVinculados(clienteId), carregarContasNotas(clienteId), carregarExcecoes(clienteId)])
      setNotas(n)
      setFontesForn(f)
      setVinculados(v)
      setContasNotas(c)
      setExcecoes(e)
    } catch {
      // sem a migration das notas, segue sem a baixa
    }
  }, [clienteId])

  const atualizarSemConta = useCallback(async () => {
    if (!clienteId) return setSemConta(null)
    try {
      setSemConta(await resumoSemConta(clienteId))
    } catch {
      setSemConta(null)
    }
  }, [clienteId])

  const semContaRef = useRef(atualizarSemConta)
  useEffect(() => {
    semContaRef.current = atualizarSemConta
  }, [atualizarSemConta])

  const recarregarMovs = useCallback(async () => {
    if (!clienteId) return
    const n = ++pedido.current
    setCarregando(true)
    try {
      const [m, s] = await Promise.all([carregarMovimentos(clienteId, per.ini, per.fim), carregarSaldos(clienteId, per.ini, per.fim).catch(() => [] as SaldoConta[])])
      if (n !== pedido.current) return
      setMovs(m)
      setSaldos(s)
      setSel(new Set())
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
    if (n === pedido.current) setCarregando(false)
  }, [clienteId, per.ini, per.fim])

  useEffect(() => {
    setContas([])
    setRegras([])
    recarregarEmpresa()
  }, [recarregarEmpresa])
  useEffect(() => {
    setNotas([])
    setFontesForn([])
    setVinculados([])
    recarregarNotas()
  }, [recarregarNotas])
  useEffect(() => {
    recarregarMovs()
  }, [recarregarMovs])
  useEffect(() => {
    atualizarSemConta()
  }, [atualizarSemConta])
  // volta para a 1ª página quando os filtros mudam
  useEffect(() => {
    setPagina(0)
  }, [filtroConta, filtroNat, filtroStatus, busca, filtroCp, per.ini, per.fim, clienteId])

  // gravação das edições (agrupadas)
  const gravar = useCallback(async () => {
    timer.current = null
    const lote = [...pendentes.current.entries()]
    pendentes.current.clear()
    if (!lote.length) return
    try {
      for (const [id, patch] of lote) {
        const { error } = await supabase.from('cb_movimentos').update(patch).eq('id', id)
        if (error) throw new Error(error.message)
      }
      if (lote.some(([, p]) => 'contrapartida' in p || 'desconsiderado' in p)) semContaRef.current()
      if (!pendentes.current.size) setSalvar({ s: 'ok', quando: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) })
    } catch (e) {
      for (const [id, patch] of lote) pendentes.current.set(id, { ...patch, ...pendentes.current.get(id) })
      setSalvar({ s: 'erro', msg: e instanceof Error ? e.message : String(e) })
    }
  }, [])

  useEffect(() => {
    if (salvar.s !== 'pendente') return
    const avisar = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', avisar)
    return () => window.removeEventListener('beforeunload', avisar)
  }, [salvar.s])

  const editar = useCallback(
    (id: string, patch: Partial<Movimento>) => {
      setMovs((ms) => ms.map((m) => (m.id === id ? { ...m, ...patch } : m)))
      pendentes.current.set(id, { ...pendentes.current.get(id), ...patch })
      setSalvar({ s: 'pendente' })
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(gravar, 700)
    },
    [gravar],
  )

  async function gravarJa() {
    if (timer.current) {
      clearTimeout(timer.current)
      await gravar()
    }
  }

  async function escolherEmpresa(id: string) {
    await gravarJa()
    setClienteId(id)
    setMovs([])
    setFiltroConta('')
    if (!id) return
    const ult = await ultimaData(id)
    if (ult && (ult < per.ini || ult > per.fim)) setPer(periodoDe(per.tipo === 'livre' ? 'mes' : per.tipo, ult))
  }

  const contasMap = useMemo(() => new Map(contas.map((c) => [c.id, c])), [contas])
  const empresa = empresas.find((e) => e.id === clienteId) ?? null

  const visiveis = useMemo(() => {
    return movs.filter((m) => {
      if (filtroConta && m.conta_bancaria_id !== filtroConta) return false
      if (filtroCp && m.contrapartida !== filtroCp) return false
      if (filtroNat && m.natureza !== filtroNat) return false
      const pend = pendencias(m, contasMap.get(m.conta_bancaria_id))
      if (filtroStatus === 'pendentes' && (m.contrapartida || m.desconsiderado)) return false
      if (filtroStatus === 'classificados' && (!m.contrapartida || m.desconsiderado)) return false
      if (filtroStatus === 'exportar' && (pend.length || m.exportado_em || m.desconsiderado)) return false
      if (filtroStatus === 'desconsiderados' && !m.desconsiderado) return false
      if (filtroStatus === 'cliente' && !m.obs_cliente) return false
      if (filtroStatus === 'exportados' && !m.exportado_em) return false
      if (busca.trim() && !combinaBusca(m, busca, catalogo)) return false
      return true
    })
  }, [movs, filtroConta, filtroNat, filtroStatus, busca, filtroCp, contasMap, catalogo])

  const resumo = useMemo(() => {
    const base = movs.filter((m) => !filtroConta || m.conta_bancaria_id === filtroConta)
    let ent = 0
    let sai = 0
    let classif = 0
    let export_ = 0
    let prontos = 0
    let descons = 0
    let cliente = 0
    for (const m of base) {
      // desconsiderados contam nas entradas/saídas (e no saldo), mas não na classificação nem na exportação
      if (m.natureza === 'C') ent += m.valor
      else sai += m.valor
      if (m.obs_cliente) cliente++
      if (m.desconsiderado) {
        descons++
        continue
      }
      if (m.contrapartida) classif++
      if (m.exportado_em) export_++
      else if (!pendencias(m, contasMap.get(m.conta_bancaria_id)).length) prontos++
    }
    return { ent, sai, total: base.length, classif, export_, prontos, descons, cliente, semConta: base.length - descons - classif }
  }, [movs, filtroConta, contasMap])

  // saldo final do período (conta escolhida ou soma das contas): inicial + entradas − saídas
  const saldo = useMemo(() => {
    const ids = filtroConta ? [filtroConta] : contas.map((c) => c.id)
    const porConta = ids.map((id) => fecharSaldo(saldos.find((x) => x.conta_bancaria_id === id), movs.filter((m) => m.conta_bancaria_id === id)))
    const usadas = porConta.filter((p) => p.inicial !== null || p.ent || p.sai)
    const r2 = (v: number) => Math.round(v * 100) / 100
    const faltam = usadas.filter((p) => p.inicial === null).length
    const soma = (f: (p: (typeof porConta)[number]) => number | null) => r2(usadas.reduce((t, p) => t + (f(p) ?? 0), 0))
    return {
      faltam,
      inicial: faltam || !usadas.length ? null : soma((p) => p.inicial),
      final: faltam || !usadas.length ? null : soma((p) => p.final),
      diferenca: soma((p) => p.diferenca),
    }
  }, [filtroConta, contas, saldos, movs])

  // ----- ações em lote -----
  const selecionados = visiveis.filter((m) => sel.has(m.id))

  async function emLote(patch: Partial<Movimento>, msg: string) {
    const ids = selecionados.map((m) => m.id)
    if (!ids.length) return
    await gravarJa()
    try {
      await atualizarMovimentos(ids, patch)
      setMovs((ms) => ms.map((m) => (sel.has(m.id) ? { ...m, ...patch } : m)))
      setAviso(`${ids.length} movimento(s): ${msg}.`)
      if ('contrapartida' in patch || 'desconsiderado' in patch) atualizarSemConta()
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
  }

  async function excluirSelecionados() {
    const ids = selecionados.map((m) => m.id)
    if (!ids.length || !confirm(`Excluir ${ids.length} movimento(s) importado(s)? Se importar o extrato de novo, eles voltam.`)) return
    try {
      const comNotas = selecionados.filter((m) => m.vinculos.length)
      await excluirMovimentos(ids, comNotas)
      if (comNotas.length) recarregarNotas()
      setMovs((ms) => ms.filter((m) => !sel.has(m.id)))
      setSel(new Set())
      atualizarSemConta()
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
  }

  /** Aplica os lançamentos padrão nos movimentos sem classificação (todos os períodos, ainda não exportados). */
  async function aplicarRegras(lista?: Regra[]) {
    if (!clienteId) return
    await gravarJa()
    try {
      const rs = lista ?? regras
      const pend = await movimentosPendentes(clienteId)
      const itens: Classificacao[] = []
      for (const m of pend) {
        const r = regraPara(rs, m, clienteId)
        if (!r) continue
        const cb = contasMap.get(m.conta_bancaria_id)
        itens.push({
          id: m.id,
          contrapartida: r.conta,
          historico: r.historico || m.historico || (m.natureza === 'C' ? cb?.historico_credito : cb?.historico_debito) || '',
          complemento: complementoDaRegra(r, m.descricao),
          tem_nf: r.tem_nf || m.tem_nf,
          regra_id: r.id,
        })
      }
      // uma chamada só ao banco (antes era uma por movimento, o que demorava muito)
      const n = itens.length ? await classificarLote(itens) : 0
      setAviso(n ? `${n} movimento(s) sem conta foram classificados pelos lançamentos padrão.` : 'Nenhum movimento sem conta se encaixa nos lançamentos padrão.')
      await Promise.all([recarregarMovs(), atualizarSemConta()])
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
  }

  const novaRegraDe = useCallback((m: Movimento) => {
    setExemploRegra(m.descricao)
    setRegraEdit({
        cliente_id: m.cliente_id,
        texto: sugerirTextoRegra(m.descricao),
        natureza: m.natureza,
        conta: m.contrapartida,
        historico: m.historico,
      tem_nf: m.tem_nf,
    })
  }, [])

  // callbacks estáveis: a linha só redesenha quando ela mesma muda
  const marcar = useCallback((id: string, v: boolean) => {
    setSel((s) => {
      const n = new Set(s)
      if (v) n.add(id)
      else n.delete(id)
      return n
    })
  }, [])
  const regrasMap = useMemo(() => new Map(regras.map((r) => [r.id, r])), [regras])

  // ----- baixa de notas -----
  const docs = useMemo(() => completarCnpjs([...docsDeNotas(notas), ...docsDeFornecedores(fontesForn, vinculados)], vinculados), [notas, fontesForn, vinculados])
  const sugestoes = useMemo(() => sugerirTodas(movs, docs, excecoes), [movs, docs, excecoes])
  const fortes = useMemo(() => [...sugestoes.values()].filter((s) => s.forte).length, [sugestoes])
  const contaDoTipoCb = useCallback((t: TipoNota) => contaDoTipo(t, contasNotas, clienteId, plano), [contasNotas, clienteId, plano])

  const aplicarBaixas = useCallback(
    async (itens: Baixa[], msg: string) => {
      if (timer.current) {
        clearTimeout(timer.current)
        await gravar()
      }
      await baixarNotas(itens)
      const porId = new Map(itens.map((b) => [b.id, b]))
      setMovs((ms) =>
        ms.map((m) => {
          const b = porId.get(m.id)
          return b ? { ...m, contrapartida: b.contrapartida, historico: b.historico, complemento: b.complemento, tem_nf: b.tem_nf, nf_numero: b.nf_numero, vinculos: b.vinculos, regra_id: null } : m
        }),
      )
      setBaixaMov(null)
      setRevisarSugestoes(false)
      setAviso(msg)
      await Promise.all([recarregarNotas(), semContaRef.current()])
    },
    [gravar, recarregarNotas],
  )

  /** Aceita a sugestão da linha (um clique). Sem conta configurada, abre a janela para escolher. */
  const aceitarSugestao = useCallback(
    (m: Movimento, s: SugestaoNota) => {
      const c = contaDoTipoCb(s.partes[0].doc.tipo)
      if (!c.conta) return setBaixaMov(m)
      aplicarBaixas([montarBaixa(m, s.partes, c.conta, c.historico)], `Baixa lançada: NF ${s.partes.map((p) => p.doc.numero || '—').join(', ')} de ${s.partes[0].doc.nome}.`).catch((e) =>
        setErro(e instanceof Error ? e.message : String(e)),
      )
    },
    [contaDoTipoCb, aplicarBaixas],
  )

  const filtrosAtivos = filtroStatus !== 'todos' || filtroNat !== '' || busca.trim() !== '' || filtroConta !== '' || filtroCp !== ''
  function limparFiltros() {
    setFiltroStatus('todos')
    setFiltroNat('')
    setBusca('')
    setFiltroCp('')
    setFiltroConta('')
  }

  /** Abre o período inteiro da empresa (do 1º ao último movimento), mantendo a busca. */
  async function buscarTodosPeriodos() {
    if (!clienteId) return
    try {
      const f = await faixaDeDatas(clienteId)
      if (f) setPer({ tipo: 'livre', ini: f.ini, fim: f.fim })
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
  }

  /** Planilha com os movimentos filtrados (ex.: pendências para perguntar ao cliente). */
  function baixarLista() {
    const arq = gerarXlsx({
      aba: 'Movimentos',
      colunas: [
        { titulo: 'Data', tipo: 'data' },
        { titulo: 'Descrição no extrato', largura: 60 },
        { titulo: 'Entrada', tipo: 'moeda' },
        { titulo: 'Saída', tipo: 'moeda' },
        { titulo: 'Conta bancária', largura: 28 },
        { titulo: 'Conta', largura: 10 },
        { titulo: 'Nome da conta', largura: 36 },
        { titulo: 'Histórico', largura: 10 },
        { titulo: 'Texto do histórico', largura: 36 },
        { titulo: 'Complemento', largura: 50 },
        { titulo: 'NF', largura: 12 },
        { titulo: 'Observação do cliente', largura: 40 },
      ],
      linhas: visiveis.map((m) => {
        const cb = contasMap.get(m.conta_bancaria_id)
        return [
          m.data,
          m.descricao,
          m.natureza === 'C' ? m.valor : null,
          m.natureza === 'D' ? m.valor : null,
          cb ? nomeContaBancaria(cb) : '',
          m.contrapartida,
          catalogo.conta(m.contrapartida)?.descricao ?? '',
          m.historico,
          catalogo.historico(m.historico)?.descricao ?? '',
          m.complemento,
          m.tem_nf ? m.nf_numero : '',
          m.obs_cliente,
        ]
      }),
      total: ['', `${visiveis.length} movimento(s)`, visiveis.reduce((t, m) => t + (m.natureza === 'C' ? m.valor : 0), 0), visiveis.reduce((t, m) => t + (m.natureza === 'D' ? m.valor : 0), 0)],
    })
    const nomeEmp = (empresa?.razao_social ?? 'empresa').replace(/[\\/:*?"<>|]/g, ' ').trim()
    baixarArquivo(`Movimentos - ${nomeEmp} - ${per.ini} a ${per.fim}${busca.trim() ? ` - ${busca.trim()}` : ''}.xlsx`, arq, TIPO_XLSX)
  }
  function verTodosSemConta() {
    if (!semConta?.ini || !semConta.fim) return
    setFiltroConta('')
    setFiltroNat('')
    setBusca('')
    setFiltroStatus('pendentes')
    setPer({ tipo: 'livre', ini: semConta.ini, fim: semConta.fim })
  }

  const indicador =
    salvar.s === 'pendente' ? (
      <span className="flex items-center gap-1.5 text-xs text-slate-500">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Salvando...
      </span>
    ) : salvar.s === 'erro' ? (
      <button className="flex items-center gap-1.5 text-xs font-semibold text-rose-600" onClick={() => gravar()} title={salvar.msg}>
        <CloudOff className="h-3.5 w-3.5" /> Erro ao salvar — tentar de novo
      </button>
    ) : (
      <span className="flex items-center gap-1.5 text-xs text-emerald-600">
        <CheckCircle2 className="h-3.5 w-3.5" /> {salvar.quando ? `Salvo às ${salvar.quando}` : 'Tudo salvo'}
      </span>
    )

  const todosMarcados = visiveis.length > 0 && visiveis.every((m) => sel.has(m.id))
  const semCatalogo = !plano.length || !historicos.length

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
            · <NomeFerramenta padrao="Conciliação Bancária" />
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl"><NomeFerramenta padrao="Conciliação Bancária" /></h1>
          <p className="mt-1 text-sm text-white/60">
            Importe o extrato, classifique cada movimento numa conta do plano (entrada no extrato = débito no banco; saída = crédito no banco) e exporte os lançamentos para o sistema contábil.
          </p>
        </div>
      </div>

      <main className="w-full max-w-none space-y-5 px-3 py-6 sm:px-4 md:px-6 lg:px-8">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem_auto]">
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Empresa</span>
              <BuscaCliente itens={empresas} value={clienteId} onChange={escolherEmpresa} />
            </div>
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Conta bancária</span>
              <select className="input cursor-pointer py-2" value={filtroConta} onChange={(e) => setFiltroConta(e.target.value)} disabled={!clienteId}>
                <option value="">Todas as contas ({contas.length})</option>
                {contas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {nomeContaBancaria(c)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <button className="btn-primary btn-sm h-[2.6rem]" onClick={() => setImportando(true)} disabled={!clienteId}>
                <FileUp className="h-4 w-4" /> Importar extrato
              </button>
              <button className="btn-secondary btn-sm h-[2.6rem]" onClick={() => setExtratos(true)} disabled={!clienteId} title="Ver e excluir os extratos já importados desta empresa">
                <History className="h-4 w-4" /> Extratos importados
              </button>
              <button className="btn-secondary btn-sm h-[2.6rem]" onClick={() => setExportando(true)} disabled={!clienteId || !movs.length}>
                <Download className="h-4 w-4" /> Exportar lançamentos
              </button>
              <button className="btn-secondary btn-sm h-[2.6rem]" onClick={() => setModalNotas('notas')} disabled={!clienteId} title="Relatórios de notas (entradas, serviços tomados e prestados, saídas), conta de cada tipo e exceções">
                <Receipt className="h-4 w-4" /> Notas
              </button>
              <button className="btn-secondary btn-sm h-[2.6rem]" onClick={() => setCadastros(clienteId ? 'regras' : 'plano')}>
                <BookOpen className="h-4 w-4" /> Cadastros
              </button>
            </div>
          </div>
          {empresa && (
            <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-slate-500">
              <span>
                CNPJ: <b className="text-slate-700">{fmtCnpj(empresa.cnpj)}</b>
              </span>
              <span>
                Plano de contas: <b className="text-slate-700">{plano.length} contas</b> · Históricos: <b className="text-slate-700">{historicos.length}</b> · Lançamentos padrão:{' '}
                <b className="text-slate-700">{regras.length}</b> · Notas em aberto: <b className="text-slate-700">{docs.length}</b>
              </span>
              <span className="ml-auto">{indicador}</span>
            </div>
          )}
        </section>

        {semCatalogo && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span className="flex-1">
              {!plano.length && 'Importe o plano de contas'}
              {!plano.length && !historicos.length && ' e '}
              {!historicos.length && (plano.length ? 'Importe os históricos padrão' : 'os históricos padrão')} (valem para todas as empresas) para classificar os movimentos.
            </span>
            <button className="btn-secondary btn-sm" onClick={() => setCadastros(!plano.length ? 'plano' : 'historicos')}>
              Abrir cadastros
            </button>
          </div>
        )}
        {erro && (
          <div className="flex items-start gap-2 rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium whitespace-pre-line text-rose-600">
            <span className="flex-1">{erro}</span>
            <button className="text-xs font-semibold hover:underline" onClick={() => setErro(null)}>
              Fechar
            </button>
          </div>
        )}
        {aviso && (
          <div className="flex items-start gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm whitespace-pre-line text-emerald-800">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="flex-1">{aviso}</span>
            <button className="text-xs font-semibold hover:underline" onClick={() => setAviso(null)}>
              Fechar
            </button>
          </div>
        )}

        {!clienteId ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-10 text-center text-sm text-slate-500">
            <Landmark className="mx-auto mb-2 h-8 w-8 text-slate-300" />
            Escolha a empresa para importar e classificar o extrato bancário.
          </div>
        ) : (
          <>
            <BarraPeriodo per={per} onChange={setPer} />

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <Cartao rotulo="Entradas no período" valor={fmtMoeda(resumo.ent)} cor="text-emerald-700" onClick={() => setFiltroNat(filtroNat === 'C' ? '' : 'C')} ativo={filtroNat === 'C'} />
              <Cartao rotulo="Saídas no período" valor={fmtMoeda(resumo.sai)} cor="text-rose-700" onClick={() => setFiltroNat(filtroNat === 'D' ? '' : 'D')} ativo={filtroNat === 'D'} />
              <Cartao
                rotulo={`Saldo final em ${dataBr(per.fim)}`}
                valor={saldo.final === null ? '—' : fmtMoeda(saldo.final)}
                sub={
                  saldo.final === null
                    ? `${saldo.faltam ? 'sem saldo inicial: clique para informar' : 'sem movimentos'} · líquido ${fmtMoeda(resumo.ent - resumo.sai)}`
                    : `inicial ${fmtMoeda(saldo.inicial ?? 0)} · líquido ${fmtMoeda(resumo.ent - resumo.sai)}${saldo.diferenca ? ` · difere do extrato em ${fmtMoeda(saldo.diferenca)}` : ''}`
                }
                cor={saldo.final === null || saldo.diferenca ? 'text-amber-700' : 'text-slate-800'}
                onClick={() => setVerSaldo(true)}
              />
              <Cartao
                rotulo="Classificados"
                valor={`${resumo.classif} de ${resumo.total - resumo.descons}`}
                sub={(resumo.semConta ? `${resumo.semConta} sem classificação` : 'tudo classificado') + (resumo.descons ? ` · ${resumo.descons} desconsiderado(s)` : '')}
                cor={resumo.total && !resumo.semConta ? 'text-emerald-700' : 'text-amber-700'}
                onClick={() => setFiltroStatus(filtroStatus === 'pendentes' ? 'todos' : 'pendentes')}
                ativo={filtroStatus === 'pendentes'}
              />
              <Cartao rotulo="Exportados" valor={`${resumo.export_} de ${resumo.total - resumo.descons}`} sub={`${resumo.prontos} pronto(s) para exportar`} onClick={() => setFiltroStatus(filtroStatus === 'exportar' ? 'todos' : 'exportar')} ativo={filtroStatus === 'exportar'} />
            </div>

            {semConta && semConta.n > resumo.semConta && (
              <div className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span className="flex-1">
                  A empresa tem <b>{semConta.n} movimento(s) sem conta</b> no total ({semConta.n - resumo.semConta} fora deste período
                  {filtroConta ? ' ou desta conta bancária' : ''}), de {dataBr(semConta.ini ?? '')} a {dataBr(semConta.fim ?? '')}.
                </span>
                <button className="btn-secondary btn-sm" onClick={verTodosSemConta}>
                  Ver todos os sem conta
                </button>
              </div>
            )}

            <section className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
                <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
                  {(
                    [
                      ['todos', 'Todos', resumo.total],
                      ['pendentes', 'Sem conta', resumo.semConta],
                      ['classificados', 'Com conta', resumo.classif],
                      ['exportar', 'Prontos p/ exportar', resumo.prontos],
                      ['exportados', 'Exportados', resumo.export_],
                      ...(resumo.descons || filtroStatus === 'desconsiderados' ? [['desconsiderados', 'Desconsiderados', resumo.descons]] : []),
                      ...(resumo.cliente || filtroStatus === 'cliente' ? [['cliente', 'Resposta do cliente', resumo.cliente]] : []),
                    ] as [FiltroStatus, string, number][]
                  ).map(([st, nome, qtd]) => (
                    <button
                      key={st}
                      className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${filtroStatus === st ? (st === 'pendentes' ? 'bg-amber-500 text-white shadow' : 'bg-white text-asap-900 shadow') : st === 'pendentes' && qtd ? 'text-amber-700 hover:bg-amber-50' : 'text-slate-500 hover:text-slate-800'}`}
                      onClick={() => setFiltroStatus(st)}
                    >
                      {nome} <span className="ml-0.5 tabular-nums opacity-70">{qtd}</span>
                    </button>
                  ))}
                </div>
                <select className="input w-auto cursor-pointer py-1.5 text-sm" value={filtroNat} onChange={(e) => setFiltroNat(e.target.value as '' | 'C' | 'D')}>
                  <option value="">Entradas e saídas</option>
                  <option value="C">Só entradas</option>
                  <option value="D">Só saídas</option>
                </select>
                <input
                  className="input w-64 py-1.5 text-sm"
                  placeholder="Buscar descrição, histórico, conta, valor, NF..."
                  title="Procura também no nome da conta e no texto do histórico padrão (ex.: pendência). Sem diferença de acento e maiúsculas."
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                />
                <div className="w-44" title="Só os movimentos lançados nesta conta contábil">
                  <CampoCodigo valor={filtroCp} onChange={setFiltroCp} buscar={catalogo.buscarConta} resolver={catalogo.resolverConta} placeholder="Conta contábil" className="input py-1.5 text-sm" />
                </div>
                {(busca.trim() || filtroCp) && (
                  <button className="btn-ghost btn-sm text-brand-700" onClick={buscarTodosPeriodos} title="Procura em todos os extratos importados da empresa, do primeiro ao último movimento">
                    Todos os períodos
                  </button>
                )}
                <span className="text-xs text-slate-400">{visiveis.length} movimento(s)</span>
                {filtrosAtivos && visiveis.length > 0 && (
                  <button className="btn-ghost btn-sm" onClick={baixarLista} title="Baixa em Excel a lista filtrada (com coluna para a resposta do cliente)">
                    <Download className="h-4 w-4" /> Baixar lista
                  </button>
                )}
                {filtrosAtivos && (
                  <button className="btn-ghost btn-sm text-rose-600" onClick={limparFiltros} title="Volta a mostrar todos os lançamentos, entradas e saídas">
                    <X className="h-4 w-4" /> Limpar filtros
                  </button>
                )}
                {sugestoes.size > 0 && (
                  <button className="btn-secondary btn-sm ml-auto border-brand-200 text-brand-700" onClick={() => setRevisarSugestoes(true)} title="Pagamentos e recebimentos que batem com notas em aberto">
                    <Receipt className="h-4 w-4" /> Baixar notas sugeridas ({fortes || sugestoes.size})
                  </button>
                )}
                <button className={`btn-secondary btn-sm ${sugestoes.size ? '' : 'ml-auto'}`} onClick={() => aplicarRegras()} disabled={!regras.length} title="Classifica os movimentos sem conta que se encaixam nos lançamentos padrão">
                  <Wand2 className="h-4 w-4" /> Aplicar lançamentos padrão
                </button>
              </div>

              {sel.size > 0 && (
                <BarraLote
                  n={selecionados.length}
                  catalogo={catalogo}
                  onConta={(c) => emLote({ contrapartida: c }, `conta ${c}`)}
                  onHistorico={(h) => emLote({ historico: h }, `histórico ${h}`)}
                  onNf={(v) => emLote({ tem_nf: v }, v ? 'marcados com "Tem NF"' : 'desmarcado "Tem NF"')}
                  onDesexportar={() => emLote({ exportado_em: null }, 'voltaram para "não exportado"')}
                  onDesconsiderar={(v) => emLote({ desconsiderado: v }, v ? 'desconsiderados (não serão exportados)' : 'voltaram a ser considerados')}
                  onExcluir={excluirSelecionados}
                  onLimpar={() => setSel(new Set())}
                />
              )}

              <div className="overflow-x-auto">
                <table className="w-full min-w-[78rem] text-sm">
                  <thead className="bg-slate-50 text-left text-xs text-slate-500">
                    <tr>
                      <th className="w-8 px-3 py-2">
                        <input type="checkbox" className="h-4 w-4 cursor-pointer" title="Marcar todos os movimentos filtrados" checked={todosMarcados} onChange={() => setSel(todosMarcados ? new Set() : new Set(visiveis.map((m) => m.id)))} />
                      </th>
                      <th className="px-2 py-2">Data</th>
                      <th className="px-2 py-2">Descrição no extrato</th>
                      <th className="px-2 py-2 text-right">Valor</th>
                      <th className="w-52 px-2 py-2">Conta</th>
                      <th className="w-44 px-2 py-2">Histórico</th>
                      <th className="px-2 py-2">Complemento (editável)</th>
                      <th className="w-36 px-2 py-2">NF</th>
                      <th className="px-2 py-2 whitespace-nowrap">D / C</th>
                      <th className="w-20" />
                    </tr>
                  </thead>
                  <tbody>
                    {visiveis.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA).map((m) => (
                      <LinhaMovimento
                        key={m.id}
                        m={m}
                        conta={contasMap.get(m.conta_bancaria_id)}
                        variasContas={contas.length > 1 && !filtroConta}
                        marcado={sel.has(m.id)}
                        catalogo={catalogo}
                        onMarcar={marcar}
                        onEditar={editar}
                        onNovaRegra={novaRegraDe}
                        regra={m.regra_id ? regrasMap.get(m.regra_id) : undefined}
                        sugestao={sugestoes.get(m.id)}
                        onBaixa={setBaixaMov}
                        onAceitar={aceitarSugestao}
                      />
                    ))}
                    {!visiveis.length && (
                      <tr>
                        <td colSpan={10} className="px-3 py-12 text-center text-slate-400">
                          {carregando ? (
                            <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                          ) : movs.length ? (
                            'Nenhum movimento com esses filtros.'
                          ) : (
                            <>
                              Nenhum movimento em {rotuloPeriodo(per)}.{' '}
                              <button className="font-semibold text-brand-600 hover:underline" onClick={() => setImportando(true)}>
                                Importar extrato
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {visiveis.length > POR_PAGINA && (
                <div className="flex flex-wrap items-center justify-center gap-2 border-t border-slate-100 p-3 text-sm text-slate-600">
                  <button className="btn-secondary btn-sm" disabled={pagina === 0} onClick={() => setPagina(pagina - 1)}>
                    <ChevronLeft className="h-4 w-4" /> Anteriores
                  </button>
                  <span>
                    {pagina * POR_PAGINA + 1}–{Math.min((pagina + 1) * POR_PAGINA, visiveis.length)} de {visiveis.length}
                  </span>
                  <button className="btn-secondary btn-sm" disabled={(pagina + 1) * POR_PAGINA >= visiveis.length} onClick={() => setPagina(pagina + 1)}>
                    Próximos <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {importando && clienteId && (
        <ModalImportar
          clienteId={clienteId}
          catalogo={catalogo}
          contas={contas}
          regras={regras}
          onClose={() => setImportando(false)}
          onImportado={async ({ ultimaData: ult, mensagem }) => {
            setImportando(false)
            setAviso(mensagem)
            atualizarSemConta()
            await recarregarEmpresa()
            const novo = per.tipo === 'livre' || ult < per.ini || ult > per.fim ? periodoDe(per.tipo === 'livre' ? 'mes' : per.tipo, ult) : null
            if (novo && (novo.ini !== per.ini || novo.fim !== per.fim)) setPer(novo)
            else await recarregarMovs()
          }}
        />
      )}
      {cadastros && (
        <ModalCadastros
          aba={cadastros}
          catalogo={catalogo}
          clienteId={clienteId}
          empresaNome={empresa?.razao_social ?? ''}
          regras={regras}
          contas={contas}
          onClose={() => setCadastros(null)}
          recarregarCatalogo={recarregarCatalogo}
          recarregarEmpresa={async () => {
            await recarregarEmpresa()
            await recarregarMovs()
          }}
          editarRegra={(r) => {
            setExemploRegra(undefined)
            setRegraEdit(r)
          }}
        />
      )}
      {regraEdit && clienteId && (
        <ModalRegra
          inicial={regraEdit}
          catalogo={catalogo}
          clienteId={clienteId}
          empresas={empresas}
          exemplo={exemploRegra}
          onClose={() => {
            setRegraEdit(null)
            setExemploRegra(undefined)
          }}
          onSalvo={async (r, aplicar) => {
            setRegraEdit(null)
            setExemploRegra(undefined)
            const lista = [...regras.filter((x) => x.id !== r.id), r]
            setRegras(lista)
            if (aplicar) await aplicarRegras(lista)
            else setAviso('Lançamento padrão salvo. Ele será usado nas próximas importações.')
          }}
        />
      )}
      {baixaMov && (
        <ModalBaixa
          m={baixaMov}
          docs={docs}
          sugestao={sugestoes.get(baixaMov.id)}
          catalogo={catalogo}
          contaDoTipo={contaDoTipoCb}
          onClose={() => setBaixaMov(null)}
          onBaixar={(b, msg) => aplicarBaixas([b], msg)}
          onExcecao={async (texto) => {
            await incluirExcecao(null, texto)
            setBaixaMov(null)
            setAviso(`Exceção incluída: movimentos com "${texto}" não procuram mais nota.`)
            await recarregarNotas()
          }}
          onAbrirNotas={() => {
            setBaixaMov(null)
            setModalNotas('notas')
          }}
        />
      )}
      {revisarSugestoes && (
        <ModalSugestoes movs={movs} sugestoes={sugestoes} contaDoTipo={contaDoTipoCb} catalogo={catalogo} onClose={() => setRevisarSugestoes(false)} onBaixar={aplicarBaixas} />
      )}
      {verSaldo && clienteId && (
        <ModalSaldo
          clienteId={clienteId}
          empresaNome={empresa?.razao_social ?? ''}
          contas={filtroConta ? contas.filter((c) => c.id === filtroConta) : contas}
          saldos={saldos}
          movs={movs}
          per={per}
          onClose={() => setVerSaldo(false)}
          onMudou={recarregarMovs}
        />
      )}
      {extratos && clienteId && (
        <ModalExtratos
          clienteId={clienteId}
          empresaNome={empresa?.razao_social ?? ''}
          contas={contas}
          onClose={() => setExtratos(false)}
          onExcluido={async (mensagem) => {
            setAviso(mensagem)
            await Promise.all([recarregarMovs(), atualizarSemConta(), recarregarNotas(), recarregarEmpresa()])
          }}
        />
      )}
      {modalNotas && clienteId && (
        <ModalNotas
          aba={modalNotas}
          clienteId={clienteId}
          empresaNome={empresa?.razao_social ?? ''}
          catalogo={catalogo}
          configs={contasNotas}
          excecoes={excecoes}
          onClose={() => setModalNotas(null)}
          onMudou={recarregarNotas}
        />
      )}
      {exportando && empresa && (
        <ModalExportar
          empresa={empresa}
          per={per}
          movs={movs.filter((m) => !filtroConta || m.conta_bancaria_id === filtroConta)}
          contas={contasMap}
          contaNome={filtroConta ? nomeContaBancaria(contasMap.get(filtroConta)!) : ''}
          onClose={() => setExportando(false)}
          onExportado={async (ids) => {
            setExportando(false)
            if (ids.length) {
              const agora = new Date().toISOString()
              setMovs((ms) => ms.map((m) => (ids.includes(m.id) ? { ...m, exportado_em: agora } : m)))
            }
          }}
          gravarJa={gravarJa}
        />
      )}
    </div>
  )
}

// ------------------------------------------------------------------------------------------------

function Cartao({ rotulo, valor, sub, cor = 'text-slate-800', onClick, ativo }: { rotulo: string; valor: string; sub?: string; cor?: string; onClick?: () => void; ativo?: boolean }) {
  return (
    <button
      className={`rounded-2xl border bg-white p-4 text-left shadow-[0_1px_3px_rgba(16,24,40,0.05)] transition ${onClick ? 'cursor-pointer hover:border-brand-300' : 'cursor-default'} ${ativo ? 'border-brand-400 ring-2 ring-brand-100' : 'border-slate-200/80'}`}
      onClick={onClick}
      type="button"
    >
      <div className="text-xs font-semibold text-slate-500">{rotulo}</div>
      <div className={`mt-1 text-xl font-bold tabular-nums ${cor}`}>{valor}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-400">{sub}</div>}
    </button>
  )
}

function BarraPeriodo({ per, onChange }: { per: Periodo; onChange: (p: Periodo) => void }) {
  return (
    <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
      <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
        {TIPOS.map((t) => (
          <button
            key={t}
            className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${per.tipo === t ? 'bg-white text-asap-900 shadow' : 'text-slate-500 hover:text-slate-800'}`}
            onClick={() => onChange(t === 'livre' ? { tipo: 'livre', ini: per.ini, fim: per.fim } : periodoDe(t, per.tipo === 'livre' ? per.fim : per.ini))}
          >
            {NOMES_PERIODO[t]}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1">
        <button className="icon-btn" title="Período anterior" onClick={() => onChange(deslocar(per, -1))}>
          <ChevronLeft className="h-5 w-5" />
        </button>
        {per.tipo === 'livre' ? (
          <div className="flex items-center gap-1 text-sm text-slate-500">
            <input type="date" className="input w-40 py-1.5 text-sm" value={per.ini} onChange={(e) => e.target.value && onChange({ ...per, ini: e.target.value, fim: e.target.value > per.fim ? e.target.value : per.fim })} />
            a
            <input type="date" className="input w-40 py-1.5 text-sm" value={per.fim} onChange={(e) => e.target.value && onChange({ ...per, fim: e.target.value, ini: e.target.value < per.ini ? e.target.value : per.ini })} />
          </div>
        ) : (
          <input type="date" className="input w-40 py-1.5 text-sm" value={per.ini} title="Escolha uma data dentro do período" onChange={(e) => e.target.value && onChange(periodoDe(per.tipo, e.target.value))} />
        )}
        <button className="icon-btn" title="Próximo período" onClick={() => onChange(deslocar(per, 1))}>
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>
      <span className="text-sm font-bold text-slate-800 first-letter:uppercase">{rotuloPeriodo(per)}</span>
      {per.tipo !== 'dia' && per.tipo !== 'livre' && (
        <span className="text-xs text-slate-400">
          {dataBr(per.ini)} a {dataBr(per.fim)}
        </span>
      )}
    </section>
  )
}

const LinhaMovimento = memo(function LinhaMovimento({
  m,
  conta,
  variasContas,
  marcado,
  catalogo,
  regra,
  onMarcar,
  onEditar,
  onNovaRegra,
  sugestao,
  onBaixa,
  onAceitar,
}: {
  m: Movimento
  conta: ContaBancaria | undefined
  variasContas: boolean
  marcado: boolean
  catalogo: ReturnType<typeof useCatalogo>
  regra: Regra | undefined
  onMarcar: (id: string, v: boolean) => void
  onEditar: (id: string, p: Partial<Movimento>) => void
  onNovaRegra: (m: Movimento) => void
  sugestao: SugestaoNota | undefined
  onBaixa: (m: Movimento) => void
  onAceitar: (m: Movimento, s: SugestaoNota) => void
}) {
  const cp = catalogo.conta(m.contrapartida)
  const hist = catalogo.historico(m.historico)
  const { debito, credito } = partidas(m, conta?.conta_contabil ?? '')
  const pend = pendencias(m, conta)
  const entrada = m.natureza === 'C'
  return (
    <tr className={`border-t border-slate-100 align-top ${marcado ? 'bg-brand-50/60' : m.exportado_em || m.desconsiderado ? 'bg-slate-50/70' : ''} ${m.desconsiderado ? 'text-slate-400 [&_input]:opacity-60' : ''}`}>
      <td className="px-3 py-2">
        <input type="checkbox" className="h-4 w-4 cursor-pointer" checked={marcado} onChange={(e) => onMarcar(m.id, e.target.checked)} />
      </td>
      <td className="px-2 py-2 whitespace-nowrap tabular-nums text-slate-600">{dataBr(m.data)}</td>
      <td className="max-w-[26rem] min-w-[15rem] px-2 py-2">
        <div className="text-slate-800">{m.descricao || <i className="text-slate-400">sem descrição</i>}</div>
        {m.obs_cliente && (
          <div
            className="mt-1 rounded-lg bg-sky-50 px-2 py-1 text-xs text-sky-900 ring-1 ring-sky-100"
            title={m.obs_cliente_em ? `Respondido pelo cliente em ${new Date(m.obs_cliente_em).toLocaleString('pt-BR')}` : 'Resposta do cliente'}
          >
            <b>Cliente:</b> {m.obs_cliente}
          </div>
        )}
        <div className="text-xs text-slate-400">
          {m.documento && <>Doc. {m.documento} · </>}
          {variasContas && conta && <>{nomeContaBancaria(conta)} · </>}
          {regra && (
            <span className="text-brand-600" title={`Lançamento padrão: ${regra.texto}`}>
              ✦ {regra.nome || regra.texto}
            </span>
          )}
        </div>
        {m.vinculos.length > 0 ? (
          <button className="mt-1 inline-flex max-w-full cursor-pointer items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100" onClick={() => onBaixa(m)} title="Ver ou desfazer a baixa">
            <Receipt className="h-3 w-3 shrink-0" />
            <span className="truncate">
              Baixou {m.vinculos.map((v) => `NF ${v.nf || '—'}`).join(', ')} · {m.vinculos[0].nome}
            </span>
          </button>
        ) : (
          sugestao && (
            <div className={`mt-1 flex max-w-full items-center gap-1.5 rounded-lg px-2 py-1 text-xs ${sugestao.forte ? 'bg-brand-50 text-brand-800' : 'bg-amber-50 text-amber-800'}`}>
              <Receipt className="h-3 w-3 shrink-0" />
              <span className="min-w-0 flex-1 truncate" title={sugestao.motivo}>
                {sugestao.forte ? 'Sugestão' : 'Possível'}: NF {sugestao.partes.map((p) => p.doc.numero || '—').join(', ')} · {sugestao.partes[0].doc.nome}
              </span>
              <button className="shrink-0 cursor-pointer rounded-md bg-white px-1.5 py-0.5 font-semibold text-brand-700 ring-1 ring-brand-200 hover:bg-brand-600 hover:text-white" onClick={() => onAceitar(m, sugestao)} title={`Lançar a baixa (${sugestao.motivo})`}>
                Baixar
              </button>
              <button className="shrink-0 cursor-pointer font-semibold hover:underline" onClick={() => onBaixa(m)}>
                ver
              </button>
            </div>
          )
        )}
      </td>
      <td className="px-2 py-2 text-right whitespace-nowrap">
        <div className={`font-semibold tabular-nums ${entrada ? 'text-emerald-700' : 'text-rose-700'}`}>{fmtMoeda(m.valor)}</div>
        <button
          className={`mt-0.5 inline-flex cursor-pointer items-center gap-0.5 rounded-full px-1.5 text-[0.6875rem] font-semibold ${entrada ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}
          title="Inverter entrada/saída (se o extrato foi lido errado)"
          onClick={() => confirm('Inverter este movimento entre entrada e saída?') && onEditar(m.id, { natureza: entrada ? 'D' : 'C' })}
        >
          {entrada ? <ArrowDownLeft className="h-3 w-3" /> : <ArrowUpRight className="h-3 w-3" />}
          {entrada ? 'Entrada' : 'Saída'}
        </button>
      </td>
      <td className="px-2 py-2">
        <CampoCodigo
          valor={m.contrapartida}
          onChange={(v) => onEditar(m.id, { contrapartida: v, regra_id: null })}
          buscar={catalogo.buscarConta}
          resolver={catalogo.resolverConta}
          placeholder="Conta"
          titulo={cp ? `${cp.classificacao} ${cp.descricao}` : undefined}
          className={`input py-1 text-sm ${!m.contrapartida ? 'border-amber-300 bg-amber-50/50' : ''}`}
        />
        <div className="mt-0.5 truncate text-xs text-slate-500" title={cp?.descricao}>
          {cp ? cp.descricao : m.contrapartida ? <span className="text-rose-600">não está no plano</span> : ' '}
        </div>
      </td>
      <td className="px-2 py-2">
        <CampoCodigo
          valor={m.historico}
          onChange={(v) => onEditar(m.id, { historico: v })}
          buscar={catalogo.buscarHistorico}
          resolver={catalogo.resolverHistorico}
          placeholder="Histórico"
          titulo={hist?.descricao}
          className="input py-1 text-sm"
        />
        <div className="mt-0.5 truncate text-xs text-slate-500" title={hist?.descricao}>
          {hist?.descricao ?? ' '}
        </div>
      </td>
      <td className="px-2 py-2">
        <CampoTexto valor={m.complemento} onChange={(v) => onEditar(m.id, { complemento: v })} />
        {m.tem_nf && m.nf_numero && <div className="mt-0.5 truncate text-xs text-slate-500">→ {complementoFinal(m)}</div>}
      </td>
      <td className="px-2 py-2">
        <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
          <input type="checkbox" className="h-4 w-4 cursor-pointer" checked={m.tem_nf} onChange={(e) => onEditar(m.id, { tem_nf: e.target.checked })} /> Tem NF
        </label>
        {m.tem_nf && (
          <CampoTexto valor={m.nf_numero} onChange={(v) => onEditar(m.id, { nf_numero: v })} placeholder="Nº da NF" className={`mt-1 ${!m.nf_numero.trim() ? 'border-amber-300 bg-amber-50/50' : ''}`} />
        )}
      </td>
      <td className="px-2 py-2 text-xs whitespace-nowrap text-slate-600 tabular-nums">
        <div>
          D <b>{debito || '—'}</b>
        </div>
        <div>
          C <b>{credito || '—'}</b>
        </div>
      </td>
      <td className="px-2 py-2 text-right whitespace-nowrap">
        {m.desconsiderado ? (
          <span className="mr-1 rounded-full bg-slate-200 px-2 py-0.5 text-[0.6875rem] font-semibold text-slate-600" title="Lançado de outra forma no sistema contábil: conta no saldo, mas não é exportado">
            Desconsiderado
          </span>
        ) : m.exportado_em ? (
          <span className="mr-1 rounded-full bg-slate-200 px-2 py-0.5 text-[0.6875rem] font-semibold text-slate-600" title={`Exportado em ${new Date(m.exportado_em).toLocaleString('pt-BR')}`}>
            Exportado
          </span>
        ) : pend.length ? (
          <span className="mr-1 text-amber-500" title={`Pendente: ${pend.join(', ')}`}>
            <AlertTriangle className="inline h-4 w-4" />
          </span>
        ) : (
          <span className="mr-1 text-emerald-500" title="Pronto para exportar">
            <CheckCircle2 className="inline h-4 w-4" />
          </span>
        )}
        <button className="icon-btn" title={m.natureza === 'D' ? 'Baixar pagamento em nota de entrada / serviço tomado' : 'Baixar recebimento em nota de serviço prestado / venda'} onClick={() => onBaixa(m)}>
          <Receipt className="h-4 w-4" />
        </button>
        <button className="icon-btn" title="Criar lançamento padrão a partir deste movimento" onClick={() => onNovaRegra(m)}>
          <Sparkles className="h-4 w-4" />
        </button>
        <button
          className={`icon-btn ${m.desconsiderado ? 'text-brand-600' : ''}`}
          title={m.desconsiderado ? 'Voltar a considerar este movimento (exportar e classificar)' : 'Desconsiderar: já lançado de outra forma no sistema contábil. Continua no saldo, mas não é exportado nem fica sem conta'}
          onClick={() => onEditar(m.id, { desconsiderado: !m.desconsiderado })}
        >
          {m.desconsiderado ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
        </button>
      </td>
    </tr>
  )
})

/** Texto que só grava ao sair do campo (ou Enter), para não salvar a cada tecla. */
function CampoTexto({ valor, onChange, placeholder, className = '' }: { valor: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  const [t, setT] = useState(valor)
  useEffect(() => setT(valor), [valor])
  return (
    <input
      className={`input py-1 text-sm ${className}`}
      value={t}
      placeholder={placeholder}
      onChange={(e) => setT(e.target.value)}
      onBlur={() => t !== valor && onChange(t)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'Escape') setT(valor)
      }}
    />
  )
}

function BarraLote({
  n,
  catalogo,
  onConta,
  onHistorico,
  onNf,
  onDesexportar,
  onDesconsiderar,
  onExcluir,
  onLimpar,
}: {
  n: number
  catalogo: ReturnType<typeof useCatalogo>
  onConta: (c: string) => void
  onHistorico: (h: string) => void
  onNf: (v: boolean) => void
  onDesexportar: () => void
  onDesconsiderar: (v: boolean) => void
  onExcluir: () => void
  onLimpar: () => void
}) {
  const [conta, setConta] = useState('')
  const [hist, setHist] = useState('')
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-brand-100 bg-brand-50/60 px-3 py-2 text-sm">
      <b className="text-brand-800">{n} selecionado(s):</b>
      <div className="w-36">
        <CampoCodigo valor={conta} onChange={setConta} buscar={catalogo.buscarConta} resolver={catalogo.resolverConta} placeholder="Conta" className="input py-1 text-sm" />
      </div>
      <button className="btn-secondary btn-sm" disabled={!conta} onClick={() => onConta(conta)}>
        Aplicar conta
      </button>
      <div className="w-28">
        <CampoCodigo valor={hist} onChange={setHist} buscar={catalogo.buscarHistorico} resolver={catalogo.resolverHistorico} placeholder="Histórico" className="input py-1 text-sm" />
      </div>
      <button className="btn-secondary btn-sm" disabled={!hist} onClick={() => onHistorico(hist)}>
        Aplicar histórico
      </button>
      <button className="btn-secondary btn-sm" onClick={() => onNf(true)}>
        Tem NF
      </button>
      <button className="btn-secondary btn-sm" onClick={() => onNf(false)}>
        Sem NF
      </button>
      <button className="btn-secondary btn-sm" onClick={onDesexportar} title="Para exportar de novo">
        Marcar como não exportado
      </button>
      <button className="btn-secondary btn-sm" onClick={() => onDesconsiderar(true)} title="Já lançados de outra forma no sistema contábil: continuam no saldo, mas não são exportados nem ficam sem conta">
        <EyeOff className="h-4 w-4" /> Desconsiderar
      </button>
      <button className="btn-secondary btn-sm" onClick={() => onDesconsiderar(false)}>
        <Eye className="h-4 w-4" /> Considerar de novo
      </button>
      <button className="btn-danger btn-sm" onClick={onExcluir}>
        <Trash2 className="h-4 w-4" /> Excluir
      </button>
      <button className="ml-auto text-xs font-semibold text-slate-500 hover:underline" onClick={onLimpar}>
        Limpar seleção
      </button>
    </div>
  )
}

function ModalExportar({
  empresa,
  per,
  movs,
  contas,
  contaNome,
  onClose,
  onExportado,
  gravarJa,
}: {
  empresa: Empresa
  per: Periodo
  movs: Movimento[]
  contas: Map<string, ContaBancaria>
  contaNome: string
  onClose: () => void
  onExportado: (ids: string[]) => void
  gravarJa: () => Promise<void>
}) {
  const [soNovos, setSoNovos] = useState(true)
  const [marcar, setMarcar] = useState(true)
  const [gerando, setGerando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const base = movs.filter((m) => !m.desconsiderado && (!soNovos || !m.exportado_em))
  const comPend = base.filter((m) => pendencias(m, contas.get(m.conta_bancaria_id)).length)
  const prontos = base.filter((m) => !pendencias(m, contas.get(m.conta_bancaria_id)).length)
  const total = prontos.reduce((s, m) => s + m.valor, 0)

  async function exportar() {
    setGerando(true)
    setErro(null)
    try {
      await gravarJa()
      const arq = gerarArquivoLancamentos(linhasExportacao(prontos, contas))
      const nome = `Lancamentos - ${String(empresa.codigo).padStart(3, '0')} - ${empresa.razao_social.replace(/[\\/:*?"<>|]/g, '').slice(0, 40)} - ${per.ini} a ${per.fim}.xlsx`
      baixarArquivo(nome, arq, TIPO_XLSX)
      const ids = prontos.map((m) => m.id)
      if (marcar && ids.length) await atualizarMovimentos(ids, { exportado_em: new Date().toISOString() })
      onExportado(marcar ? ids : [])
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
    setGerando(false)
  }

  return (
    <Modal
      title="Exportar lançamentos"
      subtitulo={`${empresa.razao_social} · ${rotuloPeriodo(per)}${contaNome ? ` · ${contaNome}` : ' · todas as contas bancárias'}`}
      onClose={onClose}
      largura="max-w-2xl"
      footer={
        <>
          <button className="btn-secondary btn-sm" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary btn-sm" onClick={exportar} disabled={!prontos.length || gerando}>
            {gerando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Exportar {prontos.length} lançamento(s)
          </button>
        </>
      }
    >
      <div className="space-y-3 rounded-2xl bg-white p-4 text-sm ring-1 ring-slate-200">
        <p className="text-slate-600">
          Gera o Excel no layout de importação de lançamentos simples: aba <b>Lancamentos</b>, colunas <b>Data, Conta, Valor, Debito, Credito, Historico, SCP, Departamento, Documento, CNPJ</b>{' '}
          (Conta = complemento do histórico; Debito/Credito = código reduzido; Historico = código do histórico padrão; Documento e CNPJ sempre vazios; o nº da NF vai no complemento).
        </p>
        <label className="flex items-center gap-2 text-slate-700">
          <input type="checkbox" checked={soNovos} onChange={(e) => setSoNovos(e.target.checked)} /> Só os que ainda não foram exportados
        </label>
        <label className="flex items-center gap-2 text-slate-700">
          <input type="checkbox" checked={marcar} onChange={(e) => setMarcar(e.target.checked)} /> Marcar como exportados depois de gerar o arquivo
        </label>
        <div className="rounded-xl bg-slate-50 px-4 py-3">
          <div>
            <b className="text-emerald-700">{prontos.length}</b> lançamento(s) prontos, total {fmtMoeda(total)}
          </div>
          {comPend.length > 0 && (
            <div className="mt-1 text-amber-700">
              <AlertTriangle className="mr-1 inline h-4 w-4" />
              {comPend.length} movimento(s) com pendência ficam de fora (sem conta, sem histórico, conta do banco não cadastrada ou "Tem NF" sem número).
            </div>
          )}
        </div>
        {erro && <p className="text-rose-600">{erro}</p>}
      </div>
    </Modal>
  )
}

