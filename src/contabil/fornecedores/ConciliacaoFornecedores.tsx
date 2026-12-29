import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { AlertTriangle, CheckCircle2, CloudOff, FileText, FileUp, House, Info, Lightbulb, Loader2, LogOut, Plus, Scale, Sparkles, Wallet } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { gravarTela, parametrosDaTela } from '../../lib/lembrarTela'
import { Link } from '../../lib/rotas'
import { comRetentativa } from '../../lib/retentar'
import { baixarArquivo, TIPO_XLSX } from '../../lib/planilha'
import { BuscaCliente } from '../../components/BuscaCliente'
import { lerArquivoRazao, lerRazao } from './razao'
import {
  CONTA_FORNECEDORES,
  chavePeriodo,
  dadosVazios,
  dicas as gerarDicas,
  importar,
  lerChavePeriodo,
  normalizarDados,
  periodo,
  periodoDaData,
  periodosDoAno,
  removerLancamentos,
  resumir,
  resumoConciliacao,
  situacoes,
  zero,
  sugerirVinculos,
  vincular,
  NOME_TIPO,
  MESES_POR,
  type Dados,
  type Dica,
  type Periodo,
  type TipoPeriodo,
} from './conciliacao'
import { AbaAjustes, AbaBase, AbaComposicao, AbaEvolucao, AbaNotas, AbaResumo, ModalAusentes, ModalRelatorios, AbaPagamentos, AbaRazao, ModalTituloManual, type FiltroNotas, type FiltroPag } from './abas'
import { planilhaConciliacao } from './exportar'
import { RelatorioConciliacao } from './Relatorio'
import { fmtCnpj, fmtMoeda } from '../cmv/util'
import { NomeFerramenta } from '../../portal/NomeFerramenta'

interface Empresa {
  id: string
  codigo: number
  razao_social: string
  cnpj: string | null
  regime_tributario: string | null
}

export type Aba = 'resumo' | 'abertas' | 'conciliadas' | 'pagamentos' | 'composicao' | 'ajustes' | 'evolucao' | 'razao' | 'base'
const ABAS: Aba[] = ['resumo', 'abertas', 'conciliadas', 'pagamentos', 'composicao', 'ajustes', 'evolucao', 'razao', 'base']
const TIPOS: TipoPeriodo[] = ['mes', 'bimestre', 'trimestre', 'semestre', 'ano']

/** Empresa, conta, período e aba ficam no endereço: o F5 volta para a mesma tela. */
function lerEndereco() {
  const q = parametrosDaTela('conciliacao-fornecedores')
  const aba = (q.get('aba') === 'notas' ? 'abertas' : q.get('aba')) as Aba | null
  return { empresa: q.get('empresa') ?? '', conta: q.get('conta') ?? '', periodo: lerChavePeriodo(q.get('periodo')), aba: aba && ABAS.includes(aba) ? aba : null }
}

type EstadoSalvar = { s: 'ok'; quando: string } | { s: 'pendente' } | { s: 'salvando' } | { s: 'erro'; msg: string } | { s: 'conflito' }

export function ConciliacaoFornecedores({ session }: { session: Session }) {
  const inicial = useRef(lerEndereco())
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [clienteId, setClienteId] = useState(inicial.current.empresa)
  const [contas, setContas] = useState<string[]>([])
  const [conta, setConta] = useState(inicial.current.conta)
  const [registro, setRegistro] = useState<{ id: string | null; versao: string | null } | null>(null)
  const [dados, setDados] = useState<Dados | null>(null)
  const [per, setPer] = useState<Periodo>(() => inicial.current.periodo ?? periodoDaData('mes', new Date().toISOString().slice(0, 10)))
  const [aba, setAba] = useState<Aba>(inicial.current.aba ?? 'resumo')
  const [filtroNotas, setFiltroNotas] = useState<FiltroNotas>('aberto')
  const [filtroPag, setFiltroPag] = useState<FiltroPag>('pendentes')
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [salvar, setSalvar] = useState<EstadoSalvar>({ s: 'ok', quando: '' })
  const [novoTitulo, setNovoTitulo] = useState(false)
  const [ausentes, setAusentes] = useState<string[] | null>(null)
  const [escolhendo, setEscolhendo] = useState(false)
  const [relatorio, setRelatorio] = useState<Periodo | null>(null)
  const arquivoRef = useRef<HTMLInputElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const regRef = useRef(registro)
  regRef.current = registro
  const dadosRef = useRef(dados)
  dadosRef.current = dados
  const pedido = useRef(0)

  // empresas da Base de Clientes (departamento Contábil)
  useEffect(() => {
    comRetentativa(() => Promise.all([supabase.rpc('fech_empresas', { p_departamento: 'contabil' })])).then(([{ data, error }]) => {
      if (error) setErro(error.message)
      setEmpresas((data as Empresa[]) ?? [])
    })
  }, [])

  // guarda a tela no endereço (sem criar entrada no histórico do navegador)
  useEffect(() => {
    const q = new URLSearchParams()
    if (clienteId) q.set('empresa', clienteId)
    if (conta && conta !== CONTA_FORNECEDORES) q.set('conta', conta)
    q.set('periodo', chavePeriodo(per))
    q.set('aba', aba)
    gravarTela('conciliacao-fornecedores', q)
  }, [clienteId, conta, per, aba])

  // salvamento automático pendente: o navegador avisa antes de fechar
  useEffect(() => {
    if (salvar.s !== 'pendente' && salvar.s !== 'salvando') return
    const avisar = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', avisar)
    return () => window.removeEventListener('beforeunload', avisar)
  }, [salvar.s])

  const gravar = useCallback(async () => {
    timer.current = null
    const reg = regRef.current
    const d = dadosRef.current
    if (!reg || !d || !clienteId) return
    setSalvar({ s: 'salvando' })
    const fim = new Date().toISOString().slice(0, 10)
    const r = resumir(d, '1900-01-01', fim)
    const linha = { cliente_id: clienteId, conta: conta || CONTA_FORNECEDORES, dados: d, saldo_contabil: r.saldoContabil, saldo_conciliado: r.deveFicar }
    const q = reg.id
      ? supabase.from('conc_fornecedores').update(linha).eq('id', reg.id).eq('updated_at', reg.versao ?? '').select('id, updated_at')
      : supabase.from('conc_fornecedores').insert(linha).select('id, updated_at')
    const { data, error } = await q
    if (error) return setSalvar({ s: 'erro', msg: error.message })
    const row = (data as { id: string; updated_at: string }[] | null)?.[0]
    if (!row) return setSalvar({ s: 'conflito' })
    setRegistro({ id: row.id, versao: row.updated_at })
    // alteração feita enquanto gravava: grava de novo
    if (dadosRef.current !== d) agendar()
    else setSalvar({ s: 'ok', quando: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clienteId, conta])

  const gravarRef = useRef(gravar)
  gravarRef.current = gravar
  function agendar() {
    setSalvar({ s: 'pendente' })
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => gravarRef.current(), 1200)
  }

  function mudar(fn: (d: Dados) => Dados) {
    setDados((d) => (d ? fn(d) : d))
    agendar()
  }

  async function gravarJa() {
    if (timer.current) {
      clearTimeout(timer.current)
      await gravarRef.current()
    }
  }

  const carregar = useCallback(async (id: string, ct: string) => {
    const n = ++pedido.current
    setCarregando(true)
    setErro(null)
    const { data, error } = await supabase.from('conc_fornecedores').select('id, conta, dados, updated_at').eq('cliente_id', id).order('created_at')
    if (n !== pedido.current) return
    if (error) {
      setErro(error.message)
      setCarregando(false)
      return
    }
    const regs = (data as { id: string; conta: string; dados: Partial<Dados>; updated_at: string }[]) ?? []
    const nomes = regs.map((r) => r.conta)
    if (!nomes.includes(CONTA_FORNECEDORES) && !nomes.length) nomes.push(CONTA_FORNECEDORES)
    const escolhida = ct || nomes[0]
    if (!nomes.includes(escolhida)) nomes.push(escolhida)
    setContas(nomes)
    setConta(escolhida)
    const r = regs.find((x) => x.conta === escolhida)
    const d = r ? normalizarDados(r.dados) : dadosVazios()
    setRegistro({ id: r?.id ?? null, versao: r?.updated_at ?? null })
    setDados(d)
    setSalvar({ s: 'ok', quando: '' })
    setCarregando(false)
    return d
  }, [])

  // abre a empresa do endereço (F5)
  useEffect(() => {
    if (inicial.current.empresa) carregar(inicial.current.empresa, inicial.current.conta)
  }, [carregar])

  async function escolherEmpresa(id: string) {
    await gravarJa()
    setClienteId(id)
    setDados(null)
    setRegistro(null)
    if (!id) return
    const d = await carregar(id, '')
    // abre no último mês com movimento
    const ultima = d?.lancs[d.lancs.length - 1]?.data
    if (ultima) setPer(periodoDaData(per.tipo, ultima))
  }

  async function escolherConta(c: string) {
    if (c === '__nova__') {
      const nome = prompt('Nome da conta contábil (ex.: Fornecedores estrangeiros, Fretes a pagar):')?.trim()
      if (!nome) return
      c = nome
    }
    await gravarJa()
    await carregar(clienteId, c)
  }

  async function importarArquivos(files: FileList | null) {
    if (!files?.length || !dados) return
    setErro(null)
    let d = dados
    const msgs: string[] = []
    // um lançamento só "saiu do razão" se nenhum dos arquivos enviados juntos (que cobrem a data dele) o tiver
    const marcados: { ids: Set<string>; inicio: string; fim: string }[] = []
    for (const f of [...files]) {
      try {
        const lido = lerRazao(await lerArquivoRazao(f))
        if (!lido.lancs.length) throw new Error('nenhum lançamento encontrado.')
        const res = importar(d, lido.lancs, { nome: f.name, saldoAnterior: lido.saldoAnterior, periodo: lido.periodo })
        if (res.faixa) marcados.push({ ids: new Set(res.ausentes), inicio: res.faixa.ini, fim: res.faixa.fim })
        d = res.dados
        msgs.push(
          `${f.name}: ${res.novos} lançamento(s) novo(s)${res.repetidos ? `, ${res.repetidos} já existente(s) ignorado(s)` : ''}, ${res.titulosNovos} nota(s) nova(s)` +
            `${lido.contas.length > 1 ? ` — razão com ${lido.contas.length} contas (fornecedor = nome da subconta)` : ''}.`,
          ...lido.avisos,
          ...res.avisos,
        )
      } catch (e) {
        msgs.push(`${f.name}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    const candidatos = new Set(marcados.flatMap((m) => [...m.ids]))
    const sairam = d.lancs.filter((l) => candidatos.has(l.id) && marcados.every((m) => l.data < m.inicio || l.data > m.fim || m.ids.has(l.id)))
    if (sairam.length) msgs.push(`${sairam.length} lançamento(s) que estavam salvos não aparecem mais no razão deste período — escolha se exclui ou mantém.`)
    setDados(d)
    agendar()
    setAviso(msgs.join('\n'))
    if (sairam.length) setAusentes(sairam.map((l) => l.id))
    const ultima = d.lancs[d.lancs.length - 1]?.data
    if (ultima) setPer(periodoDaData(per.tipo, ultima))
  }

  const empresa = empresas.find((e) => e.id === clienteId) ?? null
  const doRazao = useMemo(() => dados?.lancs.filter((l) => !l.manual) ?? [], [dados])
  const contaNome = conta || CONTA_FORNECEDORES
  const res = useMemo(() => (dados ? resumir(dados, per.ini, per.fim, contaNome) : null), [dados, per, contaNome])
  const sugestoes = useMemo(() => (dados ? sugerirVinculos(dados) : []), [dados])
  const sits = useMemo(() => (dados ? situacoes(dados, per.fim) : []), [dados, per.fim])
  const rc = useMemo(() => (dados ? resumoConciliacao(dados, per.ini, per.fim) : null), [dados, per])
  const listaDicas = useMemo(() => (dados && res ? gerarDicas(dados, per.fim, sugestoes, res) : []), [dados, per.fim, sugestoes, res])
  const anos = useMemo(() => {
    const s = new Set<number>([new Date().getFullYear(), per.ano])
    for (const l of dados?.lancs ?? []) s.add(Number(l.data.slice(0, 4)))
    return [...s].sort()
  }, [dados, per.ano])

  function autoConciliar() {
    const fortes = sugestoes.filter((s) => s.forte)
    if (!fortes.length) return
    mudar((d) => fortes.reduce((acc, s) => vincular(acc, s.lanc, s.tit), d))
    setAviso(`${fortes.length} pagamento(s) vinculado(s) automaticamente. Veja na aba Conciliadas; para desfazer, abra a nota e clique no ícone de desvincular.`)
  }

  function acaoDica(d: Dica) {
    if (d.acao === 'auto') return autoConciliar()
    if (d.acao === 'pagamentos') {
      setFiltroPag('pendentes')
      return setAba('pagamentos')
    }
    if (d.acao === 'ajustes') return setAba('ajustes')
    const mapa: Record<string, FiltroNotas> = { antigos: 'antigos', pago_maior: 'pago_maior', duplicidade: 'duplicidade', sem_forn: 'sem_forn' }
    if (d.acao && mapa[d.acao]) {
      setFiltroNotas(mapa[d.acao])
      setAba('abertas')
    }
  }

  function exportar(p: Periodo) {
    if (!dados || !empresa) return
    const arq = planilhaConciliacao(dados, p, contaNome, empresa)
    baixarArquivo(`Conciliacao fornecedores - ${String(empresa.codigo).padStart(3, '0')} - ${p.curto.replace(/\//g, '-')}.xlsx`, arq, TIPO_XLSX)
  }

  const indicador = (() => {
    if (!registro) return null
    if (salvar.s === 'salvando' || salvar.s === 'pendente')
      return (
        <span className="flex items-center gap-1.5 text-xs text-slate-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Salvando...
        </span>
      )
    if (salvar.s === 'erro')
      return (
        <button className="flex items-center gap-1.5 text-xs font-semibold text-rose-600" onClick={() => gravarRef.current()} title={salvar.msg}>
          <CloudOff className="h-3.5 w-3.5" /> Erro ao salvar — tentar de novo
        </button>
      )
    if (salvar.s === 'conflito')
      return (
        <button className="flex items-center gap-1.5 text-xs font-semibold text-rose-600" onClick={() => carregar(clienteId, conta)}>
          <AlertTriangle className="h-3.5 w-3.5" /> Outra pessoa alterou esta conciliação — recarregar
        </button>
      )
    return (
      <span className="flex items-center gap-1.5 text-xs text-emerald-600">
        <CheckCircle2 className="h-3.5 w-3.5" /> {salvar.quando ? `Salvo às ${salvar.quando}` : registro.id ? 'Tudo salvo' : 'Nada para salvar'}
      </span>
    )
  })()

  const periodosLista = periodosDoAno(per.tipo, per.ano)

  if (relatorio && dados && empresa)
    return <RelatorioConciliacao dados={dados} empresa={empresa} conta={contaNome} per={relatorio} onVoltar={() => setRelatorio(null)} />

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
            · <NomeFerramenta padrao="Conciliação de Fornecedores" />
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl"><NomeFerramenta padrao="Conciliação de Fornecedores" /></h1>
          <p className="mt-1 text-sm text-white/60">
            Importe o razão da conta de fornecedores a pagar, vincule os pagamentos às notas (à vista ou parcela a parcela) e registre os ajustes. Tudo fica salvo por empresa.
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
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Conta contábil</span>
              <select className="input cursor-pointer py-2" value={contaNome} onChange={(e) => escolherConta(e.target.value)} disabled={!clienteId}>
                {(contas.length ? contas : [CONTA_FORNECEDORES]).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                <option value="__nova__">+ Outra conta...</option>
              </select>
            </div>
            <div className="flex items-end gap-2">
              <input ref={arquivoRef} type="file" accept=".xlsx,.csv,.txt,.xls,.html" multiple className="hidden" onChange={(e) => importarArquivos(e.target.files).finally(() => (e.target.value = ''))} />
              <button className="btn-primary btn-sm h-[2.6rem]" onClick={() => arquivoRef.current?.click()} disabled={!dados}>
                <FileUp className="h-4 w-4" /> Importar razão
              </button>
              <button className="btn-secondary btn-sm h-[2.6rem]" onClick={() => setEscolhendo(true)} disabled={!dados?.lancs.length}>
                <FileText className="h-4 w-4" /> Relatórios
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
                  Razão importado: <b className="text-slate-700">{doRazao.length ? `${doRazao.length} lançamentos, de ${br(doRazao[0].data)} a ${br(doRazao[doRazao.length - 1].data)}` : 'nenhum'}
                  {doRazao.length < dados.lancs.length && ` · ${dados.lancs.length - doRazao.length} pagamento(s) manual(is)`}</b>
                </span>
              )}
              <span className="ml-auto">{indicador}</span>
            </div>
          )}
        </section>

        {erro && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium whitespace-pre-line text-rose-600">{erro}</p>}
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
            <Wallet className="mx-auto mb-2 h-8 w-8 text-slate-300" />
            Escolha a empresa para abrir a conciliação da conta de fornecedores.
          </div>
        )}
        {clienteId && carregando && <p className="text-sm text-slate-400">Carregando conciliação...</p>}

        {clienteId && !carregando && dados && res && rc && (
          <>
            {!dados.lancs.length && !dados.titulos.length ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-sm text-slate-600">
                <h2 className="mb-2 text-base font-bold text-slate-800">Comece importando o razão</h2>
                <ol className="list-decimal space-y-1 pl-5">
                  <li>
                    No sistema contábil, gere o <b>Razão</b> da conta de <b>Fornecedores a pagar</b> (pode ser a conta sintética com todas as subcontas) e exporte em <b>Excel (.xlsx)</b> ou{' '}
                    <b>.csv</b>.
                  </li>
                  <li>Clique em <b>Importar razão</b>. Cada crédito vira uma nota; o número da NF e o fornecedor são lidos do histórico (ou do nome da subconta).</li>
                  <li>Use <b>Conciliar automaticamente</b> para bater os pagamentos à vista e as parcelas com a mesma NF e valor; o resto você vincula ou classifica.</li>
                  <li>Pode importar os meses seguintes depois: lançamentos repetidos são ignorados e o que você já conciliou é mantido.</li>
                </ol>
                <button className="btn-primary btn-sm mt-4" onClick={() => arquivoRef.current?.click()}>
                  <FileUp className="h-4 w-4" /> Importar razão
                </button>
              </div>
            ) : (
              <>
                <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
                  <div className="mb-4 flex flex-wrap items-center gap-3">
                    <div className="flex rounded-xl bg-slate-100 p-1">
                      {TIPOS.map((t) => (
                        <button
                          key={t}
                          className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${per.tipo === t ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                          onClick={() => setPer(periodoDaData(t, per.ini))}
                        >
                          {NOME_TIPO[t]}
                        </button>
                      ))}
                    </div>
                    {per.tipo !== 'ano' && (
                      <select className="input w-auto cursor-pointer py-1.5" value={per.n} onChange={(e) => setPer(periodo(per.tipo, per.ano, Number(e.target.value)))} aria-label="Período">
                        {periodosLista.map((p) => (
                          <option key={p.n} value={p.n}>
                            {per.tipo === 'mes' ? p.rotulo.split(' de ')[0] : p.rotulo.replace(` de ${p.ano}`, '')}
                          </option>
                        ))}
                      </select>
                    )}
                    <select className="input w-auto cursor-pointer py-1.5" value={per.ano} onChange={(e) => setPer(periodo(per.tipo, Number(e.target.value), Math.min(per.n, 12 / MESES_POR[per.tipo])))} aria-label="Ano">
                      {anos.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </select>
                    <h2 className="text-lg font-bold text-slate-800">{per.rotulo}</h2>
                    <span className="text-xs text-slate-400">
                      {br(per.ini)} a {br(per.fim)} · {res.qtdLancs} lançamento(s)
                    </span>
                  </div>

                  <div className="grid gap-3 lg:grid-cols-3">
                    <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200">
                      <div className="text-xs font-bold tracking-wide text-slate-500 uppercase">1. Saldo no razão</div>
                      <div className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">{fmtMoeda(res.saldoContabil)}</div>
                      <div className="text-xs text-slate-500">como está na contabilidade em {br(per.fim)}</div>
                      <div className="mt-3 space-y-1 border-t border-slate-200 pt-2 text-sm">
                        <Linha rotulo={`Saldo em ${br(diaAnterior(per.ini))}`} valor={res.saldoAnterior} />
                        <Linha rotulo="(+) Notas lançadas no período" valor={res.creditos} />
                        <Linha rotulo="(−) Pagamentos no período" valor={-res.debitos} />
                      </div>
                    </div>
                    <div className="rounded-2xl bg-gradient-to-br from-brand-600 to-brand-500 p-4 text-white shadow-md shadow-brand-500/20">
                      <div className="text-xs font-bold tracking-wide text-white/80 uppercase">2. Saldo que deve ficar na conta</div>
                      <div className="mt-1 text-2xl font-extrabold tabular-nums">{fmtMoeda(res.deveFicar)}</div>
                      <div className="text-xs text-white/75">soma das notas ainda não pagas em {br(per.fim)}</div>
                      <div className="mt-3 space-y-1 border-t border-white/20 pt-2 text-sm">
                        <button className="flex w-full cursor-pointer justify-between hover:underline" onClick={() => setAba('abertas')}>
                          <span>Notas não conciliadas</span>
                          <b>{rc.naoConciliadas.length}</b>
                        </button>
                        <button className="flex w-full cursor-pointer justify-between hover:underline" onClick={() => setAba('ajustes')}>
                          <span>Ajustes a lançar (até o fim)</span>
                          <b className="tabular-nums">{fmtMoeda(res.ajustesAcum)}</b>
                        </button>
                        <button className="flex w-full cursor-pointer justify-between hover:underline" onClick={() => setAba('composicao')}>
                          <span>Ver por fornecedor</span>
                          <span>→</span>
                        </button>
                      </div>
                    </div>
                    <div className={`rounded-2xl p-4 ring-1 ${zero(res.diferenca) ? 'bg-emerald-50 ring-emerald-200' : 'bg-rose-50 ring-rose-200'}`}>
                      <div className={`text-xs font-bold tracking-wide uppercase ${zero(res.diferenca) ? 'text-emerald-700' : 'text-rose-700'}`}>3. Situação da conciliação</div>
                      {zero(res.diferenca) ? (
                        <>
                          <div className="mt-1 flex items-center gap-2 text-2xl font-extrabold text-emerald-700">
                            <CheckCircle2 className="h-6 w-6" /> Conciliado
                          </div>
                          <div className="text-xs text-emerald-800">
                            {zero(res.ajustesAcum) ? `O razão fecha com as notas em aberto.` : `Lance os ajustes (${fmtMoeda(res.ajustesAcum)}) e o razão fica com ${fmtMoeda(res.deveFicar)}.`}
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="mt-1 text-2xl font-extrabold text-rose-700 tabular-nums">Falta {fmtMoeda(Math.abs(res.diferenca))}</div>
                          <button
                            className="text-left text-xs text-rose-800 hover:underline"
                            onClick={() => {
                              setFiltroPag('pendentes')
                              setAba('pagamentos')
                            }}
                          >
                            {res.pendentes.length} pagamento(s) sem nota até {br(per.fim)} — clique para vincular ou classificar
                          </button>
                        </>
                      )}
                      <div className="mt-3 space-y-2 border-t border-black/5 pt-2">
                        <Progresso rotulo="Notas do período conciliadas" feito={rc.notasPeriodo.conciliadas} total={rc.notasPeriodo.total} />
                        <Progresso
                          rotulo="Pagamentos do período com nota"
                          feito={rc.pagamentosPeriodo.vinculados + rc.pagamentosPeriodo.classificados}
                          total={rc.pagamentosPeriodo.total}
                        />
                      </div>
                    </div>
                  </div>

                  {listaDicas.some((d) => d.nivel !== 'ok') && (
                    <div className="mt-3 rounded-xl border border-brand-100 bg-brand-50/50 px-4 py-3">
                      <div className="mb-1.5 flex items-center gap-2 text-sm font-bold text-brand-800">
                        <Lightbulb className="h-4 w-4" /> O que falta fazer
                        {sugestoes.some((s) => s.forte) && (
                          <button className="btn-primary btn-sm ml-auto" onClick={autoConciliar}>
                            <Sparkles className="h-4 w-4" /> Conciliar automaticamente ({sugestoes.filter((s) => s.forte).length})
                          </button>
                        )}
                      </div>
                      <ul className="space-y-1 text-sm">
                        {listaDicas
                          .filter((d) => d.nivel !== 'ok')
                          .map((d) => (
                            <li key={d.id} className="flex items-start gap-2">
                              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${{ alerta: 'bg-rose-500', atencao: 'bg-amber-500', info: 'bg-brand-500', ok: 'bg-emerald-500' }[d.nivel]}`} />
                              {d.acao ? (
                                <button className="cursor-pointer text-left text-slate-700 hover:text-brand-700 hover:underline" onClick={() => acaoDica(d)}>
                                  {d.texto}
                                </button>
                              ) : (
                                <span className="text-slate-700">{d.texto}</span>
                              )}
                            </li>
                          ))}
                      </ul>
                    </div>
                  )}
                </section>

                <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
                  <div className="mb-4 flex items-center gap-1 overflow-x-auto border-b border-slate-200">
                    {(
                      [
                        ['resumo', `Resumo do ${NOME_TIPO[per.tipo].toLowerCase()}`, null],
                        ['abertas', 'Não conciliadas', rc.naoConciliadas.length],
                        ['conciliadas', 'Conciliadas', rc.conciliadas.length],
                        ['pagamentos', 'Pagamentos sem nota', res.pendentes.length],
                        ['ajustes', 'Ajustes a lançar', res.ajustesPeriodo.length],
                        ['composicao', 'Por fornecedor', null],
                        ['evolucao', `Evolução ${per.ano}`, null],
                        ['razao', 'Razão', null],
                        ['base', 'Base normativa', null],
                      ] as [Aba, string, number | null][]
                    ).map(([k, t, n], i) => (
                      <Fragment key={k}>
                        {i === 5 && <span className="mx-2 h-5 w-px shrink-0 bg-slate-200" />}
                        <button
                          className={`-mb-px flex cursor-pointer items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-semibold whitespace-nowrap transition ${aba === k ? 'border-brand-600 text-brand-700' : `border-transparent ${i >= 5 ? 'text-slate-400' : 'text-slate-600'} hover:text-slate-900`}`}
                          onClick={() => setAba(k)}
                        >
                          {k === 'abertas' && <span className="h-2 w-2 rounded-full bg-amber-500" />}
                          {k === 'conciliadas' && <span className="h-2 w-2 rounded-full bg-emerald-500" />}
                          {k === 'pagamentos' && <span className={`h-2 w-2 rounded-full ${n ? 'bg-rose-500' : 'bg-emerald-500'}`} />}
                          {k === 'base' && <Scale className="h-3.5 w-3.5" />}
                          {t}
                          {n !== null && <span className={`rounded-full px-1.5 text-xs ${aba === k ? 'bg-brand-100' : 'bg-slate-100'}`}>{n}</span>}
                        </button>
                      </Fragment>
                    ))}
                    {aba === 'abertas' && (
                      <button className="btn-secondary btn-sm mb-1 ml-auto shrink-0" onClick={() => setNovoTitulo(true)}>
                        <Plus className="h-4 w-4" /> Nota manual
                      </button>
                    )}
                  </div>
                  {aba === 'resumo' && <AbaResumo rc={rc} res={res} per={per} onAba={setAba} onAuto={autoConciliar} fortes={sugestoes.filter((s) => s.forte).length} />}
                  {aba === 'abertas' && <AbaNotas modo="abertas" dados={dados} sits={sits} rc={rc} per={per} filtro={filtroNotas} onFiltro={setFiltroNotas} mudar={mudar} />}
                  {aba === 'conciliadas' && <AbaNotas modo="conciliadas" dados={dados} sits={sits} rc={rc} per={per} filtro={filtroNotas} onFiltro={setFiltroNotas} mudar={mudar} />}
                  {aba === 'pagamentos' && <AbaPagamentos dados={dados} per={per} sugestoes={sugestoes} filtro={filtroPag} onFiltro={setFiltroPag} mudar={mudar} onAuto={autoConciliar} />}
                  {aba === 'composicao' && <AbaComposicao dados={dados} per={per} />}
                  {aba === 'ajustes' && <AbaAjustes dados={dados} res={res} per={per} conta={contaNome} mudar={mudar} />}
                  {aba === 'evolucao' && <AbaEvolucao dados={dados} per={per} conta={contaNome} onPeriodo={setPer} />}
                  {aba === 'razao' && <AbaRazao dados={dados} per={per} mudar={mudar} />}
                  {aba === 'base' && <AbaBase />}
                </section>
              </>
            )}
          </>
        )}
      </main>
      {escolhendo && dados && (
        <ModalRelatorios
          per={per}
          anos={anos}
          onClose={() => setEscolhendo(false)}
          onPdf={(p) => {
            setEscolhendo(false)
            setRelatorio(p)
            window.scrollTo({ top: 0 })
          }}
          onExcel={(p) => exportar(p)}
        />
      )}
      {ausentes && dados && (
        <ModalAusentes
          dados={dados}
          ids={ausentes}
          onClose={() => setAusentes(null)}
          onExcluir={(ids) => {
            mudar((d) => removerLancamentos(d, ids))
            setAviso(`${ids.length} lançamento(s) excluído(s) porque saíram do razão.`)
            setAusentes(null)
          }}
        />
      )}
      {novoTitulo && dados && (
        <ModalTituloManual
          per={per}
          onClose={() => setNovoTitulo(false)}
          onSalvar={(t) => {
            mudar((d) => ({ ...d, titulos: [...d.titulos, t] }))
            setNovoTitulo(false)
          }}
        />
      )}
    </div>
  )
}

const br = (iso: string) => iso.split('-').reverse().join('/')
const diaAnterior = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

function Linha({ rotulo, valor }: { rotulo: string; valor: number }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="text-slate-600">{rotulo}</span>
      <span className="font-semibold text-slate-800 tabular-nums">{fmtMoeda(valor)}</span>
    </div>
  )
}

function Progresso({ rotulo, feito, total }: { rotulo: string; feito: number; total: number }) {
  const pct = total ? Math.round((feito / total) * 100) : 100
  return (
    <div>
      <div className="flex justify-between text-xs text-slate-600">
        <span>{rotulo}</span>
        <b>
          {feito} de {total}
        </b>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-white ring-1 ring-black/5">
        <div className={`h-full rounded-full ${pct === 100 ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}
