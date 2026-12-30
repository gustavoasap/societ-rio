import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  Loader2,
  PauseCircle,
  ListChecks,
  ArrowDown,
  ArrowUp,
  Archive,
  ArchiveX,
  ChevronDown,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  House,
  LayoutDashboard,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  FileStack,
  FolderSearch,
  ShieldCheck,
  Building2,
  UsersRound,
  ListPlus,
  FolderCog,
  Search,
  Users,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { Link } from '../lib/rotas'
import { comRetentativa } from '../lib/retentar'
import { formatarData } from '../lib/format'
import { Select } from '../components/ui'
import { ClienteForm } from './ClienteForm'
import { AtualizarTodas } from './AtualizarTodas'
import { BuscarBaixadas } from './BuscarBaixadas'
import { CadastroLote } from './CadastroLote'
import { ConsultaIe } from './ConsultaIe'
import { camposFaltando, dispensaContrato, dispensaSocios, socioSoNomeCpf } from './socios'
import { ImportarDocumentos } from './ImportarDocumentos'
import { ConfigDrive } from './CriarPastaDrive'
import { obterUrlDrive, procurarDocumentosDrive } from './drive'
import { lerContratosDoDrive } from './lerContratosDrive'
import { DetalhesEmpresa } from './DetalhesEmpresa'
import { AtualizarSocios } from './AtualizarSocios'
import { lerValidadesDoDrive } from './lerCertificadosDrive'
import { ImportarCertificados, PainelCertificados } from './Certificados'
import { situacaoDoCliente, type DocCertificado } from './certificado'
import { baixarArquivo, gerarXlsx, TIPO_XLSX } from '../lib/planilha'
import { ClienteExpandido } from './ClienteExpandido'
import { encerrarCliente } from './acoes'
import { Painel } from './Painel'
import {
  COR_STATUS,
  ETAPAS,
  INSCRICOES,
  OPCOES_ETAPA,
  REGIMES,
  SEGMENTOS,
  MOTIVOS_ENCERRAMENTO,
  textoEncerramento,
  type MotivoEncerramento,
  STATUS_CLIENTE,
  formatarCnpj,
  hojeISO,
  labelDe,
  moeda,
  temPendencia,
  type Cliente,
  type Etapa,
  type ParceiroResumo,
  type StatusCliente,
  type Vigente,
} from './tipos'
import { CampoData } from '../components/CampoData'
import { NomeFerramenta } from '../portal/NomeFerramenta'

type Aba = 'painel' | 'ativos' | 'suspensos' | 'inativos'
type Ordem = 'codigo' | 'razao_social' | 'honorario' | 'data_assinatura'

const COR_ETAPA: Record<Etapa | 'vazio', string> = {
  concluida: 'bg-emerald-500',
  pdf_enviado: 'bg-sky-400',
  pendente: 'bg-amber-400',
  na: 'bg-slate-300',
  vazio: 'bg-slate-200',
}
const CHIP_ETAPA: Record<Etapa | 'vazio', string> = {
  concluida: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  pdf_enviado: 'bg-sky-50 text-sky-700 ring-sky-200',
  pendente: 'bg-amber-50 text-amber-700 ring-amber-200',
  na: 'bg-slate-100 text-slate-500 ring-slate-200',
  vazio: 'bg-white text-slate-400 ring-slate-200',
}
const TEXTO_ETAPA: Record<Etapa | 'vazio', string> = {
  concluida: 'concluída',
  pdf_enviado: 'PDF enviado',
  pendente: 'pendente',
  na: 'não se aplica',
  vazio: 'não informado',
}

function csv(linhas: (string | number | null)[][]) {
  return linhas.map((l) => l.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n')
}

/**
 * Base de Clientes. Com `espelho` (Departamento Societário): mesma base, só leitura, sem honorários e sem
 * consulta à Receita (Serpro), para não gerar custo; tudo continua vindo do cadastro do Administrativo.
 */
export function Clientes({ session, espelho = false }: { session: Session; espelho?: boolean }) {
  const [clientes, setClientes] = useState<Cliente[]>([])
  const [vigentes, setVigentes] = useState<Map<string, Vigente>>(new Map())
  const [parceiros, setParceiros] = useState<ParceiroResumo[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)

  const [aba, setAba] = useState<Aba>(espelho ? 'ativos' : 'painel')
  const [detalhesDe, setDetalhesDe] = useState<Cliente | null>(null)
  const [busca, setBusca] = useState('')
  const [fStatus, setFStatus] = useState('')
  const [fParceiro, setFParceiro] = useState('')
  const [fRegime, setFRegime] = useState('')
  const [fInscricao, setFInscricao] = useState('')
  // Alteração em lote do tipo de inscrição (para quem tem o número mas está sem tipo)
  const [fSegmento, setFSegmento] = useState('')
  const [sel, setSel] = useState<Set<string>>(new Set())
  // Campo alterado em lote ('' = seleção desligada)
  const [campoLote, setCampoLote] = useState<'' | 'parceiro' | 'regime' | 'segmento' | 'inscricao' | 'contrato'>('')
  const [valorLote, setValorLote] = useState('')
  const [aplicandoLote, setAplicandoLote] = useState(false)
  const [fPendencia, setFPendencia] = useState('')
  const [fHonorario, setFHonorario] = useState('')
  const [fDocumento, setFDocumento] = useState('')
  // Documentos de cada cliente (Contrato Social / Cartão CNPJ), enviados pelo portal ou achados no Drive
  const [docs, setDocs] = useState<Map<string, { contrato: number; cartao: number }>>(new Map())
  const [procurandoDocs, setProcurandoDocs] = useState<string | null>(null)
  const [certs, setCerts] = useState<Map<string, DocCertificado[]>>(new Map())
  const [painelCert, setPainelCert] = useState<null | 'pendentes' | 'vencendo' | 'vencidos'>(null)
  const [enviarCert, setEnviarCert] = useState(false)
  // Clientes a atualizar pelo Contrato Social (null = janela fechada)
  const [atualizarSocios, setAtualizarSocios] = useState<Cliente[] | null>(null)
  const [lote, setLote] = useState(false)
  const [documentos, setDocumentos] = useState(false)
  const [configDrive, setConfigDrive] = useState<{ atual: string | null } | null>(null)
  const [ordem, setOrdem] = useState<{ campo: Ordem; asc: boolean }>({ campo: 'codigo', asc: true })
  const [editando, setEditando] = useState<Cliente | 'novo' | null>(null)
  const [expandidos, setExpandidos] = useState<Set<string>>(new Set())
  const [menuExportar, setMenuExportar] = useState(false)
  const [consultaIe, setConsultaIe] = useState(false)
  const [atualizandoTodas, setAtualizandoTodas] = useState(false)
  const [buscandoBaixadas, setBuscandoBaixadas] = useState(false)
  const [encerrando, setEncerrando] = useState<Cliente | null>(null)
  const [dataEnc, setDataEnc] = useState(hojeISO())
  const [motivoEnc, setMotivoEnc] = useState<MotivoEncerramento | null>(null)

  const carregar = useCallback(async () => {
    const [c, h, p, dd] = await comRetentativa(() =>
      Promise.all([
        supabase.from('adm_clientes').select('*').order('codigo'),
        espelho ? Promise.resolve({ data: [], error: null }) : supabase.from('adm_clientes_honorario_atual').select('cliente_id, valor, dia_vencimento'),
        supabase.from('soc_parceiros').select('id, nome').order('nome'),
        supabase.from('adm_documentos').select('id, cliente_id, tipo, nome, url, drive_id, validade, titular, situacao, criado_em').range(0, 9999),
      ]),
    )
    const falha = c.error ?? h.error ?? p.error
    setErro(falha ? falha.message : null)
    setClientes((c.data as Cliente[]) ?? [])
    setVigentes(new Map(((h.data as Vigente[]) ?? []).map((v) => [v.cliente_id, { ...v, valor: Number(v.valor) }])))
    setParceiros((p.data as ParceiroResumo[]) ?? [])
    const mapa = new Map<string, { contrato: number; cartao: number }>()
    const mapaCert = new Map<string, DocCertificado[]>()
    for (const x of (dd.data as (DocCertificado & { tipo: 'contrato' | 'cartao' | 'certificado' })[]) ?? []) {
      if (x.tipo === 'certificado') {
        mapaCert.set(x.cliente_id, [...(mapaCert.get(x.cliente_id) ?? []), x])
        continue
      }
      const m = mapa.get(x.cliente_id) ?? { contrato: 0, cartao: 0 }
      m[x.tipo]++
      mapa.set(x.cliente_id, m)
    }
    setDocs(mapa)
    setCerts(mapaCert)
    setCarregando(false)
  }, [espelho])

  useEffect(() => {
    carregar()
  }, [carregar])

  const nomeParceiro = useCallback((id: string | null) => parceiros.find((p) => p.id === id)?.nome ?? '', [parceiros])
  // Suspensos (contrato ativo, atendimento suspenso) ficam numa aba própria, fora dos ativos
  const ativos = useMemo(() => clientes.filter((c) => c.status !== 'encerrado' && !c.suspenso_em), [clientes])
  const suspensos = useMemo(() => clientes.filter((c) => c.status !== 'encerrado' && c.suspenso_em), [clientes])
  const inativos = useMemo(() => clientes.filter((c) => c.status === 'encerrado'), [clientes])

  const lista = useMemo(() => {
    const base = aba === 'inativos' ? inativos : aba === 'suspensos' ? suspensos : ativos
    const t = busca.trim().toLowerCase()
    const dig = t.replace(/\D/g, '')
    const filtrada = base.filter((c) => {
      if (fStatus && c.status !== fStatus) return false
      if (
        fParceiro === 'nao_informado'
          ? c.parceiro_id || c.sem_parceiro
          : fParceiro === 'nenhum'
            ? c.parceiro_id || !c.sem_parceiro
            : fParceiro && c.parceiro_id !== fParceiro
      )
        return false
      if (fSegmento && (fSegmento === 'nao_informado' ? c.segmento : c.segmento !== fSegmento)) return false
      if (fRegime && (fRegime === 'nao_informado' ? c.regime_tributario : c.regime_tributario !== fRegime)) return false
      // Inscrição só conta como informada com o tipo E o número; "Estadual" e "Municipal" incluem quem tem as duas
      if (fInscricao) {
        const temNumero = !!c.inscricao?.trim()
        const informada = !!c.tipo_inscricao && temNumero
        if (fInscricao === 'nao_informada' && informada) return false
        if (fInscricao === 'numero_sem_tipo' && !(temNumero && !c.tipo_inscricao)) return false
        if (fInscricao === 'ambas' && !(informada && c.tipo_inscricao === 'ambas')) return false
        if ((fInscricao === 'estadual' || fInscricao === 'municipal') && !(informada && (c.tipo_inscricao === fInscricao || c.tipo_inscricao === 'ambas')))
          return false
      }
      if (fHonorario === 'sem' && (vigentes.has(c.id) || c.sem_honorario)) return false
      if (fHonorario === 'confirmado' && !c.sem_honorario) return false
      if (fHonorario === 'com' && !vigentes.has(c.id)) return false
      if (fDocumento === 'sem_contrato' && (docs.get(c.id)?.contrato || dispensaContrato(c))) return false
      if (fDocumento === 'contrato_desconsiderado' && !dispensaContrato(c)) return false
      if (fDocumento === 'com_contrato' && !docs.get(c.id)?.contrato) return false
      if (fDocumento === 'sem_cartao' && docs.get(c.id)?.cartao) return false
      if (fDocumento.startsWith('sem_socios') || fDocumento.startsWith('socios_')) if (dispensaSocios(c)) return false
      if (fDocumento === 'sem_socios' && (c.socios ?? []).length) return false
      if (fDocumento === 'socios_so_nome_cpf' && !(c.socios ?? []).some(socioSoNomeCpf)) return false
      if (fDocumento === 'socios_incompletos' && !(c.socios ?? []).some((x) => camposFaltando(x).length)) return false
      if (fDocumento === 'sem_certificado' && !['sem', 'invalido'].includes(situacaoDoCliente(c.certificado_digital, certs.get(c.id) ?? []))) return false
      if (fDocumento === 'cert_vencendo' && situacaoDoCliente(c.certificado_digital, certs.get(c.id) ?? []) !== 'vencendo') return false
      if (fDocumento === 'cert_vencido' && situacaoDoCliente(c.certificado_digital, certs.get(c.id) ?? []) !== 'vencido') return false
      if (fDocumento === 'sem_socios_com_contrato' && ((c.socios ?? []).length || !docs.get(c.id)?.contrato)) return false
      if (fPendencia) {
        const etapa = fPendencia === 'qualquer' ? null : c[fPendencia as (typeof ETAPAS)[number]['campo']]
        if (fPendencia === 'qualquer' ? !temPendencia(c) : etapa !== 'pendente' && etapa !== 'pdf_enviado') return false
      }
      if (!t) return true
      const txt = [c.razao_social, c.nome_fantasia, c.responsavel, c.email, String(c.codigo)].filter(Boolean).join(' ').toLowerCase()
      return txt.includes(t) || (dig.length >= 3 && (c.cnpj ?? '').includes(dig))
    })
    const val = (c: Cliente) =>
      ordem.campo === 'honorario'
        ? (vigentes.get(c.id)?.valor ?? -1)
        : ordem.campo === 'codigo'
          ? c.codigo
          : ordem.campo === 'razao_social'
            ? c.razao_social
            : (c.data_assinatura ?? '')
    return [...filtrada].sort((a, b) => {
      const x = val(a)
      const y = val(b)
      const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'pt-BR')
      return ordem.asc ? r : -r
    })
  }, [
    aba,
    ativos,
    suspensos,
    inativos,
    busca,
    fStatus,
    fParceiro,
    fSegmento,
    fRegime,
    fInscricao,
    fPendencia,
    fHonorario,
    fDocumento,
    docs,
    certs,
    ordem,
    vigentes,
  ])

  // Alteração em lote (nunca na Base espelho).
  // Tipo de inscrição: só quem tem o número e está sem tipo; os outros campos, qualquer empresa da lista
  const podeLote = (c: Cliente) => campoLote !== 'inscricao' || (!!c.inscricao?.trim() && !c.tipo_inscricao)
  const modoLote = !espelho && campoLote !== ''
  const selecionaveis = modoLote ? lista.filter(podeLote) : []

  const ativosSemHonorario = useMemo(() => ativos.filter((c) => !vigentes.has(c.id) && !c.sem_honorario), [ativos, vigentes])
  const ativosSemContrato = useMemo(() => ativos.filter((c) => !docs.get(c.id)?.contrato && !dispensaContrato(c)), [ativos, docs])
  const resumoCert = useMemo(() => {
    const r = { sem: 0, vencendo: 0, vencido: 0 }
    for (const c of ativos) {
      const s = situacaoDoCliente(c.certificado_digital, certs.get(c.id) ?? [])
      if (s === 'sem' || s === 'invalido') r.sem++
      else if (s === 'vencendo' || s === 'vencido') r[s]++
    }
    return r
  }, [ativos, certs])
  // MEI não tem sócios: fica fora dos avisos de sócios faltando
  const ativosComSocios = useMemo(() => ativos.filter((c) => !dispensaSocios(c)), [ativos])
  const ativosSemSocios = useMemo(() => ativosComSocios.filter((c) => !(c.socios ?? []).length), [ativosComSocios])
  const ativosSociosSoNomeCpf = useMemo(() => ativosComSocios.filter((c) => (c.socios ?? []).some(socioSoNomeCpf)).length, [ativosComSocios])
  const ativosSociosIncompletos = useMemo(() => ativosComSocios.filter((c) => (c.socios ?? []).some((x) => camposFaltando(x).length)).length, [ativosComSocios])
  const semSociosComContrato = useMemo(() => ativosSemSocios.filter((c) => docs.get(c.id)?.contrato).length, [ativosSemSocios, docs])

  /** Procura os contratos/cartões nas pastas do Drive e lê os sócios dos contratos de quem ainda não tem sócios. */
  async function procurarNoDrive() {
    setProcurandoDocs('Procurando Contratos Sociais, Certidões de Inteiro Teor e Cartões CNPJ nas pastas do Drive... (pode levar alguns minutos)')
    const r = await procurarDocumentosDrive()
    if (!r.ok) return setProcurandoDocs(r.erro)
    const { data } = await supabase.from('adm_clientes').select('*').order('codigo')
    await carregar()
    try {
      const l = await lerContratosDoDrive((data as Cliente[]) ?? clientes, (m) => setProcurandoDocs(`Procurando... ${m}`))
      setProcurandoDocs(
        `Drive verificado: ${r.documentos} documento(s) encontrados. Sócios preenchidos em ${l.preenchidos} empresa(s)` +
          (l.semTexto ? `; ${l.semTexto} com contrato só escaneado (sem texto para ler)` : '') +
          (l.semSocios ? `; ${l.semSocios} em que não achei a qualificação dos sócios` : '') +
          (l.falhas.length ? `; ${l.falhas.length} falha(s): ${l.falhas.slice(0, 3).join(' | ')}` : '') +
          '.',
      )
      const v = await lerValidadesDoDrive((m) => setProcurandoDocs(`Procurando... ${m}`))
      setProcurandoDocs(
        (x) =>
          `${x} Certificados: vencimento lido em ${v.lidos}` +
          (v.protegidos ? `; ${v.protegidos} protegido(s) por senha (informe o vencimento no painel Certificados)` : '') +
          (v.invalidos ? `; ${v.invalidos} arquivo(s) inválido(s)` : '') +
          '.',
      )
    } catch (e) {
      setProcurandoDocs(`Drive verificado: ${r.documentos} documento(s) encontrados. Leitura dos sócios: ${e instanceof Error ? e.message : e}`)
    }
    carregar()
  }

  const totalLista = lista.reduce((s, c) => s + (vigentes.get(c.id)?.valor ?? 0), 0)

  function alternar(id: string) {
    setExpandidos((x) => {
      const n = new Set(x)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }

  /** Grava um campo editado no expandir (atualiza a tela na hora). */
  async function atualizarCampo(c: Cliente, campo: keyof Cliente, valor: string | null) {
    setClientes((l) => l.map((x) => (x.id === c.id ? { ...x, [campo]: valor } : x)))
    const { error } = await supabase
      .from('adm_clientes')
      .update({ [campo]: valor })
      .eq('id', c.id)
    if (error) {
      setErro(error.message)
      carregar()
    }
  }

  /** Suspende (motivo + data) ou reativa (motivo null) o cliente. */
  async function suspender(c: Cliente, motivo: string | null, data: string | null) {
    const dados = motivo ? { suspenso_em: data ?? hojeISO(), suspenso_motivo: motivo } : { suspenso_em: null, suspenso_motivo: null }
    setClientes((l) => l.map((x) => (x.id === c.id ? { ...x, ...dados } : x)))
    const { error } = await supabase.from('adm_clientes').update(dados).eq('id', c.id)
    if (error) {
      setErro(error.message)
      carregar()
    }
  }

  async function mudarStatus(c: Cliente, status: StatusCliente) {
    if (status === 'encerrado') {
      setDataEnc(hojeISO())
      setMotivoEnc(null)
      return setEncerrando(c)
    }
    setClientes((l) => l.map((x) => (x.id === c.id ? { ...x, status } : x)))
    const { error } = await supabase.from('adm_clientes').update({ status }).eq('id', c.id)
    if (error) {
      setErro(error.message)
      carregar()
    }
  }

  async function confirmarEncerramento() {
    if (!encerrando) return
    if (!motivoEnc) return setErro('Informe o motivo do encerramento: Baixa da Empresa ou Distrato.')
    const msg = await encerrarCliente(encerrando, dataEnc, motivoEnc)
    setEncerrando(null)
    if (msg) setErro(msg)
    carregar()
  }

  const CAMPOS_LOTE = [
    { value: 'parceiro', label: 'Parceiro' },
    { value: 'regime', label: 'Regime tributário' },
    { value: 'segmento', label: 'Segmento' },
    { value: 'inscricao', label: 'Tipo de inscrição' },
    { value: 'contrato', label: 'Contrato Social' },
  ]
  const opcoesLote =
    campoLote === 'parceiro'
      ? [...parceiros.map((p) => ({ value: p.id, label: p.nome })), { value: 'nenhum', label: 'Nenhum (ninguém indicou)' }]
      : campoLote === 'regime'
        ? REGIMES
        : campoLote === 'segmento'
          ? SEGMENTOS
          : campoLote === 'contrato'
            ? [
                { value: 'desconsiderar', label: 'Desconsiderar o Contrato Social' },
                { value: 'considerar', label: 'Voltar a exigir o Contrato Social' },
              ]
            : INSCRICOES

  /** Liga a seleção em lote para um campo (ao filtrar "não informado", já abre no campo certo). */
  function abrirLote(campo: typeof campoLote) {
    setCampoLote(campo)
    setValorLote('')
    setSel(new Set())
  }

  async function aplicarLote() {
    const ids = [...sel]
    const rotulo = opcoesLote.find((o) => o.value === valorLote)?.label ?? valorLote
    const nomeCampo = CAMPOS_LOTE.find((c) => c.value === campoLote)?.label ?? ''
    if (!confirm(`Alterar ${nomeCampo.toLowerCase()} de ${ids.length} empresa(s) para "${rotulo}"?`)) return
    const dados =
      campoLote === 'parceiro'
        ? valorLote === 'nenhum'
          ? { parceiro_id: null, sem_parceiro: true }
          : { parceiro_id: valorLote, sem_parceiro: false }
        : campoLote === 'regime'
          ? { regime_tributario: valorLote }
          : campoLote === 'segmento'
            ? { segmento: valorLote }
            : campoLote === 'contrato'
              ? { contrato_desconsiderado: valorLote === 'desconsiderar' }
              : { tipo_inscricao: valorLote }
    setAplicandoLote(true)
    let q = supabase.from('adm_clientes').update(dados).in('id', ids)
    if (campoLote === 'inscricao') q = q.is('tipo_inscricao', null)
    const { error } = await q
    setAplicandoLote(false)
    if (error) return alert(`Não foi possível alterar: ${error.message}`)
    setSel(new Set())
    await carregar()
  }

  function irPara(a: Aba, filtros: { status?: string; pendencia?: string; parceiro?: string; honorario?: string } = {}) {
    setAba(a)
    setFHonorario(filtros.honorario ?? '')
    setFDocumento('')
    setFStatus(filtros.status ?? '')
    setFPendencia(filtros.pendencia ?? '')
    setFParceiro(filtros.parceiro ?? '')
    setFRegime('')
    setFInscricao('')
    setFSegmento('')
    setCampoLote('')
    setSel(new Set())
    setBusca('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  /** Planilha com TODOS os clientes cadastrados (ativos e inativos): uma coluna por informação. */
  function exportar(formato: 'xlsx' | 'csv') {
    setMenuExportar(false)
    const colunas: {
      titulo: string
      tipo?: 'texto' | 'moeda' | 'data' | 'numero'
      largura?: number
      valor: (c: Cliente) => string | number | null | undefined
    }[] = [
      { titulo: 'Código', largura: 8, valor: (c) => String(c.codigo).padStart(3, '0') },
      { titulo: 'Empresa', largura: 9, valor: (c) => c.empresa },
      { titulo: 'CNPJ', largura: 20, valor: (c) => formatarCnpj(c.cnpj) },
      { titulo: 'Razão social', largura: 44, valor: (c) => c.razao_social },
      { titulo: 'Nome fantasia', largura: 28, valor: (c) => c.nome_fantasia },
      { titulo: 'Situação', largura: 22, valor: (c) => labelDe(STATUS_CLIENTE, c.status) },
      { titulo: 'Situação cadastral (Receita)', largura: 16, valor: (c) => c.situacao_cadastral },
      { titulo: 'Data de abertura', tipo: 'data', largura: 13, valor: (c) => c.data_abertura },
      { titulo: 'Início dos serviços', tipo: 'data', largura: 13, valor: (c) => c.data_inicio_servicos },
      { titulo: 'Assinatura do contrato', tipo: 'data', largura: 13, valor: (c) => c.data_assinatura },
      { titulo: 'Carência (meses)', tipo: 'numero', largura: 10, valor: (c) => c.carencia_meses },
      { titulo: 'Encerramento', tipo: 'data', largura: 13, valor: (c) => c.data_encerramento },
      { titulo: 'Motivo do encerramento', largura: 18, valor: (c) => labelDe(MOTIVOS_ENCERRAMENTO, c.motivo_encerramento ?? '') || null },
      { titulo: 'Situação do encerramento', largura: 20, valor: (c) => c.situacao_encerramento },
      { titulo: 'Responsável', largura: 32, valor: (c) => c.responsavel },
      { titulo: 'E-mail', largura: 32, valor: (c) => c.email },
      { titulo: 'Telefone', largura: 16, valor: (c) => c.telefone },
      { titulo: 'Endereço', largura: 60, valor: (c) => c.endereco },
      { titulo: 'Parceiro', largura: 18, valor: (c) => nomeParceiro(c.parceiro_id) || (c.sem_parceiro ? 'Nenhum' : '') },
      { titulo: 'Regime tributário', largura: 16, valor: (c) => labelDe(REGIMES, c.regime_tributario) },
      { titulo: 'Segmento', largura: 12, valor: (c) => labelDe(SEGMENTOS, c.segmento) },
      { titulo: 'Tipo de inscrição', largura: 14, valor: (c) => labelDe(INSCRICOES, c.tipo_inscricao) },
      { titulo: 'Número da inscrição', largura: 18, valor: (c) => c.inscricao },
      {
        titulo: 'Contrato Social',
        largura: 14,
        valor: (c) => (docs.get(c.id)?.contrato ? 'Sim' : dispensaSocios(c) ? 'MEI (não se aplica)' : c.contrato_desconsiderado ? 'Desconsiderado' : 'Não'),
      },
      { titulo: 'Cartão CNPJ', largura: 12, valor: (c) => (docs.get(c.id)?.cartao ? 'Sim' : 'Não') },
      { titulo: 'Sócios preenchidos', largura: 12, valor: (c) => ((c.socios ?? []).length ? 'Sim' : dispensaSocios(c) ? 'MEI (não se aplica)' : 'Não') },
      { titulo: 'Sócios (CPF)', largura: 50, valor: (c) => (c.socios ?? []).map((x) => (x.cpf ? `${x.nome} (${x.cpf})` : x.nome)).join('; ') },
      ...ETAPAS.map((e) => ({ titulo: e.label, largura: 14, valor: (c: Cliente) => (c[e.campo] ? labelDe(OPCOES_ETAPA, c[e.campo]) : '') })),
      { titulo: 'Honorário mensal', tipo: 'moeda', largura: 15, valor: (c) => vigentes.get(c.id)?.valor ?? null },
      { titulo: 'Dia de vencimento', tipo: 'numero', largura: 10, valor: (c) => vigentes.get(c.id)?.dia_vencimento ?? null },
      { titulo: 'Pasta no Drive', largura: 30, valor: (c) => c.link_drive },
      { titulo: 'Observações', largura: 40, valor: (c) => c.observacoes },
      { titulo: 'Atualizado na Receita em', tipo: 'data', largura: 14, valor: (c) => c.receita_atualizada_em?.slice(0, 10) },
    ]
    if (espelho) {
      // Espelho do Societário: sem honorários
      for (let i = colunas.length - 1; i >= 0; i--) if (/Honorário|vencimento|Carência|Atualizado na Receita/.test(colunas[i].titulo)) colunas.splice(i, 1)
    }
    const todos = [...clientes].sort((a, b) => a.codigo - b.codigo)
    const nome = `base-de-clientes-${hojeISO()}`
    if (formato === 'xlsx') {
      const arq = gerarXlsx({
        aba: 'Base de Clientes',
        colunas: colunas.map(({ titulo, tipo, largura }) => ({ titulo, tipo, largura })),
        linhas: todos.map((c) => colunas.map((col) => col.valor(c) ?? null)),
      })
      return baixarArquivo(`${nome}.xlsx`, arq as Uint8Array<ArrayBuffer>, TIPO_XLSX)
    }
    // CSV: datas em DD/MM/AAAA e valores com R$
    const texto = (col: (typeof colunas)[number], c: Cliente) => {
      const v = col.valor(c)
      if (v === null || v === undefined || v === '') return ''
      if (col.tipo === 'data') return formatarData(String(v))
      if (col.tipo === 'moeda') return moeda(Number(v))
      return v
    }
    baixarArquivo(
      `${nome}.csv`,
      '\uFEFF' + csv([colunas.map((c) => c.titulo), ...todos.map((c) => colunas.map((col) => texto(col, c)))]),
      'text/csv;charset=utf-8',
    )
  }

  const cabecalho = (campo: Ordem, children: string, className = '') => (
    <th className={`px-3 py-3 ${className}`}>
      <button
        className="inline-flex cursor-pointer items-center gap-1 tracking-wide uppercase hover:text-slate-700"
        onClick={() => setOrdem((o) => ({ campo, asc: o.campo === campo ? !o.asc : campo !== 'honorario' && campo !== 'data_assinatura' }))}
      >
        {children}
        {ordem.campo === campo && (ordem.asc ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
      </button>
    </th>
  )

  const ABAS: { id: Aba; label: string; icone: typeof Users; n?: number }[] = [
    ...(espelho ? [] : [{ id: 'painel' as const, label: 'Painel', icone: LayoutDashboard }]),
    { id: 'ativos', label: 'Clientes ativos', icone: Users, n: ativos.length },
    { id: 'suspensos', label: 'Suspensos', icone: PauseCircle, n: suspensos.length },
    { id: 'inativos', label: 'Inativos', icone: Archive, n: inativos.length },
  ]

  return (
    <div className="min-h-screen">
      <div className="relative overflow-hidden bg-gradient-to-br from-asap-950 via-asap-900 to-asap-700 text-white">
        <div className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-brand-500/25 blur-3xl" />
        <header className="relative flex w-full max-w-none items-center gap-4 py-4 px-3 sm:px-4 md:px-6 lg:px-8">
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
        <div className="relative flex w-full max-w-none flex-wrap items-end justify-between gap-4 pt-4 pb-6 px-3 sm:px-4 md:px-6 lg:px-8">
          <div>
            <p className="text-sm font-medium text-cyan-300">
              <Link para="/" className="hover:underline">
                Página inicial
              </Link>{' '}
              ›{' '}
              <Link para={espelho ? '/d/societario' : '/d/administrativo'} className="hover:underline">
                {espelho ? 'Societário' : 'Administrativo'}
              </Link>{' '}
              · <NomeFerramenta padrao="Base de Clientes" />
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl"><NomeFerramenta padrao="Base de Clientes" /></h1>
            <p className="mt-1 text-sm text-white/60">
              {espelho
                ? 'Espelho da Base de Clientes do Administrativo (somente leitura): cadastro, sócios, documentos e implantação.'
                : 'Cadastro, honorários e implantação dos clientes do escritório.'}
            </p>
          </div>
          <div className={`flex flex-wrap gap-2 ${espelho ? 'hidden' : ''}`}>
            <button
              className="btn bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20"
              onClick={() => setAtualizandoTodas(true)}
              title="Consultar o Cartão CNPJ de todas as empresas na Receita"
            >
              <RefreshCw className="h-4 w-4" />
              Atualizar dados de todas as empresas
            </button>
            <button
              className="btn bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20"
              onClick={() => setBuscandoBaixadas(true)}
              title="Consulta a Receita e passa as empresas baixadas para Inativos, com a data da baixa"
            >
              <ArchiveX className="h-4 w-4" />
              Buscar baixadas
            </button>
            <button
              className="btn bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20"
              onClick={async () => setConfigDrive({ atual: await obterUrlDrive() })}
              title="Ligar o portal ao script que cria as pastas no Google Drive"
            >
              <FolderCog className="h-4 w-4" />
              Drive
            </button>
            <button
              className="btn bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20"
              onClick={() => setLote(true)}
              title="Informe código e CNPJ de várias empresas"
            >
              <ListPlus className="h-4 w-4" />
              Cadastrar em lote
            </button>
            <button
              className="btn bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20"
              onClick={() => setPainelCert('pendentes')}
              title="Certificados digitais: enviar, vencimentos, N/A e download"
            >
              <ShieldCheck className="h-4 w-4" />
              Certificados
            </button>
            <button
              className="btn bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20"
              onClick={() => setAtualizarSocios(clientes)}
              title="Lê o Contrato Social salvo no Drive e completa os sócios de quem está sem sócios ou com dados faltando"
            >
              <UsersRound className="h-4 w-4" />
              Atualizar sócios pelo contrato
            </button>
            <button
              className="btn bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20"
              onClick={() => setDocumentos(true)}
              title="Vários Contratos Sociais e Cartões CNPJ (PDF, Word ou .zip): cadastra, preenche os sócios e salva no Drive"
            >
              <FileStack className="h-4 w-4" />
              Enviar Contratos e Cartão CNPJ
            </button>
            <button className="btn-primary from-brand-500 to-cyan-500 shadow-cyan-500/30" onClick={() => setEditando('novo')}>
              <Plus className="h-4 w-4" />
              Novo cliente
            </button>
          </div>
        </div>
        <nav className="relative flex w-full max-w-none gap-1 overflow-x-auto px-3 sm:px-4 md:px-6 lg:px-8" role="tablist">
          {ABAS.map(({ id, label, icone: I, n }) => (
            <button
              key={id}
              role="tab"
              aria-selected={aba === id}
              onClick={() => irPara(id)}
              className={`flex cursor-pointer items-center gap-2 rounded-t-xl px-4 py-2.5 text-sm font-semibold whitespace-nowrap transition ${aba === id ? 'bg-[#f3f6fc] text-slate-900' : 'text-white/70 hover:bg-white/10 hover:text-white'}`}
            >
              <I className="h-4 w-4" />
              {label}
              {n !== undefined && (
                <span className={`rounded-full px-1.5 text-xs tabular-nums ${aba === id ? 'bg-slate-200 text-slate-600' : 'bg-white/15'}`}>{n}</span>
              )}
            </button>
          ))}
        </nav>
      </div>

      <main className="w-full max-w-none space-y-5 py-6 px-3 sm:px-4 md:px-6 lg:px-8">
        {erro && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600">{erro}</p>}
        {carregando ? (
          <p className="p-10 text-center text-sm text-slate-400">Carregando clientes...</p>
        ) : aba === 'painel' ? (
          <Painel clientes={clientes} vigentes={vigentes} parceiros={parceiros} irPara={irPara} />
        ) : (
          <>
            {!espelho && aba === 'ativos' && ativosSemHonorario.length > 0 && fHonorario !== 'sem' && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-800 ring-1 ring-rose-200">
                <span>
                  <b>{ativosSemHonorario.length} cliente(s) ativo(s) sem honorário cadastrado.</b> Eles ficam fora do Controle de Honorários até o honorário ser
                  informado no Expandir.
                </span>
                <button className="btn-secondary btn-sm" onClick={() => setFHonorario('sem')}>
                  Ver quais são
                </button>
              </div>
            )}
            {aba === 'ativos' && ativosSemContrato.length > 0 && fDocumento !== 'sem_contrato' && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
                <span>
                  <b>{ativosSemContrato.length} cliente(s) ativo(s) sem Contrato Social</b> (nem enviado pelo portal, nem encontrado na pasta do cliente no
                  Drive como Contrato Social, Alteração, Consolidação ou Certidão de Inteiro Teor).
                </span>
                <span className="flex flex-wrap gap-2">
                  <button className="btn-secondary btn-sm" onClick={() => setFDocumento('sem_contrato')}>
                    Ver quais são
                  </button>
                  {!espelho && (
                    <>
                      <button
                        className="btn-secondary btn-sm"
                        title="Marque as empresas que não precisam de Contrato Social (MEI já fica de fora)"
                        onClick={() => {
                          setFDocumento('sem_contrato')
                          abrirLote('contrato')
                          setValorLote('desconsiderar')
                        }}
                      >
                        Desconsiderar contrato
                      </button>
                      <button className="btn-secondary btn-sm" onClick={procurarNoDrive} disabled={!!procurandoDocs && procurandoDocs.startsWith('Procurando')}>
                        <FolderSearch className="h-3.5 w-3.5" />
                        Procurar no Drive
                      </button>
                      <button className="btn-secondary btn-sm" onClick={() => setDocumentos(true)}>
                        <FileStack className="h-3.5 w-3.5" />
                        Enviar Contratos e Cartão CNPJ
                      </button>
                    </>
                  )}
                </span>
              </div>
            )}
            {aba === 'ativos' && resumoCert.sem + resumoCert.vencendo + resumoCert.vencido > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-sky-50 px-4 py-3 text-sm text-sky-900 ring-1 ring-sky-200">
                <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <ShieldCheck className="h-4 w-4" />
                  {resumoCert.sem > 0 && (
                    <button
                      className="font-semibold underline-offset-2 hover:underline"
                      onClick={() => (espelho ? setFDocumento('sem_certificado') : setPainelCert('pendentes'))}
                    >
                      {resumoCert.sem} cliente(s) sem certificado digital
                    </button>
                  )}
                  {resumoCert.vencendo > 0 && (
                    <button
                      className="font-bold text-amber-700 underline-offset-2 hover:underline"
                      onClick={() => (espelho ? setFDocumento('cert_vencendo') : setPainelCert('vencendo'))}
                    >
                      {resumoCert.vencendo} certificado(s) vencem em até 10 dias
                    </button>
                  )}
                  {resumoCert.vencido > 0 && (
                    <button
                      className="font-bold text-rose-700 underline-offset-2 hover:underline"
                      onClick={() => (espelho ? setFDocumento('cert_vencido') : setPainelCert('vencidos'))}
                    >
                      {resumoCert.vencido} certificado(s) vencido(s)
                    </button>
                  )}
                </span>
                <span className={`flex flex-wrap gap-2 ${espelho ? 'hidden' : ''}`}>
                  <button className="btn-secondary btn-sm" onClick={() => setPainelCert('pendentes')}>
                    Ver certificados
                  </button>
                  <button
                    className="btn-secondary btn-sm"
                    onClick={procurarNoDrive}
                    disabled={!!procurandoDocs && procurandoDocs.startsWith('Procurando')}
                    title="Procura os certificados na pasta CERTIFICADO DIGITAL de cada cliente e lê o vencimento"
                  >
                    <FolderSearch className="h-3.5 w-3.5" />
                    Procurar no Drive
                  </button>
                  <button className="btn-secondary btn-sm" onClick={() => setEnviarCert(true)}>
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Enviar certificados
                  </button>
                </span>
              </div>
            )}
            {aba === 'ativos' && (ativosSociosSoNomeCpf > 0 || ativosSociosIncompletos > 0) && !fDocumento.startsWith('socios_') && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-violet-50/60 px-4 py-3 text-sm text-violet-900 ring-1 ring-violet-200">
                <span>
                  <b>{ativosSociosIncompletos} cliente(s) com dados dos sócios incompletos</b>
                  {ativosSociosSoNomeCpf > 0 && <>, sendo {ativosSociosSoNomeCpf} com sócio(s) só com nome e CPF</>} (faltam endereço, documento ou cor/raça).
                </span>
                <span className="flex flex-wrap gap-2">
                  {ativosSociosSoNomeCpf > 0 && (
                    <button className="btn-secondary btn-sm" onClick={() => setFDocumento('socios_so_nome_cpf')}>
                      Só nome e CPF
                    </button>
                  )}
                  <button className="btn-secondary btn-sm" onClick={() => setFDocumento('socios_incompletos')}>
                    Ver todos os incompletos
                  </button>
                  {!espelho && (
                    <button
                      className="btn-secondary btn-sm"
                      onClick={() => setAtualizarSocios(clientes)}
                      title="Lê o Contrato Social salvo no Drive e completa os dados que faltam"
                    >
                      <UsersRound className="h-3.5 w-3.5" />
                      Atualizar pelo contrato
                    </button>
                  )}
                </span>
              </div>
            )}
            {!espelho && fDocumento.startsWith('socios_') && lista.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-violet-50/60 px-4 py-3 text-sm text-violet-900 ring-1 ring-violet-200">
                <span>
                  <b>{lista.length} empresa(s)</b> nesta lista com sócios incompletos. Dá para completar lendo o Contrato Social salvo no Drive (só preenche o
                  que está vazio; cor/raça não vem no contrato).
                </span>
                <button className="btn-primary btn-sm" onClick={() => setAtualizarSocios(lista)}>
                  <UsersRound className="h-3.5 w-3.5" />
                  Atualizar estas pelo contrato
                </button>
              </div>
            )}
            {aba === 'ativos' && ativosSemSocios.length > 0 && !fDocumento.startsWith('sem_socios') && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-violet-50 px-4 py-3 text-sm text-violet-900 ring-1 ring-violet-200">
                <span>
                  <b>{ativosSemSocios.length} cliente(s) ativo(s) sem os dados dos sócios.</b>
                  {semSociosComContrato > 0 &&
                    ` ${semSociosComContrato} deles têm contrato no Drive que não deu para ler (escaneado ou fora do modelo usual): ${espelho ? 'o Administrativo preenche na Base de Clientes.' : 'preencha pelo lápis ou em Detalhes da Empresa.'}`}
                </span>
                <span className="flex flex-wrap gap-2">
                  <button className="btn-secondary btn-sm" onClick={() => setFDocumento('sem_socios')}>
                    Ver quais são
                  </button>
                  {!espelho && (
                    <button className="btn-secondary btn-sm" onClick={() => setAtualizarSocios(clientes)}>
                      <UsersRound className="h-3.5 w-3.5" />
                      Atualizar sócios pelo contrato
                    </button>
                  )}
                  {semSociosComContrato > 0 && (
                    <button className="btn-secondary btn-sm" onClick={() => setFDocumento('sem_socios_com_contrato')}>
                      Só os que têm contrato
                    </button>
                  )}
                </span>
              </div>
            )}
            {procurandoDocs && (
              <p className="flex items-center justify-between gap-2 rounded-xl bg-sky-50 px-4 py-2 text-sm text-sky-800 ring-1 ring-sky-200">
                {procurandoDocs}
                {!procurandoDocs.startsWith('Procurando') && (
                  <button className="text-xs font-semibold underline" onClick={() => setProcurandoDocs(null)}>
                    Fechar
                  </button>
                )}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/70">
              <div className="relative min-w-60 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="busca-clientes"
                  className="input pl-10"
                  placeholder="Buscar por razão social, CNPJ, responsável, e-mail ou código"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                />
              </div>
              {aba === 'ativos' && (
                <Select
                  value={fStatus}
                  onChange={setFStatus}
                  opcoes={STATUS_CLIENTE.filter((s) => s.value !== 'encerrado')}
                  vazio="Todas as situações"
                  className="input w-auto"
                />
              )}
              <Select
                value={fParceiro}
                onChange={(v) => {
                  setFParceiro(v)
                  if (v === 'nao_informado' && !espelho) abrirLote('parceiro')
                }}
                opcoes={[
                  ...parceiros.map((p) => ({ value: p.id, label: p.nome })),
                  { value: 'nao_informado', label: 'Parceiro não informado' },
                  { value: 'nenhum', label: 'Sem parceiro (ninguém indicou)' },
                ]}
                vazio="Todos os parceiros"
                className={`input w-auto ${fParceiro === 'nao_informado' ? 'border-amber-300 bg-amber-50 text-amber-800' : ''}`}
              />
              <Select
                value={fRegime}
                onChange={(v) => {
                  setFRegime(v)
                  if (v === 'nao_informado' && !espelho) abrirLote('regime')
                }}
                opcoes={[...REGIMES, { value: 'nao_informado', label: 'Regime não informado' }]}
                vazio="Todos os regimes"
                className={`input w-auto ${fRegime === 'nao_informado' ? 'border-amber-300 bg-amber-50 text-amber-800' : ''}`}
              />
              <Select
                value={fSegmento}
                onChange={(v) => {
                  setFSegmento(v)
                  if (v === 'nao_informado' && !espelho) abrirLote('segmento')
                }}
                opcoes={[...SEGMENTOS, { value: 'nao_informado', label: 'Segmento não informado' }]}
                vazio="Todos os segmentos"
                className={`input w-auto ${fSegmento === 'nao_informado' ? 'border-amber-300 bg-amber-50 text-amber-800' : ''}`}
              />
              <Select
                value={fInscricao}
                onChange={(v) => {
                  setFInscricao(v)
                  if ((v === 'nao_informada' || v === 'numero_sem_tipo') && !espelho) abrirLote('inscricao')
                  else if (campoLote === 'inscricao') setSel(new Set())
                }}
                opcoes={[
                  { value: 'estadual', label: 'Inscrição estadual' },
                  { value: 'municipal', label: 'Inscrição municipal' },
                  { value: 'ambas', label: 'Estadual e municipal' },
                  { value: 'nao_informada', label: 'Inscrição não informada' },
                  { value: 'numero_sem_tipo', label: 'Com número, mas sem tipo' },
                ]}
                vazio="Todas as inscrições"
                className={`input w-auto ${fInscricao === 'nao_informada' || fInscricao === 'numero_sem_tipo' ? 'border-amber-300 bg-amber-50 text-amber-800' : ''}`}
              />
              {!espelho && aba === 'ativos' && (
                <Select
                  value={fHonorario}
                  onChange={setFHonorario}
                  opcoes={[
                    { value: 'sem', label: 'Sem honorário cadastrado' },
                    { value: 'com', label: 'Com honorário' },
                    { value: 'confirmado', label: 'Sem cobrança confirmada' },
                  ]}
                  vazio="Honorário: todos"
                  className={`input w-auto ${fHonorario === 'sem' ? 'border-rose-300 bg-rose-50 text-rose-700' : ''}`}
                />
              )}
              <Select
                value={fDocumento}
                onChange={setFDocumento}
                opcoes={[
                  { value: 'sem_contrato', label: 'Sem Contrato Social' },
                  { value: 'com_contrato', label: 'Com Contrato Social' },
                  { value: 'contrato_desconsiderado', label: 'Contrato desconsiderado / MEI' },
                  { value: 'sem_cartao', label: 'Sem Cartão CNPJ' },
                  { value: 'sem_socios', label: 'Sem sócios preenchidos' },
                  { value: 'socios_so_nome_cpf', label: 'Sócios só com nome e CPF' },
                  { value: 'socios_incompletos', label: 'Sócios com dados incompletos' },
                  { value: 'sem_socios_com_contrato', label: 'Sem sócios, mas com contrato' },
                  { value: 'sem_certificado', label: 'Sem certificado digital' },
                  { value: 'cert_vencendo', label: 'Certificado vence em até 10 dias' },
                  { value: 'cert_vencido', label: 'Certificado vencido' },
                ]}
                vazio="Documentos: todos"
                className={`input w-auto ${fDocumento.startsWith('sem_socios') || fDocumento.startsWith('socios_') ? 'border-violet-300 bg-violet-50 text-violet-800' : fDocumento.startsWith('sem') ? 'border-amber-300 bg-amber-50 text-amber-800' : ''}`}
              />
              {aba === 'ativos' && (
                <Select
                  value={fPendencia}
                  onChange={setFPendencia}
                  opcoes={[{ value: 'qualquer', label: 'Com alguma pendência' }, ...ETAPAS.map((e) => ({ value: e.campo, label: `${e.label} pendente` }))]}
                  vazio="Implantação: todas"
                  className="input w-auto"
                />
              )}
              {!espelho && !modoLote && (
                <button
                  className="btn-secondary"
                  onClick={() => abrirLote('parceiro')}
                  title="Marcar empresas e alterar parceiro, regime, segmento ou tipo de inscrição de uma vez"
                >
                  <ListChecks className="h-4 w-4" />
                  Alterar em lote
                </button>
              )}
              {!espelho && (
                <button
                  className="btn-secondary"
                  onClick={() => setConsultaIe(true)}
                  title="Consulta na SEFAZ-SP a inscrição estadual das empresas desta lista (certificado da ASAP)"
                >
                  <Search className="h-4 w-4" />
                  Consultar IE (SEFAZ-SP)
                </button>
              )}
              <div className="relative">
                <button
                  className="btn-secondary"
                  onClick={() => setMenuExportar((x) => !x)}
                  aria-expanded={menuExportar}
                  title="Planilha com todos os clientes cadastrados"
                >
                  <Download className="h-4 w-4" />
                  Exportar
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
                {menuExportar && (
                  <div className="absolute right-0 z-30 mt-1 w-64 overflow-hidden rounded-xl bg-white p-1 shadow-lg ring-1 ring-slate-200">
                    <button
                      className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50"
                      onClick={() => exportar('xlsx')}
                    >
                      <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                      Excel (.xlsx) · todos os clientes
                    </button>
                    <button
                      className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50"
                      onClick={() => exportar('csv')}
                    >
                      <FileText className="h-4 w-4 text-slate-500" />
                      CSV · todos os clientes
                    </button>
                  </div>
                )}
              </div>
            </div>

            {modoLote && (
              <div className="mb-3 space-y-2 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
                <div className="flex flex-wrap items-center gap-2">
                  <b>Alterar em lote:</b>
                  <Select value={campoLote} onChange={(v) => abrirLote(v as typeof campoLote)} opcoes={CAMPOS_LOTE} className="input w-auto bg-white" />
                  <span>para</span>
                  <Select value={valorLote} onChange={setValorLote} opcoes={opcoesLote} vazio="Escolha..." className="input w-auto bg-white" />
                  <button className="btn-primary btn-sm" disabled={!sel.size || !valorLote || aplicandoLote} onClick={aplicarLote}>
                    {aplicandoLote && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Aplicar em {sel.size} empresa(s)
                  </button>
                  <span className="flex-1" />
                  <button className="btn-secondary btn-sm bg-white" onClick={() => abrirLote('')}>
                    Fechar seleção
                  </button>
                </div>
                <p className="text-xs">
                  {campoLote === 'inscricao'
                    ? selecionaveis.length
                      ? `${selecionaveis.length} empresa(s) desta lista têm o número da inscrição mas estão sem o tipo: só essas podem ser marcadas.`
                      : 'Nenhuma empresa desta lista tem o número da inscrição sem o tipo: preencha o número pelo lápis (ou use "Consultar IE") para poder definir o tipo.'
                    : `Marque as empresas na lista (o quadradinho do cabeçalho marca as ${selecionaveis.length} da lista filtrada) e escolha o novo valor.${campoLote === 'parceiro' ? ' "Nenhum" registra que ninguém indicou a empresa; sem parceiro informado continua aparecendo como "—".' : ''}${campoLote === 'contrato' ? ' Desconsiderado, a empresa sai dos avisos e do filtro "Sem Contrato Social" (MEI já fica de fora). Para desfazer, filtre "Contrato desconsiderado / MEI".' : ''}`}
                </p>
              </div>
            )}
            <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b border-slate-100 text-left text-[0.6875rem] font-bold text-slate-400">
                    <tr>
                      {modoLote && (
                        <th className="w-10 py-3 pl-5">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-brand-600"
                            aria-label="Selecionar todas da lista"
                            disabled={!selecionaveis.length}
                            checked={!!selecionaveis.length && selecionaveis.every((c) => sel.has(c.id))}
                            onChange={(e) => setSel(e.target.checked ? new Set(selecionaveis.map((c) => c.id)) : new Set())}
                          />
                        </th>
                      )}
                      {cabecalho('codigo', 'Cód.', 'pl-5')}
                      {cabecalho('razao_social', 'Cliente')}
                      <th className="px-3 py-3 tracking-wide uppercase">Parceiro</th>
                      <th className="px-3 py-3 tracking-wide uppercase">Situação</th>
                      {cabecalho('data_assinatura', 'Assinatura')}
                      {!espelho && cabecalho('honorario', 'Honorário', 'text-right')}
                      <th className="px-3 py-3 tracking-wide uppercase">Implantação</th>
                      <th className="py-3 pr-5 pl-3" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {lista.map((c) => {
                      const v = vigentes.get(c.id)
                      return (
                        <Fragment key={c.id}>
                          <tr className={`transition ${expandidos.has(c.id) ? 'bg-brand-50/40' : 'hover:bg-slate-50/70'}`}>
                            {modoLote && (
                              <td className="py-3 pl-5">
                                <input
                                  type="checkbox"
                                  className="h-4 w-4 accent-brand-600 disabled:opacity-30"
                                  aria-label={`Selecionar ${c.razao_social}`}
                                  disabled={!podeLote(c)}
                                  title={podeLote(c) ? undefined : 'Só empresas com o número da inscrição e sem o tipo'}
                                  checked={sel.has(c.id)}
                                  onChange={(e) =>
                                    setSel((s) => {
                                      const n = new Set(s)
                                      if (e.target.checked) n.add(c.id)
                                      else n.delete(c.id)
                                      return n
                                    })
                                  }
                                />
                              </td>
                            )}
                            <td className="py-3 pr-3 pl-5 font-mono text-sm font-semibold text-slate-700 tabular-nums">{String(c.codigo).padStart(3, '0')}</td>
                            <td className="min-w-56 px-3 py-3">
                              <button
                                className="cursor-pointer text-left font-semibold text-slate-900 hover:text-brand-600"
                                onClick={() => (espelho ? setDetalhesDe(c) : setEditando(c))}
                              >
                                {c.razao_social}
                              </button>
                              <div className="font-mono text-xs text-slate-400">{formatarCnpj(c.cnpj) || 'CNPJ não informado'}</div>
                              {fDocumento.startsWith('socios_') &&
                                (c.socios ?? [])
                                  .filter((x) => camposFaltando(x).length)
                                  .map((x, i) => (
                                    <div key={i} className="mt-0.5 text-xs text-violet-800">
                                      {x.nome || 'Sócio sem nome'}:{' '}
                                      {socioSoNomeCpf(x) ? (
                                        <b>{x.nome?.trim() ? 'só nome e CPF' : 'só o CPF (sem nome)'}</b>
                                      ) : (
                                        <>falta {camposFaltando(x).join(', ')}</>
                                      )}
                                    </div>
                                  ))}
                              {modoLote && campoLote === 'regime' && (
                                <div className="mt-0.5 text-xs text-slate-600">
                                  Regime: {c.regime_tributario ? labelDe(REGIMES, c.regime_tributario) : <b className="text-amber-700">não informado</b>}
                                </div>
                              )}
                              {modoLote && campoLote === 'contrato' && (
                                <div className="mt-0.5 text-xs text-slate-600">
                                  Contrato Social:{' '}
                                  {docs.get(c.id)?.contrato ? (
                                    'enviado'
                                  ) : dispensaSocios(c) ? (
                                    'MEI (não se aplica)'
                                  ) : c.contrato_desconsiderado ? (
                                    <b className="text-slate-500">desconsiderado</b>
                                  ) : (
                                    <b className="text-amber-700">não enviado</b>
                                  )}
                                </div>
                              )}
                              {modoLote && campoLote === 'segmento' && (
                                <div className="mt-0.5 text-xs text-slate-600">
                                  Segmento: {c.segmento ? labelDe(SEGMENTOS, c.segmento) : <b className="text-amber-700">não informado</b>}
                                </div>
                              )}
                              {modoLote && campoLote === 'inscricao' && (
                                <div className="mt-0.5 text-xs">
                                  {c.inscricao?.trim() ? (
                                    <span className="text-slate-600">
                                      Inscrição nº <span className="font-mono">{c.inscricao}</span> ·{' '}
                                      {c.tipo_inscricao ? labelDe(INSCRICOES, c.tipo_inscricao) : <b className="text-amber-700">tipo não informado</b>}
                                    </span>
                                  ) : (
                                    <span className="text-amber-700">
                                      Sem número de inscrição{c.tipo_inscricao ? ` (tipo: ${labelDe(INSCRICOES, c.tipo_inscricao)})` : ''}
                                    </span>
                                  )}
                                </div>
                              )}
                              {c.responsavel && (
                                <div className="mt-0.5 text-xs text-slate-500" title={c.email ?? undefined}>
                                  {c.responsavel}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap text-slate-600">
                              {nomeParceiro(c.parceiro_id) ||
                                (c.sem_parceiro ? <span className="text-slate-500">Nenhum</span> : <span className="text-slate-300">—</span>)}
                            </td>
                            <td className="px-3 py-3">
                              <span className={`inline-block rounded-full border px-3 py-1 text-xs font-semibold whitespace-nowrap ${COR_STATUS[c.status]}`}>
                                {c.status === 'encerrado'
                                  ? textoEncerramento(c.motivo_encerramento, formatarData(c.data_encerramento))
                                  : labelDe(STATUS_CLIENTE, c.status)}
                              </span>
                              {c.situacao_encerramento && <div className="mt-1 pl-1 text-xs font-semibold text-rose-600">{c.situacao_encerramento}</div>}
                              {c.suspenso_em && c.status !== 'encerrado' && (
                                <div className="mt-1 max-w-56">
                                  <span className="inline-block rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap text-orange-700">
                                    Suspenso desde {formatarData(c.suspenso_em)}
                                  </span>
                                  {c.suspenso_motivo && <div className="mt-0.5 pl-1 text-xs text-orange-700">{c.suspenso_motivo}</div>}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap text-slate-600 tabular-nums">{formatarData(c.data_assinatura)}</td>
                            <td className={`px-3 py-3 text-right font-semibold whitespace-nowrap text-slate-900 tabular-nums ${espelho ? 'hidden' : ''}`}>
                              {v ? (
                                moeda(v.valor)
                              ) : c.sem_honorario ? (
                                <span
                                  className="inline-block rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[0.6875rem] font-semibold whitespace-nowrap text-slate-600"
                                  title={c.sem_honorario_motivo ?? 'Confirmado sem honorário'}
                                >
                                  Sem cobrança
                                </span>
                              ) : c.status !== 'encerrado' ? (
                                <span className="inline-block rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[0.6875rem] font-semibold whitespace-nowrap text-rose-700">
                                  Sem honorário
                                </span>
                              ) : (
                                <span className="font-normal text-slate-300">—</span>
                              )}
                            </td>
                            <td className="px-3 py-3">
                              <div className="flex gap-1.5">
                                {ETAPAS.map((e) => {
                                  const st = c[e.campo] ?? 'vazio'
                                  return (
                                    <div
                                      key={e.campo}
                                      className={`min-w-[5.75rem] rounded-lg px-2 py-1 ring-1 ring-inset ${CHIP_ETAPA[st]}`}
                                      title={`${e.label}: ${TEXTO_ETAPA[st]}`}
                                    >
                                      <div className="text-[0.625rem] font-semibold tracking-wide uppercase opacity-70">{e.label.replace(' digital', '')}</div>
                                      <div className="text-xs font-bold whitespace-nowrap first-letter:uppercase">{st === 'vazio' ? '—' : TEXTO_ETAPA[st]}</div>
                                    </div>
                                  )
                                })}
                              </div>
                            </td>
                            <td className="py-3 pr-5 pl-3">
                              <div className="flex items-center justify-end gap-1">
                                {espelho ? (
                                  <button className="btn-sm btn bg-brand-50 text-brand-700 hover:bg-brand-100" onClick={() => setDetalhesDe(c)}>
                                    <Building2 className="h-3.5 w-3.5" />
                                    Detalhes
                                  </button>
                                ) : (
                                  <button
                                    className={`btn-sm btn ${expandidos.has(c.id) ? 'bg-brand-600 text-white' : 'bg-brand-50 text-brand-700 hover:bg-brand-100'}`}
                                    onClick={() => alternar(c.id)}
                                    aria-expanded={expandidos.has(c.id)}
                                  >
                                    {expandidos.has(c.id) ? 'Recolher' : 'Expandir'}
                                    <ChevronDown className={`h-3.5 w-3.5 transition ${expandidos.has(c.id) ? 'rotate-180' : ''}`} />
                                  </button>
                                )}
                                {c.link_drive && (
                                  <a
                                    className="icon-btn"
                                    href={c.link_drive}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="Abrir pasta no Drive"
                                    aria-label="Abrir pasta no Drive"
                                  >
                                    <ExternalLink className="h-4 w-4" />
                                  </a>
                                )}
                                {!espelho && (
                                  <button className="icon-btn" onClick={() => setEditando(c)} title="Editar" aria-label="Editar cliente">
                                    <Pencil className="h-4 w-4" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                          {!espelho && expandidos.has(c.id) && (
                            <tr className="bg-brand-50/40">
                              <td colSpan={modoLote ? 9 : 8} className="px-5 pt-1 pb-5">
                                <ClienteExpandido
                                  cliente={c}
                                  vigente={v}
                                  onCampo={(campo, valor) => atualizarCampo(c, campo, valor)}
                                  onStatus={(st) => mudarStatus(c, st)}
                                  onSuspender={(motivo, data) => suspender(c, motivo, data)}
                                  onHonorario={carregar}
                                />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      )
                    })}
                    {lista.length === 0 && (
                      <tr>
                        <td colSpan={modoLote ? 9 : 8} className="p-10 text-center text-sm text-slate-400">
                          {aba === 'inativos'
                            ? 'Nenhum cliente inativo com esses filtros.'
                            : aba === 'suspensos'
                              ? 'Nenhum cliente suspenso com esses filtros.'
                              : 'Nenhum cliente encontrado com esses filtros.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
                <span>
                  {lista.length} de {aba === 'inativos' ? inativos.length : aba === 'suspensos' ? suspensos.length : ativos.length} cliente(s)
                </span>
                <span className="flex flex-wrap items-center gap-3">
                  {(['concluida', 'pdf_enviado', 'pendente', 'na'] as const).map((k) => (
                    <span key={k} className="flex items-center gap-1">
                      <span className={`h-2 w-2 rounded-full ${COR_ETAPA[k]}`} />
                      {TEXTO_ETAPA[k]}
                    </span>
                  ))}
                  {!espelho && <span className="font-semibold text-slate-700 tabular-nums">Honorários da lista: {moeda(totalLista)}/mês</span>}
                </span>
              </div>
            </div>
          </>
        )}
      </main>

      {encerrando && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-asap-950/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="w-full max-w-md space-y-4 rounded-3xl bg-white p-6 shadow-2xl">
            <h2 className="text-lg font-bold text-slate-900">Encerrar {encerrando.razao_social}?</h2>
            <p className="text-sm text-slate-600">
              O cliente sai da lista de ativos e vai para Inativos. O honorário vigente é encerrado na mesma data e o controle de obrigações deixa de trazer a
              empresa a partir da competência seguinte.
            </p>
            <div className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Motivo *</span>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Motivo do encerramento">
                {MOTIVOS_ENCERRAMENTO.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    role="radio"
                    aria-checked={motivoEnc === m.value}
                    onClick={() => setMotivoEnc(m.value)}
                    className={`cursor-pointer rounded-xl border px-3 py-2 text-sm font-semibold transition ${motivoEnc === m.value ? 'border-rose-500 bg-rose-50 text-rose-700 ring-1 ring-rose-500' : 'border-slate-200 text-slate-600 hover:border-slate-300'}`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">{motivoEnc === 'distrato' ? 'Data do distrato *' : 'Data da baixa *'}</span>
              <CampoData id="data-encerramento-lista" className="input" value={dataEnc} onChange={(v) => setDataEnc(v)} />
            </label>
            <div className="flex justify-end gap-2">
              <button className="btn-secondary" onClick={() => setEncerrando(null)}>
                Cancelar
              </button>
              <button className="btn-danger" onClick={confirmarEncerramento} disabled={!motivoEnc || !dataEnc}>
                Encerrar cliente
              </button>
            </div>
          </div>
        </div>
      )}

      {configDrive && <ConfigDrive atual={configDrive.atual} onClose={() => setConfigDrive(null)} onSalvo={() => setConfigDrive(null)} />}
      {painelCert && (
        <PainelCertificados
          clientes={clientes}
          abaInicial={painelCert}
          onClose={() => setPainelCert(null)}
          onAlterado={carregar}
          onEnviar={() => {
            setPainelCert(null)
            setEnviarCert(true)
          }}
          onProcurarDrive={() => {
            setPainelCert(null)
            procurarNoDrive()
          }}
        />
      )}
      {detalhesDe && <DetalhesEmpresa cliente={detalhesDe} espelho onClose={() => setDetalhesDe(null)} onAtualizado={carregar} />}
      {atualizarSocios && <AtualizarSocios clientes={atualizarSocios} onClose={() => setAtualizarSocios(null)} onFeito={carregar} />}
      {enviarCert && <ImportarCertificados clientes={clientes} onClose={() => setEnviarCert(false)} onFeito={carregar} />}
      {documentos && <ImportarDocumentos clientes={clientes} onClose={() => setDocumentos(false)} onFeito={carregar} />}
      {consultaIe && <ConsultaIe clientes={lista} onClose={() => setConsultaIe(false)} onFeito={carregar} />}
      {lote && <CadastroLote clientes={clientes} onClose={() => setLote(false)} onFeito={carregar} />}
      {atualizandoTodas && <AtualizarTodas clientes={clientes} onClose={() => setAtualizandoTodas(false)} onFeito={carregar} />}
      {buscandoBaixadas && <BuscarBaixadas clientes={clientes} onClose={() => setBuscandoBaixadas(false)} onFeito={carregar} />}
      {editando && (
        <ClienteForm
          cliente={editando === 'novo' ? null : editando}
          parceiros={parceiros}
          onClose={() => setEditando(null)}
          onSalvo={() => {
            setEditando(null)
            carregar()
          }}
        />
      )}
    </div>
  )
}
