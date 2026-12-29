// Tipos da Conciliação Bancária (espelham as tabelas cb_* do Supabase).

export interface ContaPlano {
  id?: string
  /** Código reduzido (o que vai no arquivo de importação). */
  reduzido: string
  /** Código completo / classificação (ex.: 1.1.1.02.001). */
  classificacao: string
  descricao: string
  /** 'A' analítica (recebe lançamento) / 'S' sintética. */
  tipo: 'A' | 'S'
}

export interface Historico {
  id?: string
  codigo: string
  descricao: string
}

export interface ContaBancaria {
  id: string
  cliente_id: string
  banco_codigo: string
  banco_nome: string
  agencia: string
  conta: string
  conta_contabil: string
  historico_credito: string
  historico_debito: string
  apelido: string
}

export type NaturezaRegra = 'C' | 'D' | 'A'

export interface Regra {
  id: string
  /** Empresa dona da regra; null = todas ou as escolhidas em `clientes`. */
  cliente_id: string | null
  /** Empresas escolhidas (com cliente_id null). Vazio = todas as empresas. */
  clientes: string[]
  nome: string
  texto: string
  natureza: NaturezaRegra
  conta: string
  historico: string
  complemento: string
  tem_nf: boolean
  ativo: boolean
}

export interface Movimento {
  id: string
  cliente_id: string
  conta_bancaria_id: string
  data: string
  descricao: string
  documento: string
  valor: number
  /** Natureza no extrato: 'C' entrada, 'D' saída. */
  natureza: 'C' | 'D'
  chave: string
  contrapartida: string
  historico: string
  complemento: string
  tem_nf: boolean
  nf_numero: string
  regra_id: string | null
  arquivo: string
  exportado_em: string | null
  /** Lançado de outra forma no sistema contábil: conta no saldo, mas não é exportado nem fica "sem conta". */
  desconsiderado: boolean
  /** O que o cliente disse que é o movimento (link da Movimentação Bancária). */
  obs_cliente: string
  obs_cliente_em: string | null
  /** Veio pelo link do cliente. */
  link_id: string | null
  /** Notas que este pagamento/recebimento baixou. */
  vinculos: Vinculo[]
}

export type TipoNota = 'entrada' | 'saida' | 'servico_tomado' | 'servico_prestado'

/** Nota importada do relatório (cb_notas). */
export interface Nota {
  id: string
  cliente_id: string
  tipo: TipoNota
  numero: string
  data: string
  vencimento: string | null
  cnpj: string
  nome: string
  valor: number
  /** O que deve passar no banco (serviço: líquido das retenções). */
  valor_liquido: number
  /** ISSQN da nota (o pagamento pode vir líquido dele). */
  iss: number
  pago: number
  aberto: number
  chave: string
  arquivo: string
}

/** Parte de um movimento que baixou uma nota (importada ou da Conciliação de Fornecedores). */
export interface Vinculo {
  origem: 'nota' | 'forn'
  /** id da nota (cb_notas) ou do título (Conciliação de Fornecedores). */
  id: string
  /** Conciliação de Fornecedores: id do registro (conc_fornecedores). */
  conc?: string
  tipo: TipoNota
  valor: number
  nf: string
  nome: string
}

export interface ContaNota {
  id?: string
  cliente_id: string | null
  tipo: TipoNota
  conta: string
  historico: string
}

export interface Excecao {
  id: string
  cliente_id: string | null
  texto: string
}

/** Movimento lido do arquivo do extrato, antes de gravar. */
export interface MovimentoLido {
  chave: string
  data: string
  descricao: string
  documento: string
  valor: number
  natureza: 'C' | 'D'
}

export interface ExtratoLido {
  banco: { codigo: string; nome: string } | null
  agencia: string
  conta: string
  movimentos: MovimentoLido[]
  saldoInicial: number | null
  saldoFinal: number | null
  avisos: string[]
}
