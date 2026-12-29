import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  History,
  House,
  LogOut,
  Mail,
  Paperclip,
  RotateCcw,
  Save,
  Search,
  Send,
  Settings,
  Upload,
  Users,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Link } from '../../lib/rotas'
import { Field, Modal, Section } from '../../components/ui'
import {
  LIMITE_POR_MENSAGEM,
  MODELO_PADRAO,
  competenciaPadrao,
  dataLimitePadrao,
  emailHtml,
  formatarDataLimite,
  lerModelo,
  montarDestinatarios,
  preencher,
  rotuloCompetencia,
  separarEmails,
  type ClienteEmail,
  type ModeloEmail,
} from './modelo'
import { NomeFerramenta } from '../../portal/NomeFerramenta'

const CHAVE_URL = 'doc_mensal_script_url'
const CHAVE_MODELO = 'doc_mensal_modelo'
const CHAVE_ANEXO = 'doc_mensal_anexo_nome'
const BUCKET = 'documentacao-mensal'
const CAMINHO_ANEXO = 'anexo-padrao.pdf'
const LOGO = '/logo-asap-email.png'

const urlScriptValida = (url: string) => /^https:\/\/script\.google\.com\/(a\/[^/]+\/)?macros\/s\/[\w-]+\/exec$/.test(url.trim())

const STATUS = [
  { value: 'assinado', label: 'Contrato assinado' },
  { value: 'pendente', label: 'Aguardando assinatura' },
  { value: 'encerrado', label: 'Encerrados (saíram)' },
]

/** "todos, menos os encerrados" quando for o caso; senão, a lista das situações */
const descreverStatus = (st: string[]) =>
  st.includes('assinado') && st.includes('pendente') && !st.includes('encerrado')
    ? 'todos os clientes, menos os encerrados'
    : st.map((s) => STATUS.find((x) => x.value === s)?.label ?? s).join(', ')

interface Envio {
  id: string
  competencia: string
  enviado_em: string
  enviado_por_email: string | null
  remetente: string | null
  para: string
  cco: string[]
  assunto: string
  anexo_nome: string | null
  data_limite: string | null
}

async function lerConfig(chave: string) {
  const { data } = await supabase.from('adm_config').select('valor').eq('chave', chave).maybeSingle()
  return (data?.valor as string | null) ?? null
}

async function salvarConfig(chave: string, valor: string | null) {
  const { error } = await supabase.from('adm_config').upsert({ chave, valor, atualizado_em: new Date().toISOString() })
  if (error) throw new Error(error.message)
}

async function paraBase64(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

/** Chama o Apps Script (App da Web) com o login do portal. */
async function chamarScript<T>(url: string, corpo: Record<string, unknown>): Promise<T & { ok: boolean; erro: string | null }> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Sessão expirada: entre no portal novamente.')
  let r: Response
  try {
    // text/plain evita a verificação prévia (CORS) que o Apps Script não responde
    r = await fetch(url, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ token, ...corpo }) })
  } catch {
    throw new Error('Não consegui falar com o script do Gmail. Confira a implantação do App da Web (acesso "Qualquer pessoa") e a URL.')
  }
  const texto = await r.text()
  try {
    return JSON.parse(texto)
  } catch {
    throw new Error('O script do Gmail respondeu fora do formato esperado. Confira se colou o código mais recente e fez uma nova implantação.')
  }
}

const tamanho = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.round(b / 1024)} KB`)
const dataHora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })

export function DocumentacaoMensal({ session }: { session: Session }) {
  const [url, setUrl] = useState<string | null>(null)
  const [modelo, setModelo] = useState<ModeloEmail>(MODELO_PADRAO)
  const [anexo, setAnexo] = useState<{ nome: string; tamanho: number } | null>(null)
  const [clientes, setClientes] = useState<ClienteEmail[]>([])
  const [envios, setEnvios] = useState<Envio[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [abrirEnvio, setAbrirEnvio] = useState(false)
  const [abrirConfig, setAbrirConfig] = useState(false)
  const [editModelo, setEditModelo] = useState<ModeloEmail | null>(null)
  const [enviandoAnexo, setEnviandoAnexo] = useState(false)

  const carregar = useCallback(async () => {
    setErro(null)
    try {
      const [u, m, nomeAnexo, cli, env, arq] = await Promise.all([
        lerConfig(CHAVE_URL),
        lerConfig(CHAVE_MODELO),
        lerConfig(CHAVE_ANEXO),
        supabase.from('adm_clientes').select('id, codigo, razao_social, email, status, empresa').order('codigo'),
        supabase.from('adm_doc_mensal_envios').select('id, competencia, enviado_em, enviado_por_email, remetente, para, cco, assunto, anexo_nome, data_limite').order('enviado_em', { ascending: false }).limit(36),
        supabase.storage.from(BUCKET).list('', { search: CAMINHO_ANEXO }),
      ])
      if (cli.error) throw new Error(cli.error.message)
      if (env.error) throw new Error(`${env.error.message} (rode a migration 20261209000000_documentacao_mensal_email.sql)`)
      setUrl(u)
      setModelo(lerModelo(m))
      setClientes((cli.data as ClienteEmail[]) ?? [])
      setEnvios((env.data as Envio[]) ?? [])
      const f = arq.data?.find((x) => x.name === CAMINHO_ANEXO)
      setAnexo(f ? { nome: nomeAnexo || 'Relação de Documentos Mensais.pdf', tamanho: (f.metadata?.size as number) ?? 0 } : null)
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    carregar()
  }, [carregar])

  const competencia = competenciaPadrao()
  const rotulo = rotuloCompetencia(competencia)
  const envioAtual = envios.find((e) => e.competencia === competencia)
  const dest = useMemo(() => montarDestinatarios(clientes, modelo.status), [clientes, modelo.status])

  async function trocarAnexo(f: File | undefined) {
    if (!f) return
    if (!/\.pdf$/i.test(f.name)) return setErro('O anexo precisa ser um PDF.')
    setEnviandoAnexo(true)
    setErro(null)
    try {
      const { error } = await supabase.storage.from(BUCKET).upload(CAMINHO_ANEXO, f, { upsert: true, contentType: 'application/pdf' })
      if (error) throw new Error(error.message)
      await salvarConfig(CHAVE_ANEXO, f.name)
      setAviso(`Anexo atualizado: ${f.name}`)
      await carregar()
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    } finally {
      setEnviandoAnexo(false)
    }
  }

  async function abrirAnexo() {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(CAMINHO_ANEXO, 120)
    if (error || !data) return setErro(error?.message ?? 'Não consegui abrir o anexo.')
    window.open(data.signedUrl, '_blank', 'noopener')
  }

  async function guardarModelo(m: ModeloEmail) {
    await salvarConfig(CHAVE_MODELO, JSON.stringify(m))
    setModelo(m)
  }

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
            <Link para="/" className="hover:underline">
              Página inicial
            </Link>{' '}
            ›{' '}
            <Link para="/d/administrativo" className="hover:underline">
              Administrativo
            </Link>{' '}
            · <NomeFerramenta padrao="E-mail da Documentação Mensal" />
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl"><NomeFerramenta padrao="E-mail da Documentação Mensal" /></h1>
          <p className="mt-1 text-sm text-white/60">
            Todo dia 1º: um único e-mail para {modelo.para}, com os clientes (menos os encerrados) em cópia oculta, enviado pelo seu Gmail.
          </p>
        </div>
      </div>

      <main className="relative -mt-12 w-full max-w-none space-y-5 px-3 pb-10 sm:px-4 md:px-6 lg:px-8">
        {erro && <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{erro}</div>}
        {aviso && (
          <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {aviso}
          </div>
        )}

        <div className="flex flex-col gap-4 rounded-2xl bg-white p-5 shadow-lg shadow-asap-900/5 ring-1 ring-slate-200/70 md:flex-row md:items-center">
          <span
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-white shadow-lg ${envioAtual ? 'bg-gradient-to-br from-emerald-400 to-teal-600' : 'bg-gradient-to-br from-amber-400 to-orange-500'}`}
          >
            {envioAtual ? <CheckCircle2 className="h-6 w-6" /> : <Mail className="h-6 w-6" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Documentação de {rotulo.mesAno}</div>
            {envioAtual ? (
              <div className="text-sm text-slate-700">
                <b className="text-emerald-700">Enviado</b> em {dataHora(envioAtual.enviado_em)}
                {envioAtual.remetente ? ` por ${envioAtual.remetente}` : ''} · 1 e-mail com {envioAtual.cco.length} endereço(s) em cópia oculta
              </div>
            ) : (
              <div className="text-sm text-slate-700">
                <b className="text-amber-700">Ainda não enviado.</b> 1 e-mail com {dest.lista.length} endereço(s) de clientes na cópia oculta ({descreverStatus(modelo.status)}).
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary" onClick={() => setAbrirConfig(true)}>
              <Settings className="h-4 w-4" />
              Configurar
            </button>
            <button className="btn-primary" disabled={carregando} onClick={() => setAbrirEnvio(true)}>
              <Send className="h-4 w-4" />
              Enviar e-mail da documentação mensal
            </button>
          </div>
        </div>

        {!carregando && !url && (
          <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Falta ligar o portal ao seu Gmail: instale o script <b>automacoes/email-documentacao-mensal.gs</b> no Apps Script (instruções no início do
              arquivo) e cole a URL em <b>Configurar</b>.
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <Section title="Cópia oculta (Cco) do e-mail" icone={Users} cor="emerald">
            <div className="text-3xl font-extrabold text-slate-900">{dest.lista.length}</div>
            <div className="text-sm text-slate-500">
              endereço(s) no Cco do único e-mail ({dest.lista.reduce((s, d) => s + d.clientes.length, 0)} cliente(s) por CNPJ: {descreverStatus(modelo.status)})
            </div>
            {(dest.semEmail.length > 0 || dest.invalidos.length > 0) && (
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer font-semibold text-amber-700">
                  {dest.semEmail.length} sem e-mail{dest.invalidos.length ? ` · ${dest.invalidos.length} e-mail(s) inválido(s)` : ''} na Base de Clientes
                </summary>
                <ul className="mt-2 max-h-48 space-y-0.5 overflow-y-auto text-slate-600">
                  {dest.semEmail.map((c) => (
                    <li key={c.id}>
                      {String(c.codigo).padStart(3, '0')} · {c.razao_social}
                    </li>
                  ))}
                  {dest.invalidos.map((x, i) => (
                    <li key={`i${i}`} className="text-rose-600">
                      {String(x.cliente.codigo).padStart(3, '0')} · {x.cliente.razao_social}: “{x.texto}”
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </Section>

          <Section title="PDF anexo" icone={Paperclip} cor="violet">
            {anexo ? (
              <button className="flex w-full cursor-pointer items-center gap-3 rounded-xl border border-slate-200 p-3 text-left hover:bg-slate-50" onClick={abrirAnexo}>
                <FileText className="h-8 w-8 shrink-0 text-rose-500" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-slate-800">{anexo.nome}</span>
                  <span className="text-xs text-slate-500">{tamanho(anexo.tamanho)} · clique para conferir</span>
                </span>
              </button>
            ) : (
              <p className="text-sm text-amber-700">Nenhum PDF cadastrado. Envie a “Relação de Documentos Mensais”.</p>
            )}
            <label className={`btn-secondary mt-3 w-full cursor-pointer justify-center ${enviandoAnexo ? 'pointer-events-none opacity-60' : ''}`}>
              <Upload className="h-4 w-4" />
              {enviandoAnexo ? 'Enviando...' : anexo ? 'Trocar PDF' : 'Enviar PDF'}
              <input type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => trocarAnexo(e.target.files?.[0])} />
            </label>
          </Section>

          <Section
            title="Modelo do e-mail"
            icone={Mail}
            actions={
              <button className="btn-secondary btn-sm" onClick={() => setEditModelo(modelo)}>
                Editar
              </button>
            }
          >
            <dl className="space-y-1 text-sm">
              <div>
                <dt className="inline text-slate-400">Para: </dt>
                <dd className="inline text-slate-700">{modelo.para}</dd>
              </div>
              <div>
                <dt className="inline text-slate-400">Assunto: </dt>
                <dd className="inline text-slate-700">{preencher(modelo.assunto, { competencia, dataLimite: dataLimitePadrao(competencia, modelo.diaLimite) })}</dd>
              </div>
              <div>
                <dt className="inline text-slate-400">Data de referência: </dt>
                <dd className="inline text-slate-700">dia {modelo.diaLimite} do mês seguinte (fim de semana → segunda)</dd>
              </div>
            </dl>
          </Section>
        </div>

        <Section title="Envios anteriores" icone={History} cor="sky">
          {envios.length === 0 ? (
            <p className="text-sm text-slate-500">Nenhum envio pelo portal ainda.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-slate-400 uppercase">
                  <tr>
                    <th className="py-2 pr-4">Competência</th>
                    <th className="py-2 pr-4">Enviado em</th>
                    <th className="py-2 pr-4">Remetente</th>
                    <th className="py-2 pr-4">Cópia oculta</th>
                    <th className="py-2 pr-4">Assunto</th>
                    <th className="py-2">Anexo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {envios.map((e) => (
                    <tr key={e.id}>
                      <td className="py-2 pr-4 font-semibold text-slate-700">{rotuloCompetencia(e.competencia).mesAno}</td>
                      <td className="py-2 pr-4 text-slate-600">{dataHora(e.enviado_em)}</td>
                      <td className="py-2 pr-4 text-slate-600">{e.remetente ?? e.enviado_por_email}</td>
                      <td className="py-2 pr-4 text-slate-600">
                        <details>
                          <summary className="cursor-pointer">{e.cco.length} e-mail(s)</summary>
                          <div className="mt-1 max-w-md text-xs break-words text-slate-500">{e.cco.join(', ')}</div>
                        </details>
                      </td>
                      <td className="py-2 pr-4 text-slate-600">{e.assunto}</td>
                      <td className="py-2 text-slate-600">{e.anexo_nome}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      </main>

      {abrirConfig && (
        <ConfigScript
          url={url}
          onClose={() => setAbrirConfig(false)}
          onSalvar={async (u) => {
            await salvarConfig(CHAVE_URL, u.trim() || null)
            setUrl(u.trim() || null)
            setAbrirConfig(false)
            setAviso('URL do script salva.')
          }}
        />
      )}

      {editModelo && (
        <EditorModelo
          inicial={editModelo}
          onClose={() => setEditModelo(null)}
          onSalvar={async (m) => {
            await guardarModelo(m)
            setEditModelo(null)
            setAviso('Modelo do e-mail salvo.')
          }}
        />
      )}

      {abrirEnvio && (
        <ConferenciaEnvio
          session={session}
          url={url}
          modelo={modelo}
          clientes={clientes}
          anexo={anexo}
          envios={envios}
          onAbrirAnexo={abrirAnexo}
          onConfigurar={() => setAbrirConfig(true)}
          onGuardarModelo={guardarModelo}
          onClose={() => setAbrirEnvio(false)}
          onEnviado={async (n, rem) => {
            setAbrirEnvio(false)
            setAviso(`1 e-mail enviado por ${rem} para ${modelo.para}, com ${n} endereço(s) em cópia oculta. Ele já está na sua pasta "Enviados" do Gmail.`)
            await carregar()
          }}
        />
      )}
    </div>
  )
}

function ConfigScript({ url, onClose, onSalvar }: { url: string | null; onClose: () => void; onSalvar: (u: string) => Promise<void> }) {
  const [valor, setValor] = useState(url ?? '')
  const [teste, setTeste] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const valida = !valor.trim() || urlScriptValida(valor)

  async function testar() {
    setTeste('Testando...')
    try {
      const r = await chamarScript<{ remetente: string }>(valor.trim(), { acao: 'remetente' })
      setTeste(r.ok ? `Funcionando. Remetente: ${r.remetente}.` : `Erro: ${r.erro}`)
    } catch (e) {
      setTeste(`Erro: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  return (
    <Modal
      title="Ligar o portal ao seu Gmail"
      onClose={onClose}
      largura="max-w-2xl"
      footer={
        <>
          <button className="btn-secondary" onClick={testar} disabled={!valor.trim() || !valida}>
            Testar
          </button>
          <button
            className="btn-primary"
            disabled={!valida || salvando}
            onClick={async () => {
              setSalvando(true)
              await onSalvar(valor).finally(() => setSalvando(false))
            }}
          >
            <Save className="h-4 w-4" />
            Salvar
          </button>
        </>
      }
    >
      <ol className="list-decimal space-y-1 rounded-2xl bg-white p-4 pl-8 text-sm text-slate-600 ring-1 ring-slate-200">
        <li>Logado no Gmail que vai enviar, abra script.google.com → Novo projeto.</li>
        <li>
          Cole o código de <b>automacoes/email-documentacao-mensal.gs</b> (no repositório do portal) e salve.
        </li>
        <li>
          Em <b>Serviços</b> (menu à esquerda), clique em + e adicione a <b>Gmail API</b>. Depois selecione a função <b>instalar</b> → Executar → autorize
          (cria também o lembrete do dia 1º).
        </li>
        <li>
          Implantar → Nova implantação → App da Web → Executar como: <b>Eu</b> → Quem pode acessar: <b>Qualquer pessoa</b>.
        </li>
        <li>Copie a URL (termina em /exec), cole abaixo, teste e salve.</li>
      </ol>
      <Field label="URL do App da Web">
        <input className="input" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="https://script.google.com/macros/s/.../exec" />
      </Field>
      {!valida && <p className="text-sm text-rose-600">A URL deve ser do tipo https://script.google.com/macros/s/.../exec</p>}
      {teste && <p className={`text-sm ${teste.startsWith('Erro') ? 'text-rose-600' : 'text-emerald-700'}`}>{teste}</p>}
    </Modal>
  )
}

function EditorModelo({ inicial, onClose, onSalvar }: { inicial: ModeloEmail; onClose: () => void; onSalvar: (m: ModeloEmail) => Promise<void> }) {
  const [m, setM] = useState(inicial)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const comp = competenciaPadrao()
  const vars = { competencia: comp, dataLimite: dataLimitePadrao(comp, m.diaLimite) }
  const set = <K extends keyof ModeloEmail>(k: K, v: ModeloEmail[K]) => setM({ ...m, [k]: v })
  const setAss = (k: keyof ModeloEmail['assinatura'], v: string) => setM({ ...m, assinatura: { ...m.assinatura, [k]: v } })

  return (
    <Modal
      title="Modelo do e-mail"
      subtitulo="Vale para os próximos envios. Use {mes}, {ano}, {mes_ano} e {data_limite} no assunto e no texto."
      onClose={onClose}
      footer={
        <>
          <button className="btn-ghost mr-auto" onClick={() => setM({ ...MODELO_PADRAO, excluidos: m.excluidos, extras: m.extras })}>
            <RotateCcw className="h-4 w-4" />
            Restaurar texto padrão
          </button>
          <button
            className="btn-primary"
            disabled={salvando}
            onClick={async () => {
              const para = separarEmails(m.para)
              if (para.validos.length !== 1 || para.invalidos.length) return setErro('Informe um único e-mail válido em "Para".')
              setSalvando(true)
              try {
                await onSalvar({ ...m, para: para.validos[0] })
              } catch (e) {
                setErro(e instanceof Error ? e.message : String(e))
              } finally {
                setSalvando(false)
              }
            }}
          >
            <Save className="h-4 w-4" />
            Salvar modelo
          </button>
        </>
      }
    >
      {erro && <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{erro}</div>}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Para (os clientes vão em Cco)">
              <input className="input" value={m.para} onChange={(e) => set('para', e.target.value)} />
            </Field>
            <Field label="Nome do remetente">
              <input className="input" value={m.nomeRemetente} onChange={(e) => set('nomeRemetente', e.target.value)} />
            </Field>
          </div>
          <Field label="Assunto">
            <input className="input" value={m.assunto} onChange={(e) => set('assunto', e.target.value)} />
          </Field>
          <Field label='Texto ("- " no início vira tópico; **texto** fica em negrito; linha em branco separa parágrafos)'>
            <textarea className="input min-h-80 resize-y font-mono text-xs" value={m.corpo} onChange={(e) => set('corpo', e.target.value)} />
          </Field>
          <Field label="Data de referência: dia do mês seguinte">
            <input className="input w-28" type="number" min={1} max={28} value={m.diaLimite} onChange={(e) => set('diaLimite', Math.min(28, Math.max(1, Number(e.target.value) || 1)))} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Assinatura: nome">
              <input className="input" value={m.assinatura.nome} onChange={(e) => setAss('nome', e.target.value)} />
            </Field>
            <Field label="Assinatura: cargo">
              <input className="input" value={m.assinatura.cargo} onChange={(e) => setAss('cargo', e.target.value)} />
            </Field>
            <Field label="Assinatura: telefone">
              <input className="input" value={m.assinatura.telefone} onChange={(e) => setAss('telefone', e.target.value)} />
            </Field>
            <Field label="Assinatura: site">
              <input className="input" value={m.assinatura.site} onChange={(e) => setAss('site', e.target.value)} />
            </Field>
          </div>
          <div>
            <div className="mb-1 text-xs font-semibold text-slate-500">Quem recebe (situação na Base de Clientes)</div>
            {STATUS.map((s) => (
              <label key={s.value} className="mr-4 inline-flex items-center gap-2 text-sm text-slate-600">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-brand-600"
                  checked={m.status.includes(s.value)}
                  onChange={(e) => set('status', e.target.checked ? [...m.status, s.value] : m.status.filter((x) => x !== s.value))}
                />
                {s.label}
              </label>
            ))}
          </div>
        </div>
        <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
          <div className="mb-2 text-xs font-semibold text-slate-400 uppercase">Prévia ({rotuloCompetencia(comp).mesAno})</div>
          <div className="mb-3 border-b border-slate-100 pb-2 text-sm font-semibold text-slate-800">{preencher(m.assunto, vars)}</div>
          <div dangerouslySetInnerHTML={{ __html: emailHtml(m, vars, LOGO) }} />
        </div>
      </div>
    </Modal>
  )
}

interface PropsEnvio {
  session: Session
  url: string | null
  modelo: ModeloEmail
  clientes: ClienteEmail[]
  anexo: { nome: string; tamanho: number } | null
  envios: Envio[]
  onAbrirAnexo: () => void
  onConfigurar: () => void
  onGuardarModelo: (m: ModeloEmail) => Promise<void>
  onClose: () => void
  onEnviado: (n: number, remetente: string) => void
}

function ConferenciaEnvio({ session, url, modelo, clientes, anexo, envios, onAbrirAnexo, onConfigurar, onGuardarModelo, onClose, onEnviado }: PropsEnvio) {
  const [competencia, setCompetencia] = useState(competenciaPadrao())
  const [dataLimite, setDataLimite] = useState(dataLimitePadrao(competenciaPadrao(), modelo.diaLimite))
  const [para, setPara] = useState(modelo.para)
  const [assunto, setAssunto] = useState(() => preencher(modelo.assunto, { competencia: competenciaPadrao(), dataLimite: dataLimitePadrao(competenciaPadrao(), modelo.diaLimite) }))
  const [assuntoEditado, setAssuntoEditado] = useState(false)
  const [corpo, setCorpo] = useState(modelo.corpo)
  const [editarTexto, setEditarTexto] = useState(false)
  const [remetente, setRemetente] = useState<{ email: string } | null>(null)
  const [erroRemetente, setErroRemetente] = useState<string | null>(null)
  const dest = useMemo(() => montarDestinatarios(clientes, modelo.status), [clientes, modelo.status])
  const [marcados, setMarcados] = useState<Set<string>>(() => new Set(dest.lista.map((d) => d.email).filter((e) => !modelo.excluidos.includes(e))))
  const [extras, setExtras] = useState(modelo.extras.join(', '))
  const [lembrar, setLembrar] = useState(true)
  const [busca, setBusca] = useState('')
  const [anexoProprio, setAnexoProprio] = useState<File | null>(null)
  const [conferi, setConferi] = useState({ remetente: false, cco: false, texto: false, anexo: false })
  const [reenviar, setReenviar] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    if (!url) return
    chamarScript<{ remetente: string }>(url, { acao: 'remetente' })
      .then((r) => (r.ok ? setRemetente({ email: r.remetente }) : setErroRemetente(r.erro)))
      .catch((e) => setErroRemetente(e instanceof Error ? e.message : String(e)))
  }, [url])

  function mudarCompetencia(mes: string) {
    if (!/^\d{4}-\d{2}$/.test(mes)) return
    const c = `${mes}-01`
    const dl = dataLimitePadrao(c, modelo.diaLimite)
    setCompetencia(c)
    setDataLimite(dl)
    if (!assuntoEditado) setAssunto(preencher(modelo.assunto, { competencia: c, dataLimite: dl }))
  }

  const vars = { competencia, dataLimite }
  const extrasLidos = separarEmails(extras)
  const listaCco = [...new Set([...dest.lista.filter((d) => marcados.has(d.email)).map((d) => d.email), ...extrasLidos.validos])]
  const paraLido = separarEmails(para)
  const jaEnviado = envios.find((e) => e.competencia === competencia)
  const totalDest = listaCco.length + 1
  const visiveis = dest.lista.filter(
    (d) => !busca.trim() || d.email.includes(busca.toLowerCase()) || d.clientes.some((c) => c.razao_social.toLowerCase().includes(busca.toLowerCase()) || String(c.codigo).includes(busca)),
  )

  const pendencias: string[] = []
  if (!url) pendencias.push('Ligue o portal ao Gmail em Configurar.')
  else if (!remetente) pendencias.push('Aguardando o Gmail confirmar o remetente.')
  if (paraLido.validos.length !== 1 || paraLido.invalidos.length) pendencias.push('Informe um único e-mail válido em "Para".')
  if (!listaCco.length) pendencias.push('Nenhum cliente marcado para a cópia oculta.')
  if (extrasLidos.invalidos.length) pendencias.push(`E-mail(s) a mais inválido(s): ${extrasLidos.invalidos.join(', ')}`)
  if (totalDest > LIMITE_POR_MENSAGEM) pendencias.push(`São ${totalDest} destinatários; o Gmail aceita até ${LIMITE_POR_MENSAGEM} por mensagem.`)
  if (!anexo && !anexoProprio) pendencias.push('Nenhum PDF anexo.')
  if (!assunto.trim()) pendencias.push('Assunto vazio.')
  if (jaEnviado && !reenviar) pendencias.push('Esta competência já foi enviada: marque "Reenviar" para mandar de novo.')
  if (!Object.values(conferi).every(Boolean)) pendencias.push('Marque as quatro conferências.')

  async function enviar() {
    if (!url || pendencias.length) return
    if (!window.confirm(`Enviar agora 1 único e-mail para ${para}, com ${listaCco.length} endereço(s) de clientes em cópia oculta, pelo Gmail ${remetente?.email}?`)) return
    setEnviando(true)
    setErro(null)
    try {
      let pdf: Blob
      let nomePdf: string
      if (anexoProprio) {
        pdf = anexoProprio
        nomePdf = anexoProprio.name
      } else {
        const { data, error } = await supabase.storage.from(BUCKET).download(CAMINHO_ANEXO)
        if (error || !data) throw new Error(`Não consegui baixar o PDF anexo: ${error?.message ?? ''}`)
        pdf = data
        nomePdf = anexo!.nome
      }
      const logo = await fetch(LOGO).then((r) => r.blob())
      const modeloEnvio = { ...modelo, corpo }
      const html = emailHtml(modeloEnvio, vars)
      const r = await chamarScript<{ remetente: string; gmail_id: string }>(url, {
        acao: 'enviar',
        competencia,
        reenviar,
        para: paraLido.validos[0],
        cco: listaCco,
        assunto: assunto.trim(),
        html,
        nomeRemetente: modelo.nomeRemetente,
        anexo: { nome: nomePdf, base64: await paraBase64(pdf) },
        logo: await paraBase64(logo),
      })
      if (!r.ok) throw new Error(r.erro ?? 'O Gmail recusou o envio.')

      const { error: errHist } = await supabase.from('adm_doc_mensal_envios').insert({
        competencia,
        enviado_por: session.user.id,
        enviado_por_email: session.user.email,
        remetente: r.remetente,
        para: paraLido.validos[0],
        cco: listaCco,
        assunto: assunto.trim(),
        corpo_html: html,
        anexo_nome: nomePdf,
        data_limite: dataLimite,
        gmail_id: r.gmail_id,
      })
      if (lembrar) {
        const excluidos = dest.lista.map((d) => d.email).filter((e) => !marcados.has(e))
        await onGuardarModelo({ ...modelo, excluidos, extras: extrasLidos.validos }).catch(() => undefined)
      }
      if (errHist) window.alert(`O e-mail foi enviado, mas o histórico não foi gravado: ${errHist.message}`)
      onEnviado(listaCco.length, r.remetente)
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    } finally {
      setEnviando(false)
    }
  }

  const conf = (campo: keyof typeof conferi) => ({ checked: conferi[campo], onChange: (v: boolean) => setConferi({ ...conferi, [campo]: v }) })

  return (
    <Modal
      title="Conferir e enviar o e-mail da documentação mensal"
      subtitulo={`Documentação de ${rotuloCompetencia(competencia).mesAno} · nada é enviado antes de você clicar em Enviar`}
      onClose={onClose}
      largura="max-w-6xl"
      footer={
        <div className="flex w-full flex-wrap items-center gap-3">
          <div className="mr-auto text-xs text-slate-500">{pendencias.length ? pendencias[0] : `Pronto: 1 único e-mail para ${paraLido.validos[0]}, com ${listaCco.length} endereço(s) em cópia oculta.`}</div>
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" disabled={!!pendencias.length || enviando} onClick={enviar}>
            <Send className="h-4 w-4" />
            {enviando ? 'Enviando pelo Gmail...' : 'Enviar'}
          </button>
        </div>
      }
    >
      {erro && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{erro}</div>}

      <div className="grid gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200 sm:grid-cols-3">
        <Field label="Competência (mês da documentação)">
          <input className="input" type="month" value={competencia.slice(0, 7)} onChange={(e) => mudarCompetencia(e.target.value)} />
        </Field>
        <Field label="Data de referência para envio">
          <input className="input" type="date" value={dataLimite} onChange={(e) => e.target.value && setDataLimite(e.target.value)} />
        </Field>
        <div className="self-end pb-2 text-sm text-slate-500">No texto: {formatarDataLimite(dataLimite)}</div>
        {jaEnviado && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 sm:col-span-3">
            <AlertTriangle className="h-4 w-4" />
            Já enviado em {dataHora(jaEnviado.enviado_em)} para {jaEnviado.cco.length} cliente(s).
            <label className="ml-auto inline-flex items-center gap-2 font-semibold">
              <input type="checkbox" className="h-4 w-4 accent-amber-600" checked={reenviar} onChange={(e) => setReenviar(e.target.checked)} />
              Reenviar mesmo assim
            </label>
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Bloco titulo="1. Remetente" ok={conferi.remetente}>
            {!url ? (
              <p className="text-sm text-amber-700">
                Portal ainda não ligado ao Gmail.{' '}
                <button className="font-semibold underline" onClick={onConfigurar}>
                  Configurar
                </button>
              </p>
            ) : remetente ? (
              <div className="text-sm">
                <div>
                  <span className="text-slate-400">De: </span>
                  <b className="text-slate-800">
                    {modelo.nomeRemetente} &lt;{remetente.email}&gt;
                  </b>
                </div>
                <div className="text-xs text-slate-500">Sai 1 único e-mail pela API do Gmail (até {LIMITE_POR_MENSAGEM} destinatários por mensagem).</div>
              </div>
            ) : erroRemetente ? (
              <p className="text-sm text-rose-600">{erroRemetente}</p>
            ) : (
              <p className="text-sm text-slate-400">Consultando o Gmail...</p>
            )}
            <div className="mt-3">
              <Field label="Para">
                <input className="input" value={para} onChange={(e) => setPara(e.target.value)} />
              </Field>
            </div>
            <div className="mt-3">
              <Conferir {...conf('remetente')}>Conferi o remetente e o destinatário</Conferir>
            </div>
          </Bloco>

          <Bloco titulo={`2. Cópia oculta (Cco): ${listaCco.length} endereço(s) no mesmo e-mail`} ok={conferi.cco}>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <div className="relative min-w-48 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input className="input pl-9" placeholder="Buscar cliente ou e-mail" value={busca} onChange={(e) => setBusca(e.target.value)} />
              </div>
              <button className="btn-ghost btn-sm" onClick={() => setMarcados(new Set(dest.lista.map((d) => d.email)))}>
                Marcar todos
              </button>
              <button className="btn-ghost btn-sm" onClick={() => setMarcados(new Set())}>
                Desmarcar todos
              </button>
            </div>
            <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
              {visiveis.map((d) => (
                <li key={d.email}>
                  <label className="flex cursor-pointer items-start gap-2 px-3 py-1.5 text-sm hover:bg-slate-50">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 accent-brand-600"
                      checked={marcados.has(d.email)}
                      onChange={(e) => {
                        const n = new Set(marcados)
                        if (e.target.checked) n.add(d.email)
                        else n.delete(d.email)
                        setMarcados(n)
                      }}
                    />
                    <span className="min-w-0">
                      <span className={`block font-medium ${marcados.has(d.email) ? 'text-slate-800' : 'text-slate-400 line-through'}`}>{d.email}</span>
                      <span className="block truncate text-xs text-slate-500">
                        {d.clientes.map((c) => `${String(c.codigo).padStart(3, '0')} ${c.razao_social}`).join(' · ')}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
              {!visiveis.length && <li className="px-3 py-4 text-center text-sm text-slate-400">Nenhum e-mail encontrado.</li>}
            </ul>
            {dest.semEmail.length > 0 && (
              <p className="mt-2 text-xs text-amber-700">
                {dest.semEmail.length} cliente(s) sem e-mail na Base de Clientes não vão receber: {dest.semEmail.map((c) => c.razao_social).join(', ')}.
              </p>
            )}
            <div className="mt-3">
              <Field label="E-mails a mais (fora da Base de Clientes), separados por vírgula">
                <textarea className="input min-h-14" value={extras} onChange={(e) => setExtras(e.target.value)} />
              </Field>
            </div>
            <label className="mt-2 flex items-center gap-2 text-xs text-slate-500">
              <input type="checkbox" className="h-3.5 w-3.5 accent-brand-600" checked={lembrar} onChange={(e) => setLembrar(e.target.checked)} />
              Lembrar os desmarcados e os e-mails a mais nos próximos meses
            </label>
            <div className="mt-3">
              <Conferir {...conf('cco')}>Conferi quem recebe em cópia oculta</Conferir>
            </div>
          </Bloco>

          <Bloco titulo="4. Anexo" ok={conferi.anexo}>
            {anexoProprio ? (
              <div className="flex items-center gap-3 rounded-xl border border-slate-200 p-3">
                <FileText className="h-8 w-8 shrink-0 text-rose-500" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-slate-800">{anexoProprio.name}</div>
                  <div className="text-xs text-slate-500">{tamanho(anexoProprio.size)} · só neste envio</div>
                </div>
                <button className="btn-ghost btn-sm" onClick={() => window.open(URL.createObjectURL(anexoProprio), '_blank')}>
                  Abrir
                </button>
                <button className="btn-ghost btn-sm" onClick={() => setAnexoProprio(null)}>
                  Usar o padrão
                </button>
              </div>
            ) : anexo ? (
              <div className="flex items-center gap-3 rounded-xl border border-slate-200 p-3">
                <FileText className="h-8 w-8 shrink-0 text-rose-500" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-slate-800">{anexo.nome}</div>
                  <div className="text-xs text-slate-500">{tamanho(anexo.tamanho)} · PDF padrão</div>
                </div>
                <button className="btn-ghost btn-sm" onClick={onAbrirAnexo}>
                  Abrir
                </button>
              </div>
            ) : (
              <p className="text-sm text-amber-700">Nenhum PDF padrão cadastrado.</p>
            )}
            <label className="btn-ghost btn-sm mt-2 cursor-pointer">
              <Upload className="h-4 w-4" />
              Usar outro PDF só neste envio
              <input
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f && /\.pdf$/i.test(f.name)) setAnexoProprio(f)
                }}
              />
            </label>
            <div className="mt-3">
              <Conferir {...conf('anexo')}>Conferi o PDF anexo</Conferir>
            </div>
          </Bloco>
        </div>

        <Bloco titulo="3. Assunto e texto" ok={conferi.texto}>
          <Field label="Assunto">
            <input
              className="input"
              value={assunto}
              onChange={(e) => {
                setAssunto(e.target.value)
                setAssuntoEditado(true)
              }}
            />
          </Field>
          <div className="mt-3 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Como o cliente vai ver</span>
            <button className="btn-ghost btn-sm" onClick={() => setEditarTexto(!editarTexto)}>
              {editarTexto ? 'Fechar edição' : 'Editar o texto deste envio'}
            </button>
          </div>
          {editarTexto && (
            <textarea className="input mt-2 min-h-60 resize-y font-mono text-xs" value={corpo} onChange={(e) => setCorpo(e.target.value)} />
          )}
          <div className="mt-2 rounded-xl border border-slate-200 p-4">
            <div className="mb-3 space-y-0.5 border-b border-slate-100 pb-3 text-xs text-slate-500">
              <div>
                <b>De:</b> {modelo.nomeRemetente} {remetente ? `<${remetente.email}>` : ''}
              </div>
              <div>
                <b>Para:</b> {para}
              </div>
              <div>
                <b>Cco:</b> {listaCco.length} cliente(s)
              </div>
              <div>
                <b>Assunto:</b> {assunto}
              </div>
              <div className="flex items-center gap-1">
                <Paperclip className="h-3 w-3" /> {anexoProprio?.name ?? anexo?.nome ?? 'sem anexo'}
              </div>
            </div>
            <div dangerouslySetInnerHTML={{ __html: emailHtml({ ...modelo, corpo }, vars, LOGO) }} />
          </div>
          <div className="mt-3">
            <Conferir {...conf('texto')}>Conferi o assunto e o texto</Conferir>
          </div>
        </Bloco>
      </div>
    </Modal>
  )
}

function Conferir({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
      <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  )
}

function Bloco({ titulo, ok, children }: { titulo: string; ok: boolean; children: ReactNode }) {
  return (
    <section className={`rounded-2xl bg-white p-4 ring-1 ${ok ? 'ring-emerald-300' : 'ring-slate-200'}`}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-800">{titulo}</h3>
        {ok && <CheckCircle2 className="h-5 w-5 text-emerald-500" />}
      </div>
      {children}
    </section>
  )
}
