// Importação das condições (plano do parceiro ou sem cobertura) por planilha: CNPJ, Parceiro e Plano.
import { normalizar } from './extrato'
import type { ClienteHon, CondicaoCliente, PlanoParceiro } from './calculo'

export const COLUNAS_MODELO = ['CNPJ', 'Parceiro', 'Plano'] as const

export type NivelCond = 'ok' | 'advertencia' | 'erro'

export interface LinhaCond {
  linha: number
  cnpj: string
  parceiroTexto: string
  planoTexto: string
  cliente: ClienteHon | null
  parceiroId: string | null
  /** null = sem cobertura (caução) */
  plano: PlanoParceiro | null
  semCobertura: boolean
  /** Cliente sem parceiro na Base: o parceiro da planilha é gravado na Base */
  gravarParceiro: boolean
  /** A condição já é a mesma: nada muda */
  semMudanca: boolean
  nivel: NivelCond
  motivos: string[]
}

const SEM_COBERTURA = /^(SEM (COBERTURA|PLANO|ISENCAO)|NENHUM|CAUCAO|0|0 MES(ES)?)$/

/** CNPJ só com números; o Excel come os zeros à esquerda quando a coluna é número. */
export function cnpjDigitos(v: string) {
  const d = (v ?? '').replace(/\.0+$/, '').replace(/\D/g, '')
  return d.length >= 12 && d.length < 14 ? d.padStart(14, '0') : d
}

const mesesDoTexto = (t: string) => {
  const m = normalizar(t).match(/^(\d{1,3})( MES(ES)?)?$/) ?? normalizar(t).match(/(\d{1,3}) MES(ES)?/)
  return m ? Number(m[1]) : null
}

export function analisarCondicoes(
  linhas: string[][],
  clientes: ClienteHon[],
  parceiros: { id: string; nome: string }[],
  planos: PlanoParceiro[],
  condicoes: CondicaoCliente[],
): LinhaCond[] {
  if (!linhas.length) return []
  // Cabeçalho: procura as colunas pelo nome; sem cabeçalho reconhecível, usa a ordem CNPJ, Parceiro, Plano
  const cab = linhas[0].map((c) => normalizar(c ?? ''))
  const idx = (re: RegExp, padrao: number) => {
    const i = cab.findIndex((c) => re.test(c))
    return i >= 0 ? i : padrao
  }
  const temCab = cab.some((c) => /CNPJ|PARCEIRO|PLANO/.test(c))
  const iCnpj = idx(/CNPJ/, 0)
  const iPar = idx(/PARCEIRO/, 1)
  const iPlano = idx(/PLANO|CONDICAO|ISENCAO/, 2)
  const porCnpj = new Map(clientes.filter((c) => c.cnpj).map((c) => [c.cnpj!.replace(/\D/g, ''), c]))
  const condAtual = new Map(condicoes.map((c) => [c.cliente_id, c.plano_id]))
  const nomesPar = parceiros.map((p) => ({ ...p, n: normalizar(p.nome) }))
  const vistos = new Map<string, number>()

  const r: LinhaCond[] = []
  linhas.slice(temCab ? 1 : 0).forEach((ls, k) => {
    const linha = k + (temCab ? 2 : 1)
    const cnpj = cnpjDigitos(ls[iCnpj] ?? '')
    const parceiroTexto = (ls[iPar] ?? '').trim()
    const planoTexto = (ls[iPlano] ?? '').trim()
    if (!cnpj && !parceiroTexto && !planoTexto) return
    const motivos: string[] = []
    let nivel: NivelCond = 'ok'
    const erro = (m: string) => {
      motivos.push(m)
      nivel = 'erro'
    }
    const adv = (m: string) => {
      motivos.push(m)
      if (nivel === 'ok') nivel = 'advertencia'
    }
    const item: LinhaCond = {
      linha,
      cnpj,
      parceiroTexto,
      planoTexto,
      cliente: null,
      parceiroId: null,
      plano: null,
      semCobertura: false,
      gravarParceiro: false,
      semMudanca: false,
      nivel,
      motivos,
    }

    const cliente = cnpj.length === 14 ? (porCnpj.get(cnpj) ?? null) : null
    if (cnpj.length !== 14) erro('CNPJ inválido (precisa de 14 números)')
    else if (!cliente) erro('CNPJ não encontrado na Base de Clientes')
    else if (cliente.status === 'encerrado') erro('Cliente encerrado')
    item.cliente = cliente

    const semCob = !planoTexto ? false : SEM_COBERTURA.test(normalizar(planoTexto))
    if (!planoTexto) erro('Plano não informado (use o nome do plano, o número de meses ou "Sem cobertura")')

    // Parceiro: nome igual ou contido (ex.: "Way" acha "Way Group")
    let parceiroId: string | null = null
    if (parceiroTexto) {
      const t = normalizar(parceiroTexto)
      const achados = nomesPar.filter((p) => p.n === t)
      const parecidos = achados.length ? achados : nomesPar.filter((p) => p.n.includes(t) || t.includes(p.n))
      if (parecidos.length === 1) parceiroId = parecidos[0].id
      else if (!semCob) erro(parecidos.length ? `Parceiro "${parceiroTexto}" é ambíguo` : `Parceiro "${parceiroTexto}" não cadastrado`)
    } else if (!semCob && planoTexto) {
      parceiroId = cliente?.parceiro_id ?? null
      if (!parceiroId) erro('Parceiro não informado e o cliente não tem parceiro na Base')
    }
    item.parceiroId = parceiroId

    if (semCob) item.semCobertura = true
    else if (planoTexto && parceiroId) {
      const doParceiro = planos.filter((p) => p.parceiro_id === parceiroId)
      const t = normalizar(planoTexto)
      const n = mesesDoTexto(planoTexto)
      const nomeP = parceiros.find((p) => p.id === parceiroId)?.nome
      // Pelo nome; senão pelo número de meses, desde que só um plano (ativo) do parceiro tenha esses meses
      const porMeses = n === null ? [] : doParceiro.filter((p) => p.meses === n && p.ativo).length ? doParceiro.filter((p) => p.meses === n && p.ativo) : doParceiro.filter((p) => p.meses === n)
      const plano = doParceiro.find((p) => normalizar(p.nome) === t) ?? (porMeses.length === 1 ? porMeses[0] : undefined)
      if (!plano && porMeses.length > 1)
        erro(`${nomeP} tem ${porMeses.length} planos de ${n} meses (${porMeses.map((p) => p.nome).join(', ')}): informe o nome do plano`)
      else if (!plano) erro(`Plano "${planoTexto}" não cadastrado para ${nomeP}`)
      else {
        item.plano = plano
        if (!plano.ativo) adv('Plano desativado')
      }
      if (cliente && cliente.parceiro_id && cliente.parceiro_id !== parceiroId)
        erro(`Na Base de Clientes o parceiro é ${parceiros.find((p) => p.id === cliente.parceiro_id)?.nome ?? 'outro'}`)
      else if (cliente && !cliente.parceiro_id) {
        item.gravarParceiro = true
        adv(`Cliente sem parceiro na Base: ${nomeP} será gravado como parceiro`)
      }
    }

    if (cliente) {
      const ant = vistos.get(cliente.id)
      if (ant) adv(`CNPJ repetido (linha ${ant}): vale a última`)
      vistos.set(cliente.id, linha)
      if (!cliente.data_abertura) adv('Sem data de abertura: a regra só é aplicada depois de informá-la')
      const novo = item.semCobertura ? null : (item.plano?.id ?? undefined)
      if (novo !== undefined && condAtual.has(cliente.id) && condAtual.get(cliente.id) === novo && !item.gravarParceiro) item.semMudanca = true
      else if (novo !== undefined && condAtual.has(cliente.id)) adv('Substitui a condição atual')
    }
    item.nivel = nivel
    r.push(item)
  })
  // CNPJ repetido: só a última linha é importada
  const ultima = new Map<string, number>()
  for (const i of r) if (i.cliente) ultima.set(i.cliente.id, i.linha)
  for (const i of r)
    if (i.cliente && ultima.get(i.cliente.id) !== i.linha && i.nivel !== 'erro') {
      i.nivel = 'erro'
      i.motivos.push(`Substituída pela linha ${ultima.get(i.cliente.id)}`)
    }
  return r
}
