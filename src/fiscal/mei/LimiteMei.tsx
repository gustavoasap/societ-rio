// Acompanhamento do limite do MEI (Departamento Fiscal).
// Marca as empresas MEI da Base de Clientes, importa os XMLs das notas (NF-e, NFC-e, NFS-e, cancelamentos)
// e mostra o faturamento mês a mês, quanto falta para o limite do ano e a orientação de desenquadramento.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  AlertTriangle,
  ArrowLeft,
  ChartColumn,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  House,
  Loader2,
  LogOut,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Link } from '../../lib/rotas'
import { comRetentativa } from '../../lib/retentar'
import { baixarArquivo, TIPO_XLSX } from '../../lib/planilha'
import { lerNumeroBR } from '../../lib/format'
import { expandirZips } from '../../administrativo/arquivosZip'
import {
  BASE_LEGAL,
  MESES,
  METODO,
  calcular,
  fonteLimite,
  limiteAnual,
  limitePadrao,
  normalizarDados,
  orientacao,
  r2,
  type DadosMei,
} from './calculo'
import { lerXml, planejarImportacao, type ItemXml } from './xml'
import { br, fmtCnpj, nomeEmpresa, notasDoAno, planilhaMei, type EmpresaRel } from './exportar'
import { GraficoMei, RelatorioMei, Selo } from './Relatorio'
import { NomeFerramenta } from '../../portal/NomeFerramenta'

interface Empresa {
  id: string
  codigo: number
  razao_social: string
  cnpj: string | null
  data_abertura: string | null
  regime_tributario: string | null
}
interface Acomp {
  id: string
  cliente_id: string
  ativo: boolean
  inicio: string | null
  dados: DadosMei
  updated_at: string
}
interface Config {
  limites: Record<string, number>
  canceladas: Record<string, 1>
}
type Aba = 'painel' | 'empresa' | 'empresas' | 'importar' | 'limites'
interface ResultadoImport {
  arquivos: number
  novas: number
  duplicadas: number
  canceladas: number
  porEmpresa: { nome: string; qtd: number; valor: number }[]
  ignoradas: { arquivo: string; motivo: string }[]
  fora: { clienteId: string; nome: string; qtd: number }[]
}

const moeda = (v: number | null) => (v === null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))
const pct = (v: number) => `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
const numBR = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const soDig = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '')
const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const ANO_ATUAL = new Date().getFullYear()
const COR_BARRA = ['bg-emerald-500', 'bg-amber-500', 'bg-orange-500', 'bg-rose-600', 'bg-rose-700']

function Medidor({ p, k, grande }: { p: number; k: number; grande?: boolean }) {
  return (
    <div className={`${grande ? 'h-4' : 'h-2'} min-w-24 overflow-hidden rounded-full bg-slate-100`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p * 100)}>
      <div className={`h-full rounded-full ${COR_BARRA[k]}`} style={{ width: `${Math.min(100, p * 100)}%` }} />
    </div>
  )
}

function CampoValor({ valor, onChange }: { valor: number; onChange: (v: number) => void }) {
  const [texto, setTexto] = useState<string | null>(null)
  return (
    <input
      className="input h-8 w-28 px-2 py-1 text-right text-sm tabular-nums"
      inputMode="decimal"
      placeholder="—"
      value={texto ?? (valor ? numBR(valor) : '')}
      onFocus={(e) => {
        setTexto(valor ? numBR(valor) : '')
        requestAnimationFrame(() => e.target.select())
      }}
      onChange={(e) => setTexto(e.target.value)}
      onBlur={() => {
        if (texto !== null) {
          const n = texto.trim() === '' ? 0 : lerNumeroBR(texto)
          if (n !== null && r2(n) !== valor) onChange(r2(n))
        }
        setTexto(null)
      }}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  )
}

export function LimiteMei({ session }: { session: Session }) {
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [acomps, setAcomps] = useState<Acomp[]>([])
  const [config, setConfig] = useState<Config>({ limites: {}, canceladas: {} })
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [ano, setAno] = useState(() => Number(new URLSearchParams(window.location.search).get('ano')) || ANO_ATUAL)
  const [aba, setAba] = useState<Aba>(() => (new URLSearchParams(window.location.search).get('empresa') ? 'empresa' : 'painel'))
  const [sel, setSel] = useState(() => new URLSearchParams(window.location.search).get('empresa') ?? '')
  const [relatorio, setRelatorio] = useState<null | 'todas' | 'uma'>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    setErro(null)
    const [emp, ac, cf] = await comRetentativa(() =>
      Promise.all([
        supabase.rpc('fech_empresas', { p_departamento: 'fiscal' }),
        supabase.from('mei_acompanhamentos').select('id, cliente_id, ativo, inicio, dados, updated_at'),
        supabase.from('mei_config').select('dados').eq('id', 'geral').maybeSingle(),
      ]),
    )
    const e = emp.error ?? ac.error ?? cf.error
    if (e) setErro(/mei_/.test(e.message) ? `${e.message}\nRode a migration 20261224000000_limite_mei.sql no Supabase.` : e.message)
    setEmpresas((emp.data as Empresa[]) ?? [])
    setAcomps(((ac.data as Acomp[]) ?? []).map((a) => ({ ...a, dados: normalizarDados(a.dados) })))
    const d = (cf.data as { dados: Partial<Config> } | null)?.dados
    setConfig({ limites: d?.limites ?? {}, canceladas: d?.canceladas ?? {} })
    setCarregando(false)
  }, [])
  useEffect(() => {
    carregar()
  }, [carregar])

  useEffect(() => {
    const q = new URLSearchParams()
    if (ano !== ANO_ATUAL) q.set('ano', String(ano))
    if (aba === 'empresa' && sel) q.set('empresa', sel)
    const novo = `${window.location.pathname}${q.toString() ? `?${q}` : ''}`
    if (novo !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(window.history.state, '', novo)
  }, [ano, aba, sel])

  useEffect(() => {
    if (!aviso) return
    const t = setTimeout(() => setAviso(null), 3500)
    return () => clearTimeout(t)
  }, [aviso])

  const porId = useMemo(() => new Map(empresas.map((e) => [e.id, e])), [empresas])
  const acompanhadas = useMemo(
    () =>
      acomps
        .filter((a) => a.ativo && porId.has(a.cliente_id))
        .map((a) => {
          const e = porId.get(a.cliente_id)!
          const inicio = a.inicio ?? e.data_abertura ?? ''
          return { a, e, rel: { codigo: e.codigo, razao_social: e.razao_social, cnpj: e.cnpj, inicio, dados: a.dados, calc: calcular(a.dados, inicio, ano, { limites: config.limites, canceladas: config.canceladas }) } as EmpresaRel }
        })
        .sort((x, y) => y.rel.calc.p - x.rel.calc.p || x.e.razao_social.localeCompare(y.e.razao_social, 'pt-BR')),
    [acomps, porId, ano, config],
  )
  const atual = acompanhadas.find((x) => x.e.id === sel) ?? null

  async function salvarDados(a: Acomp, fn: (d: DadosMei) => DadosMei) {
    const novo = fn(a.dados)
    setAcomps((l) => l.map((x) => (x.id === a.id ? { ...x, dados: novo } : x)))
    const { data, error } = await supabase.from('mei_acompanhamentos').update({ dados: novo }).eq('id', a.id).select('updated_at').single()
    if (error) return setErro(error.message)
    setAcomps((l) => l.map((x) => (x.id === a.id ? { ...x, updated_at: (data as { updated_at: string }).updated_at } : x)))
  }
  async function salvarConfig(fn: (c: Config) => Config) {
    const { data } = await supabase.from('mei_config').select('dados').eq('id', 'geral').maybeSingle()
    const base = (data as { dados: Partial<Config> } | null)?.dados
    const novo = fn({ limites: base?.limites ?? {}, canceladas: base?.canceladas ?? {} })
    const { error } = await supabase.from('mei_config').upsert({ id: 'geral', dados: novo })
    if (error) return setErro(error.message)
    setConfig(novo)
  }
  async function acompanhar(ids: string[], ativo: boolean) {
    for (const id of ids) {
      const ex = acomps.find((a) => a.cliente_id === id)
      if (ex) {
        const { error } = await supabase.from('mei_acompanhamentos').update({ ativo }).eq('id', ex.id)
        if (error) return setErro(error.message)
      } else if (ativo) {
        const { error } = await supabase.from('mei_acompanhamentos').insert({ cliente_id: id, dados: { notas: {}, semNota: {} } })
        if (error) return setErro(error.message)
      }
    }
    await carregar()
  }
  async function mudarInicio(a: Acomp, inicio: string | null) {
    setAcomps((l) => l.map((x) => (x.id === a.id ? { ...x, inicio } : x)))
    const { error } = await supabase.from('mei_acompanhamentos').update({ inicio }).eq('id', a.id)
    if (error) setErro(error.message)
  }

  function exportarExcel(lista: EmpresaRel[], nome: string) {
    if (!lista.length) return
    baixarArquivo(`Limite do MEI ${ano} - ${nome}.xlsx`, planilhaMei(lista, ano, config.canceladas), TIPO_XLSX)
  }

  if (relatorio === 'todas' && acompanhadas.length)
    return <RelatorioMei empresas={acompanhadas.map((x) => x.rel)} ano={ano} canceladas={config.canceladas} onVoltar={() => setRelatorio(null)} />
  if (relatorio === 'uma' && atual) return <RelatorioMei empresas={[atual.rel]} ano={ano} canceladas={config.canceladas} onVoltar={() => setRelatorio(null)} />

  const cartao = 'rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]'
  const abas: { id: Aba; rot: string }[] = [
    { id: 'painel', rot: 'Painel' },
    ...(atual ? [{ id: 'empresa' as Aba, rot: atual.e.razao_social.split(' ').slice(0, 3).join(' ') }] : []),
    { id: 'empresas', rot: `Empresas MEI (${acompanhadas.length})` },
    { id: 'importar', rot: 'Importar XML' },
    { id: 'limites', rot: 'Limites por ano' },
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
        <div className="relative w-full max-w-none px-3 pt-4 pb-8 sm:px-4 md:px-6 lg:px-8">
          <p className="text-sm font-medium text-cyan-300">
            <Link para="/" className="hover:underline">
              Página inicial
            </Link>{' '}
            ›{' '}
            <Link para="/d/fiscal" className="hover:underline">
              Fiscal
            </Link>{' '}
            · <NomeFerramenta padrao="Acompanhamento do limite do MEI" />
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl"><NomeFerramenta padrao="Acompanhamento do limite do MEI" /></h1>
          <p className="mt-1 text-sm text-white/60">
            Marque as empresas MEI da Base de Clientes, importe os XMLs das notas de venda e de serviço e acompanhe o faturamento mês a mês e quanto falta para o limite do ano.
          </p>
        </div>
      </div>

      <main className="w-full max-w-none space-y-5 px-3 py-6 sm:px-4 md:px-6 lg:px-8">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1" role="tablist">
            {abas.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={aba === t.id}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${aba === t.id ? 'bg-brand-50 text-brand-700' : 'text-slate-500 hover:text-slate-800'}`}
                onClick={() => setAba(t.id)}
              >
                {t.rot}
              </button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
            {[ANO_ATUAL - 2, ANO_ATUAL - 1, ANO_ATUAL, ANO_ATUAL + 1, ANO_ATUAL + 2].map((a) => (
              <button key={a} className={`rounded-lg px-3 py-1.5 text-sm font-bold tabular-nums ${a === ano ? 'bg-brand-50 text-brand-700' : 'text-slate-500 hover:text-slate-800'}`} aria-pressed={a === ano} onClick={() => setAno(a)}>
                {a}
              </button>
            ))}
          </div>
        </div>

        {erro && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium whitespace-pre-line text-rose-600">{erro}</p>}
        {carregando && (
          <p className="flex items-center gap-2 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando...
          </p>
        )}

        {!carregando && aba === 'painel' && (
          <Painel
            lista={acompanhadas}
            ano={ano}
            limite={limiteAnual(ano, config.limites)}
            cartao={cartao}
            abrir={(id) => {
              setSel(id)
              setAba('empresa')
            }}
            irPara={setAba}
            excel={() => exportarExcel(acompanhadas.map((x) => x.rel), 'Todas as empresas')}
            pdf={() => setRelatorio('todas')}
          />
        )}

        {!carregando && aba === 'empresa' &&
          (atual ? (
            <DetalheEmpresa
              x={atual}
              ano={ano}
              cartao={cartao}
              canceladas={config.canceladas}
              voltar={() => setAba('painel')}
              salvarDados={salvarDados}
              mudarInicio={mudarInicio}
              excel={() => exportarExcel([atual.rel], `${String(atual.e.codigo).padStart(3, '0')} ${atual.e.razao_social}`)}
              pdf={() => setRelatorio('uma')}
            />
          ) : (
            <p className="text-sm text-slate-500">Escolha uma empresa no painel.</p>
          ))}

        {!carregando && aba === 'empresas' && <Empresas empresas={empresas} acomps={acomps} cartao={cartao} acompanhar={acompanhar} mudarInicio={mudarInicio} />}

        {!carregando && aba === 'importar' && (
          <Importar
            empresas={empresas}
            acomps={acomps}
            cartao={cartao}
            salvarConfig={salvarConfig}
            recarregar={carregar}
            acompanhar={acompanhar}
            erro={setErro}
            aviso={setAviso}
          />
        )}

        {!carregando && aba === 'limites' && <Limites config={config} cartao={cartao} salvar={salvarConfig} />}

        <section className={cartao}>
          <details>
            <summary className="cursor-pointer text-sm font-bold text-slate-800">Como é calculado e base legal</summary>
            <div className="mt-3 space-y-3 text-sm text-slate-600">
              <ul className="list-disc space-y-1 pl-5">
                {METODO.map((m) => (
                  <li key={m}>{m}</li>
                ))}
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
          </details>
        </section>
      </main>
      {aviso && <div className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-asap-900 px-4 py-2.5 text-sm text-white shadow-lg">{aviso}</div>}
    </div>
  )
}

type Linha = { a: Acomp; e: Empresa; rel: EmpresaRel }

function Painel({
  lista,
  ano,
  limite,
  cartao,
  abrir,
  irPara,
  excel,
  pdf,
}: {
  lista: Linha[]
  ano: number
  limite: number
  cartao: string
  abrir: (id: string) => void
  irPara: (a: Aba) => void
  excel: () => void
  pdf: () => void
}) {
  if (!lista.length)
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-10 text-center text-sm text-slate-500">
        <ChartColumn className="mx-auto mb-2 h-8 w-8 text-slate-300" />
        Nenhuma empresa no acompanhamento ainda.
        <div className="mt-3 flex justify-center gap-2">
          <button className="btn-primary btn-sm" onClick={() => irPara('empresas')}>
            Escolher as empresas MEI
          </button>
          <button className="btn-secondary btn-sm" onClick={() => irPara('importar')}>
            <Upload className="h-4 w-4" /> Importar XML
          </button>
        </div>
      </div>
    )
  const n = (k: number[]) => lista.filter((x) => k.includes(x.rel.calc.status.k)).length
  return (
    <>
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { r: `Limite anual de ${ano}`, v: moeda(limite), s: fonteLimite(ano) },
          { r: 'Empresas acompanhadas', v: String(lista.length), s: `${n([0])} dentro do limite` },
          { r: 'Atenção ou perto do limite', v: String(n([1, 2])), s: 'acima de 70% do limite' },
          { r: 'Com excesso', v: String(n([3, 4])), s: `${n([4])} acima de 20%` },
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
          <h2 className="text-sm font-bold text-slate-800">Empresas — {ano}</h2>
          <span className="text-xs text-slate-500">Clique na empresa para ver o mês a mês e as notas.</span>
          <div className="ml-auto flex gap-2">
            <button className="btn-secondary btn-sm" onClick={excel}>
              <FileSpreadsheet className="h-4 w-4" /> Excel
            </button>
            <button className="btn-primary btn-sm" onClick={pdf}>
              <FileText className="h-4 w-4" /> Relatório PDF
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead className="bg-slate-50 text-[0.68rem] font-semibold tracking-wide text-slate-500 uppercase">
              <tr>
                <th className="px-3 py-2 text-left">Empresa</th>
                <th className="px-3 py-2 text-right">Limite</th>
                <th className="px-3 py-2 text-right">Faturamento</th>
                <th className="px-3 py-2 text-right">Falta</th>
                <th className="px-3 py-2 text-left">Uso</th>
                <th className="px-3 py-2 text-right">Projeção</th>
                <th className="px-3 py-2 text-left">Situação</th>
              </tr>
            </thead>
            <tbody>
              {lista.map(({ e, rel: { calc: c } }) => (
                <tr key={e.id} className="cursor-pointer border-t border-slate-100 hover:bg-brand-50/30" onClick={() => abrir(e.id)}>
                  <td className="px-3 py-2">
                    <span className="font-semibold text-slate-800">{nomeEmpresa(e)}</span>
                    <span className="block text-xs text-slate-500">
                      {fmtCnpj(e.cnpj)}
                      {c.proporcional && ` · proporcional (${c.mesesAtivos} meses)`}
                      {!c.mesesAtivos && ' · ainda não tinha aberto'}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{moeda(c.limite)}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{moeda(c.total)}</td>
                  <td className={`px-3 py-2 text-right tabular-nums ${c.saldo < 0 ? 'font-bold text-rose-600' : ''}`}>{moeda(c.saldo)}</td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <Medidor p={c.p} k={c.status.k} />
                      <span className="text-xs text-slate-500 tabular-nums">{pct(c.p)}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right text-slate-600 tabular-nums">{moeda(c.projecao)}</td>
                  <td className="px-3 py-2">
                    <Selo k={c.status.k} t={c.status.t} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}

function DetalheEmpresa({
  x,
  ano,
  cartao,
  canceladas,
  voltar,
  salvarDados,
  mudarInicio,
  excel,
  pdf,
}: {
  x: Linha
  ano: number
  cartao: string
  canceladas: Record<string, unknown>
  voltar: () => void
  salvarDados: (a: Acomp, fn: (d: DadosMei) => DadosMei) => Promise<void>
  mudarInicio: (a: Acomp, inicio: string | null) => Promise<void>
  excel: () => void
  pdf: () => void
}) {
  const { a, e, rel } = x
  const c = rel.calc
  const o = orientacao(c, Number(rel.inicio.slice(0, 4)) === ano && c.inicioMes > 1)
  const [verNotas, setVerNotas] = useState(false)
  const notas = notasDoAno(rel, canceladas)
  return (
    <>
      <section className={cartao}>
        <div className="flex flex-wrap items-start gap-3">
          <button className="icon-btn" onClick={voltar} title="Voltar ao painel">
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h2 className="text-lg font-extrabold text-slate-900">{nomeEmpresa(e)}</h2>
            <p className="text-xs text-slate-500">
              CNPJ {fmtCnpj(e.cnpj) || '—'} · Regime na base: {e.regime_tributario || '—'}
            </p>
          </div>
          <div className="ml-auto flex flex-wrap items-end gap-2">
            <label className="text-xs font-semibold text-slate-600">
              Início de atividade
              <input type="date" className="input mt-1 py-1.5" value={rel.inicio} onChange={(ev) => mudarInicio(a, ev.target.value || null)} />
            </label>
            {a.inicio && e.data_abertura && a.inicio !== e.data_abertura && (
              <button className="btn-ghost btn-sm" onClick={() => mudarInicio(a, null)} title={`Abertura na base: ${br(e.data_abertura)}`}>
                usar a da base
              </button>
            )}
            <button className="btn-secondary btn-sm h-[2.4rem]" onClick={excel}>
              <FileSpreadsheet className="h-4 w-4" /> Excel
            </button>
            <button className="btn-primary btn-sm h-[2.4rem]" onClick={pdf}>
              <FileText className="h-4 w-4" /> Relatório PDF
            </button>
          </div>
        </div>
        {!/mei/i.test(e.regime_tributario ?? '') && (
          <p className="mt-3 flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <AlertTriangle className="h-4 w-4 shrink-0" /> Na Base de Clientes o regime desta empresa não está como MEI.
          </p>
        )}
        <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <div>
            <p className="text-xs font-semibold text-slate-500">{c.saldo < 0 ? 'Excesso sobre o limite' : 'Falta para o limite'}</p>
            <p className={`text-4xl font-extrabold tabular-nums ${c.saldo < 0 ? 'text-rose-600' : 'text-slate-900'}`}>{moeda(Math.abs(c.saldo))}</p>
            <div className="mt-3 flex items-center gap-3">
              <Medidor p={c.p} k={c.status.k} grande />
              <Selo k={c.status.k} t={c.status.t} />
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              {[
                [`Limite de ${ano}`, moeda(c.limite)],
                ['Faturamento', moeda(c.total)],
                ['% usado', pct(c.p)],
                [c.proporcional ? 'Limite proporcional' : 'Limite mensal (1/12)', c.proporcional ? `${c.mesesAtivos} meses × ${moeda(c.mensal)}` : moeda(c.mensal)],
                ['Projeção do ano', moeda(c.projecao)],
                ['Pode faturar por mês', moeda(c.porMes)],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-slate-500">{k}</dt>
                  <dd className="font-semibold text-slate-800 tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
            {o && (
              <div className={`mt-4 rounded-xl p-3 text-sm ${c.status.k >= 3 ? 'bg-rose-50 text-rose-900' : 'bg-amber-50 text-amber-900'}`}>
                <p className="font-bold">{o.titulo}</p>
                <p className="mt-0.5">{o.texto}</p>
                <p className="mt-1 text-xs opacity-75">{o.base}</p>
              </div>
            )}
          </div>
          <div>
            <GraficoMei c={c} altura={230} />
            <p className="text-xs text-slate-500">Barras: faturamento do mês · Linha: acumulado no ano · Tracejado: limite.</p>
          </div>
        </div>
      </section>

      <section className={`${cartao} p-0`}>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-bold text-slate-800">Mês a mês — {ano}</h2>
          <span className="text-xs text-slate-500">"Sem nota" é para vendas a pessoa física sem emissão de nota (informe o valor do mês).</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead className="bg-slate-50 text-[0.68rem] font-semibold tracking-wide text-slate-500 uppercase">
              <tr>
                <th className="px-3 py-2 text-left">Mês</th>
                <th className="px-3 py-2 text-right">Notas</th>
                <th className="px-3 py-2 text-right">Mercadorias</th>
                <th className="px-3 py-2 text-right">Serviços</th>
                <th className="px-3 py-2 text-right">Devoluções</th>
                <th className="px-3 py-2 text-right">Sem nota</th>
                <th className="px-3 py-2 text-right">Total do mês</th>
                <th className="px-3 py-2 text-right">Acumulado</th>
                <th className="px-3 py-2 text-right">Falta</th>
                <th className="px-3 py-2 text-right">% usado</th>
              </tr>
            </thead>
            <tbody>
              {c.meses.map((l) => (
                <tr key={l.mes} className={`border-t border-slate-100 ${l.ativo ? '' : 'text-slate-400'}`}>
                  <td className="px-3 py-1.5 font-semibold whitespace-nowrap">
                    {MESES[l.mes - 1]}/{ano}
                    {!l.ativo && <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[0.65rem]">antes do início</span>}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{l.qtd || ''}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{l.mercadorias ? moeda(l.mercadorias) : '—'}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{l.servicos ? moeda(l.servicos) : '—'}</td>
                  <td className="px-3 py-1.5 text-right text-rose-600 tabular-nums">{l.devolucoes ? moeda(-l.devolucoes) : '—'}</td>
                  <td className="px-1 py-1 text-right">
                    <CampoValor
                      valor={l.semNota}
                      onChange={(v) =>
                        salvarDados(a, (d) => {
                          const semNota = { ...d.semNota }
                          if (v) semNota[l.competencia] = v
                          else delete semNota[l.competencia]
                          return { ...d, semNota }
                        })
                      }
                    />
                  </td>
                  <td className="px-3 py-1.5 text-right font-bold tabular-nums">{moeda(l.total)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{moeda(l.acumulado)}</td>
                  <td className={`px-3 py-1.5 text-right tabular-nums ${l.saldo < 0 ? 'font-bold text-rose-600' : ''}`}>{moeda(l.saldo)}</td>
                  <td className="px-3 py-1.5 text-right text-slate-500 tabular-nums">{c.limite ? pct(l.acumulado / c.limite) : '—'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-slate-50 font-bold">
              <tr>
                <td className="px-3 py-2">Total</td>
                <td className="px-3 py-2 text-right tabular-nums">{c.meses.reduce((t, l) => t + l.qtd, 0)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{moeda(r2(c.meses.reduce((t, l) => t + l.mercadorias, 0)))}</td>
                <td className="px-3 py-2 text-right tabular-nums">{moeda(r2(c.meses.reduce((t, l) => t + l.servicos, 0)))}</td>
                <td className="px-3 py-2 text-right tabular-nums">{moeda(-r2(c.meses.reduce((t, l) => t + l.devolucoes, 0)))}</td>
                <td className="px-3 py-2 text-right tabular-nums">{moeda(r2(c.meses.reduce((t, l) => t + l.semNota, 0)))}</td>
                <td className="px-3 py-2 text-right tabular-nums">{moeda(c.total)}</td>
                <td />
                <td className="px-3 py-2 text-right tabular-nums">{moeda(c.saldo)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{pct(c.p)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <section className={cartao}>
        <button className="flex w-full items-center gap-2 text-left text-sm font-bold text-slate-800" onClick={() => setVerNotas((v) => !v)}>
          {verNotas ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />} Notas de {ano} ({notas.length})
        </button>
        {verNotas && (
          <div className="mt-3 overflow-x-auto">
            {!notas.length ? (
              <p className="text-sm text-slate-500">Nenhuma nota importada neste ano.</p>
            ) : (
              <table className="w-full border-collapse text-sm">
                <thead className="text-[0.68rem] font-semibold text-slate-500 uppercase">
                  <tr>
                    <th className="px-2 py-1 text-left">Data</th>
                    <th className="px-2 py-1 text-left">Tipo</th>
                    <th className="px-2 py-1 text-left">Número</th>
                    <th className="px-2 py-1 text-left">Destinatário / tomador</th>
                    <th className="px-2 py-1 text-left">CFOP</th>
                    <th className="px-2 py-1 text-right">Valor</th>
                    <th className="px-2 py-1 text-left">Situação</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {notas.map((n) => (
                    <tr key={n.chave} className={`border-t border-slate-100 ${n.cancelada ? 'text-slate-400 line-through' : ''}`}>
                      <td className="px-2 py-1 whitespace-nowrap">{br(n.d)}</td>
                      <td className="px-2 py-1">{n.t === 'DEV' ? 'Devolução' : n.t}</td>
                      <td className="px-2 py-1">{n.n}</td>
                      <td className="px-2 py-1">{n.c ?? ''}</td>
                      <td className="px-2 py-1">{n.cfop ?? ''}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{moeda(n.t === 'DEV' ? -n.v : n.v)}</td>
                      <td className="px-2 py-1">{n.cancelada ? 'Cancelada' : n.t === 'DEV' ? 'Abate' : 'Considerada'}</td>
                      <td className="px-2 py-1 text-right">
                        <button
                          className="icon-btn h-7 w-7 text-rose-500"
                          title="Excluir esta nota do acompanhamento"
                          onClick={() => {
                            if (!confirm(`Excluir a nota ${n.n} de ${br(n.d)}?`)) return
                            salvarDados(a, (d) => {
                              const notasN = { ...d.notas }
                              delete notasN[n.chave]
                              return { ...d, notas: notasN }
                            })
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </section>
    </>
  )
}

function Empresas({
  empresas,
  acomps,
  cartao,
  acompanhar,
  mudarInicio,
}: {
  empresas: Empresa[]
  acomps: Acomp[]
  cartao: string
  acompanhar: (ids: string[], ativo: boolean) => Promise<void>
  mudarInicio: (a: Acomp, inicio: string | null) => Promise<void>
}) {
  const [busca, setBusca] = useState('')
  const [soMei, setSoMei] = useState(true)
  const [ocupado, setOcupado] = useState(false)
  const ativos = useMemo(() => new Map(acomps.filter((a) => a.ativo).map((a) => [a.cliente_id, a])), [acomps])
  const lista = useMemo(() => {
    const q = semAcento(busca.trim())
    const dq = soDig(busca)
    return empresas
      .filter((e) => !soMei || /mei/i.test(e.regime_tributario ?? '') || ativos.has(e.id))
      .filter((e) => !q || semAcento(e.razao_social).includes(q) || String(e.codigo) === q || (dq.length >= 3 && soDig(e.cnpj).includes(dq)))
      .sort((a, b) => Number(ativos.has(b.id)) - Number(ativos.has(a.id)) || a.codigo - b.codigo)
  }, [empresas, busca, soMei, ativos])
  const meiNaoMarcadas = empresas.filter((e) => /mei/i.test(e.regime_tributario ?? '') && !ativos.has(e.id))

  async function rodar(fn: () => Promise<void>) {
    setOcupado(true)
    await fn()
    setOcupado(false)
  }

  return (
    <section className={cartao}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-64 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Buscar por nome, código ou CNPJ" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={soMei} onChange={(e) => setSoMei(e.target.checked)} /> Só as que estão como MEI na base
        </label>
        {meiNaoMarcadas.length > 0 && (
          <button className="btn-secondary btn-sm" disabled={ocupado} onClick={() => rodar(() => acompanhar(meiNaoMarcadas.map((e) => e.id), true))}>
            Marcar todas as MEI da base ({meiNaoMarcadas.length})
          </button>
        )}
        {ocupado && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Marque as empresas que quer acompanhar. O início de atividade vem da data de abertura da Base de Clientes e pode ser trocado pela data do início efetivo (vale para o limite proporcional).
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead className="bg-slate-50 text-[0.68rem] font-semibold text-slate-500 uppercase">
            <tr>
              <th className="w-12 px-3 py-2 text-left">Acomp.</th>
              <th className="px-3 py-2 text-left">Empresa</th>
              <th className="px-3 py-2 text-left">CNPJ</th>
              <th className="px-3 py-2 text-left">Regime na base</th>
              <th className="px-3 py-2 text-left">Abertura na base</th>
              <th className="px-3 py-2 text-left">Início considerado</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((e) => {
              const a = ativos.get(e.id)
              return (
                <tr key={e.id} className={`border-t border-slate-100 ${a ? 'bg-brand-50/30' : ''}`}>
                  <td className="px-3 py-1.5">
                    <input
                      type="checkbox"
                      className="h-5 w-5 cursor-pointer"
                      aria-label={`Acompanhar ${e.razao_social}`}
                      checked={!!a}
                      disabled={ocupado}
                      onChange={(ev) => rodar(() => acompanhar([e.id], ev.target.checked))}
                    />
                  </td>
                  <td className="px-3 py-1.5 font-semibold text-slate-800">{nomeEmpresa(e)}</td>
                  <td className="px-3 py-1.5 whitespace-nowrap text-slate-600">{fmtCnpj(e.cnpj)}</td>
                  <td className={`px-3 py-1.5 ${/mei/i.test(e.regime_tributario ?? '') ? 'text-slate-600' : 'text-amber-600'}`}>{e.regime_tributario || '—'}</td>
                  <td className="px-3 py-1.5 text-slate-600">{br(e.data_abertura) || '—'}</td>
                  <td className="px-3 py-1.5">
                    {a ? <input type="date" className="input py-1 text-sm" value={a.inicio ?? e.data_abertura ?? ''} onChange={(ev) => mudarInicio(a, ev.target.value || null)} /> : <span className="text-slate-400">—</span>}
                  </td>
                </tr>
              )
            })}
            {!lista.length && (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                  Nenhuma empresa encontrada{soMei ? ' como MEI na base. Desmarque "Só as que estão como MEI" para ver todas.' : '.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function Importar({
  empresas,
  acomps,
  cartao,
  salvarConfig,
  recarregar,
  acompanhar,
  erro,
  aviso,
}: {
  empresas: Empresa[]
  acomps: Acomp[]
  cartao: string
  salvarConfig: (fn: (c: Config) => Config) => Promise<void>
  recarregar: () => Promise<void>
  acompanhar: (ids: string[], ativo: boolean) => Promise<void>
  erro: (m: string | null) => void
  aviso: (m: string) => void
}) {
  const [arrastando, setArrastando] = useState(false)
  const [prog, setProg] = useState<{ fase: string; feito: number; total: number } | null>(null)
  const [res, setRes] = useState<ResultadoImport | null>(null)
  const [itens, setItens] = useState<ItemXml[]>([])
  const [arquivos, setArquivos] = useState(0)
  const entrada = useRef<HTMLInputElement>(null)

  async function gravar(lista: ItemXml[], nArquivos: number) {
    // relê os acompanhamentos para não sobrescrever notas importadas por outra pessoa
    const { data, error } = await supabase.from('mei_acompanhamentos').select('id, cliente_id, ativo, dados')
    if (error) return erro(error.message)
    const rows = (data as { id: string; cliente_id: string; ativo: boolean; dados: Partial<DadosMei> }[]).filter((r) => r.ativo)
    const porId = new Map(empresas.map((e) => [e.id, e]))
    const acompanhadas = new Map<string, string>()
    for (const r of rows) {
      const c = soDig(porId.get(r.cliente_id)?.cnpj)
      if (c) acompanhadas.set(c, r.cliente_id)
    }
    const base = new Map(empresas.filter((e) => soDig(e.cnpj)).map((e) => [soDig(e.cnpj), { id: e.id, nome: nomeEmpresa(e) }]))
    const plano = planejarImportacao(lista, acompanhadas, base)
    const r: ResultadoImport = { arquivos: nArquivos, novas: 0, duplicadas: 0, canceladas: 0, porEmpresa: [], ignoradas: plano.ignoradas, fora: [...plano.foraDoAcompanhamento.values()] }
    setProg({ fase: 'Gravando...', feito: 0, total: plano.porCliente.size + 1 })
    for (const [clienteId, notas] of plano.porCliente) {
      const row = rows.find((x) => x.cliente_id === clienteId)!
      const dados = normalizarDados(row.dados)
      let qtd = 0
      let valor = 0
      for (const [ch, n] of Object.entries(notas)) {
        if (dados.notas[ch]) {
          r.duplicadas++
          continue
        }
        dados.notas[ch] = n
        qtd++
        valor = r2(valor + (n.t === 'DEV' ? -n.v : n.v))
      }
      r.novas += qtd
      if (qtd) {
        const { error: e2 } = await supabase.from('mei_acompanhamentos').update({ dados }).eq('id', row.id)
        if (e2) {
          setProg(null)
          return erro(e2.message)
        }
      }
      r.porEmpresa.push({ nome: base.get(soDig(porId.get(clienteId)?.cnpj))?.nome ?? clienteId, qtd, valor })
      setProg((p) => p && { ...p, feito: p.feito + 1 })
    }
    if (plano.canceladas.length)
      await salvarConfig((c) => {
        const canceladas = { ...c.canceladas }
        for (const ch of plano.canceladas)
          if (!canceladas[ch]) {
            canceladas[ch] = 1
            r.canceladas++
          }
        return { ...c, canceladas }
      })
    setProg(null)
    setRes(r)
    await recarregar()
    aviso(`${r.novas} nota(s) nova(s) importada(s).`)
  }

  async function importar(files: File[]) {
    if (!files.length) return
    erro(null)
    setRes(null)
    setProg({ fase: 'Abrindo arquivos...', feito: 0, total: files.length })
    const { r: lidos, erros } = await expandirZips(files, (n) => /\.xml$/i.test(n))
    setProg({ fase: 'Lendo as notas...', feito: 0, total: lidos.length })
    const parser = new DOMParser()
    const todos: ItemXml[] = erros.map((m) => ({ k: 'ign', arquivo: m.split(':')[0], motivo: m }))
    for (const [i, { arquivo }] of lidos.entries()) {
      try {
        todos.push(...lerXml(parser.parseFromString(await arquivo.text(), 'application/xml'), arquivo.name))
      } catch {
        todos.push({ k: 'ign', arquivo: arquivo.name, motivo: 'Não consegui ler o arquivo' })
      }
      if (i % 50 === 0) {
        setProg((p) => p && { ...p, feito: i + 1 })
        await new Promise((ok) => setTimeout(ok))
      }
    }
    setItens(todos)
    setArquivos(lidos.length)
    await gravar(todos, lidos.length)
  }

  const semAcomp = !acomps.some((a) => a.ativo)

  return (
    <>
      <section className={cartao}>
        {semAcomp && (
          <p className="mb-3 flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
            <AlertTriangle className="h-4 w-4 shrink-0" /> Nenhuma empresa marcada para acompanhamento. As notas de empresas da base que não estão marcadas aparecem no fim, para incluir com um clique.
          </p>
        )}
        <div
          className={`cursor-pointer rounded-2xl border-2 border-dashed p-10 text-center transition ${arrastando ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-300 bg-slate-50/50 text-slate-500'}`}
          onClick={() => entrada.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            setArrastando(true)
          }}
          onDragLeave={() => setArrastando(false)}
          onDrop={(e) => {
            e.preventDefault()
            setArrastando(false)
            importar([...e.dataTransfer.files])
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && entrada.current?.click()}
        >
          <Upload className="mx-auto mb-2 h-8 w-8" />
          <b className="block text-base text-slate-800">Arraste os XMLs aqui ou clique para escolher</b>
          NF-e, NFC-e, NFS-e (padrão nacional ou municipal ABRASF) e eventos de cancelamento. Aceita vários arquivos e .zip.
          <input
            ref={entrada}
            type="file"
            multiple
            accept=".xml,.zip"
            className="hidden"
            onChange={(e) => {
              importar([...(e.target.files ?? [])])
              e.target.value = ''
            }}
          />
        </div>
        {prog && (
          <div className="mt-4">
            <p className="flex items-center gap-2 text-sm text-slate-600">
              <Loader2 className="h-4 w-4 animate-spin" /> {prog.fase} {prog.total > 1 && `${prog.feito} de ${prog.total}`}
            </p>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full bg-brand-500 transition-all" style={{ width: `${prog.total ? (prog.feito / prog.total) * 100 : 0}%` }} />
            </div>
          </div>
        )}
        <ul className="mt-4 list-disc space-y-1 pl-5 text-xs text-slate-500">
          <li>A nota entra na empresa acompanhada pelo CNPJ do emitente (ou do prestador, na NFS-e). Notas já importadas não duplicam.</li>
          <li>Só entram itens com CFOP de venda; remessas, transferências, bonificações e compras ficam de fora. Devoluções abatem a receita.</li>
          <li>Notas canceladas (situação 101/151, evento de cancelamento ou NFS-e cancelada) deixam de contar, mesmo se o evento vier depois.</li>
        </ul>
      </section>

      {res && (
        <section className={cartao}>
          <h2 className="text-sm font-bold text-slate-800">Resultado da importação</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-4">
            {[
              ['Arquivos lidos', res.arquivos],
              ['Notas novas', res.novas],
              ['Já importadas', res.duplicadas],
              ['Cancelamentos novos', res.canceladas],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl border border-slate-200 p-3">
                <p className="text-xs text-slate-500">{k}</p>
                <p className="text-lg font-extrabold text-slate-900 tabular-nums">{v}</p>
              </div>
            ))}
          </div>
          {res.porEmpresa.length > 0 && (
            <table className="mt-4 w-full border-collapse text-sm">
              <thead className="text-[0.68rem] font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="px-2 py-1 text-left">Empresa</th>
                  <th className="px-2 py-1 text-right">Notas novas</th>
                  <th className="px-2 py-1 text-right">Valor</th>
                </tr>
              </thead>
              <tbody>
                {res.porEmpresa.map((p) => (
                  <tr key={p.nome} className="border-t border-slate-100">
                    <td className="px-2 py-1">{p.nome}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{p.qtd}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{moeda(p.valor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {res.fora.length > 0 && (
            <div className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-semibold">Empresas da Base de Clientes com notas, mas fora do acompanhamento:</p>
              <ul className="mt-1 list-disc pl-5">
                {res.fora.map((f) => (
                  <li key={f.clienteId}>
                    {f.nome} — {f.qtd} nota(s)
                  </li>
                ))}
              </ul>
              <button
                className="btn-primary btn-sm mt-2"
                disabled={!!prog}
                onClick={async () => {
                  await acompanhar(
                    res.fora.map((f) => f.clienteId),
                    true,
                  )
                  await gravar(itens, arquivos)
                }}
              >
                Incluir no acompanhamento e importar as notas delas
              </button>
            </div>
          )}
          {res.ignoradas.length > 0 && (
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer font-semibold text-slate-700">Arquivos/notas que não entraram ({res.ignoradas.length})</summary>
              <ul className="mt-2 max-h-72 space-y-0.5 overflow-auto text-xs text-slate-600">
                {res.ignoradas.map((i, k) => (
                  <li key={k}>
                    <b>{i.arquivo}</b> — {i.motivo}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}
    </>
  )
}

function Limites({ config, cartao, salvar }: { config: Config; cartao: string; salvar: (fn: (c: Config) => Config) => Promise<void> }) {
  const anos = [2024, 2025, 2026, 2027, 2028, 2029, 2030]
  return (
    <section className={cartao}>
      <h2 className="text-sm font-bold text-slate-800">Limite anual do MEI por ano</h2>
      <p className="mt-1 text-xs text-slate-500">
        Valores da lei já preenchidos. Altere só se sair lei nova (vale para todas as empresas). No início de atividade, o limite é proporcional: limite ÷ 12 × meses de atividade no ano.
      </p>
      <table className="mt-3 w-full max-w-3xl border-collapse text-sm">
        <thead className="text-[0.68rem] font-semibold text-slate-500 uppercase">
          <tr>
            <th className="px-2 py-1 text-left">Ano</th>
            <th className="px-2 py-1 text-right">Limite anual</th>
            <th className="px-2 py-1 text-right">Por mês (1/12)</th>
            <th className="px-2 py-1 text-left">Fonte</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {anos.map((a) => {
            const v = limiteAnual(a, config.limites)
            const editado = v !== limitePadrao(a)
            return (
              <tr key={a} className="border-t border-slate-100">
                <td className="px-2 py-1.5 font-semibold">{a}</td>
                <td className="px-1 py-1 text-right">
                  <CampoValor valor={v} onChange={(n) => salvar((c) => ({ ...c, limites: { ...c.limites, [a]: n } }))} />
                </td>
                <td className="px-2 py-1.5 text-right tabular-nums">{moeda(r2(v / 12))}</td>
                <td className="px-2 py-1.5 text-xs text-slate-500">{editado ? 'Valor alterado no portal' : fonteLimite(a)}</td>
                <td className="px-2 py-1.5 text-right">
                  {editado && (
                    <button
                      className="btn-ghost btn-sm"
                      onClick={() =>
                        salvar((c) => {
                          const limites = { ...c.limites }
                          delete limites[a]
                          return { ...c, limites }
                        })
                      }
                    >
                      Voltar ao da lei
                    </button>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {limiteAnual(2028, config.limites) === 140000 && (
        <p className="mt-3 text-xs text-slate-500">
          O limite de R$ 140.000,00 a partir de 2028 está previsto na LC 238/2026, condicionado à previsão nas leis orçamentárias. Se não vigorar, altere aqui.
        </p>
      )}
    </section>
  )
}
