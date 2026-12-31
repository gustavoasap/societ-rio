import { useEffect, useState } from 'react'
import { Ban, Check, EyeOff, PauseCircle, Send } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { formatarData } from '../../lib/format'
import { CampoData } from '../../components/CampoData'
import { Field, Modal } from '../../components/ui'
import { encerrarCliente } from '../acoes'
import { MOTIVOS_ENCERRAMENTO, type MotivoEncerramento } from '../tipos'
import { CHAVE_MODELO, CHAVE_URL, chamarScript, lerConfig, LOGO_EMAIL, paraBase64 } from '../gmail'
import { lerModelo, separarEmails, type ModeloEmail } from '../docMensal/modelo'
import { hojeIso, mesesForaDaCobranca, type ClienteHon, type Linha, type SugestaoSuspensao } from './calculo'
import { assuntoSuspensao, emailComunicadoHtml, textoEmailSuspensao } from './mensagem'
import { mesCurto, nomeMes, salvarMensal, valorTexto } from './util'

const Erro = ({ texto }: { texto: string | null }) => (texto ? <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600">{texto}</p> : null)

/** Clique num mês em atraso: receber, lançar perda ou desconsiderar a inadimplência (com confirmação). */
export function AcoesDoMes({
  linha,
  onReceber,
  onPerda,
  onClose,
  onSalvo,
}: {
  linha: Linha
  onReceber: () => void
  onPerda: () => void
  onClose: () => void
  onSalvo: () => void
}) {
  const [confirmando, setConfirmando] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  async function desconsiderar() {
    setSalvando(true)
    const { error } = await salvarMensal(linha.cliente.id, linha.competencia, { inad_desconsiderada_em: hojeIso(), inad_desconsiderada_motivo: motivo.trim() || null })
    setSalvando(false)
    if (error) return setErro(error.message)
    onSalvo()
  }

  return (
    <Modal
      title={linha.cliente.razao_social}
      subtitulo={`${nomeMes(linha.competencia)} · em aberto ${valorTexto(linha.aberto)} · venceu em ${formatarData(linha.vencimento)}`}
      onClose={onClose}
      largura="max-w-lg"
      footer={
        confirmando ? (
          <>
            <button className="btn-secondary" onClick={() => setConfirmando(false)}>
              Voltar
            </button>
            <button className="btn-primary" onClick={desconsiderar} disabled={salvando}>
              <Check className="h-4 w-4" />
              {salvando ? 'Salvando...' : 'Confirmar: desconsiderar'}
            </button>
          </>
        ) : (
          <button className="btn-secondary" onClick={onClose}>
            Fechar
          </button>
        )
      }
    >
      <Erro texto={erro} />
      {confirmando ? (
        <div className="space-y-3 rounded-2xl bg-white p-4 text-sm text-slate-700 ring-1 ring-slate-200/70">
          <p>
            Desconsiderar a inadimplência de <b>{nomeMes(linha.competencia)}</b> ({valorTexto(linha.aberto)})?
          </p>
          <p className="text-xs text-slate-500">
            O mês sai da lista de inadimplentes, do total em atraso, da mensagem ao cliente e da contagem para suspensão. O valor continua em aberto em
            Honorários do mês, e dá para desfazer no fim da aba Inadimplentes.
          </p>
          <Field label="Motivo (opcional)">
            <input className="input" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: acordo com o cliente" />
          </Field>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary from-emerald-500 to-emerald-600" onClick={onReceber}>
            <Check className="h-4 w-4" />
            Marcar como recebido
          </button>
          <button className="btn-secondary" onClick={() => setConfirmando(true)}>
            <EyeOff className="h-4 w-4" />
            Desconsiderar?
          </button>
          <button className="btn-secondary" onClick={onPerda}>
            <Ban className="h-4 w-4" />
            Lançar perda
          </button>
        </div>
      )}
    </Modal>
  )
}

/** Suspende ou inativa o cliente na Base de Clientes, com a data do segundo mês seguido em atraso. */
export function SuspenderCliente({
  cliente,
  linhas,
  sugestao,
  onClose,
  onSalvo,
}: {
  cliente: ClienteHon
  /** Honorários em aberto do cliente */
  linhas: Linha[]
  sugestao: SugestaoSuspensao | null
  onClose: () => void
  onSalvo: () => void
}) {
  const [acao, setAcao] = useState<'suspender' | 'inativar'>('suspender')
  const [data, setData] = useState(sugestao?.data ?? hojeIso())
  const [motivo, setMotivo] = useState<MotivoEncerramento | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const saem = data ? mesesForaDaCobranca(linhas, data, acao) : []

  async function salvar() {
    if (!data) return setErro('Informe a data.')
    if (acao === 'inativar' && !motivo) return setErro('Informe o motivo: Baixa da Empresa ou Distrato.')
    setSalvando(true)
    const msg =
      acao === 'inativar'
        ? await encerrarCliente(cliente, data, motivo!)
        : ((await supabase.from('adm_clientes').update({ suspenso_em: data, suspenso_motivo: 'Falta de pagamento' }).eq('id', cliente.id)).error?.message ?? null)
    setSalvando(false)
    if (msg) return setErro(msg)
    onSalvo()
  }

  const opcao = (ativo: boolean) =>
    `cursor-pointer rounded-xl border px-3 py-2 text-sm font-semibold transition ${ativo ? 'border-orange-500 bg-orange-50 text-orange-700 ring-1 ring-orange-500' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'}`

  return (
    <Modal
      title={`Suspender ou inativar · ${cliente.razao_social}`}
      subtitulo="Atualiza a situação na Base de Clientes"
      onClose={onClose}
      largura="max-w-lg"
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-danger" onClick={salvar} disabled={salvando || !data || (acao === 'inativar' && !motivo)}>
            <PauseCircle className="h-4 w-4" />
            {salvando ? 'Salvando...' : acao === 'suspender' ? 'Suspender cliente' : 'Inativar cliente'}
          </button>
        </>
      }
    >
      <Erro texto={erro} />
      <div className="space-y-4 rounded-2xl bg-white p-4 ring-1 ring-slate-200/70">
        <div className="grid grid-cols-2 gap-2">
          <button className={opcao(acao === 'suspender')} aria-pressed={acao === 'suspender'} onClick={() => setAcao('suspender')}>
            Suspender
          </button>
          <button className={opcao(acao === 'inativar')} aria-pressed={acao === 'inativar'} onClick={() => setAcao('inativar')}>
            Inativar (encerrar)
          </button>
        </div>
        {acao === 'inativar' && (
          <div className="grid grid-cols-2 gap-2">
            {MOTIVOS_ENCERRAMENTO.map((m) => (
              <button key={m.value} className={opcao(motivo === m.value)} aria-pressed={motivo === m.value} onClick={() => setMotivo(m.value)}>
                {m.label}
              </button>
            ))}
          </div>
        )}
        <Field label={acao === 'suspender' ? 'Data da suspensão *' : 'Data da inativação *'}>
          <CampoData id="data-suspensao" className="input" value={data} onChange={setData} />
          <span className="mt-1 block text-xs text-slate-500">
            {sugestao
              ? `Sugestão: ${formatarData(sugestao.data)}, último dia do segundo mês seguido em atraso (${mesCurto(sugestao.segundoMes)}).`
              : 'O cliente não tem 2 meses seguidos em atraso (sem contar o mês atual): a data sugerida é hoje.'}
          </span>
        </Field>
      </div>
      {saem.length > 0 && (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">
          <b>Atenção:</b> com essa data, {saem.map((l) => mesCurto(l.competencia)).join(', ')} ({valorTexto(saem.reduce((s, l) => s + l.aberto, 0))}) deixam de ser
          cobrados e saem dos Inadimplentes.{' '}
          {acao === 'suspender' ? 'Se o cliente for reativado na Base, voltam a ser cobrados.' : 'Os meses até a data continuam em aberto.'}
        </p>
      )}
    </Modal>
  )
}

/** Confere, edita e envia o comunicado de suspensão pelo Gmail do sócio. */
export function EnviarComunicado({
  cliente,
  mensagem,
  ultimoEnvio,
  onClose,
  onEnviado,
}: {
  cliente: ClienteHon
  /** Mensagem de suspensão (a mesma do "Copiar mensagem") */
  mensagem: string
  ultimoEnvio: string | null
  onClose: () => void
  onEnviado: (aviso: string) => void
}) {
  const [para, setPara] = useState(cliente.email ?? '')
  const [assunto, setAssunto] = useState(assuntoSuspensao(cliente.razao_social))
  const [texto, setTexto] = useState(() => textoEmailSuspensao(mensagem))
  const [gmail, setGmail] = useState<{ url: string; remetente: string; modelo: ModeloEmail } | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    const preparar = async () => {
      const [url, m] = await Promise.all([lerConfig(CHAVE_URL), lerConfig(CHAVE_MODELO)])
      if (!url) throw new Error('O portal ainda não está ligado ao Gmail: configure em Administrativo → E-mail da Documentação Mensal → Configurar.')
      const r = await chamarScript<{ remetente: string; versao?: number }>(url, { acao: 'remetente' })
      if (!r.ok) throw new Error(r.erro ?? 'O Gmail não respondeu.')
      if (!(Number(r.versao) >= 2))
        throw new Error(
          'O script do Gmail precisa ser atualizado para enviar este comunicado: em script.google.com, abra o projeto da Documentação Mensal, cole o código atual de automacoes/email-documentacao-mensal.gs e, em Implantar → Gerenciar implantações → Editar, escolha "Nova versão". A URL continua a mesma.',
        )
      setGmail({ url, remetente: r.remetente, modelo: lerModelo(m) })
    }
    preparar().catch((e) => setErro(e instanceof Error ? e.message : String(e)))
  }, [])

  const modelo = gmail?.modelo ?? lerModelo(null)
  const emails = separarEmails(para)
  const pendencia = !emails.validos.length
    ? 'Informe o e-mail do cliente.'
    : emails.invalidos.length
      ? `E-mail inválido: ${emails.invalidos.join(', ')}`
      : !assunto.trim() || !texto.trim()
        ? 'Preencha o assunto e o texto.'
        : !gmail
          ? erro
            ? 'O Gmail não está pronto para enviar.'
            : 'Conferindo o remetente no Gmail...'
          : null

  async function enviar() {
    if (pendencia || !gmail) return
    if (!confirm(`Enviar o comunicado de suspensão para ${emails.validos.join(', ')}, pelo Gmail ${gmail.remetente}?`)) return
    setEnviando(true)
    setErro(null)
    try {
      const html = emailComunicadoHtml(texto, modelo.assinatura)
      const logo = await fetch(LOGO_EMAIL).then((r) => r.blob())
      const r = await chamarScript<{ remetente: string; gmail_id: string }>(gmail.url, {
        acao: 'enviar_cliente',
        para: emails.validos,
        assunto: assunto.trim(),
        html,
        nomeRemetente: modelo.nomeRemetente,
        logo: await paraBase64(logo),
      })
      if (!r.ok) throw new Error(r.erro ?? 'O Gmail recusou o envio.')
      const { error } = await supabase
        .from('adm_hon_comunicados')
        .insert({ cliente_id: cliente.id, remetente: r.remetente, para: emails.validos, assunto: assunto.trim(), corpo_html: html, gmail_id: r.gmail_id })
      onEnviado(
        `Comunicado enviado para ${emails.validos.join(', ')} por ${r.remetente}. Está em "Enviados" no Gmail.${error ? ` O histórico no portal não foi gravado: ${error.message}` : ''}`,
      )
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
      setEnviando(false)
    }
  }

  return (
    <Modal
      title="Conferir e enviar o comunicado de suspensão"
      subtitulo={`${cliente.razao_social} · nada é enviado antes de você clicar em Enviar`}
      onClose={onClose}
      largura="max-w-6xl"
      footer={
        <div className="flex w-full flex-wrap items-center gap-3">
          <div className="mr-auto text-xs text-slate-500">{pendencia ?? `Pronto para enviar por ${gmail!.remetente}.`}</div>
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" disabled={!!pendencia || enviando} onClick={enviar}>
            <Send className="h-4 w-4" />
            {enviando ? 'Enviando pelo Gmail...' : 'Enviar e-mail'}
          </button>
        </div>
      }
    >
      <Erro texto={erro} />
      {ultimoEnvio && (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">
          Este cliente já recebeu um comunicado em {new Date(ultimoEnvio).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200/70">
          <Field label="Para *">
            <input className="input" value={para} onChange={(e) => setPara(e.target.value)} placeholder="E-mail do cliente (separe com vírgula se for mais de um)" />
          </Field>
          <Field label="Assunto *">
            <input className="input" value={assunto} onChange={(e) => setAssunto(e.target.value)} />
          </Field>
          <Field label="Texto *">
            <textarea className="input min-h-[26rem] font-sans leading-relaxed" value={texto} onChange={(e) => setTexto(e.target.value)} />
          </Field>
          <p className="text-xs text-slate-500">
            **texto** fica em negrito. A assinatura é a mesma do E-mail da Documentação Mensal e pode ser alterada no modelo daquela ferramenta.
          </p>
        </div>
        <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/70">
          <div className="mb-3 text-xs font-bold tracking-wide text-slate-400 uppercase">Como o cliente vai receber</div>
          <div dangerouslySetInnerHTML={{ __html: emailComunicadoHtml(texto, modelo.assinatura, LOGO_EMAIL) }} />
        </div>
      </div>
    </Modal>
  )
}
