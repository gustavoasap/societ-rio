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
