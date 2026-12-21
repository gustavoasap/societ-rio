// Classificação das contas do balancete em grupos gerenciais (balanço e resultado), pelo código e pelos nomes
// da conta e das contas "mãe". O usuário pode trocar o grupo de qualquer conta na tela; a escolha fica salva por empresa.
import type { ContaBal } from './leitura'

export type Grupo =
  | 'disponivel'
  | 'clientes'
  | 'estoques'
  | 'tributos_recuperar'
  | 'outros_ac'
  | 'rlp'
  | 'investimentos'
  | 'imobilizado'
  | 'intangivel'
  | 'fornecedores'
  | 'emprestimos_cp'
  | 'trabalhistas'
  | 'tributarias'
  | 'outros_pc'
  | 'emprestimos_lp'
  | 'outros_pnc'
  | 'pl'
  | 'receita'
  | 'deducoes'
  | 'custos'
  | 'pessoal'
  | 'administrativas'
  | 'vendas'
  | 'tributos'
  | 'depreciacao'
  | 'desp_financeiras'
  | 'rec_financeiras'
  | 'outras_receitas'
  | 'outras_despesas'
  | 'ir_csll'
  | 'ignorar'

export type Natureza = 'ativo' | 'passivo' | 'pl' | 'receita' | 'despesa' | 'nenhuma'

export const GRUPOS: Record<Grupo, { nome: string; simples: string; natureza: Natureza; secao: string }> = {
  disponivel: { nome: 'Disponível (caixa, bancos e aplicações)', simples: 'Dinheiro em caixa e no banco', natureza: 'ativo', secao: 'Ativo circulante' },
  clientes: { nome: 'Clientes / contas a receber', simples: 'Valores a receber de clientes', natureza: 'ativo', secao: 'Ativo circulante' },
  estoques: { nome: 'Estoques', simples: 'Mercadorias em estoque', natureza: 'ativo', secao: 'Ativo circulante' },
  tributos_recuperar: { nome: 'Tributos a recuperar', simples: 'Impostos a recuperar', natureza: 'ativo', secao: 'Ativo circulante' },
  outros_ac: { nome: 'Outros ativos circulantes', simples: 'Outros valores a receber no curto prazo', natureza: 'ativo', secao: 'Ativo circulante' },
  rlp: { nome: 'Realizável a longo prazo', simples: 'Valores a receber no longo prazo', natureza: 'ativo', secao: 'Ativo não circulante' },
  investimentos: { nome: 'Investimentos', simples: 'Participações e investimentos', natureza: 'ativo', secao: 'Ativo não circulante' },
  imobilizado: { nome: 'Imobilizado (líquido de depreciação)', simples: 'Máquinas, veículos, móveis e imóveis', natureza: 'ativo', secao: 'Ativo não circulante' },
  intangivel: { nome: 'Intangível', simples: 'Marcas, softwares e direitos', natureza: 'ativo', secao: 'Ativo não circulante' },
  fornecedores: { nome: 'Fornecedores', simples: 'Contas a pagar a fornecedores', natureza: 'passivo', secao: 'Passivo circulante' },
  emprestimos_cp: { nome: 'Empréstimos e financiamentos (curto prazo)', simples: 'Empréstimos a pagar em até 12 meses', natureza: 'passivo', secao: 'Passivo circulante' },
  trabalhistas: { nome: 'Obrigações trabalhistas', simples: 'Salários e encargos a pagar', natureza: 'passivo', secao: 'Passivo circulante' },
  tributarias: { nome: 'Obrigações tributárias', simples: 'Impostos a pagar', natureza: 'passivo', secao: 'Passivo circulante' },
  outros_pc: { nome: 'Outras obrigações de curto prazo', simples: 'Outras contas a pagar em até 12 meses', natureza: 'passivo', secao: 'Passivo circulante' },
  emprestimos_lp: { nome: 'Empréstimos e financiamentos (longo prazo)', simples: 'Empréstimos a pagar depois de 12 meses', natureza: 'passivo', secao: 'Passivo não circulante' },
  outros_pnc: { nome: 'Outras obrigações de longo prazo', simples: 'Outras dívidas de longo prazo (inclui empréstimos de sócios)', natureza: 'passivo', secao: 'Passivo não circulante' },
  pl: { nome: 'Patrimônio líquido', simples: 'Patrimônio dos sócios', natureza: 'pl', secao: 'Patrimônio líquido' },
  receita: { nome: 'Receita bruta', simples: 'Faturamento', natureza: 'receita', secao: 'Resultado' },
  deducoes: { nome: 'Deduções da receita (impostos sobre vendas, devoluções)', simples: 'Impostos sobre vendas e devoluções', natureza: 'despesa', secao: 'Resultado' },
  custos: { nome: 'Custos (CMV / CPV / CSP)', simples: 'Custo do que foi vendido', natureza: 'despesa', secao: 'Resultado' },
  pessoal: { nome: 'Despesas com pessoal', simples: 'Salários, encargos e pró-labore', natureza: 'despesa', secao: 'Resultado' },
  administrativas: { nome: 'Despesas administrativas', simples: 'Despesas do dia a dia (aluguel, energia, sistemas, serviços...)', natureza: 'despesa', secao: 'Resultado' },
  vendas: { nome: 'Despesas com vendas', simples: 'Comissões, marketing, fretes e taxas de venda', natureza: 'despesa', secao: 'Resultado' },
  tributos: { nome: 'Despesas tributárias (impostos e taxas)', simples: 'Taxas e impostos que não incidem sobre a venda', natureza: 'despesa', secao: 'Resultado' },
  depreciacao: { nome: 'Depreciação e amortização', simples: 'Desgaste de máquinas, veículos e equipamentos', natureza: 'despesa', secao: 'Resultado' },
  desp_financeiras: { nome: 'Despesas financeiras', simples: 'Juros, tarifas bancárias e encargos', natureza: 'despesa', secao: 'Resultado' },
  rec_financeiras: { nome: 'Receitas financeiras', simples: 'Rendimentos de aplicações e juros recebidos', natureza: 'receita', secao: 'Resultado' },
  outras_receitas: { nome: 'Outras receitas', simples: 'Outras entradas (venda de bens, recuperações...)', natureza: 'receita', secao: 'Resultado' },
  outras_despesas: { nome: 'Outras despesas', simples: 'Outras saídas não ligadas à operação', natureza: 'despesa', secao: 'Resultado' },
  ir_csll: { nome: 'IRPJ e CSLL', simples: 'Imposto de renda e contribuição social sobre o lucro', natureza: 'despesa', secao: 'Resultado' },
  ignorar: { nome: 'Não usar (encerramento / transitória)', simples: 'Não entra no relatório', natureza: 'nenhuma', secao: 'Outros' },
}

export const GRUPOS_BALANCO: Grupo[] = ['disponivel', 'clientes', 'estoques', 'tributos_recuperar', 'outros_ac', 'rlp', 'investimentos', 'imobilizado', 'intangivel', 'fornecedores', 'emprestimos_cp', 'trabalhistas', 'tributarias', 'outros_pc', 'emprestimos_lp', 'outros_pnc', 'pl']
export const GRUPOS_RESULTADO: Grupo[] = ['receita', 'deducoes', 'custos', 'pessoal', 'administrativas', 'vendas', 'tributos', 'depreciacao', 'desp_financeiras', 'rec_financeiras', 'outras_receitas', 'outras_despesas', 'ir_csll']
export const ehResultado = (g: Grupo) => GRUPOS_RESULTADO.includes(g)

const txt = (s: string) =>
  ` ${s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')} `

export interface ContaPlano {
  cls: string
  nome: string
  /** Nomes das contas "mãe" (do mais geral ao mais específico). */
  caminho: string[]
  sintetica: boolean
  grupoAuto: Grupo
  grupo: Grupo
  /** Classificação automática com pouca segurança (vale conferir). */
  duvida: boolean
}

const pai = (cls: string, todos: Set<string>) => {
  if (cls.includes('.')) {
    const ps = cls.split('.')
    for (let n = ps.length - 1; n > 0; n--) {
      const p = ps.slice(0, n).join('.')
      if (todos.has(p)) return p
    }
    return null
  }
  for (let n = cls.length - 1; n > 0; n--) if (todos.has(cls.slice(0, n))) return cls.slice(0, n)
  return null
}

/** Monta o plano (união das contas de todos os balancetes) com a classificação de cada conta analítica. */
export function montarPlano(balancetes: ContaBal[][], mapa: Record<string, Grupo>): ContaPlano[] {
  const nomes = new Map<string, string>()
  const saldoTipico = new Map<string, number>()
  const marcadaSint = new Set<string>()
  for (const b of balancetes)
    for (const k of b) {
      if (k.sint) marcadaSint.add(k.cls)
      if (!nomes.has(k.cls)) nomes.set(k.cls, k.nome)
      saldoTipico.set(k.cls, (saldoTipico.get(k.cls) ?? 0) + k.atual + (k.d - k.c))
    }
  const todos = new Set(nomes.keys())
  const lista = [...todos].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }))
  const temFilho = new Set<string>()
  for (const c of lista) {
    const p = pai(c, todos)
    if (p) temFilho.add(p)
  }
  return lista.map((cls) => {
    const caminho: string[] = []
    for (let p = pai(cls, todos); p; p = pai(p, todos)) caminho.unshift(nomes.get(p) ?? '')
    const nome = nomes.get(cls) ?? ''
    const { grupo, duvida } = classificar(cls, nome, caminho, saldoTipico.get(cls) ?? 0)
    return { cls, nome, caminho, sintetica: temFilho.has(cls) || marcadaSint.has(cls), grupoAuto: grupo, grupo: mapa[cls] ?? grupo, duvida: duvida && !mapa[cls] }
  })
}

/** Regras de classificação pelo código e pelos nomes (conta + contas mãe). */
export function classificar(cls: string, nome: string, caminho: string[], saldoTipico = 0): { grupo: Grupo; duvida: boolean } {
  const n = txt(nome)
  const p = txt([...caminho, nome].join(' '))
  const tem = (re: RegExp, s = p) => re.test(s)
  const d1 = cls.replace(/\D/g, '')[0]

  // natureza: código 1 = ativo, 2 = passivo/PL; demais pelos nomes
  let nat: 'ativo' | 'passivo' | 'resultado' =
    d1 === '1' ? 'ativo' : d1 === '2' ? 'passivo' : 'resultado'
  if (tem(/ ativo /) && !tem(/ passivo | receita| despesa| custo/)) nat = 'ativo'
  if (tem(/ passivo | patrimonio liquido /) && !tem(/ receita| despesa| custo/)) nat = 'passivo'
  if (d1 && Number(d1) >= 3 && !tem(/ ativo | passivo | patrimonio liquido /)) nat = 'resultado'

  if (nat === 'ativo') {
    const lp = tem(/ nao circulante | longo prazo | permanente /)
    if (tem(/ imobilizad| maquina| veiculo| moveis | movel | utensilio| edifica| imove| terreno| equipamento| instalac| benfeitoria| computador| deprecia/) && (lp || tem(/ deprecia| imobilizad/)))
      return { grupo: 'imobilizado', duvida: false }
    if (tem(/ intangive| software| marcas | patente| amortizac/) && lp) return { grupo: 'intangivel', duvida: false }
    if (tem(/ investimento| participac| consorcio /) && lp) return { grupo: 'investimentos', duvida: false }
    if (lp) return { grupo: 'rlp', duvida: !tem(/ realizavel /) }
    if (tem(/ caixa | banco| aplicac| disponi| numerario| equivalente| poupanca| conta movimento/)) return { grupo: 'disponivel', duvida: false }
    if (tem(/ cliente| duplicatas a receber| contas a receber| a receber de | cartao| cartoes| recebiveis| marketplace/)) return { grupo: 'clientes', duvida: false }
    if (tem(/ estoque| mercadoria| materia prima| materias primas| produtos acabados| em elaboracao| almoxarifado/)) return { grupo: 'estoques', duvida: false }
    if (tem(/ recuperar| compensar| credito de | creditos de | saldo negativo/) && tem(/ icms| pis| cofins| ipi| irrf| irpj| csll| inss| iss| tribut| imposto/)) return { grupo: 'tributos_recuperar', duvida: false }
    return { grupo: 'outros_ac', duvida: true }
  }

  if (nat === 'passivo') {
    if (tem(/ patrimonio liquido | capital social| capital subscrito| capital a integralizar| reserva| lucros acumulados| prejuizos acumulados| lucros ou prejuizos| lucros prejuizos| resultado do exercicio| ajuste de avaliacao| distribuicao de lucros| lucros a distribuir/))
      return { grupo: 'pl', duvida: false }
    const lp = tem(/ nao circulante | longo prazo | exigivel a longo/)
    if (lp) return tem(/ emprestimo| financiamento| leasing| arrendamento/) ? { grupo: 'emprestimos_lp', duvida: false } : { grupo: 'outros_pnc', duvida: !tem(/ socio| mutuo| parcelamento/) }
    if (tem(/ fornecedor/)) return { grupo: 'fornecedores', duvida: false }
    if (tem(/ emprestimo| financiamento| leasing| arrendamento| capital de giro| cheque especial| conta garantida/)) return { grupo: 'emprestimos_cp', duvida: false }
    if (tem(/ salario| ordenado| ferias| 13 | decimo terceiro| inss | fgts| trabalhist| pro labore| prolabore| rescis| sociais| sindical| folha /)) return { grupo: 'trabalhistas', duvida: false }
    if (tem(/ imposto| tribut| icms| pis | cofins| iss | issqn| irrf| csll| irpj| simples nacional| das simples| das mensal| documento de arrecadacao| parcelamento| fiscais/)) return { grupo: 'tributarias', duvida: false }
    return { grupo: 'outros_pc', duvida: true }
  }

  // resultado
  if (tem(/ apuracao do resultado| apuracao de resultado| encerramento/)) return { grupo: 'ignorar', duvida: false }
  if (tem(/ irpj| csll| imposto de renda| contribuicao social sobre o lucro| contribuicao social /) && !tem(/ retido| irrf/)) return { grupo: 'ir_csll', duvida: false }
  if (tem(/ deduc| devoluc| devolucoes de venda| abatimento| cancelamento| impostos sobre (as )?vendas| impostos incidentes| icms sobre| pis sobre| cofins sobre| iss sobre| ipi sobre| simples nacional| das simples| das mensal| documento de arrecadacao| tributos sobre (a )?receita| impostos sobre (a )?receita| impostos sobre servicos/))
    return { grupo: 'deducoes', duvida: false }
  // custo: pelo nome da conta ou das contas mãe mais próximas (um grupo "Custos e despesas" não basta)
  const proximas = txt(caminho.slice(-2).filter((c) => !/despesa/i.test(c.normalize('NFD').replace(/[̀-ͯ]/g, ''))).join(' '))
  const reCusto = / custo| cmv | cpv | csp | mercadorias vendidas| produtos vendidos| servicos prestados| custos dos/
  // "Receita de serviços prestados" é receita, não custo
  if ((reCusto.test(n) || reCusto.test(proximas)) && !tem(/ receita/)) return { grupo: 'custos', duvida: false }

  const receitaFam = tem(/ receita| faturamento| vendas de | venda de | prestacao de servico| servicos prestados/) && !tem(/ despesa| custo/)
  const despesaFam = tem(/ despesa| custo| gasto/)
  if (tem(/ receitas? financeir| rendimento| juros ativos| juros recebidos| descontos obtidos| variacao cambial ativa| variacoes monetarias ativas/)) return { grupo: 'rec_financeiras', duvida: false }
  if (tem(/ despesas? financeir| juros passivos| juros pagos| juros e multas| multas e juros| tarifa| iof | descontos concedidos| encargos financeiros| variacao cambial passiva| despesas bancarias/)) return { grupo: 'desp_financeiras', duvida: false }
  if (tem(/ deprecia| amortiza| exaust/)) return { grupo: 'depreciacao', duvida: false }

  if (receitaFam || (!despesaFam && saldoTipico < 0)) {
    if (tem(/ outras receitas| nao operac| ganho| venda de (ativo )?imobilizado| alienacao| recuperacao de despesa| reversao| indeniza/)) return { grupo: 'outras_receitas', duvida: false }
    return { grupo: 'receita', duvida: !receitaFam }
  }
  if (tem(/ outras despesas| nao operac| perda| baixa de ativo| doacao| doacoes| multas indedutive/)) return { grupo: 'outras_despesas', duvida: false }
  if (tem(/ pessoal| salario| ordenado| ferias| 13 | decimo terceiro| inss | fgts| pro labore| prolabore| vale transporte| vale refeicao| vale alimentacao| alimentacao| beneficio| encargos sociais| rescis| horas extras| gratifica| plano de saude| assistencia medica| uniforme| treinamento| estagi/))
    return { grupo: 'pessoal', duvida: false }
  if (tem(/ impostos e taxas| tributarias| tributos| taxas | taxa de| iptu| ipva| alvara| contribuicao sindical| licenca/)) return { grupo: 'tributos', duvida: false }
  if (tem(/ comerciais| com vendas| comiss| propaganda| publicidade| marketing| fretes sobre vendas| frete s vendas| fretes e carretos| marketplace| brindes| taxas de cartao| tarifas de cartao/)) return { grupo: 'vendas', duvida: false }
  return { grupo: 'administrativas', duvida: !despesaFam }
}
