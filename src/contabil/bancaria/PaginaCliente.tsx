// Página pública da Movimentação Bancária, aberta pelo link que o escritório envia (sem login no portal).
// O cliente importa o extrato (se o link permitir), escreve o que é cada movimento, responde as notas de fornecedor
// escolhidas e anexa documentos. Ela só usa as funções cbl_* com o token do link:
// não lê tabelas e não vê nada além da própria empresa.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Check, CheckCircle2, FileUp, Loader2, Upload } from 'lucide-react'
import { fmtMoeda } from '../cmv/util'
import { contaCombina, lerArquivoExtrato } from './extrato'
import { dataBr } from './lancamentos'
import { abrirPagina, enviarExtrato, informar, textoPeriodo, type ContaDoCliente, type MovDoCliente, type PaginaCliente as Dados } from './links'
import type { ExtratoLido } from './tipos'
import { AnexoItem, AnexosGerais, NotasCliente, type CtxAnexos } from './ClienteExtras'
import type { AnexoDoCliente } from './links'

const SUGESTOES = [
  'Venda / recebimento de cliente',
  'Pagamento a fornecedor',
  'Despesa da empresa',
  'Imposto / taxa',
  'Salários / folha',
  'Retirada / pró-labore dos sócios',
  'Aporte dos sócios',
  'Empréstimo / financiamento',
  'Transferência entre contas da empresa',
  'Despesa pessoal do sócio',
]

const nomeConta = (c: ContaDoCliente | undefined) =>
  !c ? '' : c.apelido || [c.banco_nome || (c.banco_codigo ? `Banco ${c.banco_codigo}` : 'Banco'), c.agencia && `ag. ${c.agencia}`, c.conta && `c/c ${c.conta}`].filter(Boolean).join(' · ')

export default function PaginaCliente({ token }: { token: string }) {
  const [dados, setDados] = useState<Dados | null>(null)
  const [erro, setErro] = useState('')
  const [falhaLink, setFalhaLink] = useState('')
  const [anexos, setAnexosEstado] = useState<AnexoDoCliente[]>([])

  const carregar = useCallback(async () => {
    try {
      const d = await abrirPagina(token)
      setDados(d)
      setAnexosEstado(d.anexos)
    } catch (e) {
      setFalhaLink(e instanceof Error ? e.message : String(e))
    }
  }, [token])
  useEffect(() => {
    carregar()
  }, [carregar])

  const ctx: CtxAnexos | null = dados ? { token, linkId: dados.link_id, anexos, setAnexos: setAnexosEstado, onErro: setErro } : null

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="bg-gradient-to-br from-asap-950 via-asap-900 to-asap-700 text-white">
        <div className="mx-auto max-w-5xl px-4 py-5">
          <img src="/logo-asap.png" alt="ASAP Assessoria Contábil" className="h-9 w-auto" />
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight">Movimentação bancária</h1>
          {dados && (
            <p className="mt-1 text-sm text-white/70">
              {dados.empresa}
              {textoPeriodo(dados.ini, dados.fim) && <> · movimentos {textoPeriodo(dados.ini, dados.fim)}</>} · link válido até {new Date(dados.expira_em).toLocaleDateString('pt-BR')}
            </p>
          )}
        </div>
      </div>
      <main className="mx-auto max-w-5xl space-y-5 px-4 py-6">
        {falhaLink ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center text-amber-900">
            <AlertTriangle className="mx-auto mb-2 h-8 w-8" />
            <p className="font-semibold">{falhaLink}</p>
          </div>
        ) : !dados ? (
          <div className="flex items-center justify-center gap-2 py-16 text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin" /> Abrindo…
          </div>
        ) : (
          <>
            {erro && <div className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600">{erro}</div>}
            {dados.permite_extrato && <EnviarExtrato token={token} contas={dados.contas} onEnviado={carregar} onErro={setErro} />}
            {(dados.movimentos.length > 0 || dados.permite_extrato || !dados.notas.length) && ctx && <Movimentos token={token} dados={dados} ctx={ctx} onErro={setErro} />}
            {dados.notas.length > 0 && ctx && <NotasCliente ctx={ctx} notas={dados.notas} />}
            {ctx && <AnexosGerais ctx={ctx} />}
          </>
        )}
        <p className="pt-4 text-center text-xs text-slate-400">ASAP Assessoria Contábil · as informações vão direto para a contabilidade da sua empresa.</p>
      </main>
    </div>
  )
}

function EnviarExtrato({ token, contas, onEnviado, onErro }: { token: string; contas: ContaDoCliente[]; onEnviado: () => Promise<void>; onErro: (m: string) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [lendo, setLendo] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [arquivo, setArquivo] = useState('')
  const [lido, setLido] = useState<(ExtratoLido & { revisar?: Set<string> }) | null>(null)
  const [contaSel, setContaSel] = useState('nova')
  const [ok, setOk] = useState('')

  async function abrir(f: File | undefined) {
    if (!f) return
    onErro('')
    setOk('')
    setLendo(true)
    try {
      const r = await lerArquivoExtrato(f)
      if (!r.movimentos.length) throw new Error(r.avisos.join(' ') || 'Nenhum movimento encontrado no arquivo.')
      setArquivo(f.name)
      setLido(r)
      const c = contas.find((x) => contaCombina(x, r)) ?? (contas.length === 1 && !r.conta ? contas[0] : null)
      setContaSel(c?.id ?? 'nova')
    } catch (e) {
      onErro(e instanceof Error ? e.message : String(e))
      setLido(null)
    }
    setLendo(false)
    if (ref.current) ref.current.value = ''
  }

  const resumo = useMemo(() => {
    if (!lido) return null
    const ms = lido.movimentos
    const datas = ms.map((m) => m.data).sort()
    const ent = ms.filter((m) => m.natureza === 'C').reduce((t, m) => t + m.valor, 0)
    const sai = ms.filter((m) => m.natureza === 'D').reduce((t, m) => t + m.valor, 0)
    return { n: ms.length, ini: datas[0], fim: datas[datas.length - 1], ent, sai }
  }, [lido])

  async function enviar() {
    if (!lido || !resumo) return
    setEnviando(true)
    onErro('')
    try {
      const conta =
        contaSel !== 'nova' ? { id: contaSel } : { banco_codigo: lido.banco?.codigo ?? '', banco_nome: lido.banco?.nome ?? '', agencia: lido.agencia ?? '', conta: lido.conta ?? '' }
      const r = await enviarExtrato(
        token,
        conta,
        arquivo,
        lido.movimentos.map(({ data, descricao, documento, valor, natureza, chave }) => ({ data, descricao, documento, valor, natureza, chave })),
        lido.saldoInicial,
        lido.saldoFinal,
      )
      setOk(`${arquivo}: ${r.novos} movimento(s) enviado(s)${r.repetidos ? `, ${r.repetidos} já tinham sido enviados antes` : ''}. Agora conte abaixo o que é cada um.`)
      setLido(null)
      await onEnviado()
    } catch (e) {
      onErro(e instanceof Error ? e.message : String(e))
    }
    setEnviando(false)
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-bold text-slate-800">1. Envie o extrato do banco</h2>
      <p className="mt-1 text-sm text-slate-500">Arquivo OFX, Excel (.xlsx), CSV ou PDF, baixado no internet banking. Enviar o mesmo período de novo não duplica.</p>
      <input ref={ref} type="file" className="hidden" accept=".ofx,.xlsx,.xls,.csv,.txt,.pdf" onChange={(e) => abrir(e.target.files?.[0])} />
      <button className="btn-primary mt-3" onClick={() => ref.current?.click()} disabled={lendo || enviando}>
        {lendo ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />} Escolher arquivo do extrato
      </button>
      {ok && (
        <p className="mt-3 flex items-start gap-2 rounded-xl bg-emerald-50 px-4 py-2 text-sm text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> {ok}
        </p>
      )}
      {lido && resumo && (
        <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
          <div className="font-semibold text-slate-800">{arquivo}</div>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-slate-600">
            <span>
              {resumo.n} movimento(s) de {dataBr(resumo.ini)} a {dataBr(resumo.fim)}
            </span>
            <span className="text-emerald-700">Entradas {fmtMoeda(resumo.ent)}</span>
            <span className="text-rose-700">Saídas {fmtMoeda(resumo.sai)}</span>
          </div>
          <label className="block text-xs font-semibold text-slate-600">
            Conta bancária
            <select className="input mt-1 cursor-pointer py-2" value={contaSel} onChange={(e) => setContaSel(e.target.value)}>
              {contas.map((c) => (
                <option key={c.id} value={c.id}>
                  {nomeConta(c)}
                </option>
              ))}
              <option value="nova">
                Outra conta: {[lido.banco?.nome, lido.agencia && `ag. ${lido.agencia}`, lido.conta && `c/c ${lido.conta}`].filter(Boolean).join(' · ') || 'conta do arquivo'}
              </option>
            </select>
          </label>
          <button className="btn-primary" onClick={enviar} disabled={enviando}>
            {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} Enviar {resumo.n} movimento(s)
          </button>
        </div>
      )}
    </section>
  )
}

function Movimentos({ token, dados, ctx, onErro }: { token: string; dados: Dados; ctx: CtxAnexos; onErro: (m: string) => void }) {
  const [soPendentes, setSoPendentes] = useState(true)
  const [textos, setTextos] = useState<Record<string, string>>({})
  const [salvos, setSalvos] = useState<Record<string, string>>({})
  const [salvando, setSalvando] = useState<Record<string, boolean>>({})

  useEffect(() => {
    const t = Object.fromEntries(dados.movimentos.map((m) => [m.id, m.obs_cliente]))
    setTextos(t)
    setSalvos(t)
  }, [dados])

  const contas = useMemo(() => new Map(dados.contas.map((c) => [c.id, c])), [dados.contas])
  const respondidos = dados.movimentos.filter((m) => (salvos[m.id] ?? '').trim()).length
  // a lista não "pula" enquanto o cliente responde: quem some é quem já estava respondido ao abrir
  const lista = useMemo(() => dados.movimentos.filter((m) => !soPendentes || !m.obs_cliente.trim()), [dados.movimentos, soPendentes])

  async function salvar(m: MovDoCliente, texto: string) {
    if ((salvos[m.id] ?? '') === texto.trim()) return
    setSalvando((s) => ({ ...s, [m.id]: true }))
    try {
      await informar(token, m.id, texto)
      setSalvos((s) => ({ ...s, [m.id]: texto.trim() }))
    } catch (e) {
      onErro(e instanceof Error ? e.message : String(e))
    }
    setSalvando((s) => ({ ...s, [m.id]: false }))
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-5">
        <div className="flex-1">
          <h2 className="text-lg font-bold text-slate-800">{dados.permite_extrato ? '2. Conte o que é cada movimento' : 'Conte o que é cada movimento'}</h2>
          <p className="mt-1 text-sm text-slate-500">Escreva com suas palavras (ex.: "venda para Fulano", "aluguel da loja", "empréstimo do Banco X"). Salva sozinho ao sair do campo.</p>
        </div>
        <div className="text-right">
          <div className="text-2xl font-bold text-slate-800 tabular-nums">
            {respondidos} <span className="text-base font-medium text-slate-400">de {dados.movimentos.length}</span>
          </div>
          <div className="text-xs text-slate-500">respondidos</div>
        </div>
      </div>
      <div className="flex gap-1 border-b border-slate-100 px-5 py-2">
        {[
          [true, 'Sem resposta'],
          [false, 'Todos'],
        ].map(([v, nome]) => (
          <button
            key={String(v)}
            className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold ${soPendentes === v ? 'bg-asap-900 text-white' : 'text-slate-500 hover:bg-slate-100'}`}
            onClick={() => setSoPendentes(v as boolean)}
          >
            {nome as string}
          </button>
        ))}
      </div>
      {!lista.length ? (
        <div className="p-8 text-center text-sm text-slate-500">
          {dados.movimentos.length ? (
            <span className="inline-flex items-center gap-2 text-emerald-700">
              <CheckCircle2 className="h-5 w-5" /> Tudo respondido. Obrigado!
            </span>
          ) : (
            dados.permite_extrato ? 'Nenhum movimento para responder. Envie o extrato acima.' : 'Nenhum movimento pendente. Obrigado!'
          )}
        </div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {lista.map((m) => {
            const entrada = m.natureza === 'C'
            const t = textos[m.id] ?? ''
            return (
              <li key={m.id} className="grid gap-2 px-5 py-3 md:grid-cols-[7rem_minmax(0,1fr)_8rem_minmax(0,22rem)] md:items-start">
                <div className="text-sm text-slate-600 tabular-nums">{dataBr(m.data)}</div>
                <div className="text-sm text-slate-800">
                  {m.descricao || <i className="text-slate-400">sem descrição</i>}
                  {dados.contas.length > 1 && <div className="text-xs text-slate-400">{nomeConta(contas.get(m.conta_bancaria_id))}</div>}
                </div>
                <div className={`text-sm font-semibold tabular-nums md:text-right ${entrada ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {entrada ? <ArrowDownLeft className="mr-0.5 inline h-3.5 w-3.5" /> : <ArrowUpRight className="mr-0.5 inline h-3.5 w-3.5" />}
                  {fmtMoeda(m.valor)}
                  <div className="text-[0.6875rem] font-medium">{entrada ? 'Entrada' : 'Saída'}</div>
                </div>
                <div>
                  {m.pergunta && (
                    <div className="mb-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900 ring-1 ring-amber-100">
                      <b>Pergunta do escritório:</b> {m.pergunta}
                    </div>
                  )}
                  <div className="relative">
                    <input
                      className="input py-1.5 pr-8 text-sm"
                      list="sugestoes-mov"
                      placeholder={m.pergunta ? 'Sua resposta' : 'O que é este movimento?'}
                      value={t}
                      maxLength={1000}
                      onChange={(e) => setTextos((s) => ({ ...s, [m.id]: e.target.value }))}
                      onBlur={(e) => salvar(m, e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                    />
                    <span className="absolute top-2 right-2">
                      {salvando[m.id] ? (
                        <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
                      ) : (salvos[m.id] ?? '').trim() && salvos[m.id] === t.trim() ? (
                        <Check className="h-4 w-4 text-emerald-600" />
                      ) : null}
                    </span>
                  </div>
                  <AnexoItem ctx={ctx} movimento={m.id} />
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <datalist id="sugestoes-mov">
        {SUGESTOES.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </section>
  )
}
