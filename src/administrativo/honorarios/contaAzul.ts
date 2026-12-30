// Relatório "Visão Contas a Receber" do Conta Azul (Financeiro › Contas a receber › Exportar): uma linha por
// parcela, com CNPJ, competência, situação, valor e data do último pagamento. Dá baixa nos honorários recebidos
// e confere os que já estavam baixados no portal.
import type { Celula } from '../../tributario/importacao/xlsx'
import { dataDe } from '../../contabil/fornecedores/razao'
import { mesDe } from './calculo'
import { clientesPeloNome, nomeComparavel, type EstadoDoMes, type Ignorado, type ItemPlano, type LidoRelatorio } from './anteriores'
import type { ClienteRef } from './extrato'

const r2 = (v: number) => Math.round(v * 100) / 100
const texto = (v: Celula | undefined) => (v === null || v === undefined ? '' : String(v).trim())
const norm = (v: Celula | undefined) =>
  texto(v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
const numero = (v: Celula | undefined) => {
  if (typeof v === 'number') return v
  const t = texto(v).replace(/[R$\s]/g, '')
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t)
  return Number.isFinite(n) ? n : 0
}
const dataBr = (iso: string) => iso.split('-').reverse().join('/')
const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export interface LinhaContaAzul {
  /** Só os números do CNPJ/CPF */
  doc: string
  nome: string
  descricao: string
  /** AAAA-MM */
  mes: string
  situacao: string
  /** Lançamento avulso (ex.: Pix recebido), sem venda */
  avulso: boolean
  /** Valor devido: original menos o desconto dado no recebimento */
  devido: number
  /** Recebido do cliente, sem descontar a tarifa do boleto (com juros e multa) */
  recebido: number
  pago: string | null
}

const acharCabecalho = (celulas: Celula[][]) =>
  celulas.findIndex((r) => {
    const c = r.map(norm)
    return c.includes('nome do cliente') && c.includes('situacao') && c.includes('data do ultimo pagamento')
  })

export const ehContaAzul = (celulas: Celula[][]) => acharCabecalho(celulas) >= 0

export function lerLinhasContaAzul(celulas: Celula[][]): LinhaContaAzul[] {
  const iCab = acharCabecalho(celulas)
  if (iCab < 0) throw new Error('Não encontrei o cabeçalho do relatório Visão Contas a Receber.')
  const cab = celulas[iCab].map(norm)
  const col = (inicio: string) => cab.findIndex((c) => c.startsWith(inicio))
  const c = {
    doc: col('identificador do cliente'),
    nome: col('nome do cliente'),
    comp: col('data de competencia'),
    venc: col('data de vencimento'),
    desc: col('descricao'),
    origem: col('origem do lancamento'),
    sit: col('situacao'),
    original: col('valor original da parcela'),
    recebido: col('valor recebido da parcela'),
    juros: col('juros realizado'),
    multa: col('multa realizado'),
    desconto: col('desconto realizado'),
    pago: col('data do ultimo pagamento'),
  }
  if (c.original < 0 || c.recebido < 0 || (c.comp < 0 && c.venc < 0)) throw new Error('Faltam colunas de valor ou de competência no relatório do Conta Azul.')
  const linhas: LinhaContaAzul[] = []
  for (const r of celulas.slice(iCab + 1)) {
    const data = dataDe(r[c.comp]) ?? dataDe(r[c.venc])
    const original = numero(r[c.original])
    if (!data || !(original > 0)) continue
    const desconto = numero(r[c.desconto])
    const recebido = numero(r[c.recebido])
    const descricao = texto(r[c.desc])
    linhas.push({
      doc: texto(r[c.doc]).replace(/\D/g, ''),
      nome: texto(r[c.nome]) || descricao || 'Sem cliente no sistema',
      descricao,
      mes: mesDe(data),
      situacao: texto(r[c.sit]),
      avulso: c.origem >= 0 && norm(r[c.origem]) !== 'venda',
      devido: r2(original - desconto),
      recebido: recebido > 0 ? r2(recebido - desconto + numero(r[c.juros]) + numero(r[c.multa])) : 0,
      pago: dataDe(r[c.pago]),
    })
  }
  return linhas
}

export interface PlanoContaAzul {
  itens: ItemPlano[]
  ignorados: Ignorado[]
  /** Já recebidos no portal com data ou valor diferente do relatório */
  divergencias: number
  /** Já recebidos no portal com a mesma data e valor */
  conferidos: number
  /** Meses de cliente em aberto no sistema e no portal */
  emAberto: number
  meses: string[]
  semVinculo: LidoRelatorio['semVinculo']
}

/**
 * Compara o relatório com o controle, por cliente e mês:
 * - recebido no sistema e em aberto no portal: dá baixa com a data e o valor do relatório;
 * - já recebido no portal com data ou valor diferente: só aponta, ou corrige com `corrigir`;
 * - em aberto ou perdido no sistema: não mexe (aponta se no portal constar recebido).
 */
export function conciliarContaAzul(
  linhas: LinhaContaAzul[],
  clientes: ClienteRef[],
  estado: EstadoDoMes,
  { corrigir = false, vinculos = {} }: { corrigir?: boolean; vinculos?: Record<string, string> } = {},
): PlanoContaAzul {
  const itens: ItemPlano[] = []
  const ignorados: Ignorado[] = []
  const semVinculo = new Map<string, LidoRelatorio['semVinculo'][number]>()
  let divergencias = 0
  let conferidos = 0
  let emAberto = 0

  const porId = new Map(clientes.map((c) => [c.id, c]))
  const porDoc = new Map<string, ClienteRef>()
  // Mesmo CNPJ em dois cadastros: vale o ativo
  for (const c of clientes) {
    const d = (c.cnpj ?? '').replace(/\D/g, '')
    if (d && (!porDoc.has(d) || porDoc.get(d)!.status === 'encerrado')) porDoc.set(d, c)
  }
  const semCnpj = clientes.filter((c) => !c.cnpj)

  const grupos = new Map<string, { cli: ClienteRef; mes: string; linhas: LinhaContaAzul[] }>()
  for (const l of linhas) {
    let cli = l.doc ? porDoc.get(l.doc) : undefined
    if (!cli) {
      const chave = nomeComparavel(l.nome)
      const vinculado = vinculos[chave] ? porId.get(vinculos[chave]) : undefined
      // Com CNPJ no relatório, o nome só vale para cliente sem CNPJ na Base (não confunde matriz e filial)
      const pelos = clientesPeloNome(l.nome, l.doc ? semCnpj : clientes)
      cli = vinculado ?? (pelos.length === 1 ? pelos[0] : undefined)
      if (vinculado || !cli) semVinculo.set(l.nome, { nome: l.nome, opcoes: pelos.length > 1 ? pelos : [], vinculado: !!vinculado })
    }
    if (!cli) {
      ignorados.push({ clienteId: null, nome: l.nome, mes: l.mes, valor: l.recebido || l.devido, ref: l.descricao, motivo: 'Cliente não encontrado na Base: vincule acima, se for honorário' })
      continue
    }
    const k = `${cli.id}|${l.mes}`
    const g = grupos.get(k) ?? { cli, mes: l.mes, linhas: [] }
    g.linhas.push(l)
    grupos.set(k, g)
  }

  for (const { cli, mes, linhas: todas } of grupos.values()) {
    const fora = (valor: number, ref: string, motivo: string) =>
      ignorados.push({ clienteId: cli.id, nome: cli.razao_social, mes, valor: r2(valor), ref, motivo })
    // O mesmo Pix aparece como lançamento avulso e como baixa da venda: conta uma vez só
    const vendas = todas.filter((l) => !l.avulso)
    const usadas = new Set<LinhaContaAzul>()
    const validas = todas.filter((l) => {
      if (!l.avulso) return true
      const v = vendas.find((x) => !usadas.has(x) && x.recebido > 0 && x.pago === l.pago && Math.abs(x.recebido - l.recebido) < 0.01)
      if (!v) return true
      usadas.add(v)
      fora(l.recebido, l.descricao, `Mesmo recebimento de ${v.descricao || 'outra linha'} (repetido no sistema)`)
      return false
    })
    const refs = validas.map((l) => l.descricao || l.nome)
    const ref = refs.join(', ')
    const pagas = validas.filter((l) => l.recebido > 0 && l.pago)
    const recebido = r2(pagas.reduce((s, l) => s + l.recebido, 0))
    const devido = r2(validas.filter((l) => l.recebido > 0 || !/perdid|desconsiderad|cancelad/i.test(l.situacao)).reduce((s, l) => s + l.devido, 0))
    const e = estado(cli.id, mes)

    if (!pagas.length) {
      const sit = validas.map((l) => l.situacao).filter(Boolean).join(', ')
      if (e.recebidoEm) fora(e.recebido, ref, `${sit} no sistema, mas recebido no portal em ${dataBr(e.recebidoEm)} (${moeda(e.recebido)}): confira`)
      else if (!devido) fora(validas.reduce((s, l) => s + l.devido, 0), ref, `${sit} no sistema: não dá baixa`)
      else emAberto++
      continue
    }
    if (e.motivo) {
      fora(recebido, ref, e.motivo === 'Cliente inativo' ? 'Cliente inativo sem data da baixa: informe a data na Base de Clientes e importe de novo' : e.motivo)
      continue
    }
    const recebidoEm = pagas.map((l) => l.pago!).sort().at(-1)!
    if (e.recebido > 0) {
      if (e.recebidoEm === recebidoEm && Math.abs(e.recebido - recebido) < 0.01) {
        conferidos++
        continue
      }
      divergencias++
      if (!corrigir) {
        fora(
          recebido,
          ref,
          `Já recebido no portal ${e.recebidoEm ? `em ${dataBr(e.recebidoEm)}` : 'pelo caução'} (${moeda(e.recebido)}); no sistema, ${dataBr(recebidoEm)} (${moeda(recebido)})`,
        )
        continue
      }
    }
    itens.push({
      clienteId: cli.id,
      mes,
      base: e.base,
      faturado: devido,
      // Só mexe no valor do mês se for diferente do que está no controle
      ...(Math.abs(e.valor - devido) < 0.01 ? {} : { valorAjustado: e.base !== null && Math.abs(e.base - devido) < 0.01 ? null : devido }),
      valor: devido,
      recebido,
      valorRecebido: recebido,
      recebidoEm,
      refs,
    })
  }
  const nome = (id: string) => porId.get(id)?.razao_social ?? id
  return {
    itens: itens.sort((a, b) => a.mes.localeCompare(b.mes) || nome(a.clienteId).localeCompare(nome(b.clienteId))),
    ignorados,
    divergencias,
    conferidos,
    emAberto,
    meses: [...new Set(linhas.map((l) => l.mes))].sort(),
    semVinculo: [...semVinculo.values()].sort((a, b) => a.nome.localeCompare(b.nome)),
  }
}
