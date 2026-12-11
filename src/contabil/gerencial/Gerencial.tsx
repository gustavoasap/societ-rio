import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { AlertTriangle, CheckCircle2, CloudOff, FileText, FileUp, House, Info, Loader2, LogOut, RotateCcw, Save, Search, Trash2, XCircle } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Link } from '../../lib/rotas'
import { comRetentativa } from '../../lib/retentar'
import { BuscaCliente } from '../../components/BuscaCliente'
import { lerArquivoRazao } from '../fornecedores/razao'
import {
  MESES_POR,
  NOME_TIPO,
  chavePeriodo,
  composicao,
  diasEntre,
  lerChavePeriodo,
  normalizarDados,
  periodo,
  periodoDaData,
  periodoLivre,
  periodosDoAno,
  resumir,
  resumoConciliacao,
  type Periodo,
  type TipoPeriodo,
} from '../fornecedores/conciliacao'
import { lerArquivoGerencial, lerPlanilhasGerencial } from './leitura'
import { lerXlsxTodas } from '../../tributario/importacao/xlsx'
import { lerLinhasPdf, linhasDoPdf } from './pdf'
import { GRUPOS, GRUPOS_BALANCO, GRUPOS_RESULTADO, type Grupo } from './plano'
import { alertas, analisar, br, dadosGerVazios, fmtP, fmtR, fmtValor, normalizarDadosGer, situacaoGeral, type Base, type DadosGer, type Extras } from './calculo'
import { RelatorioGerencial } from './Relatorio'
import { Semaforo } from './graficos'
import { fmtCnpj } from '../cmv/util'

interface Empresa {
  id: string
  codigo: number
  razao_social: string
  cnpj: string | null
  regime_tributario: string | null
}

type Aba = 'previa' | 'classificacao' | 'arquivos'
const TIPOS: (TipoPeriodo | 'livre')[] = ['mes', 'bimestre', 'trimestre', 'semestre', 'ano', 'livre']
const NOME_BASE = { balancete: 'Balancete', dre: 'DRE', razao: 'Razão' }

function lerEndereco() {
  const q = new URLSearchParams(window.location.search)
  const ini = q.get('ini') ?? ''
  const fim = q.get('fim') ?? ''
  const livre = /^\d{4}-\d{2}-\d{2}$/.test(ini) && /^\d{4}-\d{2}-\d{2}$/.test(fim) ? periodoLivre(ini, fim) : null
  const aba = q.get('aba') as Aba | null
  return { empresa: q.get('empresa') ?? '', per: livre ?? lerChavePeriodo(q.get('periodo')), livre: !!livre, aba: aba && ['previa', 'classificacao', 'arquivos'].includes(aba) ? aba : null }
}

const novoId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}${Math.random()}`)

export function Gerencial({ session }: { session: Session }) {
  const inicial = useRef(lerEndereco())
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [clienteId, setClienteId] = useState(inicial.current.empresa)
  const [dados, setDados] = useState<DadosGer | null>(null)
  const [registroId, setRegistroId] = useState<string | null>(null)
  const [per, setPer] = useState<Periodo>(() => inicial.current.per ?? periodoDaData('mes', new Date().toISOString().slice(0, 10)))
  const [livre, setLivre] = useState(inicial.current.livre)
  const [aba, setAba] = useState<Aba>(inicial.current.aba ?? 'previa')
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [estado, setEstado] = useState<'ok' | 'pendente' | 'salvando' | 'erro'>('ok')
  const [relatorio, setRelatorio] = useState(false)
  const [extras, setExtras] = useState<Extras>({})
  const arquivoRef = useRef<HTMLInputElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dadosRef = useRef(dados)
  dadosRef.current = dados
  const idRef = useRef(registroId)
  idRef.current = registroId

  useEffect(() => {
    comRetentativa(() => Promise.all([supabase.rpc('fech_empresas', { p_departamento: 'contabil' })])).then(([{ data, error }]) => {
      if (error) setErro(error.message)
      setEmpresas((data as Empresa[]) ?? [])
    })
  }, [])

  useEffect(() => {
    const q = new URLSearchParams()
    if (clienteId) q.set('empresa', clienteId)
    if (livre) {
      q.set('ini', per.ini)
      q.set('fim', per.fim)
    } else q.set('periodo', chavePeriodo(per))
    q.set('aba', aba)
    const novo = `${window.location.pathname}?${q.toString()}`
    if (novo !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(window.history.state, '', novo)
  }, [clienteId, per, livre, aba])

  useEffect(() => {
    if (estado !== 'pendente' && estado !== 'salvando') return
    const avisar = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', avisar)
    return () => window.removeEventListener('beforeunload', avisar)
  }, [estado])

  const gravar = useCallback(async () => {
    timer.current = null
    const d = dadosRef.current
    if (!d || !clienteId) return
    setEstado('salvando')
    const { data, error } = await supabase.from('ger_relatorios').upsert({ cliente_id: clienteId, dados: d }, { onConflict: 'cliente_id' }).select('id').single()
    if (error) return setEstado('erro')
    setRegistroId((data as { id: string }).id)
    setEstado(dadosRef.current === d ? 'ok' : 'pendente')
    if (dadosRef.current !== d) agendar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clienteId])
  const gravarRef = useRef(gravar)
  gravarRef.current = gravar
  function agendar() {
    setEstado('pendente')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => gravarRef.current(), 1000)
  }
  function mudar(fn: (d: DadosGer) => DadosGer) {
    setDados((d) => (d ? fn(d) : d))
    agendar()
  }

  const carregar = useCallback(async (id: string) => {
    setCarregando(true)
    setErro(null)
    const { data, error } = await supabase.from('ger_relatorios').select('id, dados').eq('cliente_id', id).maybeSingle()
    if (error) setErro(error.message)
    const r = data as { id: string; dados: Partial<DadosGer> } | null
    setRegistroId(r?.id ?? null)
    setDados(r ? normalizarDadosGer(r.dados) : dadosGerVazios())
    setCarregando(false)
    return r ? normalizarDadosGer(r.dados) : null
  }, [])

  useEffect(() => {
    if (inicial.current.empresa) carregar(inicial.current.empresa)
  }, [carregar])

  async function escolherEmpresa(id: string) {
    if (timer.current) {
      clearTimeout(timer.current)
      await gravarRef.current()
    }
    setClienteId(id)
    setDados(null)
    setExtras({})
    if (!id) return
    const d = await carregar(id)
    const ult = d?.bases.map((b) => b.fim).filter(Boolean).sort().pop()
    if (ult && !livre) setPer(periodoDaData(per.tipo, ult))
  }

  async function importar(files: FileList | null) {
    if (!files?.length || !dados) return
    const msgs: string[] = []
    let d = dados
    for (const f of [...files]) {
      try {
        const cab = new Uint8Array(await f.slice(0, 4).arrayBuffer())
        const ehPdf = cab[0] === 0x25 && cab[1] === 0x50 && cab[2] === 0x44 && cab[3] === 0x46
        const ehXlsx = cab[0] === 0x50 && cab[1] === 0x4b
        const lido = ehPdf
          ? lerLinhasPdf(await linhasDoPdf(await f.arrayBuffer()))
          : ehXlsx
            ? lerPlanilhasGerencial(lerXlsxTodas(new Uint8Array(await f.arrayBuffer())))
            : lerArquivoGerencial(await lerArquivoRazao(f))
        const base: Base = { id: novoId(), tipo: lido.tipo, nome: f.name, ini: lido.ini, fim: lido.fim, importado: new Date().toISOString(), balancete: lido.balancete, dre: lido.dre, razao: lido.razao, avisos: lido.avisos }
        const igual = d.bases.find((b) => b.tipo === base.tipo && b.ini && b.ini === base.ini && b.fim === base.fim)
        d = { ...d, bases: [...d.bases.filter((b) => b !== igual), base].sort((x, y) => (x.ini || '9').localeCompare(y.ini || '9') || x.tipo.localeCompare(y.tipo)) }
        const qtd = lido.balancete ? `${lido.balancete.length} contas` : lido.dre ? `${lido.dre.length} linhas` : `${lido.razao?.length ?? 0} contas`
        msgs.push(`${f.name}: ${NOME_BASE[lido.tipo]} ${lido.ini ? `${br(lido.ini)} a ${br(lido.fim)}` : '(informe o período na aba Arquivos)'} — ${qtd}${igual ? ' (substituiu o arquivo anterior do mesmo período)' : ''}.`, ...lido.avisos)
      } catch (e) {
        msgs.push(`${f.name}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    setDados(d)
    agendar()
    setAviso(msgs.join('\n'))
    const semPeriodo = d.bases.some((b) => !b.ini || !b.fim)
    if (semPeriodo) setAba('arquivos')
  }

  const empresa = empresas.find((e) => e.id === clienteId) ?? null
  const a = useMemo(() => (dados ? analisar(dados, per) : null), [dados, per])
  const al = useMemo(() => (a ? alertas(a, extras) : []), [a, extras])
  const geral = useMemo(() => (a ? situacaoGeral(a, al) : null), [a, al])

  // dados dos outros módulos para o período
  useEffect(() => {
    if (!clienteId) return
    let vivo = true
    ;(async () => {
      const [cmv, conc] = await Promise.all([
        supabase.from('cmv_apuracoes').select('competencia, cmv_valor, receita_valor, ei_valor, ef_valor').eq('cliente_id', clienteId).gte('competencia', `${per.ini.slice(0, 7)}-01`).lte('competencia', `${per.fim.slice(0, 7)}-01`).order('competencia'),
        supabase.from('conc_fornecedores').select('dados').eq('cliente_id', clienteId),
      ])
      if (!vivo) return
      const ex: Extras = {}
      const ms = (cmv.data as { cmv_valor: number; receita_valor: number; ei_valor: number; ef_valor: number }[] | null) ?? []
      if (ms.length) ex.cmv = { meses: ms.length, cmv: ms.reduce((s, m) => s + Number(m.cmv_valor), 0), receita: ms.reduce((s, m) => s + Number(m.receita_valor), 0), estoqueInicial: Number(ms[0].ei_valor), estoqueFinal: Number(ms[ms.length - 1].ef_valor) }
      const cs = (conc.data as { dados: never }[] | null) ?? []
      if (cs.length) {
        let deveFicar = 0
        let saldoContabil = 0
        let abertas = 0
        let antigas = 0
        let valorAntigas = 0
        let pendentes = 0
        const maiores: { forn: string; aberto: number }[] = []
        for (const c of cs) {
          const d = normalizarDados(c.dados)
          if (!d.lancs.length) continue
          const r = resumir(d, per.ini, per.fim)
          const rc = resumoConciliacao(d, per.ini, per.fim)
          deveFicar += r.deveFicar
          saldoContabil += r.saldoContabil
          abertas += rc.naoConciliadas.length
          pendentes += r.pendentes.length
          for (const s of rc.naoConciliadas)
            if (s.aberto > 0 && s.t.id !== 'saldo-anterior' && diasEntre(s.t.data, per.fim) > 90) {
              antigas++
              valorAntigas += s.aberto
            }
          maiores.push(...composicao(d, per.fim).map((g) => ({ forn: g.forn, aberto: g.aberto })))
        }
        if (abertas || deveFicar) ex.fornecedores = { deveFicar, saldoContabil, abertas, antigas, valorAntigas, pendentes, maiores: maiores.sort((x, y) => y.aberto - x.aberto).slice(0, 8) }
      }
      setExtras(ex)
    })()
    return () => {
      vivo = false
    }
  }, [clienteId, per])

  if (relatorio && a && empresa && dados)
    return (
      <RelatorioGerencial
        a={a}
        dados={dados}
        empresa={empresa}
        extras={extras}
        obsInicial={dados.obs[`${per.ini}_${per.fim}`] ?? ''}
        onObs={(t) => mudar((d) => ({ ...d, obs: { ...d.obs, [`${per.ini}_${per.fim}`]: t } }))}
        onVoltar={() => setRelatorio(false)}
      />
    )

  const anos = [...new Set([new Date().getFullYear(), per.ano, ...(dados?.bases.flatMap((b) => [b.ini, b.fim]).filter(Boolean).map((x) => Number(x.slice(0, 4))) ?? [])])].sort()
  const tipoAtual: TipoPeriodo | 'livre' = livre ? 'livre' : per.tipo

  return (
    <div className="min-h-screen">
      <div className="relative overflow-hidden bg-gradient-to-br from-asap-950 via-asap-900 to-asap-700 text-white">
        <div className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-brand-500/25 blur-3xl" />
        <header className="relative flex w-full items-center gap-4 px-3 py-4 sm:px-4 md:px-6 lg:px-8">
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
        <div className="relative w-full px-3 pt-4 pb-8 sm:px-4 md:px-6 lg:px-8">
          <p className="text-sm font-medium text-cyan-300">
            <Link para="/" className="hover:underline">
              Página inicial
            </Link>{' '}
            ›{' '}
            <Link para="/d/contabil" className="hover:underline">
              Contábil
            </Link>{' '}
            · Relatório Gerencial
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">Relatório Gerencial</h1>
          <p className="mt-1 text-sm text-white/60">Envie o balancete, a DRE e o razão; escolha o período e gere um relatório completo, em linguagem simples, para o cliente.</p>
        </div>
      </div>

      <main className="w-full space-y-5 px-3 py-6 sm:px-4 md:px-6 lg:px-8">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Empresa</span>
              <BuscaCliente itens={empresas} value={clienteId} onChange={escolherEmpresa} />
            </div>
            <div className="flex items-end gap-2">
              <input ref={arquivoRef} type="file" accept=".pdf,.xlsx,.csv,.txt,.xls,.html" multiple className="hidden" onChange={(e) => importar(e.target.files).finally(() => (e.target.value = ''))} />
              <button className="btn-secondary btn-sm h-[2.6rem]" onClick={() => arquivoRef.current?.click()} disabled={!dados}>
                <FileUp className="h-4 w-4" /> Enviar balancete / DRE / razão
              </button>
              <button className="btn-primary btn-sm h-[2.6rem]" onClick={() => setRelatorio(true)} disabled={!a || (!a.dre && !a.bal)}>
                <FileText className="h-4 w-4" /> Gerar relatório (PDF)
              </button>
            </div>
          </div>
          {empresa && (
            <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-slate-500">
              <span>
                CNPJ: <b className="text-slate-700">{fmtCnpj(empresa.cnpj)}</b>
              </span>
              {dados && (
                <span>
                  Arquivos: <b className="text-slate-700">{dados.bases.length}</b>
                </span>
              )}
              <span className="ml-auto">
                {estado === 'salvando' || estado === 'pendente' ? (
                  <span className="flex items-center gap-1.5">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Salvando...
                  </span>
                ) : estado === 'erro' ? (
                  <button className="flex items-center gap-1.5 font-semibold text-rose-600" onClick={() => gravarRef.current()}>
                    <CloudOff className="h-3.5 w-3.5" /> Erro ao salvar — tentar de novo
                  </button>
                ) : registroId ? (
                  <span className="flex items-center gap-1.5 text-emerald-600">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Tudo salvo
                  </span>
                ) : null}
              </span>
            </div>
          )}
        </section>

        {erro && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600">{erro}</p>}
        {aviso && (
          <div className="flex items-start gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm whitespace-pre-line text-amber-800">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="flex-1">{aviso}</span>
            <button className="text-xs font-semibold hover:underline" onClick={() => setAviso(null)}>
              Fechar
            </button>
          </div>
        )}
        {!clienteId && (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-10 text-center text-sm text-slate-500">
            <FileText className="mx-auto mb-2 h-8 w-8 text-slate-300" />
            Escolha a empresa para montar o relatório gerencial.
          </div>
        )}
        {clienteId && carregando && <p className="text-sm text-slate-400">Carregando...</p>}

        {clienteId && !carregando && dados && a && (
          <>
            {!dados.bases.length ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-sm text-slate-600">
                <h2 className="mb-2 text-base font-bold text-slate-800">Comece enviando os arquivos da contabilidade</h2>
                <ol className="list-decimal space-y-1 pl-5">
                  <li>
                    <b>Balancete</b> do período (com saldo anterior, débito, crédito e saldo atual) — é a base principal: traz o resultado e o balanço. Para ver a evolução mês a mês, envie um
                    balancete de cada mês (ou o razão).
                  </li>
                  <li>
                    <b>DRE</b> do período (opcional) — usada para conferir o lucro, ou como base quando não houver balancete.
                  </li>
                  <li>
                    <b>Razão</b> de todas as contas (opcional) — mostra os maiores lançamentos de cada despesa e completa os meses que não tiverem balancete.
                  </li>
                </ol>
                <p className="mt-2">Pode enviar em PDF (balancete e DRE), Excel (.xlsx) ou .csv; o razão, por enquanto, em Excel ou .csv. O tipo e o período são reconhecidos pelo título do relatório; você confere na aba Arquivos.</p>
                <button className="btn-primary btn-sm mt-4" onClick={() => arquivoRef.current?.click()}>
                  <FileUp className="h-4 w-4" /> Enviar arquivos
                </button>
              </div>
            ) : (
              <>
                <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex rounded-xl bg-slate-100 p-1">
                      {TIPOS.map((t) => (
                        <button
                          key={t}
                          className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${tipoAtual === t ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                          onClick={() => {
                            if (t === 'livre') {
                              setLivre(true)
                              setPer(periodoLivre(per.ini, per.fim))
                            } else {
                              setLivre(false)
                              setPer(periodoDaData(t, per.ini))
                            }
                          }}
                        >
                          {t === 'livre' ? 'Livre' : NOME_TIPO[t]}
                        </button>
                      ))}
                    </div>
                    {livre ? (
                      <span className="flex items-center gap-2 text-sm">
                        <input type="date" className="input w-auto py-1.5" value={per.ini} onChange={(e) => e.target.value && e.target.value <= per.fim && setPer(periodoLivre(e.target.value, per.fim))} />
                        até
                        <input type="date" className="input w-auto py-1.5" value={per.fim} onChange={(e) => e.target.value && e.target.value >= per.ini && setPer(periodoLivre(per.ini, e.target.value))} />
                      </span>
                    ) : (
                      <>
                        {per.tipo !== 'ano' && (
                          <select className="input w-auto cursor-pointer py-1.5" value={per.n} onChange={(e) => setPer(periodo(per.tipo, per.ano, Number(e.target.value)))} aria-label="Período">
                            {periodosDoAno(per.tipo, per.ano).map((p) => (
                              <option key={p.n} value={p.n}>
                                {per.tipo === 'mes' ? p.rotulo.split(' de ')[0] : p.rotulo.replace(` de ${p.ano}`, '')}
                              </option>
                            ))}
                          </select>
                        )}
                        <select className="input w-auto cursor-pointer py-1.5" value={per.ano} onChange={(e) => setPer(periodo(per.tipo, Number(e.target.value), Math.min(per.n, 12 / MESES_POR[per.tipo])))} aria-label="Ano">
                          {anos.map((x) => (
                            <option key={x} value={x}>
                              {x}
                            </option>
                          ))}
                        </select>
                      </>
                    )}
                    <h2 className="text-lg font-bold text-slate-800">{per.rotulo}</h2>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2 text-xs">
                    <Cobertura ok={!!a.dre} rot="Resultado (DRE)" det={a.dre ? (a.dre.detalhada ? a.dre.fonte : `${a.dre.fonte} — só linhas principais`) : 'falta balancete/razão/DRE do período'} />
                    <Cobertura ok={!!a.bal} rot={`Balanço em ${br(per.fim)}`} det={a.bal?.fonte ?? 'falta balancete com saldo nessa data'} />
                    <Cobertura ok={!!a.balIni} rot="Saldo inicial" det={a.balIni?.fonte ?? 'necessário para o fluxo de caixa'} opcional />
                    <Cobertura ok={!!a.anterior?.dre} rot="Período anterior" det={a.anterior?.dre ? a.anterior.per.rotulo : 'para comparativos'} opcional />
                    <Cobertura ok={!!a.anoAnterior} rot="Ano anterior" det={a.anoAnterior ? a.anoAnterior.per.rotulo : 'para comparativos'} opcional />
                    <Cobertura ok={!!extras.cmv} rot="Calculadora de CMV" det={extras.cmv ? `${extras.cmv.meses} mês(es)` : 'sem apuração no período'} opcional />
                    <Cobertura ok={!!extras.fornecedores} rot="Conciliação de fornecedores" det={extras.fornecedores ? `${extras.fornecedores.abertas} nota(s) em aberto` : 'sem conciliação'} opcional />
                  </div>
                  {a.avisos.length > 0 && (
                    <div className="mt-3 space-y-0.5 rounded-xl bg-amber-50 px-4 py-2 text-xs text-amber-800">
                      {a.avisos.map((x) => (
                        <div key={x} className="flex gap-1.5">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {x}
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
                  <div className="mb-4 flex gap-1 overflow-x-auto border-b border-slate-200">
                    {(
                      [
                        ['previa', 'Prévia do relatório'],
                        ['classificacao', `Classificação das contas${a.plano.filter((c) => !c.sintetica && c.duvida).length ? ` (${a.plano.filter((c) => !c.sintetica && c.duvida).length} a conferir)` : ''}`],
                        ['arquivos', `Arquivos (${dados.bases.length})`],
                      ] as [Aba, string][]
                    ).map(([k, t]) => (
                      <button key={k} className={`-mb-px cursor-pointer border-b-2 px-3 py-2 text-sm font-semibold whitespace-nowrap ${aba === k ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`} onClick={() => setAba(k)}>
                        {t}
                      </button>
                    ))}
                  </div>
                  {aba === 'previa' && <Previa a={a} geral={geral} al={al} onGerar={() => setRelatorio(true)} />}
                  {aba === 'classificacao' && (
                    <Classificacao
                      a={a}
                      mapa={dados.mapa}
                      estado={estado}
                      onSalvar={() => {
                        if (timer.current) clearTimeout(timer.current)
                        gravarRef.current()
                      }}
                      onMapa={(itens) =>
                        mudar((d) => {
                          const m = { ...d.mapa }
                          for (const [cls, g] of itens) {
                            if (g) m[cls] = g
                            else delete m[cls]
                          }
                          return { ...d, mapa: m }
                        })
                      }
                    />
                  )}
                  {aba === 'arquivos' && <Arquivos bases={dados.bases} mudar={mudar} />}
                </section>
              </>
            )}
          </>
        )}
      </main>
    </div>
  )
}

function Cobertura({ ok, rot, det, opcional }: { ok: boolean; rot: string; det: string; opcional?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 ring-1 ${ok ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : opcional ? 'bg-slate-50 text-slate-500 ring-slate-200' : 'bg-rose-50 text-rose-700 ring-rose-200'}`} title={det}>
      {ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
      <b>{rot}</b>
      <span className="hidden xl:inline">· {det}</span>
    </span>
  )
}

function Previa({ a, geral, al, onGerar }: { a: NonNullable<ReturnType<typeof analisar>>; geral: { situacao: 'bom' | 'atencao' | 'ruim' | 'neutro'; texto: string } | null; al: ReturnType<typeof alertas>; onGerar: () => void }) {
  const { dre, bal } = a
  if (!dre && !bal) return <p className="text-sm text-slate-500">Sem dados para o período escolhido. Veja acima o que falta enviar.</p>
  const c = (rot: string, v: string, sub?: string) => (
    <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
      <div className="text-[0.6875rem] font-semibold tracking-wide text-slate-500 uppercase">{rot}</div>
      <div className="mt-0.5 text-lg font-extrabold text-slate-900 tabular-nums">{v}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </div>
  )
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        {dre && c('Faturamento', fmtR(dre.receitaBruta))}
        {dre && c(dre.lucroLiquido >= 0 ? 'Lucro' : 'Prejuízo', fmtR(Math.abs(dre.lucroLiquido)), dre.receitaBruta ? `${fmtP(dre.lucroLiquido / dre.receitaBruta)} do faturamento` : '')}
        {dre && c('EBITDA', fmtR(dre.ebitda))}
        {bal && c('Caixa e bancos', fmtR(bal.grupos.disponivel))}
        {bal && c('Dívidas', fmtR(bal.passivoCirculante + bal.passivoNaoCirculante))}
        <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
          <div className="text-[0.6875rem] font-semibold tracking-wide text-slate-500 uppercase">Situação geral</div>
          {geral && (
            <>
              <div className="mt-1">
                <Semaforo situacao={geral.situacao} />
              </div>
              <div className="mt-0.5 text-xs text-slate-500">{geral.texto}</div>
            </>
          )}
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {dre && (
          <div>
            <div className="mb-1 text-sm font-bold text-slate-800">Resultado {dre.detalhada ? '' : '(da DRE importada)'}</div>
            <table className="w-full text-sm">
              <tbody>
                {(
                  [
                    ['Faturamento', dre.receitaBruta, true],
                    ['(−) Impostos sobre vendas', -dre.deducoes, false],
                    ['(−) Custo das vendas', -dre.custos, false],
                    ['(=) Lucro bruto', dre.lucroBruto, true],
                    ['(−) Despesas operacionais', -dre.despesasOperacionais, false],
                    ['(±) Outras e financeiro', dre.outrasReceitas - dre.outrasDespesas + dre.resultadoFinanceiro, false],
                    ['(−) IRPJ/CSLL', -dre.irCsll, false],
                    ['(=) Lucro líquido', dre.lucroLiquido, true],
                  ] as [string, number, boolean][]
                ).map(([r, v, f]) => (
                  <tr key={r} className={`border-b border-slate-100 ${f ? 'font-bold' : ''}`}>
                    <td className="py-1">{r}</td>
                    <td className="py-1 text-right tabular-nums">{fmtR(v)}</td>
                    <td className="py-1 text-right text-xs text-slate-500 tabular-nums">{dre.receitaBruta ? fmtP(v / dre.receitaBruta) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div>
          <div className="mb-1 text-sm font-bold text-slate-800">Indicadores</div>
          <div className="space-y-1">
            {a.ind
              .filter((i) => i.valor !== null)
              .slice(0, 12)
              .map((i) => (
                <div key={i.id} className="flex items-center gap-2 border-b border-slate-100 py-1 text-sm">
                  <span className="flex-1">{i.nome}</span>
                  <b className="tabular-nums">{fmtValor(i.valor, i.formato)}</b>
                  <Semaforo situacao={i.situacao} />
                </div>
              ))}
          </div>
        </div>
      </div>
      {al.length > 0 && (
        <div>
          <div className="mb-1 text-sm font-bold text-slate-800">Alertas</div>
          <ul className="space-y-1 text-sm">
            {al.map((x) => (
              <li key={x.titulo} className="flex items-start gap-2">
                <Semaforo situacao={x.nivel === 'critico' ? 'ruim' : x.nivel === 'atencao' ? 'atencao' : 'bom'} />
                <span>
                  <b>{x.titulo}.</b> {x.texto}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <button className="btn-primary" onClick={onGerar}>
        <FileText className="h-4 w-4" /> Abrir o relatório completo para gerar o PDF
      </button>
    </div>
  )
}

function Classificacao({
  a,
  mapa,
  estado,
  onSalvar,
  onMapa,
}: {
  a: NonNullable<ReturnType<typeof analisar>>
  mapa: Record<string, Grupo>
  estado: 'ok' | 'pendente' | 'salvando' | 'erro'
  onSalvar: () => void
  /** Grava a escolha de cada conta (grupo) ou volta para a automática (null). */
  onMapa: (itens: [string, Grupo | null][]) => void
}) {
  const [filtro, setFiltro] = useState<'todas' | 'duvida' | 'alteradas' | Grupo>('todas')
  const [busca, setBusca] = useState('')
  const contas = a.plano.filter((c) => !c.sintetica)
  const t = busca.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const lista = contas.filter(
    (c) =>
      (filtro === 'todas' || (filtro === 'duvida' ? c.duvida : filtro === 'alteradas' ? !!mapa[c.cls] : c.grupo === filtro)) &&
      (!t || `${c.cls} ${c.nome} ${c.caminho.join(' ')}`.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().includes(t)),
  )
  const opcoes = (
    <>
      <optgroup label="Balanço">
        {GRUPOS_BALANCO.map((g) => (
          <option key={g} value={g}>
            {GRUPOS[g].secao} — {GRUPOS[g].nome}
          </option>
        ))}
      </optgroup>
      <optgroup label="Resultado">
        {GRUPOS_RESULTADO.map((g) => (
          <option key={g} value={g}>
            {GRUPOS[g].nome}
          </option>
        ))}
      </optgroup>
      <option value="ignorar">{GRUPOS.ignorar.nome}</option>
    </>
  )
  return (
    <div>
      <p className="mb-3 text-sm text-slate-600">
        Cada conta analítica do balancete foi classificada automaticamente pelo código e pelo nome. Nas marcadas como <b>conferir</b>, troque o grupo se estiver errado ou clique em <b>Confirmar</b> se
        estiver certo. As escolhas ficam salvas para esta empresa e valem para todos os períodos.
      </p>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select className="input w-auto cursor-pointer py-1.5" value={filtro} onChange={(e) => setFiltro(e.target.value as typeof filtro)}>
          <option value="todas">Todas as contas ({contas.length})</option>
          <option value="duvida">A conferir ({contas.filter((c) => c.duvida).length})</option>
          <option value="alteradas">Conferidas por você ({contas.filter((c) => mapa[c.cls]).length})</option>
          {[...GRUPOS_BALANCO, ...GRUPOS_RESULTADO, 'ignorar' as Grupo].map((g) => (
            <option key={g} value={g}>
              {GRUPOS[g].nome} ({contas.filter((c) => c.grupo === g).length})
            </option>
          ))}
        </select>
        <label className="relative block w-full sm:w-80">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input py-1.5 pl-9" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar conta" />
        </label>
        {contas.some((c) => c.duvida) && (
          <button className="btn-secondary btn-sm" onClick={() => onMapa(contas.filter((c) => c.duvida).map((c) => [c.cls, c.grupo]))} title="Mantém o grupo mostrado em cada conta marcada como conferir">
            <CheckCircle2 className="h-4 w-4" /> Confirmar todas as {contas.filter((c) => c.duvida).length} a conferir
          </button>
        )}
        <div className="ml-auto flex items-center gap-2 text-xs">
          {estado === 'salvando' || estado === 'pendente' ? (
            <span className="flex items-center gap-1.5 text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Salvando...
            </span>
          ) : estado === 'erro' ? (
            <span className="flex items-center gap-1.5 font-semibold text-rose-600">
              <CloudOff className="h-3.5 w-3.5" /> Não foi possível salvar
            </span>
          ) : (
            <span className="flex items-center gap-1.5 text-emerald-600">
              <CheckCircle2 className="h-3.5 w-3.5" /> Classificação salva
            </span>
          )}
          <button className="btn-primary btn-sm" onClick={onSalvar} disabled={estado === 'salvando'}>
            <Save className="h-4 w-4" /> Salvar agora
          </button>
        </div>
      </div>
      <div className="max-h-[65vh] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 border-b border-slate-200 bg-white">
            <tr className="text-left text-[0.6875rem] font-semibold tracking-wide text-slate-400 uppercase">
              <th className="px-2 py-2">Classificação</th>
              <th className="px-2 py-2">Conta</th>
              <th className="px-2 py-2">Grupo no relatório</th>
              <th className="w-28" />
            </tr>
          </thead>
          <tbody>
            {lista.map((c) => (
              <tr key={c.cls} className="border-b border-slate-100">
                <td className="px-2 py-1 whitespace-nowrap text-slate-500 tabular-nums">{c.cls}</td>
                <td className="px-2 py-1">
                  <div className="font-medium text-slate-800">
                    {c.nome}
                    {c.duvida && <span className="ml-1.5 rounded bg-amber-50 px-1.5 text-[0.625rem] font-semibold text-amber-700">conferir</span>}
                    {mapa[c.cls] && (
                      <span className="ml-1.5 rounded bg-brand-50 px-1.5 text-[0.625rem] font-semibold text-brand-700">{mapa[c.cls] === c.grupoAuto ? 'confirmada' : 'alterada'}</span>
                    )}
                  </div>
                  <div className="text-xs text-slate-400">{c.caminho.filter(Boolean).join(' › ')}</div>
                </td>
                <td className="px-2 py-1">
                  <select className="input cursor-pointer py-1 text-xs" value={c.grupo} onChange={(e) => onMapa([[c.cls, e.target.value as Grupo]])}>
                    {opcoes}
                  </select>
                </td>
                <td className="px-2 py-1 whitespace-nowrap">
                  {c.duvida && (
                    <button className="btn-secondary btn-sm" onClick={() => onMapa([[c.cls, c.grupo]])} title="O grupo mostrado está certo">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Confirmar
                    </button>
                  )}
                  {mapa[c.cls] && (
                    <button className="icon-btn h-7 w-7" title={`Voltar para a classificação automática (${GRUPOS[c.grupoAuto].nome})`} onClick={() => onMapa([[c.cls, null]])}>
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {!contas.length && (
              <tr>
                <td colSpan={4} className="py-8 text-center text-slate-400">
                  Envie um balancete para classificar as contas.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function Arquivos({ bases, mudar }: { bases: Base[]; mudar: (fn: (d: DadosGer) => DadosGer) => void }) {
  const [marcados, setMarcados] = useState<string[]>([])
  const alterar = (id: string, p: Partial<Base>) => mudar((d) => ({ ...d, bases: d.bases.map((b) => (b.id === id ? { ...b, ...p } : b)) }))
  const nomeTipo = (b: Base) => `${NOME_BASE[b.tipo]}${b.ini ? ` ${br(b.ini)} a ${br(b.fim)}` : ''}`
  function excluir(ids: string[]) {
    const alvo = bases.filter((b) => ids.includes(b.id))
    if (!alvo.length) return
    const lista = alvo.map((b) => `• ${nomeTipo(b)} — ${b.nome}`).join('\n')
    if (!confirm(`Excluir ${alvo.length === 1 ? 'este arquivo' : `estes ${alvo.length} arquivos`}?\n\n${lista}\n\nO relatório deixa de usar ${alvo.length === 1 ? 'os dados dele' : 'os dados deles'}. A classificação das contas continua salva.`)) return
    mudar((d) => ({ ...d, bases: d.bases.filter((x) => !ids.includes(x.id)) }))
    setMarcados((m) => m.filter((x) => !ids.includes(x)))
  }
  const todos = bases.length > 0 && marcados.length === bases.length
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <p className="flex-1 text-sm text-slate-600">
          Confira o tipo e o período de cada arquivo. O relatório usa o balancete que coincide com o período escolhido (ou a soma dos balancetes/razões mensais). Para trocar um arquivo, exclua o antigo
          e envie o novo — um arquivo do mesmo tipo e período substitui o anterior automaticamente.
        </p>
        {marcados.length > 0 && (
          <button className="btn-danger btn-sm" onClick={() => excluir(marcados)}>
            <Trash2 className="h-4 w-4" /> Excluir {marcados.length} selecionado(s)
          </button>
        )}
      </div>
      <table className="w-full text-sm">
        <thead className="border-b border-slate-200">
          <tr className="text-left text-[0.6875rem] font-semibold tracking-wide text-slate-400 uppercase">
            <th className="w-8 px-2 py-2">
              <input type="checkbox" checked={todos} onChange={(e) => setMarcados(e.target.checked ? bases.map((b) => b.id) : [])} aria-label="Selecionar todos" title="Selecionar todos" />
            </th>
            <th className="px-2 py-2">Tipo</th>
            <th className="px-2 py-2">Arquivo</th>
            <th className="px-2 py-2">De</th>
            <th className="px-2 py-2">Até</th>
            <th className="px-2 py-2">Conteúdo</th>
            <th className="px-2 py-2 text-right">Ações</th>
          </tr>
        </thead>
        <tbody>
          {bases.map((b) => (
            <tr key={b.id} className={`border-b border-slate-100 ${!b.ini || !b.fim ? 'bg-rose-50/50' : marcados.includes(b.id) ? 'bg-rose-50/30' : ''}`}>
              <td className="px-2 py-1.5">
                <input
                  type="checkbox"
                  checked={marcados.includes(b.id)}
                  onChange={(e) => setMarcados((m) => (e.target.checked ? [...m, b.id] : m.filter((x) => x !== b.id)))}
                  aria-label={`Selecionar ${b.nome}`}
                />
              </td>
              <td className="px-2 py-1.5">
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">{NOME_BASE[b.tipo]}</span>
              </td>
              <td className="px-2 py-1.5">
                <div className="max-w-xs truncate" title={b.nome}>
                  {b.nome}
                </div>
                {b.importado && <div className="text-xs text-slate-400">enviado em {new Date(b.importado).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</div>}
                {b.avisos?.map((x) => (
                  <div key={x} className="text-xs text-amber-700">
                    {x}
                  </div>
                ))}
              </td>
              <td className="px-2 py-1.5">
                <input type="date" className="input w-auto py-1" value={b.ini} onChange={(e) => alterar(b.id, { ini: e.target.value })} />
              </td>
              <td className="px-2 py-1.5">
                <input type="date" className="input w-auto py-1" value={b.fim} onChange={(e) => alterar(b.id, { fim: e.target.value })} />
              </td>
              <td className="px-2 py-1.5 text-xs text-slate-500">{b.balancete ? `${b.balancete.length} contas` : b.dre ? `${b.dre.length} linhas` : `${b.razao?.length ?? 0} contas`}</td>
              <td className="px-2 py-1.5 text-right">
                <button className="btn-danger btn-sm" onClick={() => excluir([b.id])}>
                  <Trash2 className="h-3.5 w-3.5" /> Excluir
                </button>
              </td>
            </tr>
          ))}
          {!bases.length && (
            <tr>
              <td colSpan={7} className="py-8 text-center text-slate-400">
                Nenhum arquivo enviado.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}
