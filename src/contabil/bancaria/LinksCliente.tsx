// Módulo do Contábil: gera o link de Movimentação Bancária de cada empresa. O cliente abre o link sem entrar no
// portal, importa o extrato e escreve o que é cada movimento; a resposta aparece na Conciliação Bancária.
import { useCallback, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Ban, CalendarPlus, Check, Copy, House, Link2, Loader2, LogOut, MessageCircle, Send } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Link } from '../../lib/rotas'
import { comRetentativa } from '../../lib/retentar'
import { BuscaCliente, type ItemBusca } from '../../components/BuscaCliente'
import { cancelarLink, carregarLinks, contarPendentes, criarLink, prorrogarLink, situacaoLink, textoPeriodo, urlDoLink, type LinkCliente } from './links'

const PRAZOS = [7, 15, 30, 60, 90]
const dataHora = (s: string | null) => (s ? new Date(s).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—')
const dia = (s: string) => new Date(s).toLocaleDateString('pt-BR')

function textoMensagem(l: Pick<LinkCliente, 'expira_em' | 'ini' | 'fim' | 'permite_extrato' | 'adm_clientes'>, url: string) {
  const empresa = l.adm_clientes?.razao_social ?? ''
  const per = textoPeriodo(l.ini, l.fim)
  const pedido = l.permite_extrato
    ? 'envie o extrato bancário e nos conte o que é cada movimento'
    : `nos conte o que são os movimentos bancários que ficaram em aberto${per ? ` (${per})` : ''}`
  return `Olá! Para a contabilidade da ${empresa}, ${pedido} por este link (não precisa de senha):\n${url}\n\nO link vale até ${dia(l.expira_em)}. Qualquer dúvida, estamos à disposição. ASAP Assessoria Contábil`
}

/** Primeiro e último dia do mês anterior (sugestão de período). */
function mesAnterior(hoje = new Date()) {
  const ini = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1)
  const fim = new Date(hoje.getFullYear(), hoje.getMonth(), 0)
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return { ini: iso(ini), fim: iso(fim) }
}

export function LinksCliente({ session }: { session: Session }) {
  const [empresas, setEmpresas] = useState<ItemBusca[]>([])
  const [clienteId, setClienteId] = useState('')
  const [dias, setDias] = useState(30)
  const [descricao, setDescricao] = useState('')
  const [ini, setIni] = useState(() => mesAnterior().ini)
  const [fim, setFim] = useState(() => mesAnterior().fim)
  const [permiteExtrato, setPermiteExtrato] = useState(false)
  const [pendentes, setPendentes] = useState<number | null>(null)
  const [links, setLinks] = useState<LinkCliente[] | null>(null)
  const [gerando, setGerando] = useState(false)
  const [erro, setErro] = useState('')
  const [novo, setNovo] = useState<LinkCliente | null>(null)
  const [copiado, setCopiado] = useState('')
  const [filtroEmpresa, setFiltroEmpresa] = useState(false)

  const recarregar = useCallback(async () => {
    try {
      setLinks(await carregarLinks())
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
  }, [])

  useEffect(() => {
    comRetentativa(() => Promise.all([supabase.rpc('fech_empresas', { p_departamento: 'contabil' })])).then(([{ data, error }]) => {
      if (error) setErro(error.message)
      setEmpresas((data as ItemBusca[]) ?? [])
    })
    recarregar()
  }, [recarregar])

  useEffect(() => {
    setPendentes(null)
    if (!clienteId) return
    let vivo = true
    const t = setTimeout(() => {
      contarPendentes(clienteId, ini, fim)
        .then((n) => vivo && setPendentes(n))
        .catch(() => vivo && setPendentes(null))
    }, 250)
    return () => {
      vivo = false
      clearTimeout(t)
    }
  }, [clienteId, ini, fim])

  async function gerar() {
    if (!clienteId) return setErro('Escolha a empresa.')
    if (ini && fim && ini > fim) return setErro('O período está invertido (início depois do fim).')
    setGerando(true)
    setErro('')
    try {
      const token = await criarLink(clienteId, dias, descricao, { ini, fim, permiteExtrato })
      const lista = await carregarLinks()
      setLinks(lista)
      setNovo(lista.find((l) => l.token === token) ?? null)
      setDescricao('')
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
    setGerando(false)
  }

  async function copiar(texto: string, chave: string) {
    try {
      await navigator.clipboard.writeText(texto)
      setCopiado(chave)
      setTimeout(() => setCopiado(''), 1800)
    } catch {
      window.prompt('Copie o link:', texto)
    }
  }

  async function acao(f: () => Promise<void>) {
    setErro('')
    try {
      await f()
      await recarregar()
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
  }

  const visiveis = (links ?? []).filter((l) => !filtroEmpresa || !clienteId || l.cliente_id === clienteId)
  const nomeEmp = (l: LinkCliente) => l.adm_clientes?.razao_social ?? ''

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
            · Movimentação Bancária (cliente)
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">Movimentação Bancária (cliente)</h1>
          <p className="mt-1 max-w-4xl text-sm text-white/60">
            Gere um link exclusivo da empresa e envie ao cliente. Sem entrar no portal, ele vê só o que está pendente na sua conciliação (sem conta, ou lançado na conta Pendências a Regularizar) e
            escreve o que é cada movimento; se você permitir, também envia o extrato. Ele só vê a própria empresa. As respostas aparecem na Conciliação Bancária (filtro "Resposta do cliente").
          </p>
        </div>
      </div>

      <main className="w-full space-y-5 px-3 py-6 sm:px-4 md:px-6 lg:px-8">
        {erro && <div className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600">{erro}</div>}

        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
          <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-slate-800">
            <Link2 className="h-5 w-5 text-brand-600" /> Gerar link
          </h2>
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_10rem_minmax(0,18rem)_auto]">
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Empresa</span>
              <BuscaCliente itens={empresas} value={clienteId} onChange={setClienteId} />
            </div>
            <label className="text-xs font-semibold text-slate-600">
              Vale por
              <select className="input mt-1.5 cursor-pointer py-2" value={dias} onChange={(e) => setDias(Number(e.target.value))}>
                {PRAZOS.map((d) => (
                  <option key={d} value={d}>
                    {d} dias
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-600">
              Observação interna (opcional)
              <input className="input mt-1.5 py-2" placeholder="ex.: extratos de novembro" value={descricao} onChange={(e) => setDescricao(e.target.value)} />
            </label>
            <div className="flex items-end">
              <button className="btn-primary btn-sm h-[2.6rem]" onClick={gerar} disabled={gerando || !clienteId}>
                {gerando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Gerar link
              </button>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="text-xs font-semibold text-slate-600">
              Movimentos de
              <input type="date" className="input mt-1.5 py-2" value={ini} onChange={(e) => setIni(e.target.value)} />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              até
              <input type="date" className="input mt-1.5 py-2" value={fim} onChange={(e) => setFim(e.target.value)} />
            </label>
            <button
              className="mb-2 text-xs font-semibold text-slate-500 hover:underline"
              onClick={() => {
                setIni('')
                setFim('')
              }}
              title="Sem período: o cliente vê todos os pendentes"
            >
              Todos os períodos
            </button>
            <label className="mb-2 flex cursor-pointer items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" className="h-4 w-4 cursor-pointer" checked={permiteExtrato} onChange={(e) => setPermiteExtrato(e.target.checked)} />
              Cliente também pode enviar extrato
            </label>
            {clienteId && (
              <span className={`mb-2 text-sm ${pendentes === 0 && !permiteExtrato ? 'font-semibold text-amber-700' : 'text-slate-500'}`}>
                {pendentes === null
                  ? 'Contando pendentes…'
                  : pendentes === 0
                    ? permiteExtrato
                      ? 'Nada pendente nesse período: o cliente verá só o que enviar.'
                      : 'Nada pendente nesse período: o cliente não terá o que responder.'
                    : `O cliente verá ${pendentes} movimento(s) pendente(s).`}
              </span>
            )}
          </div>

          {novo && (
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <div className="text-sm font-semibold text-emerald-800">
                Link de {nomeEmp(novo)} — vale até {dia(novo.expira_em)}
                {textoPeriodo(novo.ini, novo.fim) && <> · movimentos {textoPeriodo(novo.ini, novo.fim)}</>}
                {novo.permite_extrato ? ' · pode enviar extrato' : ' · só responder'}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg bg-white px-3 py-2 text-sm text-slate-700 ring-1 ring-emerald-200">{urlDoLink(novo.token)}</code>
                <button className="btn-secondary btn-sm" onClick={() => copiar(urlDoLink(novo.token), 'novo')}>
                  {copiado === 'novo' ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />} Copiar link
                </button>
                <button className="btn-secondary btn-sm" onClick={() => copiar(textoMensagem(novo, urlDoLink(novo.token)), 'msg')}>
                  {copiado === 'msg' ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />} Copiar mensagem
                </button>
                <a
                  className="btn-secondary btn-sm"
                  href={`https://wa.me/?text=${encodeURIComponent(textoMensagem(novo, urlDoLink(novo.token)))}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <MessageCircle className="h-4 w-4" /> WhatsApp
                </a>
              </div>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3">
            <h2 className="text-base font-bold text-slate-800">Links gerados</h2>
            {clienteId && (
              <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-600">
                <input type="checkbox" className="h-4 w-4 cursor-pointer" checked={filtroEmpresa} onChange={(e) => setFiltroEmpresa(e.target.checked)} /> Só da empresa escolhida
              </label>
            )}
          </div>
          {!links ? (
            <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando…
            </div>
          ) : !visiveis.length ? (
            <div className="p-6 text-center text-sm text-slate-500">Nenhum link gerado ainda.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Empresa</th>
                    <th className="px-3 py-2">Gerado em</th>
                    <th className="px-3 py-2">Movimentos</th>
                    <th className="px-3 py-2">Vale até</th>
                    <th className="px-3 py-2">Situação</th>
                    <th className="px-3 py-2 text-right">Acessos</th>
                    <th className="px-3 py-2">Último acesso</th>
                    <th className="px-3 py-2 text-right">Extrato enviado</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {visiveis.map((l) => {
                    const sit = situacaoLink(l)
                    return (
                      <tr key={l.id} className="border-t border-slate-100 align-top">
                        <td className="px-4 py-2">
                          <div className="font-medium text-slate-800">
                            {l.adm_clientes ? `${String(l.adm_clientes.codigo).padStart(3, '0')} - ${l.adm_clientes.razao_social}` : '—'}
                          </div>
                          {l.descricao && <div className="text-xs text-slate-400">{l.descricao}</div>}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">{dataHora(l.created_at)}</td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {textoPeriodo(l.ini, l.fim) || 'Todos os períodos'}
                          <div className="text-xs text-slate-400">{l.permite_extrato ? 'responde e envia extrato' : 'só responde'}</div>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">{dia(l.expira_em)}</td>
                        <td className="px-3 py-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-semibold ${sit === 'ativo' ? 'bg-emerald-100 text-emerald-700' : sit === 'vencido' ? 'bg-amber-100 text-amber-800' : 'bg-slate-200 text-slate-600'}`}
                          >
                            {sit === 'ativo' ? 'Ativo' : sit === 'vencido' ? 'Vencido' : 'Cancelado'}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{l.acessos}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{dataHora(l.ultimo_acesso)}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                          {l.importados ? (
                            <>
                              {l.importados} <span className="text-xs text-slate-400">({l.respondidos} com resposta)</span>
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {sit === 'ativo' && (
                            <>
                              <button className="icon-btn" title="Copiar link" onClick={() => copiar(urlDoLink(l.token), l.id)}>
                                {copiado === l.id ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                              </button>
                              <a
                                className="icon-btn"
                                title="Enviar pelo WhatsApp"
                                href={`https://wa.me/?text=${encodeURIComponent(textoMensagem(l, urlDoLink(l.token)))}`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                <MessageCircle className="h-4 w-4" />
                              </a>
                              <button
                                className="icon-btn text-rose-600"
                                title="Cancelar o link (o cliente perde o acesso na hora)"
                                onClick={() => confirm(`Cancelar o link de ${nomeEmp(l)}? O cliente perde o acesso na hora.`) && acao(() => cancelarLink(l.id))}
                              >
                                <Ban className="h-4 w-4" />
                              </button>
                            </>
                          )}
                          <button className="icon-btn" title="Reativar / prorrogar por 30 dias" onClick={() => acao(() => prorrogarLink(l.id, 30))}>
                            <CalendarPlus className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  )
}
