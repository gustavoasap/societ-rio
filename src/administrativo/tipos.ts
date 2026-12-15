export type StatusCliente = 'pendente' | 'assinado' | 'encerrado'
export type Etapa = 'pendente' | 'pdf_enviado' | 'concluida' | 'na'

export interface SocioCadastro {
  nome: string
  cpf: string | null
  qualificacao: string | null
  cep?: string | null
  rua?: string | null
  numero?: string | null
  complemento?: string | null
  bairro?: string | null
  cidade?: string | null
  uf?: string | null
  cor_raca?: string | null
  /** RG, CNH, RNE/RNM, Passaporte... */
  doc_tipo?: string | null
  doc_numero?: string | null
  doc_orgao?: string | null
}

export interface Cliente {
  id: string
  codigo: number
  cnpj: string | null
  razao_social: string
  nome_fantasia: string | null
  status: StatusCliente
  data_abertura: string | null
  data_assinatura: string | null
  data_encerramento: string | null
  empresa: string | null
  data_inicio_servicos: string | null
  carencia_meses: number | null
  situacao_encerramento: string | null
  motivo_encerramento: MotivoEncerramento | null
  endereco: string | null
  situacao_cadastral: string | null
  receita_atualizada_em: string | null
  /** Confirmado que o cliente não terá honorário (não aparece como pendência) */
  sem_honorario: boolean
  sem_honorario_motivo: string | null
  responsavel: string | null
  email: string | null
  telefone: string | null
  parceiro_id: string | null
  /** Confirmado que nenhum parceiro indicou (parceiro_id nulo sem isto = parceiro não informado) */
  sem_parceiro?: boolean
  /** Contrato Social desconsiderado (não cobra nos avisos de "sem Contrato Social") */
  contrato_desconsiderado?: boolean
  /** Atendimento suspenso (ex.: falta de pagamento), com o contrato ainda ativo. Nulo = não suspenso */
  suspenso_em?: string | null
  suspenso_motivo?: string | null
  regime_tributario: string | null
  segmento: string | null
  tipo_inscricao: string | null
  inscricao: string | null
  /** Sócios digitados no cadastro (a Receita não divulga o CPF completo) */
  socios?: SocioCadastro[] | null
  procuracao: Etapa | null
  certificado_digital: Etapa | null
  onboarding: Etapa | null
  link_drive: string | null
  observacoes: string | null
  created_at?: string
}

export interface Honorario {
  id: string
  cliente_id: string
  valor: number
  vigencia_inicio: string
  vigencia_fim: string | null
  dia_vencimento: number | null
  descricao: string | null
}

export interface Vigente {
  cliente_id: string
  valor: number
  dia_vencimento: number | null
}

export interface ParceiroResumo {
  id: string
  nome: string
}

export const STATUS_CLIENTE: { value: StatusCliente; label: string }[] = [
  { value: 'assinado', label: 'Contrato assinado' },
  { value: 'pendente', label: 'Aguardando assinatura' },
  { value: 'encerrado', label: 'Encerrado' },
]

export const COR_STATUS: Record<StatusCliente, string> = {
  assinado: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  pendente: 'border-amber-200 bg-amber-50 text-amber-700',
  encerrado: 'border-slate-200 bg-slate-100 text-slate-600',
}

export const REGIMES = [
  { value: 'simples', label: 'Simples Nacional' },
  { value: 'simples_puro', label: 'Simples Nacional Puro (a partir de 2027)' },
  { value: 'simples_hibrido', label: 'Simples Nacional Híbrido (a partir de 2027)' },
  { value: 'mei', label: 'MEI' },
  { value: 'presumido', label: 'Lucro Presumido' },
  { value: 'real', label: 'Lucro Real' },
  { value: 'outro', label: 'Outro' },
]

export const SEGMENTOS = [
  { value: 'comercio', label: 'Comércio' },
  { value: 'servicos', label: 'Serviços' },
  { value: 'industria', label: 'Indústria' },
  { value: 'misto', label: 'Misto' },
]

export const INSCRICOES = [
  { value: 'estadual', label: 'Estadual' },
  { value: 'municipal', label: 'Municipal' },
  { value: 'ambas', label: 'Estadual e municipal' },
]

/** Etapas de implantação, na ordem do expandir (o contrato assinado vem antes, pelo campo status). */
export const ETAPAS: { campo: 'certificado_digital' | 'procuracao' | 'onboarding'; label: string }[] = [
  { campo: 'certificado_digital', label: 'Certificado digital' },
  { campo: 'procuracao', label: 'Procuração' },
  { campo: 'onboarding', label: 'Onboarding' },
]

export const OPCOES_ETAPA: { value: Etapa; label: string }[] = [
  { value: 'pendente', label: 'Pendente' },
  { value: 'pdf_enviado', label: 'PDF enviado' },
  { value: 'concluida', label: 'Concluída' },
  { value: 'na', label: 'Não se aplica' },
]

export const labelDe = (lista: { value: string; label: string }[], v: string | null | undefined) => lista.find((o) => o.value === v)?.label ?? ''

export const formatarCnpj = (c: string | null) => (c && c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : (c ?? ''))

export const hojeISO = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const temPendencia = (c: Cliente) => ETAPAS.some((e) => c[e.campo] === 'pendente' || c[e.campo] === 'pdf_enviado')

export const EMPRESAS = ['ASAP', 'DELY']

export type MotivoEncerramento = 'baixa' | 'distrato'
export const MOTIVOS_ENCERRAMENTO: { value: MotivoEncerramento; label: string }[] = [
  { value: 'baixa', label: 'Baixa da Empresa' },
  { value: 'distrato', label: 'Distrato' },
]
/** "Baixa da Empresa em 15/06/2026" / "Encerrado em ..." */
export const textoEncerramento = (motivo: MotivoEncerramento | null, data: string) =>
  `${MOTIVOS_ENCERRAMENTO.find((m) => m.value === motivo)?.label ?? 'Encerrado'} em ${data}`

export const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
