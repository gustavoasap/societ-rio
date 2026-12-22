// Formulário de Abertura de Empresa: estrutura do formulário (seções e perguntas) e das respostas.
// A estrutura fica em soc_formularios.estrutura (jsonb) e é copiada para cada resposta, para que uma
// resposta antiga continue legível mesmo que o formulário mude depois.

export type TipoPergunta =
  | 'escolha'
  | 'caixas'
  | 'selecionar'
  | 'texto'
  | 'texto_longo'
  | 'numero'
  | 'moeda'
  | 'cpf'
  | 'telefone'
  | 'email'
  | 'data'
  | 'endereco'
  | 'atividades'
  | 'razao_social'
  | 'arquivo'

export const TIPOS: { value: TipoPergunta; label: string }[] = [
  { value: 'escolha', label: 'Múltipla escolha (uma resposta)' },
  { value: 'caixas', label: 'Múltipla escolha (várias respostas)' },
  { value: 'selecionar', label: 'Selecionar (lista)' },
  { value: 'texto', label: 'Texto livre' },
  { value: 'texto_longo', label: 'Texto livre (várias linhas)' },
  { value: 'numero', label: 'Número' },
  { value: 'moeda', label: 'Valor em R$' },
  { value: 'cpf', label: 'CPF' },
  { value: 'telefone', label: 'Telefone' },
  { value: 'email', label: 'E-mail' },
  { value: 'data', label: 'Data' },
  { value: 'endereco', label: 'Endereço (com busca de CEP)' },
  { value: 'atividades', label: 'Atividades / CNAEs' },
  { value: 'razao_social', label: 'Razão social (regra EI / LTDA)' },
  { value: 'arquivo', label: 'Anexo (PDF, JPG, JPEG, PNG)' },
]

export const temOpcoes = (t: TipoPergunta) => t === 'escolha' || t === 'caixas' || t === 'selecionar'

export type Operador = 'igual' | 'diferente' | 'maior_igual' | 'menor_igual' | 'preenchida'
export const OPERADORES: { value: Operador; label: string }[] = [
  { value: 'igual', label: 'for igual a' },
  { value: 'diferente', label: 'for diferente de' },
  { value: 'maior_igual', label: 'for maior ou igual a' },
  { value: 'menor_igual', label: 'for menor ou igual a' },
  { value: 'preenchida', label: 'estiver preenchida' },
]

/** Só aparece quando a resposta de outra pergunta atende à regra (com vários valores, basta um). */
export interface Condicao {
  perguntaId: string
  operador: Operador
  valores: string[]
}

export interface EnderecoFixo {
  cep: string
  logradouro: string
  numero: string
  bairro: string
  cidade: string
  uf: string
  /** Nome da opção mostrada ao cliente (ex.: "Endereço - PrepCenter Link"). */
  rotulo: string
  /** Pergunta do complemento (ex.: "Box"). */
  rotuloComplemento: string
}

/** Funções especiais usadas pela regra da razão social e do número de sócios. */
export type Papel = 'natureza' | 'num_socios' | 'nome_socio'
export const PAPEIS: { value: Papel; label: string }[] = [
  { value: 'natureza', label: 'É a natureza jurídica' },
  { value: 'num_socios', label: 'É o número de sócios' },
  { value: 'nome_socio', label: 'É o nome completo do sócio' },
]

export interface Pergunta {
  id: string
  tipo: TipoPergunta
  rotulo: string
  ajuda?: string
  obrigatoria: boolean
  opcoes?: string[]
  condicao?: Condicao | null
  papel?: Papel | null
  min?: number | null
  max?: number | null
  /** Endereço: pede o número do IPTU (obrigatório, exceto no endereço pré-definido). */
  iptu?: boolean
  /** Endereço: endereço pronto que o cliente pode escolher, informando só o complemento. */
  enderecoFixo?: EnderecoFixo | null
  /** Atividades: bloco de CNAEs do Gerador de Objeto Social. */
  blocoId?: string | null
}

export interface Secao {
  id: string
  titulo: string
  descricao?: string
  /** Aviso mostrado quando a seção se repete 2 vezes ou mais. */
  avisoVarias?: string
  /** Repete a seção conforme a resposta (número) desta pergunta. */
  repetirPor?: string | null
  /** Nome de cada repetição (ex.: "Sócio" → Sócio 1, Sócio 2…). */
  rotuloItem?: string
  condicao?: Condicao | null
  perguntas: Pergunta[]
}

export interface Estrutura {
  /** Primeira pergunta de todo formulário: quem está preenchendo (separa as respostas por cliente). */
  identificacao: { titulo: string; rotulo: string; ajuda?: string }
  secoes: Secao[]
}

export interface Formulario {
  id: string
  nome: string
  descricao: string
  token: string
  ativo: boolean
  estrutura: Estrutura
  created_at: string
  updated_at: string
}

export interface BlocoAtividades {
  nome: string
  cnae_principal: string | null
  cnaes_secundarios: string[]
  objeto: string | null
}

// ---------- respostas ----------

export interface Endereco {
  /** true = endereço pré-definido do formulário */
  fixo?: boolean | null
  cep: string
  logradouro: string
  numero: string
  complemento: string
  bairro: string
  cidade: string
  uf: string
  iptu?: string
}

export interface CnaeResposta {
  codigo: string
  descricao: string
}

export interface Atividades {
  predefinidas: CnaeResposta[]
  objeto: string
  /** Só quando há atividades pré-definidas: "deseja acrescentar mais atividades?" */
  acrescentar: '' | 'Sim' | 'Não'
  texto: string
  cnaes: CnaeResposta[]
}

export interface Arquivo {
  nome: string
  tamanho: number
  tipo: string
  /** Preenchido depois do envio. */
  caminho?: string
  /** Só no navegador do cliente, antes do envio. */
  file?: File
}

export type Valor = string | string[] | Endereco | Atividades | Arquivo[] | undefined
/** secaoId → uma entrada por repetição → perguntaId → valor */
export type Respostas = Record<string, Record<string, Valor>[]>

export interface RespostaCliente {
  id: string
  formulario_id: string
  nome_cliente: string
  estrutura: Estrutura
  respostas: Respostas
  enviado_em: string
  visto_em: string | null
}

export const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ')
export const MAX_REPETICOES = 20
export const MAX_ARQUIVOS = 5
export const MAX_MB = 15

export const novoId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 10)

export const novaPergunta = (): Pergunta => ({ id: novoId(), tipo: 'texto', rotulo: '', obrigatoria: true })
export const novaSecao = (): Secao => ({ id: novoId(), titulo: '', perguntas: [novaPergunta()] })
export const estruturaVazia = (): Estrutura => ({
  identificacao: { titulo: 'Identificação', rotulo: 'Nome Completo - Cliente', ajuda: 'Informe o seu nome, mesmo que a empresa seja aberta em nome de outra pessoa.' },
  secoes: [{ ...novaSecao(), titulo: 'Informações da Empresa' }],
})

export const enderecoVazio = (): Endereco => ({ cep: '', logradouro: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '', iptu: '' })
export const atividadesVazias = (): Atividades => ({ predefinidas: [], objeto: '', acrescentar: '', texto: '', cnaes: [] })
