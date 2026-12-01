import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { AlertTriangle, CheckCircle2, Clock, FileCode, History, House, LogOut, Pencil, Plus, Play, RefreshCw, Send, ShieldCheck } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Link } from '../../lib/rotas'
import { comRetentativa } from '../../lib/retentar'
import { formatarData, mascaraCnpj } from '../../lib/format'
import { consultarCnpj } from '../../lib/cnpj'
import { consultarSerpro } from '../../lib/cnpjSerpro'
import { Badge, Field, Modal, Select } from '../../components/ui'
import { BuscaCliente } from '../../components/BuscaCliente'
import { CLASSIFICACOES, classTribPorRegime, mes, proximoPasso, validarEmpresa, type EventoRegistrado, type Passo, type TipoEvento } from './eventos'

type Empresa = {
  cliente_id: string
  cnpj: string
  razao_social: string
  competencia_inicio: string
  class_trib: string
  cnae_prep: string
  aliq_rat: number | null
  fap: number | null
  ind_porte: boolean
  transmitir_dctfweb: boolean
  ativo: boolean
  observacao: string | null
}

type Evento = EventoRegistrado & {
  id: string
  cliente_id: string
  ambiente: number
  origem: 'api' | 'manual'
  id_evento: string | null
  protocolo: string | null
  recibo: string | null
  cd_resposta: number | null
  desc_resposta: string | null
  ocorrencias: { codigo: string; descricao: string; tipo: string; localizacao: string }[]
  enviado_em: string
  processado_em: string | null
}

type Cliente = { id: string; codigo: number; razao_social: string; cnpj: string | null; data_abertura: string | null; regime_tributario: string | null; status: string }

type StatusServidor = { ambiente: 1 | 2; certificado: { cnpj: string | null; titular: string | null; validade: string } | null; problema: string | null; cron: boolean }

type Resultado = { cliente_id: string; acao: string; mensagem: string; ok: boolean }

const competenciaBR = (c: string | null) => (c ? `${c.slice(5, 7)}/${c.slice(0, 4)}` : '—')

async function chamarApi<T>(session: Session, caminho: string, corpo?: unknown): Promise<T> {
  const r = await fetch(caminho, {
    method: corpo === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  })
  const d = await r.json().catch(() => ({ erro: `O servidor respondeu ${r.status}.` }))
  if (!r.ok) throw new Error(d.erro ?? `O servidor respondeu ${r.status}.`)
  return d as T
}

function descreverPasso(p: Passo): { texto: string; cor: string } {
  if (p.acao === 'em_dia') return { texto: 'Em dia', cor: 'ok' }
  if (p.acao === 'aguardar') return { texto: 'Em processamento', cor: 'pendente' }
  if (p.acao === 'corrigir') return { texto: 'Recusado: ver ocorrência', cor: 'atrasado' }
  if (p.tipo === 'S-1299') return { texto: `Falta S-1299 (${p.competencias.length} ${p.competencias.length > 1 ? 'meses' : 'mês'})`, cor: 'analise' }
  return { texto: `Falta ${p.tipo}`, cor: 'analise' }
}

const COR_STATUS: Record<string, string> = { processado: 'ok', enviado: 'pendente', erro: 'atrasado' }
const ROTULO_STATUS: Record<string, string> = { processado: 'Processado', enviado: 'Em processamento', erro: 'Recusado' }

// -----------------------------------------------------------------------------------------------

type Rascunho = Omit<Empresa, 'aliq_rat' | 'fap'> & { aliq_rat: string; fap: string }

const paraRascunho = (e: Empresa): Rascunho => ({ ...e, aliq_rat: e.aliq_rat === null ? '' : String(e.aliq_rat), fap: e.fap === null ? '' : e.fap.toFixed(4).replace('.', ',') })

const paraEmpresa = (r: Rascunho): Empresa => ({
  ...r,
  cnae_prep: r.cnae_prep.replace(/\D/g, ''),
  aliq_rat: r.aliq_rat ? Number(r.aliq_rat) : null,
  fap: r.fap.trim() ? Number(r.fap.replace(',', '.')) : null,
  observacao: r.observacao?.trim() || null,
})

function FormEmpresa({ inicial, clientes, jaCadastrados, onClose, onSalvo }: {
  inicial: Empresa | null
  clientes: Cliente[]
  jaCadastrados: Set<string>
  onClose: () => void
  onSalvo: () => void
}) {
  const [r, setR] = useState<Rascunho | null>(inicial ? paraRascunho(inicial) : null)
  const [buscando, setBuscando] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const opcoes = useMemo(() => clientes.filter((c) => c.cnpj && c.status !== 'encerrado' && !jaCadastrados.has(c.id)), [clientes, jaCadastrados])

  async function escolher(id: string) {
    const c = clientes.find((x) => x.id === id)
    if (!c?.cnpj) return
    const base: Rascunho = {
      cliente_id: c.id,
      cnpj: c.cnpj,
      razao_social: c.razao_social,
      competencia_inicio: c.data_abertura ? `${mes(c.data_abertura)}-01` : '',
      class_trib: classTribPorRegime(c.regime_tributario),
      cnae_prep: '',
      aliq_rat: '',
      fap: '1,0000',
      ind_porte: false,
      transmitir_dctfweb: true,
      ativo: true,
      observacao: null,
    }
    setR(base)
    setErro(null)
    // Abertura e CNAE principal pela Receita
    setBuscando(true)
    try {
      const d = await consultarCnpj(c.cnpj, undefined, { serpro: consultarSerpro })
      const cnae = (d.atividadePrincipal ?? '').split(' - ')[0].replace(/\D/g, '').slice(0, 7)
      setR((atual) =>
        atual && atual.cliente_id === c.id
          ? { ...atual, cnae_prep: cnae || atual.cnae_prep, competencia_inicio: atual.competencia_inicio || (d.abertura ? `${mes(d.abertura)}-01` : '') }
          : atual,
      )
    } catch {
      setErro('Não consegui consultar a Receita agora: preencha o CNAE e o mês de abertura à mão.')
    } finally {
      setBuscando(false)
    }
  }

  async function salvar() {
    if (!r) return
    const emp = paraEmpresa(r)
    const problemas = validarEmpresa(emp)
    if (problemas.length) return setErro(problemas.join(' '))
    setSalvando(true)
    const { error } = await supabase.from('esoc_empresas').upsert(emp)
    setSalvando(false)
    if (error) return setErro(error.message)
    onSalvo()
  }

  const set = (p: Partial<Rascunho>) => r && setR({ ...r, ...p })

  return (
    <Modal
      title={inicial ? 'Editar empresa' : 'Adicionar empresa sem movimento'}
      subtitulo={r ? `${r.razao_social} · ${mascaraCnpj(r.cnpj)}` : 'Escolha a empresa na Base de Clientes'}
      onClose={onClose}
      largura="max-w-3xl"
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" onClick={salvar} disabled={!r || salvando || buscando}>{salvando ? 'Salvando...' : 'Salvar'}</button>
        </>
      }
    >
      {!inicial && (
        <Field label="Empresa (Base de Clientes)">
          <BuscaCliente itens={opcoes} value={r?.cliente_id ?? ''} onChange={escolher} />
        </Field>
      )}
      {r && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Mês de início no eSocial (abertura)">
            <input className="input" type="month" value={mes(r.competencia_inicio)} onChange={(e) => set({ competencia_inicio: e.target.value ? `${e.target.value}-01` : '' })} />
          </Field>
          <Field label={buscando ? 'CNAE preponderante (consultando a Receita...)' : 'CNAE preponderante (7 dígitos)'}>
            <input className="input tabular-nums" value={r.cnae_prep} onChange={(e) => set({ cnae_prep: e.target.value })} placeholder="Ex.: 4751201" />
          </Field>
          <Field label="Classificação tributária (Tabela 08)" className="sm:col-span-2">
            <Select value={r.class_trib} onChange={(v) => set({ class_trib: v })} opcoes={CLASSIFICACOES} />
          </Field>
          <Field label="RAT (Anexo V do Decreto 3.048/1999)">
            <Select value={r.aliq_rat} onChange={(v) => set({ aliq_rat: v })} vazio="Não informar" opcoes={[{ value: '1', label: '1% - risco leve' }, { value: '2', label: '2% - risco médio' }, { value: '3', label: '3% - risco grave' }]} />
          </Field>
          <Field label="FAP (só vai junto com o RAT)">
            <input className="input tabular-nums" value={r.fap} onChange={(e) => set({ fap: e.target.value })} placeholder="1,0000" disabled={!r.aliq_rat} />
          </Field>
          {r.class_trib === '99' && (
            <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
              <input type="checkbox" checked={r.ind_porte} onChange={(e) => set({ ind_porte: e.target.checked })} /> ME ou EPP fora do Simples (indPorte)
            </label>
          )}
          <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
            <input type="checkbox" checked={r.transmitir_dctfweb} onChange={(e) => set({ transmitir_dctfweb: e.target.checked })} /> Transmitir a DCTFWeb junto com o S-1299 (transDCTFWeb)
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
            <input type="checkbox" checked={r.ativo} onChange={(e) => set({ ativo: e.target.checked })} /> Envio ativo (entra no "Processar todas" e no envio automático mensal)
          </label>
          <Field label="Observação" className="sm:col-span-2">
            <input className="input" value={r.observacao ?? ''} onChange={(e) => set({ observacao: e.target.value })} />
          </Field>
        </div>
      )}
      <p className="text-xs text-slate-500">
        A empresa precisa ter dado procuração eletrônica à ASAP no e-CAC para o eSocial (e a DCTFWeb). Os eventos são assinados e transmitidos com o certificado da ASAP.
      </p>
      {erro && <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{erro}</div>}
    </Modal>
  )
}

// -----------------------------------------------------------------------------------------------

function Historico({ empresa, eventos, ambiente, onClose, onAlterado }: { empresa: Empresa; eventos: Evento[]; ambiente: number; onClose: () => void; onAlterado: () => void }) {
  const [erro, setErro] = useState<string | null>(null)
  const [manual, setManual] = useState<{ tipo: TipoEvento; recibo: string } | null>(null)

  async function liberar(ev: Evento) {
    const { error } = await supabase.from('esoc_eventos').update({ resolvido: true }).eq('id', ev.id)
    if (error) setErro(error.message)
    else onAlterado()
  }

  async function registrarManual() {
    if (!manual) return
    const { error } = await supabase.from('esoc_eventos').insert({
      cliente_id: empresa.cliente_id,
      tipo: manual.tipo,
      competencia: empresa.competencia_inicio,
      ambiente,
      status: 'processado',
      origem: 'manual',
      recibo: manual.recibo.trim() || null,
      desc_resposta: 'Enviado por outro sistema (registrado manualmente no portal).',
      processado_em: new Date().toISOString(),
    })
    if (error) return setErro(error.message)
    setManual(null)
    onAlterado()
  }

  async function verXml(ev: Evento) {
    const { data, error } = await supabase.from('esoc_eventos').select('xml').eq('id', ev.id).single()
    if (error || !data?.xml) return setErro(error?.message ?? 'Evento sem XML.')
    const url = URL.createObjectURL(new Blob([data.xml], { type: 'application/xml' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${ev.tipo}_${empresa.cnpj}_${ev.competencia?.slice(0, 7) ?? ''}_${ev.id_evento ?? ev.id}.xml`
    a.click()
    URL.revokeObjectURL(url)
  }

  const processado = (t: TipoEvento) => eventos.some((e) => e.tipo === t && e.status === 'processado')

  return (
    <Modal title="Histórico no eSocial" subtitulo={`${empresa.razao_social} · ${mascaraCnpj(empresa.cnpj)}`} onClose={onClose} largura="max-w-5xl">
      {erro && <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{erro}</div>}
      {(!processado('S-1000') || !processado('S-1005')) && (
        <div className="space-y-2 rounded-2xl bg-white p-4 ring-1 ring-slate-200/70">
          <p className="text-sm text-slate-600">
            Já enviou o S-1000 ou o S-1005 por outro sistema? Registre aqui para o portal seguir direto para o S-1299 (o eSocial recusa um segundo S-1000 com a mesma validade).
          </p>
          {manual ? (
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Evento">
                <Select value={manual.tipo} onChange={(v) => setManual({ ...manual, tipo: v as TipoEvento })} opcoes={(['S-1000', 'S-1005'] as const).filter((t) => !processado(t))} />
              </Field>
              <Field label="Recibo (opcional)" className="min-w-60 flex-1">
                <input className="input" value={manual.recibo} onChange={(e) => setManual({ ...manual, recibo: e.target.value })} />
              </Field>
              <button className="btn-primary" onClick={registrarManual}>Registrar</button>
              <button className="btn-ghost" onClick={() => setManual(null)}>Cancelar</button>
            </div>
          ) : (
            <button className="btn-secondary btn-sm" onClick={() => setManual({ tipo: processado('S-1000') ? 'S-1005' : 'S-1000', recibo: '' })}>
              Registrar envio feito por fora
            </button>
          )}
        </div>
      )}
      <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200/70">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
            <tr>
              <th className="px-3 py-2">Evento</th>
              <th className="px-3 py-2">Competência</th>
              <th className="px-3 py-2">Situação</th>
              <th className="px-3 py-2">Enviado em</th>
              <th className="px-3 py-2">Protocolo / recibo</th>
              <th className="px-3 py-2">Retorno</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {eventos.map((ev) => (
              <tr key={ev.id} className="align-top">
                <td className="px-3 py-2 font-semibold whitespace-nowrap">{ev.tipo}{ev.origem === 'manual' && <span className="ml-1 text-xs font-normal text-slate-400">(manual)</span>}</td>
                <td className="px-3 py-2 tabular-nums">{competenciaBR(ev.competencia)}</td>
                <td className="px-3 py-2"><Badge cor={COR_STATUS[ev.status]}>{ROTULO_STATUS[ev.status]}{ev.status === 'erro' && ev.resolvido ? ' (liberado)' : ''}</Badge></td>
                <td className="px-3 py-2 whitespace-nowrap">{formatarData(ev.enviado_em)}</td>
                <td className="px-3 py-2 text-xs break-all text-slate-600">{ev.recibo ? `Recibo ${ev.recibo}` : ev.protocolo ?? '—'}</td>
                <td className="px-3 py-2 text-xs text-slate-600">
                  {ev.cd_resposta !== null && <div>{ev.cd_resposta} - {ev.desc_resposta}</div>}
                  {ev.ocorrencias?.map((o, i) => (
                    <div key={i} className={o.tipo === '1' ? 'text-rose-700' : 'text-amber-700'}>
                      {o.codigo}: {o.descricao}{o.localizacao ? ` (${o.localizacao})` : ''}
                    </div>
                  ))}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {ev.id_evento && <button className="icon-btn" title="Baixar XML assinado" onClick={() => verXml(ev)}><FileCode className="h-4 w-4" /></button>}
                  {ev.status === 'erro' && !ev.resolvido && <button className="btn-secondary btn-sm" onClick={() => liberar(ev)}>Liberar reenvio</button>}
                </td>
              </tr>
            ))}
            {!eventos.length && (
              <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-400">Nada enviado ainda neste ambiente.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}

// -----------------------------------------------------------------------------------------------

export function EsocialSemMovimento({ session }: { session: Session }) {
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [eventos, setEventos] = useState<Evento[]>([])
  const [clientes, setClientes] = useState<Cliente[]>([])
  const [servidor, setServidor] = useState<StatusServidor | null>(null)
  const [erroServidor, setErroServidor] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [editando, setEditando] = useState<Empresa | 'nova' | null>(null)
  const [historico, setHistorico] = useState<string | null>(null)
  const [processando, setProcessando] = useState<Set<string>>(new Set())
  const [mensagens, setMensagens] = useState<Record<string, Resultado>>({})
  const [busca, setBusca] = useState('')

  const ambiente = servidor?.ambiente ?? 2

  const carregar = useCallback(async () => {
    const [e, ev, c] = await comRetentativa(() =>
      Promise.all([
        supabase.from('esoc_empresas').select('*').order('razao_social'),
        supabase.from('esoc_eventos').select('id, cliente_id, tipo, competencia, ambiente, status, origem, resolvido, id_evento, protocolo, recibo, cd_resposta, desc_resposta, ocorrencias, enviado_em, processado_em').order('enviado_em', { ascending: false }),
        supabase.from('adm_clientes').select('id, codigo, razao_social, cnpj, data_abertura, regime_tributario, status').order('razao_social'),
      ]),
    )
    setErro(e.error?.message ?? ev.error?.message ?? c.error?.message ?? null)
    setEmpresas((e.data as Empresa[]) ?? [])
    setEventos((ev.data as Evento[]) ?? [])
    setClientes((c.data as Cliente[]) ?? [])
    setCarregando(false)
  }, [])

  useEffect(() => {
    carregar()
    chamarApi<StatusServidor>(session, '/api/esocial-status').then(setServidor, (e) => setErroServidor(e.message))
  }, [carregar, session])

  const eventosDoAmbiente = useMemo(() => eventos.filter((e) => e.ambiente === ambiente), [eventos, ambiente])
  const porEmpresa = useMemo(() => {
    const m = new Map<string, Evento[]>()
    for (const ev of eventosDoAmbiente) m.set(ev.cliente_id, [...(m.get(ev.cliente_id) ?? []), ev])
    return m
  }, [eventosDoAmbiente])

  const linhas = useMemo(
    () =>
      empresas
        .filter((e) => !busca.trim() || `${e.razao_social} ${e.cnpj}`.toLowerCase().includes(busca.trim().toLowerCase().replace(/[./-]/g, '')) || e.razao_social.toLowerCase().includes(busca.trim().toLowerCase()))
        .map((e) => {
          const evs = porEmpresa.get(e.cliente_id) ?? []
          const passo = proximoPasso(e.competencia_inicio, evs)
          const ultimo1299 = evs.filter((x) => x.tipo === 'S-1299' && x.status === 'processado' && x.competencia).map((x) => x.competencia!).sort().at(-1) ?? null
          const st = (t: TipoEvento) => (evs.find((x) => x.tipo === t && x.status === 'processado') ? 'processado' : evs.find((x) => x.tipo === t)?.status ?? null)
          return { e, evs, passo, ultimo1299, s1000: st('S-1000'), s1005: st('S-1005') }
        }),
    [empresas, porEmpresa, busca],
  )

  const resumo = useMemo(() => {
    const ativas = linhas.filter((l) => l.e.ativo)
    return {
      ativas: ativas.length,
      emDia: ativas.filter((l) => l.passo.acao === 'em_dia').length,
      pendentes: ativas.filter((l) => l.passo.acao === 'enviar' || l.passo.acao === 'aguardar').length,
      erros: ativas.filter((l) => l.passo.acao === 'corrigir').length,
    }
  }, [linhas])

  /** Processa a empresa e continua sozinho enquanto o lote estiver em processamento ou houver próximo passo. */
  async function processar(clienteId: string) {
    setProcessando((s) => new Set(s).add(clienteId))
    try {
      for (let i = 0; i < 15; i++) {
        const { resultados } = await chamarApi<{ resultados: Resultado[] }>(session, '/api/esocial-processar', { clienteId })
        const r = resultados[0]
        setMensagens((m) => ({ ...m, [clienteId]: r }))
        await carregar()
        if (!r || !['enviado', 'aguardar'].includes(r.acao)) break
        await new Promise((ok) => setTimeout(ok, 6000))
      }
    } catch (e) {
      setMensagens((m) => ({ ...m, [clienteId]: { cliente_id: clienteId, acao: 'falha', mensagem: e instanceof Error ? e.message : String(e), ok: false } }))
    } finally {
      setProcessando((s) => {
        const n = new Set(s)
        n.delete(clienteId)
        return n
      })
    }
  }

  async function processarTodas() {
    setProcessando((s) => new Set([...s, 'todas']))
    try {
      const { resultados } = await chamarApi<{ resultados: Resultado[] }>(session, '/api/esocial-processar', { todas: true })
      setMensagens((m) => ({ ...m, ...Object.fromEntries(resultados.map((r) => [r.cliente_id, r])) }))
      await carregar()
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    } finally {
      setProcessando((s) => {
        const n = new Set(s)
        n.delete('todas')
        return n
      })
    }
  }

  const empHistorico = empresas.find((e) => e.cliente_id === historico)
  const podeEnviar = !!servidor?.certificado && !servidor.problema

  return (
    <div className="min-h-screen">
      <div className="relative overflow-hidden bg-gradient-to-br from-asap-950 via-asap-900 to-asap-700 pb-20 text-white">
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
        <div className="relative w-full max-w-none px-3 pt-4 sm:px-4 md:px-6 lg:px-8">
          <p className="text-sm font-medium text-cyan-300">
            <Link para="/" className="hover:underline">Página inicial</Link> ›{' '}
            <Link para="/d/pessoal" className="hover:underline">Departamento Pessoal</Link> · eSocial sem movimento
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">eSocial sem movimento</h1>
          <p className="mt-1 text-sm text-white/60">
            S-1000 e S-1005 a partir do mês de abertura e, depois, o S-1299 de cada mês com a transmissão da DCTFWeb. Só para empresas sem movimento.
          </p>
        </div>
      </div>

      <main className="relative -mt-12 w-full max-w-none space-y-5 px-3 pb-10 sm:px-4 md:px-6 lg:px-8">
        <div className={`flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-sm shadow-sm ring-1 ${ambiente === 1 ? 'bg-rose-50 text-rose-800 ring-rose-200' : 'bg-amber-50 text-amber-900 ring-amber-200'}`}>
          <ShieldCheck className="h-5 w-5 shrink-0" />
          <span className="font-bold">{ambiente === 1 ? 'PRODUÇÃO (envios com valor legal)' : 'Produção restrita (testes, sem valor legal)'}</span>
          {servidor?.certificado && (
            <span>
              · Certificado: {servidor.certificado.titular ?? mascaraCnpj(servidor.certificado.cnpj ?? '')} · válido até {formatarData(servidor.certificado.validade)}
            </span>
          )}
          {servidor && <span>· Envio automático diário: {servidor.cron ? 'ligado' : 'desligado'}</span>}
          {(servidor?.problema || erroServidor) && <span className="font-semibold text-rose-700">· {servidor?.problema ?? erroServidor}</span>}
        </div>

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[
            { n: resumo.ativas, t: 'Empresas ativas', I: Send, c: 'from-violet-500 to-indigo-600' },
            { n: resumo.emDia, t: 'Em dia', I: CheckCircle2, c: 'from-emerald-400 to-teal-600' },
            { n: resumo.pendentes, t: 'Com envio pendente', I: Clock, c: 'from-sky-400 to-blue-600' },
            { n: resumo.erros, t: 'Recusadas (ver ocorrência)', I: AlertTriangle, c: 'from-rose-400 to-red-600' },
          ].map(({ n, t, I, c }) => (
            <div key={t} className="rounded-2xl bg-white p-5 shadow-lg shadow-asap-900/5 ring-1 ring-slate-200/70">
              <span className={`flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br ${c} text-white shadow-lg`}>
                <I className="h-5 w-5" />
              </span>
              <div className="mt-4 text-3xl font-extrabold text-slate-900">{n}</div>
              <div className="text-sm font-medium text-slate-500">{t}</div>
            </div>
          ))}
        </div>

        {erro && <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{erro}</div>}

        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/70">
          <input className="input min-w-60 flex-1" placeholder="Buscar empresa ou CNPJ" value={busca} onChange={(e) => setBusca(e.target.value)} />
          <button className="btn-secondary" onClick={carregar} title="Atualizar"><RefreshCw className="h-4 w-4" /></button>
          <button className="btn-secondary" onClick={processarTodas} disabled={!podeEnviar || processando.has('todas')}>
            <Play className="h-4 w-4" />
            {processando.has('todas') ? 'Processando...' : 'Processar todas'}
          </button>
          <button className="btn-primary" onClick={() => setEditando('nova')}><Plus className="h-4 w-4" />Adicionar empresa</button>
        </div>

        <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-4 py-3">Empresa</th>
                <th className="px-4 py-3">Início</th>
                <th className="px-4 py-3">S-1000</th>
                <th className="px-4 py-3">S-1005</th>
                <th className="px-4 py-3">Último S-1299</th>
                <th className="px-4 py-3">Situação</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {linhas.map(({ e, passo, ultimo1299, s1000, s1005 }) => {
                const d = descreverPasso(passo)
                const msg = mensagens[e.cliente_id]
                const rodando = processando.has(e.cliente_id)
                return (
                  <tr key={e.cliente_id} className={e.ativo ? '' : 'opacity-50'}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-800">{e.razao_social}</div>
                      <div className="text-xs text-slate-500 tabular-nums">{mascaraCnpj(e.cnpj)}{!e.ativo && ' · envio desligado'}</div>
                      {msg && <div className={`mt-1 text-xs ${msg.ok ? 'text-slate-500' : 'text-rose-700'}`}>{msg.mensagem}</div>}
                    </td>
                    <td className="px-4 py-3 tabular-nums">{competenciaBR(e.competencia_inicio)}</td>
                    <td className="px-4 py-3">{s1000 ? <Badge cor={COR_STATUS[s1000]}>{ROTULO_STATUS[s1000]}</Badge> : '—'}</td>
                    <td className="px-4 py-3">{s1005 ? <Badge cor={COR_STATUS[s1005]}>{ROTULO_STATUS[s1005]}</Badge> : '—'}</td>
                    <td className="px-4 py-3 tabular-nums">{competenciaBR(ultimo1299)}</td>
                    <td className="px-4 py-3"><Badge cor={d.cor}>{d.texto}</Badge></td>
                    <td className="px-4 py-3 whitespace-nowrap text-right">
                      <button className="btn-primary btn-sm" disabled={!podeEnviar || rodando || !e.ativo || passo.acao === 'em_dia' || passo.acao === 'corrigir'} onClick={() => processar(e.cliente_id)}>
                        <Send className="h-4 w-4" />
                        {rodando ? 'Enviando...' : passo.acao === 'aguardar' ? 'Consultar' : 'Enviar'}
                      </button>
                      <button className="icon-btn" title="Histórico" onClick={() => setHistorico(e.cliente_id)}><History className="h-4 w-4" /></button>
                      <button className="icon-btn" title="Editar" onClick={() => setEditando(e)}><Pencil className="h-4 w-4" /></button>
                    </td>
                  </tr>
                )
              })}
              {!linhas.length && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    {carregando ? 'Carregando...' : 'Nenhuma empresa cadastrada. Clique em "Adicionar empresa".'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <p className="text-xs text-slate-500">
          Base legal: Decreto 8.373/2014 (eSocial); Manual de Orientação do eSocial S-1.3 (eventos S-1000, S-1005 e S-1299); IN RFB 2.005/2021 (DCTFWeb), com a redação da IN RFB 2.237/2024.
        </p>
      </main>

      {editando && (
        <FormEmpresa
          inicial={editando === 'nova' ? null : editando}
          clientes={clientes}
          jaCadastrados={new Set(empresas.map((e) => e.cliente_id))}
          onClose={() => setEditando(null)}
          onSalvo={() => {
            setEditando(null)
            carregar()
          }}
        />
      )}
      {empHistorico && (
        <Historico
          empresa={empHistorico}
          eventos={porEmpresa.get(empHistorico.cliente_id) ?? []}
          ambiente={ambiente}
          onClose={() => setHistorico(null)}
          onAlterado={carregar}
        />
      )}
    </div>
  )
}
