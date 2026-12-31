import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  AlertTriangle,
  Ban,
  BookOpen,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  FileSpreadsheet,
  FileUp,
  Handshake,
  History,
  House,
  LineChart,
  ListChecks,
  LogOut,
  Mail,
  PauseCircle,
  Pencil,
  Search,
  Settings,
  TrendingUp,
  Undo2,
  Wallet,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Link } from '../../lib/rotas'
import { comRetentativa } from '../../lib/retentar'
import { formatarData } from '../../lib/format'
import { baixarArquivo, gerarXlsx, gerarXlsxAbas, TIPO_XLSX, type ValorCelula } from '../../lib/planilha'
import { CampoMes } from '../../components/CampoData'
import { Select } from '../../components/ui'
import { BarrasAgrupadas, Legenda } from '../../tributario/components/graficos'
import {
  SITUACOES,
  chaveMensal,
  hojeIso,
  inadimplentes,
  linhaDoMes,
  honorarioDoMes,
  type Inadimplente,
  parceiroDoMes,
  mesDe,
  mesHoje,
  mesesEntre,
  montarCondicoes,
  resumoDoMes,
  somarMes,
  type ClienteHon,
  type ConfigHon,
  type HonorarioBase,
  type Linha,
  type Mensal,
  type InadImportada,
  type PeriodoParceiro,
  type CondicaoCliente,
  type PlanoParceiro,
  type Situacao,
  emAtraso,
  suspensoNoMes,
  sugestoesSuspensao,
} from './calculo'
import { DetalharCondicoes, type ItemParceiro } from './Condicoes'
import { AjustarValor, AlterarVencimento, ConfigHonorarios, MarcarPerda, MarcarRecebido } from './Modais'
import { mesCurto, nomeMes, salvarMensal, valorTexto } from './util'
import { ImportarExtrato } from './ImportarExtrato'
import { ImportarInadimplencia } from './ImportarInadimplencia'
import { MesesAnteriores } from './MesesAnteriores'
import { mensagemSuspensao } from './mensagem'
import { AcoesDoMes, EnviarComunicado, SuspenderCliente } from './InadimplenteModais'
import { montarEstado, novoInicio } from './anteriores'
import { ReajusteMassa } from './ReajusteMassa'
import { ReceberLote } from './ReceberLote'
import { MensalidadesParceiro, PeriodosParceiro } from './Parceiros'
import { marcarSemHonorario } from '../acoes'
import { NomeFerramenta } from '../../portal/NomeFerramenta'

type Aba = 'mes' | 'suspensos' | 'inadimplentes' | 'evolucao'

const SERIES = [
  { id: 'previsto', label: 'Honorário total (a receber)', cor: '#6366f1' },
  { id: 'recebido', label: 'Recebido', cor: '#10b981' },
]

export function Honorarios({ session }: { session: Session }) {
  // Aba e mês ficam guardados na aba do navegador: o F5 volta para onde estava (uma aba nova começa no mês atual)
  const [aba, setAba] = useState<Aba>(() => {
    const a = sessionStorage.getItem('hon.aba')
    return a === 'suspensos' || a === 'inadimplentes' || a === 'evolucao' ? a : 'mes'
  })
  const [mes, setMes] = useState(() => {
    const m = sessionStorage.getItem('hon.mes')
    return m && /^\d{4}-\d{2}$/.test(m) ? m : mesHoje()
  })
  useEffect(() => {
    sessionStorage.setItem('hon.mes', mes)
    sessionStorage.setItem('hon.aba', aba)
  }, [mes, aba])
  const [cfg, setCfg] = useState<ConfigHon>({
    inicio: '2026-10-01',
    dia_vencimento: 10,
    vence_mes_seguinte: false,
    tarifa_boleto: 0,
    inadimplencia_desde: '2026-11-01',
  })
  /** Ativos e inativos: o inativo entra no controle até o mês da baixa */
  const [todosClientes, setClientes] = useState<ClienteHon[]>([])
  const clientes = useMemo(() => todosClientes.filter((c) => c.status !== 'encerrado'), [todosClientes])
  const [hons, setHons] = useState<HonorarioBase[]>([])
  const [mensais, setMensais] = useState<Map<string, Mensal>>(new Map())
  const [periodos, setPeriodos] = useState<PeriodoParceiro[]>([])
  const [planos, setPlanos] = useState<PlanoParceiro[]>([])
  const [condicoes, setCondicoes] = useState<CondicaoCliente[]>([])
  const [detalhando, setDetalhando] = useState(false)
  const [importadasTodas, setImportadas] = useState<InadImportada[]>([])
  const [importandoInad, setImportandoInad] = useState(false)
  const [parceiros, setParceiros] = useState<{ id: string; nome: string }[]>([])
  const [verParceiro, setVerParceiro] = useState<string | null>(null)
  const [periodosAbertos, setPeriodosAbertos] = useState<{ cliente?: string } | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState('')
  /** Tira da lista os meses de responsabilidade do parceiro (soma com o filtro de situação) */
  const [semParceiro, setSemParceiro] = useState(false)
  // Avisos (sem honorário, inativos sem baixa...) ficam ocultos até clicar no botão "Avisos"
  const [verAvisos, setVerAvisos] = useState(() => localStorage.getItem('hon.verAvisos') === '1')
  const alternarAvisos = () =>
    setVerAvisos((v) => {
      localStorage.setItem('hon.verAvisos', v ? '0' : '1')
      return !v
    })
  const [selecao, setSelecao] = useState<Set<string>>(new Set())
  const [recebendo, setRecebendo] = useState<Linha[] | null>(null)
  const [recebendoLote, setRecebendoLote] = useState(false)
  const [perdendo, setPerdendo] = useState<Linha[] | null>(null)
  /** Inadimplentes: mês clicado, cliente a suspender/inativar e comunicado por e-mail */
  const [mesInad, setMesInad] = useState<Linha | null>(null)
  const [suspendendo, setSuspendendo] = useState<ClienteHon | null>(null)
  const [comunicando, setComunicando] = useState<Inadimplente | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  /** Último comunicado de suspensão enviado por e-mail a cada cliente */
  const [comunicados, setComunicados] = useState<Map<string, string>>(new Map())
  const [ajustando, setAjustando] = useState<Linha | null>(null)
  const [importando, setImportando] = useState(false)
  const [informandoAnteriores, setInformandoAnteriores] = useState(false)
  const [configurando, setConfigurando] = useState(false)
  const [verSemHonorario, setVerSemHonorario] = useState(false)
  const [reajustando, setReajustando] = useState(false)
  const [vencendo, setVencendo] = useState<Linha | null>(null)

  const carregar = useCallback(async () => {
    // Em páginas de 1000 (limite do servidor): com os meses anteriores a tabela passa disso
    const todosMensais = async () => {
      const r: Mensal[] = []
      for (let de = 0; ; de += 1000) {
        const { data, error } = await supabase.from('adm_hon_mensal').select('*').order('cliente_id').order('competencia').range(de, de + 999)
        if (error) return { data: null, error }
        r.push(...((data as Mensal[]) ?? []))
        if (!data || data.length < 1000) return { data: r, error: null }
      }
    }
    const [c, cl, h, m, pp, pa, ii, pl, co] = await comRetentativa(() =>
      Promise.all([
        supabase.from('adm_hon_config').select('inicio, dia_vencimento, vence_mes_seguinte, tarifa_boleto, inadimplencia_desde').eq('id', 1).maybeSingle(),
        supabase
          .from('adm_clientes')
          .select(
            'id, codigo, razao_social, nome_fantasia, cnpj, responsavel, status, data_abertura, parceiro_id, data_inicio_servicos, carencia_meses, sem_honorario, sem_honorario_motivo, suspenso_em, suspenso_motivo, data_encerramento, email',
          )
          .order('codigo'),
        supabase.from('adm_honorarios').select('cliente_id, valor, vigencia_inicio, vigencia_fim, dia_vencimento'),
        todosMensais(),
        supabase.from('adm_hon_parceiro').select('id, cliente_id, parceiro_id, inicio, meses, observacao'),
        supabase.from('soc_parceiros').select('id, nome').order('nome'),
        supabase.from('adm_hon_inad_importada').select('id, cliente_id, vencimento, competencia, valor, descricao').is('recebido_em', null).range(0, 9999),
        supabase.from('adm_hon_plano').select('id, parceiro_id, nome, meses, ativo').order('meses'),
        supabase.from('adm_hon_condicao').select('cliente_id, plano_id, observacao').range(0, 9999),
      ]),
    )
    const falha = c.error ?? cl.error ?? h.error ?? m.error ?? pp.error ?? pa.error ?? ii.error ?? pl.error ?? co.error
    if (falha) setErro(falha.message)
    if (c.data) setCfg(c.data as ConfigHon)
    setClientes((cl.data as ClienteHon[]) ?? [])
    setHons((h.data as HonorarioBase[]) ?? [])
    setMensais(new Map(((m.data as Mensal[]) ?? []).map((x) => [chaveMensal(x.cliente_id, mesDe(x.competencia)), x])))
    setPeriodos((pp.data as PeriodoParceiro[]) ?? [])
    setParceiros((pa.data as { id: string; nome: string }[]) ?? [])
    setImportadas((ii.data as InadImportada[]) ?? [])
    setPlanos((pl.data as PlanoParceiro[]) ?? [])
    setCondicoes((co.data as CondicaoCliente[]) ?? [])
    // Só informativo: se falhar, o controle continua funcionando
    const { data: env } = await supabase.from('adm_hon_comunicados').select('cliente_id, enviado_em').order('enviado_em')
    setComunicados(new Map(((env as { cliente_id: string; enviado_em: string }[]) ?? []).map((x) => [x.cliente_id, x.enviado_em])))
  }, [])

  useEffect(() => {
    carregar().finally(() => setCarregando(false))
  }, [carregar])

  const hoje = hojeIso()
  const desdeInad = cfg.inadimplencia_desde ?? '2026-11-01'
  // Planilha do sistema só vale antes da inadimplência automática (que recua quando se informam meses anteriores)
  const importadas = useMemo(
    () => importadasTodas.filter((x) => !(x.competencia ?? x.vencimento) || mesDe((x.competencia ?? x.vencimento)!) < mesDe(desdeInad)),
    [importadasTodas, desdeInad],
  )
  const inicio = mesDe(cfg.inicio)
  const ultimo = mesHoje() > mes ? mesHoje() : mes
  // Mês escolhido antes do início do controle: as linhas são calculadas desde ele (com as mesmas regras),
  // mas só entram na inadimplência e na evolução depois de "Incluir no controle"
  const primeiroMes = mes < inicio ? mes : inicio
  const mesMinimo = somarMes(mesHoje(), -36)
  const honsPorCliente = useMemo(() => {
    const m = new Map<string, HonorarioBase[]>()
    for (const h of hons) m.set(h.cliente_id, [...(m.get(h.cliente_id) ?? []), h])
    return m
  }, [hons])

  const nomesParceiros = useMemo(() => new Map(parceiros.map((p) => [p.id, p.nome])), [parceiros])
  // Períodos pagos pelo parceiro (cadastrados à mão + os dos planos) e a condição de início de cada cliente
  const { periodos: periodosPorCliente, porCliente: condPorCliente } = useMemo(
    () => montarCondicoes(todosClientes, condicoes, planos, periodos),
    [todosClientes, condicoes, planos, periodos],
  )

  // Situação de cada cliente/mês pelas regras (parceiro, dia 20, suspensão), para informar meses anteriores
  const estadoDoMes = useMemo(
    () =>
      montarEstado({
        clientes: new Map(todosClientes.map((c) => [c.id, c])),
        hons: honsPorCliente,
        mensais,
        periodos: periodosPorCliente,
        condicoes: condPorCliente,
        nomesParceiros,
        cfg,
        hoje,
      }),
    [todosClientes, honsPorCliente, mensais, periodosPorCliente, condPorCliente, nomesParceiros, cfg, hoje],
  )

  // Todas as linhas do início do controle até o mês atual (ou o mês escolhido, se for depois).
  // Suspenso: a partir do mês da suspensão não cobra (vai para "pausadas"), salvo mês já recebido;
  // ao reativar, a suspensão some e esses meses voltam a ser cobrados.
  const { todas, pausadas } = useMemo(() => {
    const r: Linha[] = []
    const p: Linha[] = []
    for (const m of mesesEntre(primeiroMes, ultimo))
      for (const c of todosClientes) {
        const par = parceiroDoMes(periodosPorCliente.get(c.id) ?? [], m, nomesParceiros)
        const l = linhaDoMes(c, honsPorCliente.get(c.id) ?? [], mensais.get(chaveMensal(c.id, m)) ?? null, m, cfg, hoje, par, condPorCliente.get(c.id))
        if (!l) continue
        if (suspensoNoMes(c, m) && !l.mensal?.recebido_em) p.push(l)
        else r.push(l)
      }
    return { todas: r, pausadas: p }
  }, [primeiroMes, ultimo, todosClientes, honsPorCliente, mensais, cfg, hoje, periodosPorCliente, nomesParceiros, condPorCliente])

  /** Mensalidades que o parceiro deve pagar nos meses pedidos (também meses futuros), para o relatório do boleto. */
  const itensParceiro = useCallback(
    (parceiroId: string, meses: string[]) => {
      const r: ItemParceiro[] = []
      for (const m of meses)
        for (const c of todosClientes) {
          const par = parceiroDoMes(periodosPorCliente.get(c.id) ?? [], m, nomesParceiros)
          if (!par || par.parceiroId !== parceiroId) continue
          const mensal = mensais.get(chaveMensal(c.id, m)) ?? null
          const l = linhaDoMes(c, honsPorCliente.get(c.id) ?? [], mensal, m, cfg, hoje, par, condPorCliente.get(c.id))
          const sem = !!l && l.valor === 0 && !l.mensal?.recebido_em
          r.push({
            mes: m,
            cliente: c,
            parcela: par.parcela,
            total: par.total,
            valor: l ? l.valor : null,
            situacao: !l ? 'Sem honorário' : sem ? 'Sem mensalidade' : SITUACOES[l.situacao].label,
            recebidoEm: l?.mensal?.recebido_em ?? null,
          })
        }
      return r
    },
    [todosClientes, periodosPorCliente, nomesParceiros, mensais, honsPorCliente, cfg, hoje, condPorCliente],
  )

  // Mensalidades do mês pagas por parceiro (um botão por parceiro)
  const porParceiro = useMemo(() => {
    const m = new Map<string, { nome: string; linhas: Linha[] }>()
    for (const l of todas)
      if (l.competencia === mes && l.parceiro) {
        const g = m.get(l.parceiro.parceiroId) ?? { nome: l.parceiro.nome, linhas: [] }
        g.linhas.push(l)
        m.set(l.parceiro.parceiroId, g)
      }
    return [...m.entries()].map(([id, g]) => ({
      id,
      ...g,
      total: g.linhas.reduce((s, l) => s + l.valor, 0),
      aberto: g.linhas.reduce((s, l) => s + l.aberto, 0),
    }))
  }, [todas, mes])

  // Parceiros com mensalidades vencidas e não recebidas
  const parceirosAtraso = useMemo(() => {
    const m = new Map<string, { nome: string; linhas: Linha[] }>()
    for (const l of todas)
      if (l.parceiro && l.aberto > 0 && l.vencimento < hoje && l.competencia >= desdeInad.slice(0, 7)) {
        const g = m.get(l.parceiro.parceiroId) ?? { nome: l.parceiro.nome, linhas: [] }
        g.linhas.push(l)
        m.set(l.parceiro.parceiroId, g)
      }
    return [...m.values()].map((g) => ({ ...g, total: g.linhas.reduce((s, l) => s + l.aberto, 0) }))
  }, [todas, hoje, desdeInad])

  // Clientes suspensos continuam no controle, mas em aba própria (fora dos totais de "Honorários do mês")
  const doMes = useMemo(() => todas.filter((l) => l.competencia === mes), [todas, mes])
  const resumo = useMemo(() => resumoDoMes(todas, mes, hoje), [todas, mes, hoje])
  // Subtotais do mês por responsável pela mensalidade
  const subtotais = useMemo(() => {
    const doCliente = doMes.filter((l) => !l.parceiro)
    const doParceiro = doMes.filter((l) => l.parceiro)
    return [
      { rotulo: 'Responsabilidade do cliente', ls: doCliente, cor: 'text-slate-800' },
      { rotulo: 'Responsabilidade do parceiro', ls: doParceiro, cor: 'text-violet-800' },
    ].map((x) => ({
      ...x,
      r: resumoDoMes(x.ls, mes, hoje),
      n: x.ls.filter((l) => l.valor > 0).length,
      nAberto: x.ls.filter((l) => l.aberto > 0).length,
    }))
  }, [doMes, mes, hoje])
  // Aba Suspensos: o que volta a ser cobrado se reativar (meses desde a suspensão) e o que já devia antes
  const suspensos = useMemo(
    () =>
      clientes
        .filter((c) => c.suspenso_em)
        .map((c) => {
          const meses = pausadas.filter((l) => l.cliente.id === c.id)
          return {
            c,
            meses,
            aCobrar: meses.reduce((s, l) => s + l.aberto, 0),
            antes: todas.filter((l) => l.cliente.id === c.id && l.aberto > 0 && l.vencimento < hoje).reduce((s, l) => s + l.aberto, 0),
            vigente: honorarioDoMes(honsPorCliente.get(c.id) ?? [], mesHoje()),
          }
        })
        .sort((a, b) => a.c.codigo - b.c.codigo),
    [clientes, pausadas, todas, hoje, honsPorCliente],
  )
  const nSuspensos = suspensos.length
  // Ativos e inativos com baixa dentro do período do controle (inativo entra até o mês da baixa)
  const noPeriodo = useMemo(
    () => todosClientes.filter((c) => c.status !== 'encerrado' || (!!c.data_encerramento && mesDe(c.data_encerramento) >= inicio)),
    [todosClientes, inicio],
  )
  const semHonorario = useMemo(() => noPeriodo.filter((c) => !(honsPorCliente.get(c.id) ?? []).length && !c.sem_honorario), [noPeriodo, honsPorCliente])
  const confirmadosSem = useMemo(() => noPeriodo.filter((c) => !(honsPorCliente.get(c.id) ?? []).length && c.sem_honorario), [noPeriodo, honsPorCliente])
  // Inativo sem data de baixa: o controle não sabe até quando cobrar, então fica fora
  const inativosSemBaixa = useMemo(() => todosClientes.filter((c) => c.status === 'encerrado' && !c.data_encerramento && !c.sem_honorario), [todosClientes])
  const [verSemBaixa, setVerSemBaixa] = useState(false)
  const nAvisos = semHonorario.length + inativosSemBaixa.length

  /** Recua o início do controle (e da inadimplência automática) para o mês escolhido. */
  async function incluirNoControle(m: string) {
    const ini = novoInicio([m], cfg.inicio, desdeInad)
    if (!ini) return
    const ok = confirm(
      `Incluir ${nomeMes(m)} no Controle de Honorários?\n\n` +
        `O controle passa a começar em ${nomeMes(m)} para todos os clientes com honorário na Base. ` +
        (ini.inadimplencia_desde
          ? `Os meses em aberto desde ${nomeMes(m)} entram na lista de Inadimplentes, e a planilha importada do sistema deixa de valer para esses meses.`
          : ''),
    )
    if (!ok) return
    const { error } = await supabase
      .from('adm_hon_config')
      .update({ ...ini, updated_at: new Date().toISOString() })
      .eq('id', 1)
    if (error) return setErro(error.message)
    carregar()
  }

  async function confirmarSem(c: ClienteHon, sem: boolean) {
    let motivo: string | null = null
    if (sem) {
      const r = prompt(`Confirmar que ${c.razao_social} não terá honorário?\n\nMotivo (opcional):`, '')
      if (r === null) return
      motivo = r
    }
    const msg = await marcarSemHonorario(c.id, sem, motivo)
    if (msg) setErro(msg)
    carregar()
  }
  // Inadimplência automática só a partir da competência configurada; antes disso, a planilha importada do sistema
  // "Considerar as perdas?": os meses lançados como perda também aparecem nos Inadimplentes
  const [considerarPerdas, setConsiderarPerdas] = useState(() => localStorage.getItem('hon.inadPerdas') === '1')
  const alternarPerdas = (v: boolean) => {
    localStorage.setItem('hon.inadPerdas', v ? '1' : '0')
    setConsiderarPerdas(v)
  }
  // "Considerar mês atual?": sem marcar, o mês em que estamos não aparece nos Inadimplentes
  const [considerarMesAtual, setConsiderarMesAtual] = useState(() => localStorage.getItem('hon.inadMesAtual') === '1')
  const alternarMesAtual = (v: boolean) => {
    localStorage.setItem('hon.inadMesAtual', v ? '1' : '0')
    setConsiderarMesAtual(v)
  }
  const linhasInad = useMemo(() => (considerarMesAtual ? todas : todas.filter((l) => l.competencia < mesHoje())), [todas, considerarMesAtual])
  const listaInad = useMemo(() => inadimplentes(linhasInad, hoje, desdeInad, considerarPerdas), [linhasInad, hoje, desdeInad, considerarPerdas])
  const desconsideradas = useMemo(
    () =>
      linhasInad
        .filter((l) => l.mensal?.inad_desconsiderada_em && emAtraso(l, hoje) && !l.parceiro)
        .sort((a, b) => a.cliente.codigo - b.cliente.codigo || a.competencia.localeCompare(b.competencia)),
    [linhasInad, hoje],
  )
  const perdaInad = listaInad.reduce((s, i) => s + i.perda, 0)
  // Sem "Considerar as perdas?", as perdas dos suspensos aparecem na lista, mas não somam no total em atraso
  const totalAuto = listaInad.reduce((s, i) => s + i.total, 0) - (considerarPerdas ? 0 : perdaInad)
  const porIdCliente = useMemo(() => new Map(clientes.map((c) => [c.id, c])), [clientes])
  const importadasPorCliente = useMemo(() => {
    const m = new Map<string, InadImportada[]>()
    for (const x of importadas) m.set(x.cliente_id, [...(m.get(x.cliente_id) ?? []), x])
    return [...m.entries()]
      .map(([id, ls]) => ({
        id,
        ls: ls.sort((a, b) => (a.vencimento ?? a.competencia ?? '').localeCompare(b.vencimento ?? b.competencia ?? '')),
        total: ls.reduce((s, x) => s + Number(x.valor), 0),
      }))
      .sort((a, b) => b.total - a.total)
  }, [importadas])
  const totalImportado = importadas.reduce((s, x) => s + Number(x.valor), 0)
  // Data da suspensão: último dia do segundo mês seguido em atraso (o mês atual não conta)
  const sugestoes = useMemo(() => sugestoesSuspensao(listaInad, importadas, mesHoje()), [listaInad, importadas])
  const botaoSuspender = (c: ClienteHon | undefined) => {
    if (!c || c.suspenso_em || c.status === 'encerrado') return null
    const s = sugestoes.get(c.id)
    return (
      <button
        className="btn-secondary btn-sm whitespace-nowrap hover:text-orange-700"
        title={s ? `Data sugerida: ${formatarData(s.data)} (fim do segundo mês seguido em atraso)` : 'Suspender ou inativar na Base de Clientes'}
        onClick={() => setSuspendendo(c)}
      >
        <PauseCircle className="h-3.5 w-3.5" />
        Suspender/Inativar
      </button>
    )
  }
  async function voltarAConsiderar(l: Linha) {
    if (!confirm(`Voltar a considerar ${nomeMes(l.competencia)} de ${l.cliente.razao_social} na inadimplência?`)) return
    const { error } = await salvarMensal(l.cliente.id, l.competencia, { inad_desconsiderada_em: null, inad_desconsiderada_motivo: null })
    if (error) setErro(error.message)
    carregar()
  }
  const totalInad = totalAuto + totalImportado
  const [copiada, setCopiada] = useState<string | null>(null)
  /** Data na mensagem: a da suspensão já feita, a do segundo mês seguido em atraso ou, sem ela, hoje. */
  const mensagemDe = (i: Inadimplente) => {
    const h = honorarioDoMes(honsPorCliente.get(i.cliente.id) ?? [], mesHoje())
    return mensagemSuspensao(i, h ? Number(h.valor) : null, i.cliente.suspenso_em?.slice(0, 10) ?? sugestoes.get(i.cliente.id)?.data ?? hoje)
  }
  async function copiarMensagem(i: Inadimplente) {
    const texto = mensagemDe(i)
    try {
      await navigator.clipboard.writeText(texto)
      setCopiada(i.cliente.id)
      setTimeout(() => setCopiada((c) => (c === i.cliente.id ? null : c)), 2500)
    } catch {
      prompt('Copie a mensagem (Ctrl+C):', texto)
    }
  }
  const honorarioNoMes = useCallback(
    (clienteId: string, m: string) => {
      const h = honorarioDoMes(honsPorCliente.get(clienteId) ?? [], m)
      return h ? Number(h.valor) : null
    },
    [honsPorCliente],
  )

  async function baixarImportada(x: InadImportada) {
    const c = porIdCliente.get(x.cliente_id)
    const r = prompt(`Data do recebimento de ${valorTexto(Number(x.valor))} (${c?.razao_social ?? 'cliente'}) — DD/MM/AAAA:`, formatarData(hoje))
    if (r === null) return
    const m = r.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
    if (!m) return setErro('Data inválida. Use DD/MM/AAAA.')
    const { error } = await supabase
      .from('adm_hon_inad_importada')
      .update({ recebido_em: `${m[3]}-${m[2]}-${m[1]}` })
      .eq('id', x.id)
    if (error) setErro(error.message)
    carregar()
  }
  const evolucao = useMemo(() => mesesEntre(inicio, mesHoje()).map((m) => resumoDoMes(todas, m, hoje)), [todas, inicio, hoje])
  const usados = useMemo(() => new Set([...mensais.values()].map((m) => m.extrato_id).filter((x): x is string => !!x)), [mensais])
  const abertos = useMemo(() => todas.filter((l) => l.aberto > 0), [todas])
  const recebidosLinhas = useMemo(() => todas.filter((l) => !!l.mensal?.recebido_em), [todas])

  const linhas = useMemo(() => {
    const t = busca.trim().toLowerCase()
    const dig = t.replace(/\D/g, '')
    return doMes.filter((l) => {
      if (semParceiro && l.parceiro) return false
      if (filtro === 'aberto' && l.aberto <= 0) return false
      if (filtro === 'ajustado' && !l.ajustado) return false
      if (filtro && filtro !== 'aberto' && filtro !== 'ajustado' && l.situacao !== filtro) return false
      if (!t) return true
      const c = l.cliente
      return c.razao_social.toLowerCase().includes(t) || String(c.codigo).padStart(3, '0').includes(t) || (dig.length >= 3 && (c.cnpj ?? '').includes(dig))
    })
  }, [doMes, busca, filtro, semParceiro])

  const pct = resumo.previsto ? Math.round((resumo.recebido / resumo.previsto) * 100) : 0
  const selecionadas = linhas.filter((l) => selecao.has(l.cliente.id) && l.aberto > 0 && !l.mensal?.recebido_em)
  // Recebidos selecionados: dá para desfazer em lote (corrigir data ou valor lançados errado)
  const selRecebidas = linhas.filter((l) => selecao.has(l.cliente.id) && !!l.mensal?.recebido_em)

  /** Mês "sem mensalidade": valor zerado, ninguém paga (nem parceiro, nem cliente) e não entra em inadimplência. */
  const semMensalidade = (l: Linha) => l.valor === 0 && !l.mensal?.recebido_em && !!l.mensal?.motivo_ajuste?.startsWith('Sem mensalidade')

  async function alternarSemMensalidade(l: Linha) {
    const sem = !semMensalidade(l)
    const quem = l.parceiro ? `O parceiro ${l.parceiro.nome} não paga e o cliente não é cobrado.` : 'O cliente não é cobrado.'
    if (sem && !confirm(`Não considerar a mensalidade de ${l.cliente.razao_social} em ${nomeMes(l.competencia)}?\n${quem}`)) return
    const { error } = await salvarMensal(
      l.cliente.id,
      l.competencia,
      sem
        ? { valor_ajustado: 0, motivo_ajuste: l.parceiro ? `Sem mensalidade - ${l.parceiro.nome}` : 'Sem mensalidade no mês' }
        : { valor_ajustado: null, motivo_ajuste: null },
    )
    if (error) setErro(error.message)
    carregar()
  }

  async function desfazer(l: Linha) {
    if (!confirm(`Desfazer o recebimento de ${l.cliente.razao_social} (${nomeMes(l.competencia)})?`)) return
    const { error } = await salvarMensal(l.cliente.id, l.competencia, {
      recebido_em: null,
      valor_recebido: null,
      origem: null,
      extrato_id: null,
      extrato_descricao: null,
    })
    if (error) setErro(error.message)
    carregar()
  }

  async function desfazerLote(ls: Linha[]) {
    if (!confirm(`Desfazer o recebimento de ${ls.length} honorário(s) de ${nomeMes(mes)}? Eles voltam a ficar em aberto.`)) return
    const r = await Promise.all(
      ls.map((l) =>
        salvarMensal(l.cliente.id, l.competencia, { recebido_em: null, valor_recebido: null, origem: null, extrato_id: null, extrato_descricao: null }).then(
          (x) => ({ l, error: x.error }),
        ),
      ),
    )
    const falhas = r.filter((x) => x.error)
    if (falhas.length) setErro(`Não foi possível desfazer: ${falhas.map((x) => `${x.l.cliente.razao_social} (${x.error!.message})`).join('; ')}`)
    setSelecao(new Set())
    carregar()
  }

  async function desfazerPerda(l: Linha) {
    if (!confirm(`Desfazer a perda de ${l.cliente.razao_social} (${nomeMes(l.competencia)})? O valor volta a ficar em aberto.`)) return
    const { error } = await salvarMensal(l.cliente.id, l.competencia, { perda_em: null, perda_motivo: null })
    if (error) setErro(error.message)
    carregar()
  }

  function exportarMes() {
    const dados: ValorCelula[][] = linhas.map((l) => [
      String(l.cliente.codigo).padStart(3, '0'),
      l.cliente.razao_social,
      l.cliente.data_abertura ? { valor: formatarData(l.cliente.data_abertura), destaque: 'negrito' as const } : '',
      l.base,
      l.valor,
      [l.ajustado ? (l.mensal?.motivo_ajuste ?? 'Ajustado') : '', l.parceiro ? `Pago por ${l.parceiro.nome} (${l.parceiro.parcela}/${l.parceiro.total})` : '']
        .filter(Boolean)
        .join(' · '),
      l.vencimento,
      SITUACOES[l.situacao].label,
      l.mensal?.recebido_em ?? null,
      l.recebido || null,
      l.aberto || null,
    ])
    const arq = gerarXlsx({
      aba: `Honorários ${mes}`,
      colunas: [
        { titulo: 'Cód.', largura: 7 },
        { titulo: 'Razão social', largura: 42 },
        { titulo: 'Data de abertura', largura: 14 },
        { titulo: 'Honorário da base', tipo: 'moeda', largura: 16 },
        { titulo: 'Valor do mês', tipo: 'moeda', largura: 14 },
        { titulo: 'Ajuste / observação', largura: 28 },
        { titulo: 'Vencimento', tipo: 'data', largura: 12 },
        { titulo: 'Situação', largura: 16 },
        { titulo: 'Recebido em', tipo: 'data', largura: 12 },
        { titulo: 'Valor recebido', tipo: 'moeda', largura: 14 },
        { titulo: 'Em aberto', tipo: 'moeda', largura: 14 },
      ],
      linhas: dados,
    })
    baixarArquivo(`honorarios-${mes}.xlsx`, arq as Uint8Array<ArrayBuffer>, TIPO_XLSX)
  }

  function exportarInad() {
    const arq = gerarXlsxAbas([
      {
        aba: 'Inadimplentes',
        colunas: [
          { titulo: 'Cód.', largura: 7 },
          { titulo: 'Razão social', largura: 42 },
          { titulo: 'Responsável legal', largura: 30 },
          { titulo: 'Meses em atraso', largura: 30 },
          { titulo: 'Vencimento mais antigo', tipo: 'data', largura: 14 },
          { titulo: 'Qtd. de meses', tipo: 'numero', largura: 10 },
          { titulo: 'Total em aberto', tipo: 'moeda', largura: 16 },
        ],
        linhas: listaInad.map((i) => [
          String(i.cliente.codigo).padStart(3, '0'),
          i.cliente.razao_social,
          i.cliente.responsavel,
          i.linhas.map((l) => mesCurto(l.competencia) + (l.situacao === 'perda' ? ' (perda)' : '')).join(', '),
          i.maisAntigo,
          i.linhas.length,
          { valor: i.total, destaque: 'negativo' },
        ]),
      },
      {
        aba: 'Até out-26 (sistema)',
        colunas: [
          { titulo: 'Cód.', largura: 7 },
          { titulo: 'Razão social', largura: 42 },
          { titulo: 'Vencimento', tipo: 'data', largura: 12 },
          { titulo: 'Competência', largura: 12 },
          { titulo: 'Valor em aberto', tipo: 'moeda', largura: 16 },
          { titulo: 'Descrição', largura: 40 },
        ],
        linhas: importadas.map((x) => {
          const c = porIdCliente.get(x.cliente_id)
          return [
            c ? String(c.codigo).padStart(3, '0') : '',
            c?.razao_social ?? '(cliente inativo)',
            x.vencimento,
            x.competencia ? mesCurto(x.competencia.slice(0, 7)) : '',
            Number(x.valor),
            x.descricao,
          ]
        }),
      },
    ])
    baixarArquivo(`inadimplentes-${hoje}.xlsx`, arq as Uint8Array<ArrayBuffer>, TIPO_XLSX)
  }

  const kpis = [
    { r: 'Honorário total', v: valorTexto(resumo.previsto), d: `${doMes.filter((l) => l.valor > 0).length} cliente(s) a receber em ${nomeMes(mes)}` },
    { r: 'Recebido', v: valorTexto(resumo.recebido), d: `${pct}% do total`, barra: true, cor: 'text-emerald-700' },
    {
      r: 'Diferença (em aberto)',
      v: valorTexto(resumo.aberto),
      d: resumo.perda > 0 ? `total − recebido − perda (${valorTexto(resumo.perda)})` : 'honorário total − recebido', cor: resumo.aberto > 0 ? 'text-amber-700' : 'text-slate-900' },
    mes < desdeInad.slice(0, 7)
      ? { r: 'Vencido', v: '—', d: `até ${mesCurto(somarMes(desdeInad.slice(0, 7), -1))}: planilha do sistema (aba Inadimplentes)`, cor: 'text-slate-400' }
      : { r: 'Vencido', v: valorTexto(resumo.atrasado), d: 'em aberto com vencimento passado', cor: resumo.atrasado > 0 ? 'text-rose-600' : 'text-slate-900' },
  ]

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
        <div className="relative flex w-full max-w-none flex-wrap items-end justify-between gap-4 px-3 pt-4 pb-8 sm:px-4 md:px-6 lg:px-8">
          <div>
            <p className="text-sm font-medium text-cyan-300">
              <Link para="/" className="hover:underline">
                Página inicial
              </Link>{' '}
              ›{' '}
              <Link para="/d/administrativo" className="hover:underline">
                Administrativo
              </Link>{' '}
              · <NomeFerramenta padrao="Controle de Honorários" />
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl"><NomeFerramenta padrao="Controle de Honorários" /></h1>
            <p className="mt-1 text-sm text-white/60">Honorário mensal de cada cliente ativo, com base no valor cadastrado na Base de Clientes.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-sm bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20" onClick={() => setConfigurando(true)}>
              <Settings className="h-4 w-4" />
              Configurações
            </button>
            <button className="btn btn-sm bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20" onClick={() => setPeriodosAbertos({})}>
              <Handshake className="h-4 w-4" />
              Parceiros
            </button>
            <button className="btn btn-sm bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20" onClick={() => setDetalhando(true)}>
              <ListChecks className="h-4 w-4" />
              Detalhar condições
            </button>
            <button className="btn btn-sm bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20" onClick={() => setReajustando(true)}>
              <TrendingUp className="h-4 w-4" />
              Reajuste em massa
            </button>
            <button
              className="btn btn-sm bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20"
              onClick={() => setRecebendoLote(true)}
              title="Mesma data e mesmo valor para várias empresas"
            >
              <Wallet className="h-4 w-4" />
              Receber em lote
            </button>
            <button
              className="btn btn-sm bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20"
              onClick={() => setInformandoAnteriores(true)}
              title="Faturado e recebido de vários meses de uma vez, pelo relatório do Conta Azul, Razão contábil ou XMLs das NFS-e"
            >
              <BookOpen className="h-4 w-4" />
              Importar Conta Azul / Razão / NFS-e
            </button>
            <button className="btn-primary from-brand-500 to-cyan-500 shadow-cyan-500/30" onClick={() => setImportando(true)}>
              <FileUp className="h-4 w-4" />
              Importar extrato
            </button>
          </div>
        </div>
      </div>

      <main className="w-full max-w-none space-y-5 px-3 py-6 sm:px-4 md:px-6 lg:px-8">
        {erro && (
          <p className="flex items-center justify-between gap-3 rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600">
            {erro}
            <button className="cursor-pointer text-xs underline" onClick={() => setErro(null)}>
              fechar
            </button>
          </p>
        )}

        {aviso && (
          <p className="flex items-center justify-between gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">
            {aviso}
            <button className="cursor-pointer text-xs underline" onClick={() => setAviso(null)}>
              fechar
            </button>
          </p>
        )}

        <div className="flex flex-wrap items-end gap-1 border-b border-slate-200">
          {(
            [
              { id: 'mes', label: 'Honorários do mês', icone: CalendarRange },
              { id: 'suspensos', label: 'Suspensos', icone: PauseCircle, n: nSuspensos },
              { id: 'inadimplentes', label: 'Inadimplentes', icone: AlertTriangle, n: listaInad.length },
              { id: 'evolucao', label: 'Evolução', icone: LineChart },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setAba(t.id)}
              className={`-mb-px flex cursor-pointer items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-bold transition ${aba === t.id ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            >
              <t.icone className="h-4 w-4" />
              {t.label}
              {'n' in t && t.n > 0 && <span className="rounded-md bg-rose-100 px-1.5 text-[0.6875rem] text-rose-700">{t.n}</span>}
            </button>
          ))}
        </div>

        {carregando ? (
          <p className="p-10 text-center text-sm text-slate-400">Carregando...</p>
        ) : aba === 'suspensos' ? (
          <>
            <p className="rounded-2xl bg-orange-50 px-4 py-3 text-sm text-orange-800 ring-1 ring-orange-200">
              Cliente <b>suspenso</b> não gera honorário a partir do mês da suspensão (suspenso no último dia do mês, esse mês ainda é cobrado e para a partir do seguinte). Se for <b>reativado</b> na Base de Clientes, os meses suspensos voltam a
              ser cobrados (ex.: suspenso em julho e reativado em setembro → julho, agosto e setembro entram no controle). Meses anteriores à suspensão
              continuam cobrados normalmente.
            </p>
            {!nSuspensos ? (
              <p className="rounded-2xl bg-white p-10 text-center text-sm text-slate-400 shadow-sm ring-1 ring-slate-200/70">
                Nenhum cliente suspenso no momento.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500 uppercase">
                    <tr>
                      <th className="py-3 pr-2 pl-5">Cliente</th>
                      <th className="px-2 py-3">Suspenso desde</th>
                      <th className="px-2 py-3">Motivo</th>
                      <th className="px-2 py-3 text-right">Honorário</th>
                      <th className="px-2 py-3">Meses suspensos</th>
                      <th className="px-2 py-3 text-right">Volta a cobrar se reativar</th>
                      <th className="py-3 pr-5 pl-2 text-right">Em atraso antes da suspensão</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {suspensos.map(({ c, meses, aCobrar, antes, vigente }) => (
                      <tr key={c.id}>
                        <td className="py-2.5 pr-2 pl-5">
                          <span className="font-mono text-xs text-slate-400">{String(c.codigo).padStart(3, '0')}</span>{' '}
                          <span className="font-semibold text-slate-800">{c.razao_social}</span>
                        </td>
                        <td className="px-2 py-2.5 whitespace-nowrap text-orange-700 tabular-nums">{formatarData(c.suspenso_em!)}</td>
                        <td className="px-2 py-2.5 text-slate-600">{c.suspenso_motivo || '—'}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums">{vigente ? valorTexto(Number(vigente.valor)) : '—'}</td>
                        <td className="px-2 py-2.5 text-xs text-slate-600">
                          {meses.length ? `${meses.length} (${meses.map((l) => mesCurto(l.competencia)).join(', ')})` : '—'}
                        </td>
                        <td className="px-2 py-2.5 text-right font-semibold text-slate-800 tabular-nums">{aCobrar ? valorTexto(aCobrar) : '—'}</td>
                        <td className={`py-2.5 pr-5 pl-2 text-right tabular-nums ${antes ? 'font-semibold text-rose-600' : 'text-slate-400'}`}>
                          {antes ? valorTexto(antes) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 text-sm font-bold">
                    <tr>
                      <td className="py-2.5 pr-2 pl-5" colSpan={5}>
                        {nSuspensos} cliente(s) suspenso(s)
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{valorTexto(suspensos.reduce((s, x) => s + x.aCobrar, 0))}</td>
                      <td className="py-2.5 pr-5 pl-2 text-right text-rose-600 tabular-nums">{valorTexto(suspensos.reduce((s, x) => s + x.antes, 0))}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </>
        ) : aba === 'mes' ? (
          <>
            <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/70">
              <div className="flex items-center gap-1">
                <button
                  className="btn-secondary px-2.5"
                  onClick={() => setMes((m) => somarMes(m, -1))}
                  disabled={mes <= mesMinimo}
                  aria-label="Mês anterior"
                  title="Mês anterior"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <CampoMes value={mes} onChange={(m) => setMes(m < mesMinimo ? mesMinimo : m)} />
                <button className="btn-secondary px-2.5" onClick={() => setMes((m) => somarMes(m, 1))} aria-label="Próximo mês" title="Próximo mês">
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <div className="relative min-w-56 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input className="input pl-10" placeholder="Buscar cliente, código ou CNPJ" value={busca} onChange={(e) => setBusca(e.target.value)} />
              </div>
              <Select
                value={filtro}
                onChange={setFiltro}
                vazio="Todas as situações"
                opcoes={[
                  { value: 'aberto', label: 'Não recebidos (em aberto)' },
                  ...(Object.keys(SITUACOES) as Situacao[]).map((s) => ({ value: s, label: SITUACOES[s].label })),
                  { value: 'ajustado', label: 'Valor ajustado no mês' },
                ]}
                className="input w-auto"
              />
              <button
                className={`btn ${filtro === 'aberto' ? 'bg-amber-500 text-white hover:bg-amber-600' : 'btn-secondary'}`}
                onClick={() => setFiltro((f) => (f === 'aberto' ? '' : 'aberto'))}
                title="Mostrar só os honorários ainda não recebidos (em aberto ou parcial)"
              >
                <Wallet className="h-4 w-4" />
                Só não recebidos
              </button>
              {(porParceiro.length > 0 || semParceiro) && (
                <button
                  className={`btn ${semParceiro ? 'bg-violet-600 text-white hover:bg-violet-700' : 'btn-secondary'}`}
                  onClick={() => setSemParceiro((v) => !v)}
                  aria-pressed={semParceiro}
                  title="Ocultar os honorários de responsabilidade do parceiro, recebidos ou não"
                >
                  <Handshake className="h-4 w-4" />
                  Sem os do parceiro
                </button>
              )}
              {(nAvisos > 0 || confirmadosSem.length > 0) && (
                <button
                  className={`btn ${verAvisos ? 'bg-rose-600 text-white hover:bg-rose-700' : 'bg-rose-50 text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100'}`}
                  onClick={alternarAvisos}
                  title={verAvisos ? 'Ocultar os avisos' : 'Mostrar os avisos'}
                >
                  <AlertTriangle className="h-4 w-4" />
                  Avisos ({nAvisos})
                </button>
              )}
              <button className="btn-primary from-emerald-500 to-emerald-600 shadow-emerald-500/20" onClick={exportarMes} disabled={!linhas.length}>
                <FileSpreadsheet className="h-4 w-4" />
                Excel
              </button>
            </div>

            {mes < inicio && (
              <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
                <History className="h-5 w-5 text-amber-600" />
                <span className="min-w-72 flex-1">
                  <b>{nomeMes(mes)}</b> é anterior ao início do controle ({nomeMes(inicio)}). Os honorários vêm da Base com as mesmas regras (parceiro, dia 20,
                  suspensão) e você já pode marcar recebidos, ajustar valores e importar o extrato. Para os meses em aberto contarem nos Inadimplentes e na
                  Evolução, inclua no controle.
                </span>
                <button className="btn-primary btn-sm" onClick={() => incluirNoControle(mes)}>
                  Incluir a partir de {mesCurto(mes)}
                </button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {kpis.map((k) => (
                <div key={k.r} className="min-w-0 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 sm:p-5">
                  <div className="text-sm font-medium text-slate-500">{k.r}</div>
                  <div className={`mt-2 truncate text-lg font-extrabold tabular-nums sm:text-2xl ${k.cor ?? 'text-slate-900'}`}>{k.v}</div>
                  {k.barra && (
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-emerald-600" style={{ width: `${Math.min(100, pct)}%` }} />
                    </div>
                  )}
                  <div className="mt-1 text-xs text-slate-500">{k.d}</div>
                </div>
              ))}
            </div>

            {porParceiro.length > 0 && (
              <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
                <table className="w-full text-sm">
                  <thead className="text-left text-[0.6875rem] font-bold tracking-wide text-slate-400 uppercase">
                    <tr className="border-b border-slate-100">
                      <th className="py-2.5 pr-2 pl-5">Subtotais de {nomeMes(mes)}</th>
                      <th className="px-2 py-2.5 text-right">Clientes</th>
                      <th className="px-2 py-2.5 text-right">Honorário</th>
                      <th className="px-2 py-2.5 text-right">Recebido</th>
                      <th className="px-2 py-2.5 text-right">Em aberto</th>
                      <th className="px-2 py-2.5 text-right">Vencido</th>
                      <th className="py-2.5 pr-5 pl-2 text-right">Perda</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {subtotais.map((x) => (
                      <tr key={x.rotulo}>
                        <td className={`py-2.5 pr-2 pl-5 font-semibold ${x.cor}`}>{x.rotulo}</td>
                        <td className="px-2 py-2.5 text-right text-slate-600">{x.n}</td>
                        <td className="px-2 py-2.5 text-right">{valorTexto(x.r.previsto)}</td>
                        <td className="px-2 py-2.5 text-right text-emerald-700">{valorTexto(x.r.recebido)}</td>
                        <td className={`px-2 py-2.5 text-right font-bold whitespace-nowrap ${x.r.aberto > 0 ? 'text-amber-700' : 'text-slate-500'}`}>
                          {valorTexto(x.r.aberto)}
                          {x.nAberto > 0 && <span className="ml-1 text-xs font-normal text-slate-500">({x.nAberto})</span>}
                        </td>
                        <td className={`px-2 py-2.5 text-right ${x.r.atrasado > 0 ? 'text-rose-600' : 'text-slate-500'}`}>{valorTexto(x.r.atrasado)}</td>
                        <td className="py-2.5 pr-5 pl-2 text-right text-slate-500">{valorTexto(x.r.perda)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {porParceiro.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {porParceiro.map((g) => (
                  <button
                    key={g.id}
                    onClick={() => setVerParceiro(g.id)}
                    className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white px-4 py-3 text-left shadow-sm ring-1 ring-violet-200 transition hover:ring-violet-400"
                  >
                    <Handshake className="h-5 w-5 text-violet-600" />
                    <span>
                      <span className="block text-sm font-bold text-violet-800">Mensalidades - {g.nome}</span>
                      <span className="block text-xs text-slate-500">
                        {g.linhas.length} cliente(s) · {valorTexto(g.total)}
                        {g.total === 0 ? ' · sem mensalidade no mês' : g.aberto > 0 ? ` · em aberto ${valorTexto(g.aberto)}` : ' · recebido'}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}

            {verAvisos && semHonorario.length > 0 && (
              <div className="rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-800 ring-1 ring-rose-200">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <b>{semHonorario.length} cliente(s) sem honorário cadastrado</b> e por isso fora do controle. Cadastre o honorário no Expandir da
                    Base de Clientes.
                  </span>
                  <div className="flex gap-2">
                    <button className="btn-secondary btn-sm" onClick={() => setVerSemHonorario((x) => !x)}>
                      {verSemHonorario ? 'Ocultar lista' : 'Ver lista'}
                    </button>
                    <Link para="/administrativo/clientes" className="btn-secondary btn-sm">
                      Abrir Base de Clientes
                    </Link>
                  </div>
                </div>
                {verSemHonorario && (
                  <ul className="mt-3 grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
                    {semHonorario.map((c) => (
                      <li key={c.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">
                          <span className="font-mono text-rose-400">{String(c.codigo).padStart(3, '0')}</span>{' '}
                          <span className="font-semibold">{c.razao_social}</span>
                          {c.status === 'pendente' && <span className="text-rose-500"> · contrato pendente</span>}
                          {c.status === 'encerrado' && (
                            <span className="text-rose-500"> · inativo, baixa em {formatarData(c.data_encerramento)}</span>
                          )}
                        </span>
                        <button
                          className="shrink-0 cursor-pointer rounded-md bg-white px-2 py-0.5 text-[0.6875rem] font-semibold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
                          onClick={() => confirmarSem(c, true)}
                        >
                          Não terá honorário
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {verAvisos && inativosSemBaixa.length > 0 && (
              <div className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <b>{inativosSemBaixa.length} cliente(s) inativo(s) sem data de baixa</b> e por isso fora do controle. Informe a data de encerramento na
                    Base de Clientes: o cliente entra até o mês da baixa.
                  </span>
                  <div className="flex gap-2">
                    <button className="btn-secondary btn-sm" onClick={() => setVerSemBaixa((x) => !x)}>
                      {verSemBaixa ? 'Ocultar lista' : 'Ver lista'}
                    </button>
                    <Link para="/administrativo/clientes" className="btn-secondary btn-sm">
                      Abrir Base de Clientes
                    </Link>
                  </div>
                </div>
                {verSemBaixa && (
                  <ul className="mt-3 grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
                    {inativosSemBaixa.map((c) => (
                      <li key={c.id} className="truncate">
                        <span className="font-mono text-amber-500">{String(c.codigo).padStart(3, '0')}</span>{' '}
                        <span className="font-semibold">{c.razao_social}</span>
                        {!(honsPorCliente.get(c.id) ?? []).length && <span className="text-amber-600"> · também sem honorário</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {verAvisos && confirmadosSem.length > 0 && (
              <details className="rounded-2xl bg-white px-4 py-3 text-sm text-slate-600 ring-1 ring-slate-200/70">
                <summary className="cursor-pointer font-semibold">{confirmadosSem.length} cliente(s) com “sem honorário” confirmado</summary>
                <ul className="mt-2 grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
                  {confirmadosSem.map((c) => (
                    <li key={c.id} className="flex items-center justify-between gap-2">
                      <span className="truncate">
                        <span className="font-mono text-slate-400">{String(c.codigo).padStart(3, '0')}</span> {c.razao_social}
                        {c.sem_honorario_motivo && <span className="text-slate-400"> · {c.sem_honorario_motivo}</span>}
                      </span>
                      <button
                        className="shrink-0 cursor-pointer text-[0.6875rem] font-semibold text-brand-600 hover:underline"
                        onClick={() => confirmarSem(c, false)}
                      >
                        Desfazer
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            )}

            {selecionadas.length + selRecebidas.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800 ring-1 ring-emerald-200">
                <span>
                  {selecionadas.length > 0 && `${selecionadas.length} em aberto · ${valorTexto(selecionadas.reduce((s, l) => s + l.valor, 0))}`}
                  {selecionadas.length > 0 && selRecebidas.length > 0 && ' · '}
                  {selRecebidas.length > 0 && `${selRecebidas.length} recebido(s) · ${valorTexto(selRecebidas.reduce((s, l) => s + l.recebido, 0))}`}
                </span>
                <div className="flex gap-2">
                  <button className="btn-secondary btn-sm" onClick={() => setSelecao(new Set())}>
                    Limpar
                  </button>
                  {selRecebidas.length > 0 && (
                    <button className="btn-secondary btn-sm" onClick={() => desfazerLote(selRecebidas)} title="Volta para em aberto, para corrigir">
                      <Undo2 className="h-3.5 w-3.5" />
                      Desfazer {selRecebidas.length} recebimento(s)
                    </button>
                  )}
                  {selecionadas.length > 0 && (
                    <>
                      <button className="btn-secondary btn-sm" onClick={() => setPerdendo(selecionadas)} title="Não serão recebidos">
                        <Ban className="h-3.5 w-3.5" />
                        Lançar como perda
                      </button>
                      <button className="btn-primary btn-sm from-emerald-500 to-emerald-600" onClick={() => setRecebendo(selecionadas)}>
                        <Wallet className="h-3.5 w-3.5" />
                        Marcar como recebidos
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
              <div className="max-h-[calc(100vh-16rem)] overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-10 bg-white text-left text-[0.6875rem] font-bold tracking-wide text-slate-400 uppercase">
                    <tr className="border-b border-slate-100">
                      <th className="w-10 py-3 pl-4">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-emerald-600"
                          aria-label="Selecionar todos em aberto"
                          checked={!!linhas.length && linhas.filter((l) => l.aberto > 0 && !l.mensal?.recebido_em).every((l) => selecao.has(l.cliente.id))}
                          onChange={(e) =>
                            setSelecao(
                              e.target.checked ? new Set(linhas.filter((l) => l.aberto > 0 && !l.mensal?.recebido_em).map((l) => l.cliente.id)) : new Set(),
                            )
                          }
                        />
                      </th>
                      <th className="px-2 py-3">Cliente</th>
                      <th className="w-24 px-2 py-3">Abertura</th>
                      <th className="px-2 py-3 text-right">Honorário</th>
                      <th className="px-2 py-3">Vencimento</th>
                      <th className="px-2 py-3">Situação</th>
                      <th className="px-2 py-3">Recebimento</th>
                      <th className="py-3 pr-4 pl-2 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {linhas.map((l) => {
                      const podeMarcar = (l.aberto > 0 && !l.mensal?.recebido_em) || !!l.mensal?.recebido_em
                      return (
                        <tr key={l.cliente.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 pl-4">
                            <input
                              type="checkbox"
                              className="h-4 w-4 accent-emerald-600"
                              disabled={!podeMarcar}
                              checked={selecao.has(l.cliente.id) && podeMarcar}
                              onChange={(e) =>
                                setSelecao((s) => {
                                  const n = new Set(s)
                                  if (e.target.checked) n.add(l.cliente.id)
                                  else n.delete(l.cliente.id)
                                  return n
                                })
                              }
                              aria-label={`Selecionar ${l.cliente.razao_social}`}
                            />
                          </td>
                          <td className="min-w-60 px-2 py-2.5">
                            <div className="flex items-baseline gap-2">
                              <span className="font-mono text-xs text-slate-400">{String(l.cliente.codigo).padStart(3, '0')}</span>
                              <span className="font-semibold text-slate-800">{l.cliente.razao_social}</span>
                            </div>
                            {l.cliente.status === 'encerrado' && (
                              <span className="mt-0.5 ml-9 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[0.6875rem] font-semibold text-slate-600 ring-1 ring-slate-200">
                                Inativo{l.cliente.data_encerramento ? ` · baixa em ${formatarData(l.cliente.data_encerramento)}` : ''}
                              </span>
                            )}
                            {l.cliente.suspenso_em && (
                              <span className="mt-0.5 ml-9 inline-block rounded-full bg-orange-50 px-2 py-0.5 text-[0.6875rem] font-semibold text-orange-700 ring-1 ring-orange-200">
                                Suspenso desde {formatarData(l.cliente.suspenso_em)}
                                {l.cliente.suspenso_motivo && ` · ${l.cliente.suspenso_motivo}`}
                              </span>
                            )}
                            {l.parceiro && (
                              <span className="mt-0.5 ml-9 inline-block rounded-full bg-violet-50 px-2 py-0.5 text-[0.6875rem] font-semibold text-violet-700 ring-1 ring-violet-200">
                                Responsabilidade do parceiro {l.parceiro.nome} · {l.parceiro.parcela}/{l.parceiro.total}
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-2.5 font-bold whitespace-nowrap text-slate-800">
                            {l.cliente.data_abertura ? formatarData(l.cliente.data_abertura) : <span className="font-normal text-slate-300">—</span>}
                          </td>
                          <td className="px-2 py-2.5 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1">
                              <span className={`font-bold tabular-nums ${l.ajustado ? 'text-violet-700' : 'text-slate-800'}`}>{valorTexto(l.valor)}</span>
                              <button
                                className="icon-btn h-7 w-7"
                                onClick={() => setAjustando(l)}
                                title="Alterar o valor deste mês"
                                aria-label={`Alterar valor de ${l.cliente.razao_social}`}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            {l.ajustado && (
                              <div className="ml-auto max-w-44 text-[0.6875rem] whitespace-normal text-violet-600" title={l.mensal?.motivo_ajuste ?? ''}>
                                base {l.base !== null ? valorTexto(l.base) : '—'} · {l.mensal?.motivo_ajuste}
                              </div>
                            )}
                          </td>
                          <td className="px-2 py-2.5 whitespace-nowrap text-slate-600">
                            <button
                              className="group inline-flex cursor-pointer items-center gap-1 rounded-md px-1 hover:bg-slate-100"
                              onClick={() => setVencendo(l)}
                              title="Alterar o dia de vencimento deste cliente"
                            >
                              {formatarData(l.vencimento)}
                              <Pencil className="h-3 w-3 text-slate-300 group-hover:text-slate-500" />
                            </button>
                          </td>
                          <td className="px-2 py-2.5">
                            <span
                              className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${SITUACOES[l.situacao].pill}`}
                            >
                              {semMensalidade(l) ? 'Sem mensalidade' : SITUACOES[l.situacao].label}
                            </span>
                          </td>
                          <td className="px-2 py-2.5 text-xs whitespace-nowrap text-slate-600">
                            {l.situacao === 'perda' ? (
                              <>
                                <b className="text-slate-700">Perda {valorTexto(l.perda)}</b> em {formatarData(l.mensal?.perda_em ?? null)}
                                {l.mensal?.recebido_em && (
                                  <div>
                                    recebido {valorTexto(l.recebido)} em {formatarData(l.mensal.recebido_em)}
                                  </div>
                                )}
                                {l.mensal?.perda_motivo && <div className="text-slate-400">{l.mensal.perda_motivo}</div>}
                              </>
                            ) : l.mensal?.recebido_em ? (
                              <>
                                <b className="text-slate-800">{formatarData(l.mensal.recebido_em)}</b> · {valorTexto(l.recebido)}
                                {l.aberto > 0 && <div className="text-orange-700">falta {valorTexto(l.aberto)}</div>}
                                <div className="text-slate-400">{l.mensal.origem === 'extrato' ? 'pelo extrato' : 'manual'}</div>
                              </>
                            ) : l.situacao === 'caucao' ? (
                              <>
                                {valorTexto(l.recebido)}
                                <div className="text-slate-400">caução da abertura</div>
                              </>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-2.5 pr-4 pl-2 whitespace-nowrap">
                            {/* Três vagas de largura fixa: os ícones ficam alinhados mesmo quando um botão não aparece */}
                            <div className="flex items-center justify-end gap-1.5">
                              <div className="flex w-[6.5rem] justify-end">
                                {l.situacao === 'perda' ? (
                                  <button className="btn-secondary btn-sm w-full justify-center" onClick={() => desfazerPerda(l)} title="Desfazer perda">
                                    <Undo2 className="h-3.5 w-3.5" />
                                    Desfazer
                                  </button>
                                ) : l.mensal?.recebido_em ? (
                                  <button className="btn-secondary btn-sm w-full justify-center" onClick={() => desfazer(l)} title="Desfazer recebimento">
                                    <Undo2 className="h-3.5 w-3.5" />
                                    Desfazer
                                  </button>
                                ) : l.valor > 0 && l.situacao !== 'caucao' ? (
                                  <button
                                    className="btn-primary btn-sm w-full justify-center from-emerald-500 to-emerald-600"
                                    onClick={() => setRecebendo([l])}
                                  >
                                    <Wallet className="h-3.5 w-3.5" />
                                    Recebido
                                  </button>
                                ) : null}
                              </div>
                              {l.aberto > 0 && l.situacao !== 'caucao' ? (
                                <button
                                  className="icon-btn h-7 w-7 shrink-0"
                                  onClick={() => setPerdendo([l])}
                                  title="Lançar como perda (não será recebido)"
                                  aria-label={`Lançar como perda o honorário de ${l.cliente.razao_social}`}
                                >
                                  <Ban className="h-3.5 w-3.5" />
                                </button>
                              ) : (
                                <span className="h-7 w-7 shrink-0" />
                              )}
                              <button
                                className="icon-btn h-7 w-7 shrink-0"
                                onClick={() => setPeriodosAbertos({ cliente: l.cliente.id })}
                                title="Período pago pelo parceiro"
                                aria-label={`Período pago pelo parceiro de ${l.cliente.razao_social}`}
                              >
                                <Handshake className="h-3.5 w-3.5" />
                              </button>
                              <div className="flex w-[8.25rem]">
                                {!l.mensal?.recebido_em && l.situacao !== 'perda' && (
                                  <label
                                    className={`inline-flex w-full cursor-pointer items-center gap-1 rounded-lg px-1.5 py-1 text-[0.6875rem] font-semibold ring-1 ${semMensalidade(l) ? 'bg-slate-800 text-white ring-slate-800' : 'text-slate-500 ring-slate-200 hover:bg-slate-50'}`}
                                    title="Neste mês a mensalidade não é considerada: ninguém paga e não entra em inadimplência"
                                  >
                                    <input
                                      type="checkbox"
                                      className="h-3.5 w-3.5 accent-slate-800"
                                      checked={semMensalidade(l)}
                                      onChange={() => alternarSemMensalidade(l)}
                                    />
                                    Sem mensalidade
                                  </label>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                {!linhas.length && <p className="p-10 text-center text-sm text-slate-400">Nenhum honorário encontrado.</p>}
              </div>
              <div className="flex flex-wrap justify-between gap-2 border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
                <span>
                  {linhas.length} de {doMes.length} cliente(s) · {nomeMes(mes)}
                </span>
                <span>
                  Clientes inativos entram até o mês da baixa. Use o lápis para alterar o valor de um mês (serviço extra, negociação) e marque “Sem mensalidade”
                  quando o mês não deve ser considerado.
                </span>
              </div>
            </div>
          </>
        ) : aba === 'inadimplentes' ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
              <div>
                <div className="text-sm font-medium text-slate-500">Total em atraso</div>
                <div className="mt-1 text-2xl font-extrabold text-rose-600 tabular-nums">{valorTexto(totalInad)}</div>
                <div className="text-xs text-slate-500">
                  Automático a partir de {nomeMes(desdeInad.slice(0, 7))}: {valorTexto(totalAuto)} ({listaInad.length} cliente(s)) · Até{' '}
                  {mesCurto(somarMes(desdeInad.slice(0, 7), -1))}, planilha do sistema: {valorTexto(totalImportado)} ({importadasPorCliente.length} cliente(s))
                  {perdaInad > 0 &&
                    (considerarPerdas ? (
                      <> · inclui {valorTexto(perdaInad)} lançados como perda</>
                    ) : (
                      <> · fora do total: {valorTexto(perdaInad)} em perdas de clientes suspensos</>
                    ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label
                  className={`flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold ring-1 ${considerarMesAtual ? 'bg-slate-800 text-white ring-slate-800' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50'}`}
                  title={`Mostrar também ${nomeMes(mesHoje())}, se já estiver vencido`}
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-slate-600"
                    checked={considerarMesAtual}
                    onChange={(e) => alternarMesAtual(e.target.checked)}
                  />
                  Considerar mês atual ({mesCurto(mesHoje())})?
                </label>
                <label
                  className={`flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold ring-1 ${considerarPerdas ? 'bg-slate-800 text-white ring-slate-800' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50'}`}
                  title="Mostrar também os meses lançados como perda"
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-slate-600"
                    checked={considerarPerdas}
                    onChange={(e) => alternarPerdas(e.target.checked)}
                  />
                  Considerar as perdas?
                </label>
                <button className="btn-secondary" onClick={() => setImportandoInad(true)}>
                  <FileUp className="h-4 w-4" />
                  Importar planilha do sistema (até {mesCurto(somarMes(desdeInad.slice(0, 7), -1))})
                </button>
                <button className="btn-primary from-emerald-500 to-emerald-600" onClick={exportarInad} disabled={!listaInad.length && !importadas.length}>
                  <FileSpreadsheet className="h-4 w-4" />
                  Excel
                </button>
              </div>
            </div>
            <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-[0.6875rem] font-bold tracking-wide text-slate-400 uppercase">
                    <tr className="border-b border-slate-100">
                      <th className="py-3 pr-2 pl-5">Cliente</th>
                      <th className="px-2 py-3">Responsável legal</th>
                      <th className="px-2 py-3">Meses em atraso</th>
                      <th className="px-2 py-3">Mais antigo</th>
                      <th className="px-2 py-3 text-right">Meses</th>
                      <th className="px-2 py-3 text-right">Total em aberto</th>
                      <th className="py-3 pr-5 pl-2 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {listaInad.map((i) => (
                      <tr key={i.cliente.id}>
                        <td className="py-2.5 pr-2 pl-5">
                          <span className="font-mono text-xs text-slate-400">{String(i.cliente.codigo).padStart(3, '0')}</span>{' '}
                          <span className="font-semibold text-slate-800">{i.cliente.razao_social}</span>
                          {i.cliente.suspenso_em && (
                            <span className="ml-2 rounded-full bg-orange-50 px-2 py-0.5 text-[0.6875rem] font-semibold text-orange-700 ring-1 ring-orange-200">
                              Suspenso
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2.5 text-xs text-slate-600">{i.cliente.responsavel ?? '—'}</td>
                        <td className="px-2 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            {i.linhas.map((l) =>
                              l.situacao === 'perda' ? (
                                <button
                                  key={l.competencia}
                                  className="cursor-pointer rounded-md bg-slate-200 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-300"
                                  title={`Perda lançada em ${formatarData(l.mensal?.perda_em ?? null)}${l.mensal?.perda_motivo ? ` (${l.mensal.perda_motivo})` : ''}. Clique para desfazer a perda.`}
                                  onClick={() => desfazerPerda(l)}
                                >
                                  {mesCurto(l.competencia)} · {valorTexto(l.perda)} · perda
                                </button>
                              ) : (
                                <button
                                  key={l.competencia}
                                  className="cursor-pointer rounded-md bg-rose-50 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100"
                                  title="Receber, desconsiderar ou lançar perda"
                                  onClick={() => setMesInad(l)}
                                >
                                  {mesCurto(l.competencia)} · {valorTexto(l.aberto)}
                                </button>
                              ),
                            )}
                          </div>
                        </td>
                        <td className="px-2 py-2.5 whitespace-nowrap text-slate-600">{formatarData(i.maisAntigo)}</td>
                        <td className={`px-2 py-2.5 text-right font-semibold tabular-nums ${i.linhas.length > 1 ? 'text-rose-600' : 'text-amber-700'}`}>
                          {i.linhas.length}
                        </td>
                        <td className="px-2 py-2.5 text-right font-bold whitespace-nowrap text-rose-600 tabular-nums">{valorTexto(i.total)}</td>
                        <td className="py-2.5 pr-5 pl-2 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              className="btn-secondary btn-sm"
                              disabled={!i.linhas.some((l) => l.aberto > 0)}
                              onClick={() => setPerdendo(i.linhas.filter((l) => l.aberto > 0))}
                              title="Lançar os meses em atraso como perda (não serão recebidos)"
                            >
                              <Ban className="h-3.5 w-3.5" />
                              Perda
                            </button>
                            <button
                              className={`btn-secondary btn-sm whitespace-nowrap ${copiada === i.cliente.id ? 'text-emerald-700' : 'hover:text-brand-700'}`}
                              onClick={() => copiarMensagem(i)}
                              title="Copiar mensagem para informar a suspensão das atividades (meses, valores e débito total)"
                            >
                              {copiada === i.cliente.id ? <Check className="h-3.5 w-3.5" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
                              {copiada === i.cliente.id ? 'Copiada' : 'Copiar mensagem'}
                            </button>
                            <button
                              className="btn-secondary btn-sm whitespace-nowrap hover:text-brand-700"
                              onClick={() => setComunicando(i)}
                              title={
                                comunicados.has(i.cliente.id)
                                  ? `Último comunicado enviado em ${new Date(comunicados.get(i.cliente.id)!).toLocaleDateString('pt-BR')}`
                                  : 'Ver, editar e enviar o comunicado de suspensão pelo Gmail'
                              }
                            >
                              {comunicados.has(i.cliente.id) ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Mail className="h-3.5 w-3.5" />}
                              Enviar e-mail
                            </button>
                            {botaoSuspender(i.cliente)}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!listaInad.length && <p className="p-10 text-center text-sm text-slate-400">Nenhum cliente inadimplente. 🎉</p>}
              </div>
            </div>
            {desconsideradas.length > 0 && (
              <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
                <h3 className="text-sm font-bold text-slate-800">
                  Inadimplência desconsiderada ({desconsideradas.length}) · {valorTexto(desconsideradas.reduce((s, l) => s + l.aberto, 0))}
                </h3>
                <p className="text-xs text-slate-500">Fora da lista e dos totais acima. Clique para voltar a considerar.</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {desconsideradas.map((l) => (
                    <button
                      key={chaveMensal(l.cliente.id, l.competencia)}
                      className="cursor-pointer rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-200"
                      title={`Desconsiderada em ${formatarData(l.mensal!.inad_desconsiderada_em!)}${l.mensal!.inad_desconsiderada_motivo ? `: ${l.mensal!.inad_desconsiderada_motivo}` : ''}`}
                      onClick={() => voltarAConsiderar(l)}
                    >
                      {l.cliente.razao_social} · {mesCurto(l.competencia)} · {valorTexto(l.aberto)}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {importadasPorCliente.length > 0 && (
              <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
                <div className="border-b border-slate-100 px-5 py-3">
                  <h3 className="text-sm font-bold text-slate-800">Até {nomeMes(somarMes(desdeInad.slice(0, 7), -1))} — planilha do sistema</h3>
                  <p className="text-xs text-slate-500">Honorários em aberto importados. Clique num valor para registrar o recebimento.</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <tbody className="divide-y divide-slate-100">
                      {importadasPorCliente.map((g) => {
                        const c = porIdCliente.get(g.id)
                        return (
                          <tr key={g.id}>
                            <td className="py-2.5 pr-2 pl-5">
                              <span className="font-mono text-xs text-slate-400">{c ? String(c.codigo).padStart(3, '0') : '---'}</span>{' '}
                              <span className="font-semibold text-slate-800">{c?.razao_social ?? 'Cliente inativo'}</span>
                            </td>
                            <td className="px-2 py-2.5">
                              <div className="flex flex-wrap gap-1">
                                {g.ls.map((x) => (
                                  <button
                                    key={x.id}
                                    className="cursor-pointer rounded-md bg-rose-50 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100"
                                    title="Registrar recebimento"
                                    onClick={() => baixarImportada(x)}
                                  >
                                    {x.vencimento ? formatarData(x.vencimento) : x.competencia ? mesCurto(x.competencia.slice(0, 7)) : ''} ·{' '}
                                    {valorTexto(Number(x.valor))}
                                  </button>
                                ))}
                              </div>
                            </td>
                            <td className="px-2 py-2.5 text-right font-bold whitespace-nowrap text-rose-600 tabular-nums">{valorTexto(g.total)}</td>
                            <td className="py-2.5 pr-5 pl-2 text-right">{botaoSuspender(c)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {parceirosAtraso.length > 0 && (
              <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-violet-200">
                <h3 className="text-sm font-bold text-violet-800">Mensalidades de parceiros em atraso</h3>
                <p className="text-xs text-slate-500">Meses em que o parceiro é o responsável pela mensalidade (não entram na lista dos clientes acima).</p>
                <ul className="mt-2 divide-y divide-slate-100 text-sm">
                  {parceirosAtraso.map((g) => (
                    <li key={g.nome} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span className="font-semibold text-slate-800">{g.nome}</span>
                      <span className="text-xs text-slate-500">
                        {[...new Set(g.linhas.map((l) => mesCurto(l.competencia)))].join(', ')} · {g.linhas.length} mensalidade(s)
                      </span>
                      <span className="font-bold text-rose-600 tabular-nums">{valorTexto(g.total)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-800">Evolução mensal dos honorários</h2>
                <Legenda series={SERIES} />
              </div>
              <BarrasAgrupadas
                grupos={evolucao.map((e) => ({
                  rotulo: mesCurto(e.competencia),
                  valores: { previsto: e.previsto, recebido: e.recebido },
                  extra: { recebido: e.previsto ? `${Math.round((e.recebido / e.previsto) * 100)}% do total` : '' },
                }))}
                series={SERIES}
                formatar={valorTexto}
                aoClicar={(i) => {
                  setMes(evolucao[i].competencia)
                  setAba('mes')
                }}
              />
              <p className="mt-2 text-xs text-slate-500">Por competência, desde o início do controle. Clique numa barra para ver o mês.</p>
            </div>
            <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
              <table className="w-full text-sm">
                <thead className="text-left text-[0.6875rem] font-bold tracking-wide text-slate-400 uppercase">
                  <tr className="border-b border-slate-100">
                    <th className="py-3 pr-2 pl-5">Competência</th>
                    <th className="px-2 py-3 text-right">Honorário total</th>
                    <th className="px-2 py-3 text-right">Recebido</th>
                    <th className="px-2 py-3 text-right">Diferença</th>
                    <th className="py-3 pr-5 pl-2 text-right">% recebido</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {[...evolucao].reverse().map((e) => (
                    <tr key={e.competencia}>
                      <td className="py-2.5 pr-2 pl-5 font-semibold text-slate-700">{nomeMes(e.competencia).replace(/^./, (c) => c.toUpperCase())}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{valorTexto(e.previsto)}</td>
                      <td className="px-2 py-2.5 text-right text-emerald-700 tabular-nums">{valorTexto(e.recebido)}</td>
                      <td className={`px-2 py-2.5 text-right tabular-nums ${e.aberto > 0 ? 'text-rose-600' : 'text-slate-500'}`}>{valorTexto(e.aberto)}</td>
                      <td className="py-2.5 pr-5 pl-2 text-right font-semibold tabular-nums">
                        {e.previsto ? `${Math.round((e.recebido / e.previsto) * 100)}%` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </main>

      {mesInad && (
        <AcoesDoMes
          linha={mesInad}
          onReceber={() => {
            setRecebendo([mesInad])
            setMesInad(null)
          }}
          onPerda={() => {
            setPerdendo([mesInad])
            setMesInad(null)
          }}
          onClose={() => setMesInad(null)}
          onSalvo={() => {
            setMesInad(null)
            carregar()
          }}
        />
      )}
      {suspendendo && (
        <SuspenderCliente
          cliente={suspendendo}
          linhas={todas.filter((l) => l.cliente.id === suspendendo.id && !l.parceiro)}
          sugestao={sugestoes.get(suspendendo.id) ?? null}
          onClose={() => setSuspendendo(null)}
          onSalvo={() => {
            setAviso(`${suspendendo.razao_social}: situação atualizada na Base de Clientes.`)
            setSuspendendo(null)
            carregar()
          }}
        />
      )}
      {comunicando && (
        <EnviarComunicado
          cliente={comunicando.cliente}
          mensagem={mensagemDe(comunicando)}
          ultimoEnvio={comunicados.get(comunicando.cliente.id) ?? null}
          onClose={() => setComunicando(null)}
          onEnviado={(txt) => {
            setAviso(txt)
            setComunicando(null)
            carregar()
          }}
        />
      )}
      {verParceiro && porParceiro.find((g) => g.id === verParceiro) && (
        <MensalidadesParceiro
          nome={porParceiro.find((g) => g.id === verParceiro)!.nome}
          mes={mes}
          linhas={porParceiro.find((g) => g.id === verParceiro)!.linhas}
          onClose={() => setVerParceiro(null)}
          onReceber={(ls) => setRecebendo(ls)}
          onAlterado={carregar}
        />
      )}
      {perdendo && (
        <MarcarPerda
          linhas={perdendo}
          onClose={() => setPerdendo(null)}
          onSalvo={() => {
            setPerdendo(null)
            setSelecao(new Set())
            carregar()
          }}
        />
      )}
      {recebendoLote && (
        <ReceberLote
          linhas={todas}
          mesInicial={mes}
          onClose={() => setRecebendoLote(false)}
          onSalvo={() => {
            setRecebendoLote(false)
            carregar()
          }}
        />
      )}
      {recebendo && (
        <MarcarRecebido
          linhas={recebendo}
          onClose={() => setRecebendo(null)}
          onSalvo={() => {
            setRecebendo(null)
            setSelecao(new Set())
            carregar()
          }}
        />
      )}
      {ajustando && (
        <AjustarValor
          linha={ajustando}
          onClose={() => setAjustando(null)}
          onSalvo={() => {
            setAjustando(null)
            carregar()
          }}
        />
      )}
      {periodosAbertos && (
        <PeriodosParceiro
          clientes={clientes}
          parceiros={parceiros}
          periodos={periodos}
          clienteInicial={periodosAbertos.cliente}
          onClose={() => setPeriodosAbertos(null)}
          onSalvo={carregar}
        />
      )}
      {detalhando && (
        <DetalharCondicoes
          clientes={clientes}
          parceiros={parceiros}
          planos={planos}
          condicoes={condicoes}
          periodosManuais={periodos}
          itensParceiro={itensParceiro}
          onClose={() => setDetalhando(false)}
          onSalvo={carregar}
        />
      )}
      {vencendo && (
        <AlterarVencimento
          linha={vencendo}
          onClose={() => setVencendo(null)}
          onSalvo={() => {
            setVencendo(null)
            carregar()
          }}
        />
      )}
      {reajustando && (
        <ReajusteMassa
          clientes={clientes}
          hons={hons}
          onClose={() => setReajustando(false)}
          onSalvo={() => {
            setReajustando(false)
            carregar()
          }}
        />
      )}
      {importandoInad && (
        <ImportarInadimplencia desde={desdeInad} honorarioNoMes={honorarioNoMes} onClose={() => setImportandoInad(false)} onSalvo={carregar} />
      )}
      {informandoAnteriores && (
        <MesesAnteriores
          clientes={todosClientes}
          estado={estadoDoMes}
          cfg={cfg}
          onClose={() => setInformandoAnteriores(false)}
          onSalvo={carregar}
        />
      )}
      {importando && (
        <ImportarExtrato
          abertos={abertos}
          recebidos={recebidosLinhas}
          usados={usados}
          clientes={clientes}
          comHonorario={new Set(hons.map((h) => h.cliente_id))}
          tarifaBoleto={Number(cfg.tarifa_boleto ?? 0)}
          onClose={() => setImportando(false)}
          onSalvo={carregar}
        />
      )}
      {configurando && (
        <ConfigHonorarios
          cfg={cfg}
          onClose={() => setConfigurando(false)}
          onSalvo={() => {
            setConfigurando(false)
            carregar()
          }}
        />
      )}
    </div>
  )
}
