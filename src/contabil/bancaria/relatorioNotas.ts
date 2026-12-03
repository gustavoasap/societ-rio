// Leitura dos relatórios de notas para a baixa no extrato.
// Aceita o relatório "uma linha por nota" (serviços tomados/prestados, contas a pagar/receber) e o detalhado
// "uma linha por item" (Registro de Entradas/Saídas – Detalhado): os itens da mesma nota são somados.
// Valor da nota = itens − desconto + frete + seguro + outras despesas + IPI + ICMS ST + FCP ST (layout por item)
// ou o valor contábil / total (layout por nota). Líquido = valor − retenções (PIS, COFINS, CSLL, IRRF, INSS retidos).
// O ISSQN fica guardado à parte: o extrato pode trazer o valor com ou sem a retenção do ISS.
// CFOPs sem valor a pagar/receber (remessas, retornos, transferências, devoluções, simples faturamento...) são ignorados.
import { nfNum, r2 } from '../fornecedores/conciliacao'
import { dataBR, numeroBR } from './extrato'
import { semAcento } from './plano'
import type { TipoNota } from './tipos'

export interface MapaNotas {
  cabecalho: number
  numero: number
  data: number
  vencimento: number
  cnpj: number
  nome: number
  valor: number
  liquido: number
  /** Relatório com uma linha por item (soma os itens da mesma nota). */
  itens: boolean
  desconto: number
  /** Frete, seguro, outras despesas, IPI, ICMS ST, FCP ST (layout por item). */
  acrescimos: number[]
  /** PIS, COFINS, CSLL, IRRF e INSS retidos. */
  retencoes: number[]
  iss: number
  cfop: number
}

export interface NotaLida {
  tipo: TipoNota
  numero: string
  data: string
  vencimento: string | null
  cnpj: string
  nome: string
  valor: number
  valor_liquido: number
  /** ISSQN da nota (o pagamento pode vir líquido dele, quando retido). */
  iss: number
  chave: string
}

const digitos = (s: string) => (s ?? '').replace(/\D/g, '')

function cpfValido(c: string) {
  if (!/^\d{11}$/.test(c) || /^(\d)\1+$/.test(c)) return false
  const dv = (n: number) => {
    let s = 0
    for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i)
    const r = (s * 10) % 11
    return r === 10 ? 0 : r
  }
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10])
}

function cnpjValido(c: string) {
  if (!/^\d{14}$/.test(c) || /^(\d)\1+$/.test(c)) return false
  const dv = (n: number) => {
    const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    const s = pesos.reduce((t, p, i) => t + p * Number(c[i]), 0)
    const r = s % 11
    return r < 2 ? 0 : 11 - r
  }
  return dv(12) === Number(c[12]) && dv(13) === Number(c[13])
}

/** CNPJ/CPF só com dígitos; CPF completado com zeros até 14 (00004952012603) volta a ter 11 dígitos. */
export function normalizarDocumento(v: string) {
  const d = digitos(v)
  if (d.length === 14 && d.startsWith('000') && !cnpjValido(d) && cpfValido(d.slice(3))) return d.slice(3)
  if (d.length === 13 && cnpjValido(`0${d}`)) return `0${d}`
  if (d.length < 11 && d.length >= 9 && cpfValido(d.padStart(11, '0'))) return d.padStart(11, '0')
  return d
}

/** Número da célula: no .xlsx vem com ponto decimal ("26.71", "0.125"); no CSV, no formato brasileiro ("1.234,56"). */
export function numeroCelula(v: string): number | null {
  const t = (v ?? '').toString().trim()
  if (/^-?\d+\.\d+(e-?\d+)?$/i.test(t) && !/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(t)) return Number(t)
  if (/^-?\d+(e-?\d+)?$/i.test(t)) return Number(t)
  return numeroBR(t)
}

/**
 * CFOP com valor a pagar/receber: compras e vendas (x101–x139, x401–x407), energia (x251–x258), comunicação e transporte
 * (x301–x360), combustíveis (x650–x662), ativo imobilizado (x551), material de uso e consumo comprado (1/2/3.556),
 * serviços com ISS (x933) e simples faturamento (x922). Os demais (remessas, retornos, transferências, devoluções,
 * lançamentos de cupom fiscal...) não geram pagamento nem recebimento.
 */
export function cfopFinanceiro(cfop: string) {
  const c = digitos(cfop)
  if (c.length !== 4) return true
  const x = Number(c.slice(1))
  const entrada = '123'.includes(c[0])
  return (
    (x >= 101 && x <= 139) ||
    (x >= 401 && x <= 407) ||
    (x >= 251 && x <= 258) ||
    (x >= 301 && x <= 360) ||
    (x >= 650 && x <= 662) ||
    x === 551 ||
    (x === 556 && entrada) ||
    x === 933 ||
    x === 922
  )
}

const h = (s: string) =>
  semAcento(s ?? '')
    .replace(/\s+/g, ' ')
    .replace(/[\s.:]+$/, '')
    .trim()

export function detectarMapaNotas(linhas: string[][]): MapaNotas {
  const m: MapaNotas = { cabecalho: -1, numero: -1, data: -1, vencimento: -1, cnpj: -1, nome: -1, valor: -1, liquido: -1, itens: false, desconto: -1, acrescimos: [], retencoes: [], iss: -1, cfop: -1 }
  const cab = linhas.slice(0, 40).findIndex((l) => {
    const c = l.map(h)
    return c.some((x) => /valor|total|vlr|^vr\b|contabil/.test(x)) && c.some((x) => /nota|numero|^n[o°º.]|^nf|document|razao|nome|fornecedor|prestador|tomador|cliente/.test(x))
  })
  if (cab < 0) return m
  m.cabecalho = cab
  const c = linhas[cab].map(h)
  const usados = new Set<number>()
  const achar = (...res: RegExp[]) => {
    for (const re of res) {
      const i = c.findIndex((x, k) => x && !usados.has(k) && re.test(x))
      if (i >= 0) {
        usados.add(i)
        return i
      }
    }
    return -1
  }
  const todos = (re: RegExp, nao?: RegExp) => {
    const r: number[] = []
    c.forEach((x, k) => {
      if (x && !usados.has(k) && re.test(x) && !nao?.test(x)) {
        usados.add(k)
        r.push(k)
      }
    })
    return r
  }
  m.itens = c.some((x) => /nome (do )?produto|ncm|^quantidade$|^qtd|ean|^unid/.test(x))
  m.cfop = achar(/^cfop$/)
  m.cnpj = achar(/cnpj|cpf/, /inscri.*federal/)
  m.liquido = achar(/liquid/)
  m.vencimento = achar(/venc/)
  m.data = achar(/emiss/, /^data$|^dt\.? ?(emiss|escritur|entrada|saida|doc|lanc)/, /^data|^dt\b/)
  m.numero = achar(
    /^(n[o°º]?\.? ?(da )?(nota|nf|nfs-?e|documento|doc)|numero( da)? (nota|nf|nfs-?e|documento)|nota fiscal|nf-?e|nfs-?e)$/,
    /^(numero|nota|nf|n[o°º]|num|documento|doc|nro)$/,
  )
  m.nome = achar(/^(nome|razao social)\b(?!.*produto)/, /fornecedor|prestador|tomador|emitente|destinat|cliente|participante|favorecido/)
  if (m.nome >= 0 && /municip|^uf\b|inscri|cidade/.test(c[m.nome])) {
    usados.delete(m.nome)
    m.nome = -1
  }
  m.valor = achar(
    /^(vr|vl|vlr|valor)\.? ?contabil$/,
    /^(vr|vl|vlr|valor)\.? ?total( da nota| do documento| nf| da nf)?$/,
    /^valor (dos? )?servicos?$/,
    /^(vr|vl|vlr|valor)\.? ?total( do)? item$/,
    /^total( da nota)?$/,
    /^valor$/,
  )
  // tributos retidos (não confundir com ICMS ST retido / FCP retido)
  m.retencoes = todos(/retid|^(inss|irrf|csll|ir|pis|cofins) ?ret/, /icms|\bst\b|fcp|\bbc\b|base/)
  if (!m.itens) m.retencoes.push(...todos(/^(vr\.? ?)?(inss|irrf|csll)$/))
  m.iss = achar(/^(vr\.? ?)?(issqn|iss)( retido)?$/)
  if (m.itens) {
    m.desconto = achar(/^(vr\.? ?)?desconto$/)
    m.acrescimos = todos(/^(vr\.? ?)?(frete|seguro|outras desp(esas)?( acessorias)?|ipi|icms st|fcp st)$/)
  }
  return m
}

export const chaveNota = (n: Omit<NotaLida, 'chave'>) =>
  [n.tipo, nfNum(n.numero) || n.numero.trim(), n.cnpj || semAcento(n.nome), n.valor_liquido.toFixed(2), n.vencimento ?? ''].join('|')

export function lerNotas(linhas: string[][], mapa: MapaNotas, tipo: TipoNota) {
  const avisos: string[] = []
  const notas: NotaLida[] = []
  if (mapa.valor < 0 || mapa.data < 0 || (mapa.nome < 0 && mapa.cnpj < 0)) {
    return { notas, avisos: ['Não encontrei as colunas de data, valor e fornecedor/cliente (nome ou CNPJ). Ajuste as colunas abaixo.'] }
  }
  const num = (l: string[], i: number) => (i >= 0 ? (numeroCelula(l[i] ?? '') ?? 0) : 0)
  const txt = (l: string[], i: number) => (i >= 0 ? (l[i] ?? '').toString().trim() : '')
  const grupos = new Map<string, Omit<NotaLida, 'chave'> & { linhas: number }>()
  const ordem: string[] = []
  const foraCfop = new Map<string, number>()
  let ignoradas = 0
  for (const l of linhas.slice(mapa.cabecalho + 1)) {
    const data = dataBR(txt(l, mapa.data), true)
    const nome = txt(l, mapa.nome).replace(/\s+/g, ' ').toUpperCase().slice(0, 150)
    const cnpj = normalizarDocumento(txt(l, mapa.cnpj))
    const bruto = num(l, mapa.valor)
    if (!data || !bruto || (!nome && !cnpj)) {
      if (l.some((x) => (x ?? '').toString().trim())) ignoradas++
      continue
    }
    const numero = txt(l, mapa.numero).replace(/\.0+$/, '')
    const cfop = txt(l, mapa.cfop)
    const k = mapa.itens ? [numero, cnpj || nome].join('|') : `${ordem.length}`
    if (mapa.cfop >= 0 && cfop && !cfopFinanceiro(cfop)) {
      foraCfop.set(digitos(cfop), (foraCfop.get(digitos(cfop)) ?? 0) + 1)
      continue
    }
    const valor = mapa.itens ? bruto - num(l, mapa.desconto) + mapa.acrescimos.reduce((s, i) => s + num(l, i), 0) : bruto
    const ret = mapa.retencoes.reduce((s, i) => s + num(l, i), 0)
    const liq = mapa.liquido >= 0 ? num(l, mapa.liquido) : 0
    const g = grupos.get(k)
    if (g) {
      g.valor += valor
      g.valor_liquido += liq > 0 ? liq : valor - ret
      g.iss += num(l, mapa.iss)
      g.linhas++
    } else {
      ordem.push(k)
      grupos.set(k, {
        tipo,
        numero,
        data,
        vencimento: mapa.vencimento >= 0 ? dataBR(txt(l, mapa.vencimento), true) : null,
        cnpj,
        nome,
        valor,
        valor_liquido: liq > 0 ? liq : valor - ret,
        iss: num(l, mapa.iss),
        linhas: 1,
      })
    }
  }
  const vistos = new Set<string>()
  for (const k of ordem) {
    const { linhas: _n, ...g } = grupos.get(k)!
    const nota = { ...g, valor: r2(g.valor), valor_liquido: r2(g.valor_liquido), iss: r2(g.iss) }
    if (nota.valor <= 0.005) continue
    let chave = chaveNota(nota)
    // mesma nota e mesmo valor repetidos no arquivo (ex.: duas parcelas iguais sem vencimento)
    for (let i = 2; vistos.has(chave); i++) chave = `${chaveNota(nota)}|${i}`
    vistos.add(chave)
    notas.push({ ...nota, chave })
  }
  const cab = linhas[mapa.cabecalho] ?? []
  const nomes = (is: number[]) => is.map((i) => (cab[i] ?? '').trim()).filter(Boolean).join(', ')
  if (mapa.itens) avisos.push(`Relatório por item: ${notas.length} nota(s) montada(s) somando os itens (valor = itens − desconto + frete, seguro, outras despesas, IPI e ICMS ST).`)
  if (foraCfop.size) {
    const lista = [...foraCfop.entries()].sort((a, b) => b[1] - a[1]).map(([c, q]) => `${c} (${q})`)
    avisos.push(`Itens com CFOP sem pagamento/recebimento ficaram de fora (remessas, retornos, transferências, devoluções): ${lista.join(', ')}.`)
  }
  if (mapa.itens && mapa.acrescimos.length) avisos.push(`Somados ao valor dos itens: ${nomes(mapa.acrescimos)}${mapa.desconto >= 0 ? `; descontado: ${nomes([mapa.desconto])}` : ''}.`)
  if (mapa.retencoes.length && mapa.liquido < 0) avisos.push(`Valor líquido = valor da nota − retenções (${nomes(mapa.retencoes)}).${mapa.iss >= 0 ? ' O ISSQN fica à parte: a busca aceita o pagamento com ou sem ele.' : ''}`)
  if (ignoradas) avisos.push(`${ignoradas} linha(s) sem data, valor ou fornecedor/cliente foram ignoradas (títulos, totais, subtítulos...).`)
  if (!mapa.retencoes.length && mapa.liquido < 0 && (tipo === 'servico_tomado' || tipo === 'servico_prestado'))
    avisos.push('Sem colunas de retenção nem de valor líquido: vou procurar no extrato o valor total da nota.')
  return { notas, avisos }
}
