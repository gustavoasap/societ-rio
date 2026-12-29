// Tipos do módulo Impressão 3D (espelham as tabelas i3d_* do banco).

export interface TipoMaterial {
  id: string
  nome: string
}

export interface Fornecedor {
  id: string
  nome: string
  contato: string | null
  site: string | null
  observacao: string | null
  ativo: boolean
}

export type CategoriaMaterial = 'filamento' | 'insumo'

export interface Material {
  id: string
  nome: string
  categoria: CategoriaMaterial
  tipo_id: string | null
  cor: string | null
  cor_hex: string | null
  marca: string | null
  unidade: string
  estoque_minimo: number | null
  ativo: boolean
  observacao: string | null
  criado_em?: string
}

export type TipoEquipamento = 'impressora' | 'ferramenta' | 'acessorio' | 'outro'

export interface Equipamento {
  id: string
  nome: string
  tipo: TipoEquipamento
  valor: number
  data_compra: string
  fornecedor_id: string | null
  potencia_w: number | null
  vida_util_horas: number | null
  ativo: boolean
  observacao: string | null
}

export interface Compra {
  id: string
  data: string
  fornecedor_id: string | null
  frete: number
  desconto: number
  observacao: string | null
  criado_em?: string
}

export interface CompraItem {
  id: string
  compra_id: string
  material_id: string
  quantidade: number
  valor: number
}

export interface Projeto {
  id: string
  nome: string
  pasta_id: string | null
  descricao: string | null
  foto: string | null
  origem_url: string | null
  licenca: string | null
  tempo_min: number | null
  unidades_por_impressao: number
  pos_processo_min: number
  preco_venda: number | null
  ativo: boolean
  criado_em?: string
}

/** Parte de um projeto de montar, impressa separadamente. */
export interface ProjetoParte {
  id: string
  projeto_id: string
  nome: string
  ordem: number
  /** tempo de UMA mesa desta parte */
  tempo_min: number | null
  /** quantas saem numa mesa */
  pecas_por_mesa: number
  /** quantas o produto leva */
  por_produto: number
  arquivo_nome: string | null
}

export interface ProjetoMaterial {
  id: string
  projeto_id: string
  /** vazio = cor a escolher na impressão (conta como filamento) */
  material_id: string | null
  quantidade: number
  ordem: number
  /** parte do projeto de montar (vazio = projeto inteiro) */
  parte_id?: string | null
}

export interface ProjetoArquivo {
  id: string
  projeto_id: string
  nome: string
  caminho: string
  tamanho: number | null
  criado_em?: string
}

/** Tipo de impressão (cadastrável): para vender, falhou, teste, uso próprio, presente... */
export interface TipoImpressao {
  id: string
  nome: string
  /** as peças entram no estoque de peças prontas para vender */
  vende: boolean
  /** se não vende: o filamento entra como custo na DRE (senão fica fora do resultado) */
  conta_custo: boolean
  /** tipos que vêm prontos: ok, falha, teste, uso_proprio */
  chave: string | null
  ordem: number
  ativo: boolean
}

export interface Impressao {
  id: string
  data: string
  /** opcional em teste e uso próprio */
  projeto_id: string | null
  equipamento_id: string | null
  placas: number
  quantidade: number
  tipo_id: string | null
  /** legado: chave do tipo (ok, falha, teste, uso_proprio) */
  resultado: string | null
  tempo_min: number | null
  observacao: string | null
  /** ordem manual dentro do dia (1 = primeira); vazio = ordem de registro */
  sequencia?: number | null
  /** parte impressa (projeto de montar); vazio = produto inteiro */
  parte_id?: string | null
  criado_em?: string
}

export interface ImpressaoMaterial {
  id: string
  impressao_id: string
  material_id: string
  quantidade: number
}

export interface Canal {
  id: string
  nome: string
  tipo: 'avulsa' | 'marketplace'
  comissao_pct: number
  tarifa_fixa: number
  anuncio_pct: number
  imposto_pct: number
  ativo: boolean
}

export interface Venda {
  id: string
  data: string
  canal_id: string
  cliente: string | null
  frete_cobrado: number
  desconto: number
  taxas: number
  impostos: number
  frete_pago: number
  observacao: string | null
  criado_em?: string
}

/** Pasta para organizar os projetos (pode ficar dentro de outra pasta). */
export interface Pasta {
  id: string
  nome: string
  pai_id: string | null
  /** id da cor (ver CORES_PASTA) */
  cor?: string | null
  /** caminho da foto no storage */
  foto?: string | null
  /** nome do ícone (biblioteca lucide) */
  icone?: string | null
}

/** Ícone guardado para reutilizar nas pastas. */
export interface IconeSalvo {
  id: string
  icone: string
}

export interface Marca {
  id: string
  nome: string
  ativo: boolean
}

export interface Kit {
  id: string
  nome: string
  descricao: string | null
  foto: string | null
  preco_venda: number | null
  ativo: boolean
  criado_em?: string
}

export interface KitItem {
  id: string
  kit_id: string
  projeto_id: string
  quantidade: number
  ordem: number
}

/** Item vendido: um projeto avulso OU um kit (nunca os dois). */
export interface VendaItem {
  id: string
  venda_id: string
  projeto_id: string | null
  kit_id: string | null
  quantidade: number
  preco_unitario: number
}

export interface TipoDespesa {
  id: string
  nome: string
}

export interface Despesa {
  id: string
  data: string
  tipo_id: string
  descricao: string
  valor: number
  canal_id: string | null
  observacao: string | null
}

export interface ConfigI3D {
  kwh: number
  mao_obra_hora: number
  margem_pct: number
  falha_pct: number
  embalagem: number
}

/** Tudo do módulo, carregado de uma vez (volume pequeno, uso pessoal). */
export interface BaseI3D {
  tipos: TipoMaterial[]
  fornecedores: Fornecedor[]
  materiais: Material[]
  equipamentos: Equipamento[]
  compras: Compra[]
  compraItens: CompraItem[]
  projetos: Projeto[]
  projetoMateriais: ProjetoMaterial[]
  partes: ProjetoParte[]
  arquivos: ProjetoArquivo[]
  pastas: Pasta[]
  icones: IconeSalvo[]
  marcas: Marca[]
  kits: Kit[]
  kitItens: KitItem[]
  tiposImpressao: TipoImpressao[]
  impressoes: Impressao[]
  impressaoMateriais: ImpressaoMaterial[]
  canais: Canal[]
  vendas: Venda[]
  vendaItens: VendaItem[]
  tiposDespesa: TipoDespesa[]
  despesas: Despesa[]
  config: ConfigI3D
}
