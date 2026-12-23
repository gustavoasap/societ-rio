// Projeção de alíquota do Simples Nacional (Departamento Fiscal).
// Escolhe a empresa da Base de Clientes (o início de atividade vem da data de abertura), as atividades (anexos)
// e informa o faturamento de cada mês, segregado por atividade. Tudo fica salvo por empresa (tabela sn_projecoes).
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { AlertTriangle, Calculator, CheckCircle2, ChevronDown, ChevronRight, CloudOff, FileSpreadsheet, FileText, House, Info, Loader2, LogOut, Plus, Trash2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Link } from '../../lib/rotas'
import { comRetentativa } from '../../lib/retentar'
import { baixarArquivo, TIPO_XLSX } from '../../lib/planilha'
import { lerNumeroBR } from '../../lib/format'
import { BuscaCliente } from '../../components/BuscaCliente'
import {
  ANEXOS_ATIVIDADE,
  BASE_LEGAL,
  CURTO_ANEXO,
  DESCRICAO_PADRAO,
  FATOR_R_MINIMO,
  NOME_ANEXO,
  NOME_REGRA,
  calcular,
  dadosVazios,
  memoriaRbt12,
  mesesEntre,
  normalizarDados,
  r2,
  somarMeses,
  type AnexoAtividade,
  type Dados,
  type LinhaMes,
} from './calculo'
import { mesAno, planilhaProjecao } from './exportar'
import { RelatorioProjecao } from './Relatorio'
import { NomeFerramenta } from '../../portal/NomeFerramenta'

interface Empresa {
  id: string
  codigo: number
  razao_social: string
  cnpj: string | null
  data_abertura: string | null
  regime_tributario: string | null
}

type EstadoSalvar = { s: 'ok'; quando: string } | { s: 'pendente' } | { s: 'salvando' } | { s: 'erro'; msg: string } | { s: 'conflito' }

const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const pct = (v: number | null, d = 4) => (v === null ? '—' : `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })}%`)
const br = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—')
const fmtCnpj = (c: string | null) => (c && c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : (c ?? ''))
const mesAtual = () => new Date().toISOString().slice(0, 7)
const numBR = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Campo de valor em R$: aceita "10.000,50", "10000.5" e colar uma coluna do Excel (preenche os meses seguintes). */
function CampoValor({ col, valor, onChange, onColarVarios, disabled }: { col: string; valor: number | undefined; onChange: (v: number | undefined) => void; onColarVarios?: (v: (number | undefined)[]) => void; disabled?: boolean }) {
  const [texto, setTexto] = useState<string | null>(null)
  return (
    <input
      className="input h-8 w-28 px-2 py-1 text-right text-sm tabular-nums"
      inputMode="decimal"
      data-col={col}
      disabled={disabled}
      placeholder="—"
      value={texto ?? (valor === undefined ? '' : numBR(valor))}
      onFocus={(e) => {
        setTexto(valor === undefined ? '' : numBR(valor))
        requestAnimationFrame(() => e.target.select())
      }}
      onChange={(e) => setTexto(e.target.value)}
      onBlur={() => {
        if (texto !== null) {
          const n = lerNumeroBR(texto)
          const novo = texto.trim() === '' ? undefined : n === null ? valor : r2(n)
          if (novo !== valor) onChange(novo)
        }
        setTexto(null)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          const inputs = [...document.querySelectorAll<HTMLInputElement>(`input[data-col="${e.currentTarget.dataset.col}"]`)]
          const i = inputs.indexOf(e.currentTarget)
          const prox = inputs[i + (e.key === 'ArrowUp' ? -1 : 1)]
          e.currentTarget.blur()
          prox?.focus()
        }
      }}
      onPaste={(e) => {
        const linhas = e.clipboardData.getData('text').split(/\r?\n/).map((l) => l.split('\t')[0].trim())
        while (linhas.length && !linhas[linhas.length - 1]) linhas.pop()
        if (linhas.length > 1 && onColarVarios) {
          e.preventDefault()
          setTexto(null)
          onColarVarios(linhas.map((l) => (l ? (lerNumeroBR(l) ?? undefined) : undefined)))
        }
      }}
    />
  )
}

export function ProjecaoSimples({ session }: { session: Session }) {
  const inicial = useRef(new URLSearchParams(window.location.search).get('empresa') ?? '')
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [clienteId, setClienteId] = useState(inicial.current)
  const [registro, setRegistro] = useState<{ id: string | null; versao: string | null } | null>(null)
  const [dados, setDados] = useState<Dados | null>(null)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [salvar, setSalvar] = useState<EstadoSalvar>({ s: 'ok', quando: '' })
  const [todos, setTodos] = useState(false)
  const [extras, setExtras] = useState(0)
  const [abertos, setAbertos] = useState<Set<string>>(new Set())
  const [relatorio, setRelatorio] = useState(false)
  const [verLegal, setVerLegal] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const regRef = useRef(registro)
  regRef.current = registro
  const dadosRef = useRef(dados)
  dadosRef.current = dados
  const pedido = useRef(0)

  useEffect(() => {
    comRetentativa(() => Promise.all([supabase.rpc('fech_empresas', { p_departamento: 'fiscal' })])).then(([{ data, error }]) => {
      if (error) setErro(error.message)
      setEmpresas((data as Empresa[]) ?? [])
    })
  }, [])

  useEffect(() => {
    const q = new URLSearchParams()
    if (clienteId) q.set('empresa', clienteId)
    const novo = `${window.location.pathname}${q.toString() ? `?${q}` : ''}`
    if (novo !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(window.history.state, '', novo)
  }, [clienteId])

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
    const linha = { cliente_id: clienteId, dados: d }
    const q = reg.id
      ? supabase.from('sn_projecoes').update(linha).eq('id', reg.id).eq('updated_at', reg.versao ?? '').select('id, updated_at')
      : supabase.from('sn_projecoes').insert(linha).select('id, updated_at')
    const { data, error } = await q
    if (error) return setSalvar({ s: 'erro', msg: error.message })
    const row = (data as { id: string; updated_at: string }[] | null)?.[0]
    if (!row) return setSalvar({ s: 'conflito' })
    setRegistro({ id: row.id, versao: row.updated_at })
    if (dadosRef.current !== d) agendar()
    else setSalvar({ s: 'ok', quando: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clienteId])

  const gravarRef = useRef(gravar)
  gravarRef.current = gravar
  function agendar() {
    setSalvar({ s: 'pendente' })
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => gravarRef.current(), 1000)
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

  const carregar = useCallback(async (id: string, abertura: string) => {
    const n = ++pedido.current
    setCarregando(true)
    setErro(null)
    const { data, error } = await supabase.from('sn_projecoes').select('id, dados, updated_at').eq('cliente_id', id).maybeSingle()
    if (n !== pedido.current) return
    setCarregando(false)
    if (error) return setErro(error.message)
    const r = data as { id: string; dados: Partial<Dados>; updated_at: string } | null
    setRegistro({ id: r?.id ?? null, versao: r?.updated_at ?? null })
    setDados(r ? normalizarDados(r.dados, abertura) : dadosVazios(abertura))
    setSalvar({ s: 'ok', quando: '' })
    setTodos(false)
    setExtras(0)
    setAbertos(new Set())
  }, [])

  // abre a empresa do endereço (F5) quando a lista chegar
  const abriuInicial = useRef(false)
  useEffect(() => {
    if (abriuInicial.current || !inicial.current || !empresas.length) return
    abriuInicial.current = true
    const e = empresas.find((x) => x.id === inicial.current)
    if (e) carregar(e.id, e.data_abertura ?? '')
  }, [empresas, carregar])

  async function escolherEmpresa(id: string) {
    await gravarJa()
    setClienteId(id)
    setDados(null)
    setRegistro(null)
    const e = empresas.find((x) => x.id === id)
    if (e) await carregar(e.id, e.data_abertura ?? '')
  }

  const empresa = empresas.find((e) => e.id === clienteId) ?? null
  const ini = dados?.inicio?.slice(0, 7) ?? ''
  const temFatorR = !!dados?.atividades.some((a) => a.anexo === 'III_V')

  // Período mostrado: até o mês seguinte ao último informado (ou o mês atual), mais os meses acrescentados
  const { de, ate } = useMemo(() => {
    if (!dados || !ini) return { de: '', ate: '' }
    const informados = Object.keys(dados.meses)
      .filter((c) => c >= ini && dados.atividades.some((a) => dados.meses[c]?.receitas[a.id] !== undefined))
      .sort()
    const ultimo = informados[informados.length - 1]
    let fim = ultimo ? somarMeses(ultimo, 1) : ini
    if (fim < mesAtual()) fim = mesAtual()
    if (fim < ini) fim = ini
    fim = somarMeses(fim, extras)
    const inicioMostrado = todos ? ini : [ini, somarMeses(fim, -23)].sort()[1]
    return { de: inicioMostrado, ate: fim }
  }, [dados, ini, todos, extras])

  const linhas = useMemo(() => (dados && de ? calcular(dados, de, ate) : []), [dados, de, ate])
  const escondidos = dados && ini && de ? mesesEntre(ini, de) : 0

  const comReceita = linhas.filter((l) => l.informado)
  const ultima = comReceita[comReceita.length - 1]
  const proxima = linhas.find((l) => (ultima ? l.mes === ultima.mes + 1 : !l.informado))
  const anoAtual = String(new Date().getFullYear())
  const doAno = linhas.filter((l) => l.competencia.startsWith(anoAtual))
  const impostoAno = r2(doAno.reduce((t, l) => t + l.imposto, 0))
  const receitaAno = r2(doAno.reduce((t, l) => t + l.receita, 0))

  function setReceita(comp: string, atividade: string, v: number | undefined) {
    mudar((d) => {
      const m = d.meses[comp] ?? { receitas: {} }
      const receitas = { ...m.receitas }
      if (v === undefined) delete receitas[atividade]
      else receitas[atividade] = v
      return { ...d, meses: { ...d.meses, [comp]: { ...m, receitas } } }
    })
  }
  function setFolha(comp: string, v: number | undefined) {
    mudar((d) => {
      const m = d.meses[comp] ?? { receitas: {} }
      return { ...d, meses: { ...d.meses, [comp]: { ...m, folha: v } } }
    })
  }
  function colar(comp: string, valores: (number | undefined)[], aplicar: (c: string, v: number | undefined) => void) {
    valores.forEach((v, k) => aplicar(somarMeses(comp, k), v === undefined ? undefined : r2(v)))
    const ultimoComp = somarMeses(comp, valores.length - 1)
    if (ultimoComp > ate) setExtras((x) => x + mesesEntre(ate, ultimoComp))
  }

  function addAtividade(anexo: AnexoAtividade) {
    mudar((d) => ({ ...d, atividades: [...d.atividades, { id: crypto.randomUUID(), anexo, descricao: DESCRICAO_PADRAO[anexo] }] }))
  }
  function removerAtividade(id: string) {
    if (!dados) return
    const usada = Object.values(dados.meses).some((m) => m.receitas[id] !== undefined)
    if (usada && !confirm('Esta atividade tem faturamento informado. Remover a atividade apaga esses valores. Continuar?')) return
    mudar((d) => ({
      ...d,
      atividades: d.atividades.filter((a) => a.id !== id),
      meses: Object.fromEntries(
        Object.entries(d.meses).map(([c, m]) => {
          const receitas = { ...m.receitas }
          delete receitas[id]
          return [c, { ...m, receitas }]
        }),
      ),
    }))
  }

  function exportarExcel() {
    if (!dados || !empresa || !linhas.length) return
    const arq = planilhaProjecao(dados, linhas, empresa)
    baixarArquivo(`Projecao Simples Nacional - ${String(empresa.codigo).padStart(3, '0')} - ${mesAno(de).replace('/', '-')} a ${mesAno(ate).replace('/', '-')}.xlsx`, arq, TIPO_XLSX)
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
        <button className="flex items-center gap-1.5 text-xs font-semibold text-rose-600" onClick={() => empresa && carregar(empresa.id, empresa.data_abertura ?? '')}>
          <AlertTriangle className="h-3.5 w-3.5" /> Outra pessoa alterou esta projeção — recarregar
        </button>
      )
    return (
      <span className="flex items-center gap-1.5 text-xs text-emerald-600">
        <CheckCircle2 className="h-3.5 w-3.5" /> {salvar.quando ? `Salvo às ${salvar.quando}` : registro.id ? 'Tudo salvo' : 'Nada para salvar'}
      </span>
    )
  })()

  if (relatorio && dados && empresa && linhas.length) return <RelatorioProjecao dados={dados} linhas={linhas} empresa={empresa} onVoltar={() => setRelatorio(false)} />

  const regimeSimples = !empresa?.regime_tributario || /simples|mei/i.test(empresa.regime_tributario)
  const cartao = 'rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]'
  const th = 'px-2 py-2 text-right text-[0.68rem] font-semibold uppercase tracking-wide text-slate-500 whitespace-nowrap'
  const thL = th.replace('text-right', 'text-left')
  const td = 'px-2 py-1.5 text-right tabular-nums whitespace-nowrap'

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
            · <NomeFerramenta padrao="Projeção Simples Nacional" />
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl"><NomeFerramenta padrao="Projeção Simples Nacional" /></h1>
          <p className="mt-1 text-sm text-white/60">
            Informe o faturamento de cada mês (por atividade) e veja a RBT12, a faixa, a alíquota efetiva e o imposto. O mês seguinte já sai projetado. Tudo fica salvo por empresa.
          </p>
        </div>
      </div>

      <main className="w-full max-w-none space-y-5 px-3 py-6 sm:px-4 md:px-6 lg:px-8">
        <section className={cartao}>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_12rem_auto]">
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Empresa</span>
              <BuscaCliente itens={empresas} value={clienteId} onChange={escolherEmpresa} />
            </div>
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-slate-600" title="Vem da data de abertura da Base de Clientes. Pode ser alterado (ex.: data de início efetivo das atividades).">
                Início de atividade
              </span>
              <input
                type="date"
                className="input py-2"
                value={dados?.inicio ?? ''}
                disabled={!dados}
                onChange={(e) => e.target.value && mudar((d) => ({ ...d, inicio: e.target.value }))}
              />
            </div>
            <div className="flex items-end gap-2">
              <button className="btn-secondary btn-sm h-[2.6rem]" onClick={exportarExcel} disabled={!linhas.length}>
                <FileSpreadsheet className="h-4 w-4" /> Excel
              </button>
              <button className="btn-primary btn-sm h-[2.6rem]" onClick={() => setRelatorio(true)} disabled={!linhas.length}>
                <FileText className="h-4 w-4" /> Relatório PDF
              </button>
            </div>
          </div>
          {empresa && (
            <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-slate-500">
              <span>
                CNPJ: <b className="text-slate-700">{fmtCnpj(empresa.cnpj)}</b>
              </span>
              <span>
                Abertura na base: <b className="text-slate-700">{br(empresa.data_abertura)}</b>
                {dados && empresa.data_abertura && dados.inicio !== empresa.data_abertura && (
                  <button className="ml-2 font-semibold text-brand-600 hover:underline" onClick={() => mudar((d) => ({ ...d, inicio: empresa.data_abertura! }))}>
                    usar esta data
                  </button>
                )}
              </span>
              <span>
                Regime: <b className={regimeSimples ? 'text-slate-700' : 'text-amber-600'}>{empresa.regime_tributario || '—'}</b>
              </span>
              <span className="ml-auto">{indicador}</span>
            </div>
          )}
        </section>

        {erro && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium whitespace-pre-line text-rose-600">{erro}</p>}

        {!clienteId && (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-10 text-center text-sm text-slate-500">
            <Calculator className="mx-auto mb-2 h-8 w-8 text-slate-300" />
            Escolha a empresa para abrir a projeção do Simples Nacional.
          </div>
        )}
        {carregando && (
          <p className="flex items-center gap-2 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando...
          </p>
        )}

        {dados && !carregando && (
          <>
            {!regimeSimples && (
              <p className="flex items-center gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
                <AlertTriangle className="h-4 w-4 shrink-0" /> Na Base de Clientes esta empresa não está no Simples Nacional ({empresa?.regime_tributario}). A projeção serve como simulação.
              </p>
            )}
            {!dados.inicio && (
              <p className="flex items-center gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
                <AlertTriangle className="h-4 w-4 shrink-0" /> A empresa está sem data de abertura na Base de Clientes. Informe o início de atividade acima.
              </p>
            )}

            <section className={cartao}>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="mr-2 text-sm font-bold text-slate-800">Atividades da empresa</h2>
                <span className="text-xs text-slate-500">Uma coluna de faturamento para cada uma. A faixa sai da RBT12 da empresa toda, e cada receita usa a tabela do seu anexo.</span>
              </div>
              <div className="mt-3 space-y-2">
                {dados.atividades.map((a) => (
                  <div key={a.id} className="flex flex-wrap items-center gap-2">
                    <select
                      className="input w-auto cursor-pointer py-1.5 text-sm"
                      value={a.anexo}
                      onChange={(e) => mudar((d) => ({ ...d, atividades: d.atividades.map((x) => (x.id === a.id ? { ...x, anexo: e.target.value as AnexoAtividade } : x)) }))}
                    >
                      {ANEXOS_ATIVIDADE.map((an) => (
                        <option key={an} value={an}>
                          {NOME_ANEXO[an]}
                        </option>
                      ))}
                    </select>
                    <input
                      className="input w-72 max-w-full py-1.5 text-sm"
                      value={a.descricao}
                      placeholder="Descrição (ex.: Revenda de mercadorias)"
                      onChange={(e) => mudar((d) => ({ ...d, atividades: d.atividades.map((x) => (x.id === a.id ? { ...x, descricao: e.target.value } : x)) }))}
                    />
                    <button className="icon-btn text-rose-500" title="Remover atividade" onClick={() => removerAtividade(a.id)}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-xs font-semibold text-slate-500">
                    <Plus className="inline h-3.5 w-3.5" /> Adicionar:
                  </span>
                  {ANEXOS_ATIVIDADE.map((an) => (
                    <button key={an} className="btn-secondary btn-sm" onClick={() => addAtividade(an)} title={NOME_ANEXO[an]}>
                      {CURTO_ANEXO[an]}
                      {an === 'III_V' ? ' (Fator R)' : ''}
                    </button>
                  ))}
                </div>
                {temFatorR && (
                  <p className="text-xs text-slate-500">
                    Fator R: informe a folha de cada mês (salários, pró-labore, INSS patronal e FGTS). Se a folha dos 12 meses for {pct(FATOR_R_MINIMO, 0)} ou mais da RBT12, o serviço vai para o Anexo III; abaixo disso, para o Anexo V.
                  </p>
                )}
              </div>
            </section>

            {!dados.atividades.length ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-8 text-center text-sm text-slate-500">Adicione pelo menos uma atividade (anexo) para começar.</div>
            ) : (
              dados.inicio && (
                <>
                  <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    {[
                      { r: ultima ? `RBT12 de ${mesAno(ultima.competencia)}` : 'RBT12', v: ultima ? moeda(ultima.rbt12) : '—', s: ultima ? NOME_REGRA[ultima.regra] : '' },
                      { r: ultima ? `Imposto de ${mesAno(ultima.competencia)}` : 'Imposto do último mês', v: ultima ? moeda(ultima.imposto) : '—', s: ultima ? `Alíquota média ${pct(ultima.aliquotaMedia)}` : '' },
                      {
                        r: proxima ? `Alíquota projetada de ${mesAno(proxima.competencia)}` : 'Alíquota projetada',
                        v: proxima ? proxima.atividades.map((a) => pct(a.efetiva)).join(' · ') : '—',
                        s: proxima ? proxima.atividades.map((a) => `${CURTO_ANEXO[a.anexoAplicado]}, ${a.faixa}ª faixa`).join(' · ') + ` · RBT12 ${moeda(proxima.rbt12)}` : '',
                      },
                      { r: `Acumulado de ${anoAtual}`, v: moeda(impostoAno), s: `Faturamento ${moeda(receitaAno)}` },
                    ].map((c) => (
                      <div key={c.r} className={cartao.replace('p-5', 'p-4')}>
                        <p className="text-xs font-semibold text-slate-500">{c.r}</p>
                        <p className="mt-1 text-lg font-extrabold text-slate-900">{c.v}</p>
                        <p className="mt-0.5 text-xs text-slate-500">{c.s}</p>
                      </div>
                    ))}
                  </section>

                  <section className={`${cartao} p-0`}>
                    <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
                      <h2 className="text-sm font-bold text-slate-800">Faturamento e cálculo mês a mês</h2>
                      <span className="text-xs text-slate-500">Dica: dá para colar uma coluna de valores do Excel no primeiro mês; os meses seguintes são preenchidos.</span>
                      <div className="ml-auto flex gap-2">
                        {escondidos > 0 && (
                          <button className="btn-ghost btn-sm" onClick={() => setTodos(true)}>
                            Mostrar desde o início ({escondidos} meses antes)
                          </button>
                        )}
                        <button className="btn-ghost btn-sm" onClick={() => setExtras((x) => x + 1)}>
                          <Plus className="h-4 w-4" /> Mês
                        </button>
                      </div>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-sm">
                        <thead className="bg-slate-50">
                          <tr>
                            <th className="w-6" />
                            <th className={thL}>Competência</th>
                            <th className={th}>Mês</th>
                            {dados.atividades.map((a) => (
                              <th key={a.id} className={th} title={NOME_ANEXO[a.anexo]}>
                                {a.descricao || CURTO_ANEXO[a.anexo]}
                                <span className="block font-normal normal-case">{CURTO_ANEXO[a.anexo]} · faturamento</span>
                              </th>
                            ))}
                            {temFatorR && <th className={th}>Folha do mês</th>}
                            <th className={th}>RBT12</th>
                            {temFatorR && <th className={th}>Fator R</th>}
                            {dados.atividades.map((a) => (
                              <th key={a.id} className={th}>
                                Alíq. efetiva
                                <span className="block font-normal normal-case">{a.descricao || CURTO_ANEXO[a.anexo]}</span>
                              </th>
                            ))}
                            <th className={th}>Imposto (DAS)</th>
                            <th className={th}>Alíq. média</th>
                          </tr>
                        </thead>
                        <tbody>
                          {linhas.map((l) => (
                            <LinhaTabela
                              key={l.competencia}
                              l={l}
                              dados={dados}
                              temFatorR={temFatorR}
                              aberto={abertos.has(l.competencia)}
                              alternar={() =>
                                setAbertos((s) => {
                                  const n = new Set(s)
                                  if (n.has(l.competencia)) n.delete(l.competencia)
                                  else n.add(l.competencia)
                                  return n
                                })
                              }
                              setReceita={setReceita}
                              setFolha={setFolha}
                              colar={colar}
                              td={td}
                            />
                          ))}
                        </tbody>
                        <tfoot className="bg-slate-50 font-bold">
                          <tr>
                            <td />
                            <td className="px-2 py-2" colSpan={2}>
                              Total do período
                            </td>
                            {dados.atividades.map((a) => (
                              <td key={a.id} className={td}>
                                {moeda(r2(linhas.reduce((t, l) => t + (l.atividades.find((x) => x.atividade.id === a.id)?.receita ?? 0), 0)))}
                              </td>
                            ))}
                            {temFatorR && <td className={td}>{moeda(r2(linhas.reduce((t, l) => t + l.folha, 0)))}</td>}
                            <td />
                            {temFatorR && <td />}
                            {dados.atividades.map((a) => (
                              <td key={a.id} />
                            ))}
                            <td className={td}>{moeda(r2(linhas.reduce((t, l) => t + l.imposto, 0)))}</td>
                            <td />
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </section>

                  <section className={cartao}>
                    <button className="flex w-full items-center gap-2 text-left text-sm font-bold text-slate-800" onClick={() => setVerLegal((v) => !v)}>
                      {verLegal ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />} Como é calculado e base legal
                    </button>
                    {verLegal && (
                      <div className="mt-3 space-y-3 text-sm text-slate-600">
                        <ul className="list-disc space-y-1 pl-5">
                          <li>
                            <b>1º mês de atividade:</b> RBT12 = faturamento do próprio mês × 12.
                          </li>
                          <li>
                            <b>2º ao 12º mês:</b> RBT12 = média do faturamento dos meses anteriores × 12.
                          </li>
                          <li>
                            <b>A partir do 13º mês:</b> RBT12 = soma do faturamento dos 12 meses anteriores.
                          </li>
                          <li>
                            <b>Alíquota efetiva</b> = (RBT12 × alíquota nominal − parcela a deduzir) ÷ RBT12. Com RBT12 zero, vale a alíquota nominal da 1ª faixa.
                          </li>
                          <li>
                            <b>Imposto</b> = faturamento do mês de cada atividade × alíquota efetiva do seu anexo.
                          </li>
                        </ul>
                        <ul className="space-y-1.5">
                          {BASE_LEGAL.map((b) => (
                            <li key={b.sigla}>
                              <a href={b.url} target="_blank" rel="noreferrer" className="font-semibold text-brand-600 hover:underline">
                                {b.sigla}
                              </a>{' '}
                              — {b.texto}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>
                </>
              )
            )}
          </>
        )}
      </main>
    </div>
  )
}

function LinhaTabela({
  l,
  dados,
  temFatorR,
  aberto,
  alternar,
  setReceita,
  setFolha,
  colar,
  td,
}: {
  l: LinhaMes
  dados: Dados
  temFatorR: boolean
  aberto: boolean
  alternar: () => void
  setReceita: (comp: string, atividade: string, v: number | undefined) => void
  setFolha: (comp: string, v: number | undefined) => void
  colar: (comp: string, valores: (number | undefined)[], aplicar: (c: string, v: number | undefined) => void) => void
  td: string
}) {
  const m = dados.meses[l.competencia]
  const futuro = l.competencia > mesAtual()
  const nCols = 6 + dados.atividades.length * 2 + (temFatorR ? 2 : 0)
  return (
    <Fragment>
      <tr className={`border-t border-slate-100 ${l.informado ? '' : 'bg-slate-50/40'} hover:bg-brand-50/30`}>
        <td className="pl-2">
          <button className="icon-btn h-6 w-6" onClick={alternar} title="Ver o detalhe do cálculo">
            {aberto ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
        </td>
        <td className="px-2 py-1.5 font-semibold whitespace-nowrap text-slate-800">
          {mesAno(l.competencia)}
          {!l.informado && <span className="ml-1.5 rounded bg-cyan-50 px-1.5 py-0.5 text-[0.65rem] font-semibold text-cyan-700">{futuro ? 'projeção' : 'sem faturamento'}</span>}
          {l.alertas.length > 0 && <AlertTriangle className="ml-1 inline h-3.5 w-3.5 text-amber-500" aria-label={l.alertas.join(' ')} />}
        </td>
        <td className={`${td} text-slate-500`} title={NOME_REGRA[l.regra]}>
          {l.mes}º
        </td>
        {dados.atividades.map((a) => (
          <td key={a.id} className="px-1 py-1 text-right">
            <CampoValor
              col={a.id}
              valor={m?.receitas[a.id]}
              onChange={(v) => setReceita(l.competencia, a.id, v)}
              onColarVarios={(vs) => colar(l.competencia, vs, (c, v) => setReceita(c, a.id, v))}
            />
          </td>
        ))}
        {temFatorR && (
          <td className="px-1 py-1 text-right">
            <CampoValor col="folha" valor={m?.folha} onChange={(v) => setFolha(l.competencia, v)} onColarVarios={(vs) => colar(l.competencia, vs, setFolha)} />
          </td>
        )}
        <td className={`${td} font-semibold text-slate-800`}>{moeda(l.rbt12)}</td>
        {temFatorR && <td className={`${td} ${(l.fatorR ?? 0) >= FATOR_R_MINIMO ? 'text-emerald-600' : 'text-amber-600'}`}>{pct(l.fatorR, 2)}</td>}
        {l.atividades.map((a) => (
          <td key={a.atividade.id} className={td} title={`${NOME_ANEXO[a.anexoAplicado]} · ${a.faixa}ª faixa · nominal ${pct(a.nominal, 2)} · deduzir ${moeda(a.deduzir)}`}>
            <span className="font-semibold text-slate-800">{pct(a.efetiva)}</span>
            <span className="block text-[0.68rem] text-slate-400">
              {a.atividade.anexo === 'III_V' ? `${CURTO_ANEXO[a.anexoAplicado]} · ` : ''}
              {a.faixa}ª faixa
            </span>
          </td>
        ))}
        <td className={`${td} font-bold text-slate-900`}>{l.informado ? moeda(l.imposto) : '—'}</td>
        <td className={`${td} text-slate-500`}>{l.receita ? pct(l.aliquotaMedia) : '—'}</td>
      </tr>
      {aberto && (
        <tr className="bg-slate-50/70">
          <td />
          <td colSpan={nCols - 1} className="px-2 py-3 text-xs text-slate-600">
            <p>
              <b>RBT12:</b> {memoriaRbt12(l)} <span className="text-slate-400">({NOME_REGRA[l.regra]})</span>
            </p>
            {temFatorR && (
              <p className="mt-1">
                <b>Fator R:</b> folha 12 meses {moeda(l.folha12 ?? 0)} ÷ RBT12 {moeda(l.rbt12)} = {pct(l.fatorR, 2)} → {(l.fatorR ?? 0) >= FATOR_R_MINIMO ? 'Anexo III' : 'Anexo V'}
              </p>
            )}
            <table className="mt-2 border-collapse">
              <thead>
                <tr className="text-[0.65rem] text-slate-500 uppercase">
                  <th className="pr-4 text-left">Atividade</th>
                  <th className="pr-4 text-left">Anexo</th>
                  <th className="pr-4 text-right">Faixa</th>
                  <th className="pr-4 text-right">Alíq. nominal</th>
                  <th className="pr-4 text-right">Parcela a deduzir</th>
                  <th className="pr-4 text-right">Alíq. efetiva</th>
                  <th className="pr-4 text-right">Receita</th>
                  <th className="text-right">Imposto</th>
                </tr>
              </thead>
              <tbody>
                {l.atividades.map((a) => (
                  <tr key={a.atividade.id}>
                    <td className="pr-4">{a.atividade.descricao}</td>
                    <td className="pr-4">{CURTO_ANEXO[a.anexoAplicado]}</td>
                    <td className="pr-4 text-right">{a.faixa}ª</td>
                    <td className="pr-4 text-right">{pct(a.nominal, 2)}</td>
                    <td className="pr-4 text-right">{moeda(a.deduzir)}</td>
                    <td className="pr-4 text-right">
                      ({moeda(l.rbt12)} × {pct(a.nominal, 2)} − {moeda(a.deduzir)}) ÷ {moeda(l.rbt12)} = <b>{pct(a.efetiva)}</b>
                    </td>
                    <td className="pr-4 text-right">{moeda(a.receita)}</td>
                    <td className="text-right font-semibold">{moeda(a.imposto)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {l.alertas.map((t) => (
              <p key={t} className="mt-1.5 flex items-start gap-1.5 text-amber-700">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {t}
              </p>
            ))}
          </td>
        </tr>
      )}
    </Fragment>
  )
}
