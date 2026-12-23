// Leitura de extrato bancário (OFX ou CSV) e sugestão automática de qual honorário cada crédito paga.
import type { Linha } from './calculo'

export interface Lancamento {
  /** Identificação única do lançamento (FITID do OFX ou data+valor+descrição) */
  id: string
  data: string
  valor: number
  descricao: string
}

const tag = (bloco: string, nome: string) => {
  const m = bloco.match(new RegExp(`<${nome}>([^<\\r\\n]*)`, 'i'))
  return m ? m[1].trim() : ''
}

/** OFX (padrão dos bancos brasileiros): um <STMTTRN> por lançamento. */
export function lerOfx(texto: string): Lancamento[] {
  const conta = tag(texto, 'ACCTID')
  return texto
    .split(/<STMTTRN>/i)
    .slice(1)
    .map((b) => {
      const dt = tag(b, 'DTPOSTED').replace(/\D/g, '').slice(0, 8)
      const valor = Number(tag(b, 'TRNAMT').replace(',', '.'))
      const descricao = [tag(b, 'NAME'), tag(b, 'MEMO')].filter(Boolean).join(' - ')
      const data = dt.length === 8 ? `${dt.slice(0, 4)}-${dt.slice(4, 6)}-${dt.slice(6)}` : ''
      const fitid = tag(b, 'FITID')
      return { id: fitid ? `ofx:${conta}:${fitid}` : `ofx:${data}|${valor}|${descricao}`, data, valor, descricao }
    })
    .filter((l) => l.data && Number.isFinite(l.valor))
}

function numeroBR(v: string) {
  let t = v.replace(/[R$\s]/g, '')
  let neg = false
  if (/^\(.*\)$/.test(t)) {
    neg = true
    t = t.slice(1, -1)
  }
  if (/[CD]$/i.test(t)) {
    neg = /D$/i.test(t)
    t = t.slice(0, -1)
  }
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.')
  const n = Number(t)
  return Number.isFinite(n) && t !== '' ? (neg ? -Math.abs(n) : n) : null
}

function dataBR(v: string) {
  const t = v.trim()
  const br = t.match(/^(\d{2})\/(\d{2})\/(\d{2,4})/)
  if (br) return `${br[3].length === 2 ? `20${br[3]}` : br[3]}-${br[2]}-${br[1]}`
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : null
}

function dividir(linha: string, sep: string) {
  const r: string[] = []
  let cur = ''
  let aspas = false
  for (const ch of linha) {
    if (ch === '"') aspas = !aspas
    else if (ch === sep && !aspas) {
      r.push(cur)
      cur = ''
    } else cur += ch
  }
  r.push(cur)
  return r.map((x) => x.trim())
}

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** CSV exportado do banco: procura as colunas de data, descrição e valor (ou crédito/débito). */
export function lerCsv(texto: string): Lancamento[] {
  const linhas = texto.split(/\r?\n/).filter((l) => l.trim())
  if (!linhas.length) return []
  const sep = [';', '\t', ','].find((s) => linhas.slice(0, 15).some((l) => l.split(s).length >= 3)) ?? ';'
  const iCab = linhas.findIndex((l) => {
    const c = dividir(semAcento(l), sep)
    return c.some((x) => x.startsWith('data')) && c.some((x) => /valor|credito|entrada/.test(x))
  })
  if (iCab < 0) return []
  const cab = dividir(semAcento(linhas[iCab]), sep)
  const iData = cab.findIndex((x) => x.startsWith('data'))
  const iDesc = cab.findIndex((x) => /descri|historico|lancamento|detalhe|memo/.test(x))
  const iCred = cab.findIndex((x) => /credito|entrada/.test(x))
  const iValor = cab.findIndex((x) => /^valor/.test(x))
  const iDoc = cab.findIndex((x) => /documento|identifica/.test(x))
  return linhas
    .slice(iCab + 1)
    .map((l) => {
      const c = dividir(l, sep)
      const data = dataBR(c[iData] ?? '')
      const valor = numeroBR((iCred >= 0 && c[iCred] ? c[iCred] : c[iValor]) ?? '')
      const descricao = [iDesc >= 0 ? c[iDesc] : '', iDoc >= 0 ? c[iDoc] : ''].filter(Boolean).join(' - ')
      return data && valor !== null ? { id: `csv:${data}|${valor}|${descricao}`, data, valor, descricao } : null
    })
    .filter((l): l is Lancamento => !!l)
}

export function lerExtrato(nome: string, texto: string) {
  return /\.ofx$/i.test(nome) || /<OFX>/i.test(texto) ? lerOfx(texto) : lerCsv(texto)
}

/** Lê o arquivo como UTF-8; se não for, como Windows-1252 (padrão de muitos bancos). */
export function decodificar(buf: ArrayBuffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    return new TextDecoder('windows-1252').decode(buf)
  }
}

// Palavras que aparecem em muitos nomes e não identificam ninguém
const GENERICAS = new Set(
  'LTDA ME EPP EIRELI SA SLU SS MEI COMERCIO COMERCIAL SERVICOS SERVICO VENDAS ONLINE DIGITAL DIGITAIS ECOMMERCE COMMERCE STORE SHOP LOJA NEGOCIOS GROUP GRUPO ADMINISTRACAO IMPORTACAO EXPORTACAO PRODUTOS DE DA DO DAS DOS E EM PIX TED DOC TRANSF TRANSFERENCIA RECEBIDO RECEBIDA RECEBIMENTO CREDITO PAGAMENTO'.split(
    ' ',
  ),
)

export const normalizar = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()

const palavras = (s: string) => normalizar(s).split(' ').filter(Boolean)

/** O nome aparece na descrição? Empresa: todas as palavras que identificam; pessoa: primeiro e último nome. */
export function nomeNaDescricao(nome: string | null, descricao: string, pessoa = false) {
  if (!nome) return false
  const desc = new Set(palavras(descricao))
  const p = palavras(nome).filter((x) => x.length >= 3 && !GENERICAS.has(x))
  if (!p.length) return false
  if (pessoa) return p.length >= 2 && desc.has(p[0]) && desc.has(p[p.length - 1])
  return p.every((x) => desc.has(x))
}

export function cnpjNaDescricao(cnpj: string | null, descricao: string) {
  return !!cnpj && cnpj.length === 14 && descricao.replace(/\D/g, '').includes(cnpj)
}

export type Confianca = 'alta' | 'media' | 'baixa'
export type Nivel = 'ok' | 'erro' | 'advertencia' | 'info'

export interface ClienteRef {
  id: string
  codigo: number
  razao_social: string
  nome_fantasia: string | null
  cnpj: string | null
  responsavel: string | null
  status: string
}

export interface Sugestao {
  lancamento: Lancamento
  /** Cliente identificado na descrição (inclusive inativo) */
  cliente: ClienteRef | null
  /** chaveMensal do honorário sugerido */
  chave: string | null
  confianca: Confianca | null
  nivel: Nivel
  motivo: string
  /** Crédito veio com a tarifa do boleto descontada (o honorário é dado como recebido integralmente) */
  tarifa: number
}

const chaveDe = (l: Linha) => `${l.cliente.id}|${l.competencia}`

/** Cliente citado na descrição do crédito: CNPJ primeiro, depois razão social, nome fantasia e responsável. */
export function identificarCliente(descricao: string, clientes: ClienteRef[]): ClienteRef | null {
  return (
    clientes.find((c) => cnpjNaDescricao(c.cnpj, descricao)) ??
    clientes.find((c) => nomeNaDescricao(c.razao_social, descricao)) ??
    clientes.find((c) => nomeNaDescricao(c.nome_fantasia, descricao)) ??
    clientes.find((c) => nomeNaDescricao(c.responsavel, descricao, true)) ??
    null
  )
}

/**
 * Conciliação do extrato: para cada crédito, identifica o cliente e o honorário em aberto que ele paga.
 * - ok: cliente e valor conferem com um honorário em aberto
 * - advertência: valor diferente, cliente sem honorário em aberto, pagador só sugerido pelo valor ou não encontrado
 * - erro: cliente inativo ou sem honorário cadastrado
 */
export function sugerir(
  lancamentos: Lancamento[],
  abertos: Linha[],
  usados: Set<string>,
  clientes: ClienteRef[] = [],
  comHonorario?: Set<string>,
  tarifaBoleto = 0,
): Sugestao[] {
  const reservados = new Set<string>()
  const ord = [...abertos].sort((a, b) => a.competencia.localeCompare(b.competencia))
  const igual = (a: number, b: number) => Math.abs(a - b) < 0.005
  // Valor do crédito confere com o honorário em aberto: exato ou com a tarifa do boleto descontada
  const confere = (aberto: number, credito: number) => igual(aberto, credito) || (tarifaBoleto > 0 && igual(aberto - tarifaBoleto, credito))
  const tarifaDe = (aberto: number, credito: number) => (igual(aberto, credito) ? 0 : tarifaBoleto)
  const todos = clientes.length ? clientes : [...new Map(abertos.map((l) => [l.cliente.id, { ...l.cliente } as ClienteRef])).values()]
  return lancamentos.map((lanc): Sugestao => {
    const base = { lancamento: lanc, cliente: null, chave: null, confianca: null, tarifa: 0 }
    if (lanc.valor <= 0) return { ...base, nivel: 'info', motivo: 'Débito' }
    if (usados.has(lanc.id)) return { ...base, nivel: 'info', motivo: 'Já importado antes' }
    const livres = ord.filter((l) => !reservados.has(chaveDe(l)))
    const cli = identificarCliente(lanc.descricao, todos)
    const fim = (s: Omit<Sugestao, 'lancamento' | 'tarifa'> & { tarifa?: number }): Sugestao => {
      if (s.chave) reservados.add(s.chave)
      return { lancamento: lanc, tarifa: 0, ...s }
    }
    if (cli) {
      // Inativo com honorário em aberto até o mês da baixa segue a conciliação normal
      if (cli.status === 'encerrado' && !livres.some((l) => l.cliente.id === cli.id))
        return fim({ cliente: cli, chave: null, confianca: null, nivel: 'erro', motivo: 'Cliente inativo na base (encerrado) sem honorário em aberto até a baixa' })
      // Prioriza o honorário do mês do crédito; depois os mais antigos em aberto
      const mesCredito = lanc.data.slice(0, 7)
      const doCliente = livres
        .filter((l) => l.cliente.id === cli.id)
        .sort((a, b) => Number(b.competencia === mesCredito) - Number(a.competencia === mesCredito) || a.competencia.localeCompare(b.competencia))
      const exato = doCliente.find((l) => confere(l.aberto, lanc.valor))
      if (exato) {
        const tarifa = tarifaDe(exato.aberto, lanc.valor)
        return fim({
          cliente: cli,
          chave: chaveDe(exato),
          confianca: 'alta',
          nivel: 'ok',
          motivo: tarifa
            ? `Cliente e valor conferem (descontada a tarifa do boleto de ${tarifa.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })})`
            : 'Cliente e valor conferem',
          tarifa,
        })
      }
      if (doCliente.length)
        return fim({
          cliente: cli,
          chave: chaveDe(doCliente[0]),
          confianca: 'media',
          nivel: 'advertencia',
          motivo: `Valor diferente do honorário em aberto (${doCliente[0].aberto.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })})`,
        })
      if (comHonorario && !comHonorario.has(cli.id))
        return fim({ cliente: cli, chave: null, confianca: null, nivel: 'erro', motivo: 'Cliente sem honorário cadastrado na base' })
      return fim({
        cliente: cli,
        chave: null,
        confianca: null,
        nivel: 'advertencia',
        motivo: 'Cliente sem honorário em aberto (pagamento em duplicidade ou adiantado?)',
      })
    }
    const porValor = livres
      .filter((l) => confere(l.aberto, lanc.valor))
      .sort((a, b) => Number(b.competencia === lanc.data.slice(0, 7)) - Number(a.competencia === lanc.data.slice(0, 7)))
    if (porValor.length && new Set(porValor.map((l) => l.cliente.id)).size === 1)
      return fim({
        cliente: null,
        chave: chaveDe(porValor[0]),
        confianca: 'baixa',
        nivel: 'advertencia',
        motivo: 'Pagador não identificado; sugerido só pelo valor',
        tarifa: tarifaDe(porValor[0].aberto, lanc.valor),
      })
    return fim({ cliente: null, chave: null, confianca: null, nivel: 'advertencia', motivo: 'Pagador não encontrado na base de clientes' })
  })
}

/** Honorários vencidos dentro do período do extrato que não tiveram crédito correspondente. */
export function vencidosSemCredito(abertos: Linha[], sugestoes: Sugestao[], de: string, ate: string, hoje: string) {
  const pagos = new Set(sugestoes.map((s) => s.chave).filter(Boolean))
  return abertos.filter((l) => l.vencimento >= de && l.vencimento <= ate && l.vencimento < hoje && !pagos.has(chaveDe(l)))
}

// ---------------------------------------------------------------------------
// Inconsistências da importação, detalhadas por empresa, lançamento e data
// ---------------------------------------------------------------------------

export type TipoInconsistencia = 'duplicado' | 'erro' | 'ja_recebido' | 'valor' | 'confirmar' | 'sem_cliente' | 'ja_importado'

export const TIPOS_INCONSISTENCIA: Record<TipoInconsistencia, { titulo: string; grave: boolean }> = {
  duplicado: { titulo: 'Dois ou mais créditos para o mesmo honorário', grave: true },
  erro: { titulo: 'Erro', grave: true },
  ja_recebido: { titulo: 'Honorário já recebido (pagamento em duplicidade ou adiantado?)', grave: false },
  valor: { titulo: 'Valor diferente do honorário', grave: false },
  confirmar: { titulo: 'Pagador não identificado (sugerido só pelo valor)', grave: false },
  sem_cliente: { titulo: 'Pagador não encontrado na Base', grave: false },
  ja_importado: { titulo: 'Crédito já importado antes', grave: false },
}

export interface ItemConciliacao {
  lancamento: Lancamento
  cliente: ClienteRef | null
  /** chaveMensal do honorário escolhido ('' = nenhum) */
  chave: string
  marcado: boolean
  nivel: Nivel
  motivo: string
}

export interface Inconsistencia {
  tipo: TipoInconsistencia
  cliente: ClienteRef | null
  /** AAAA-MM do honorário envolvido */
  competencia: string | null
  /** Índices dos itens (lançamentos) envolvidos */
  indices: number[]
  detalhe: string
}

const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dataBr = (iso: string) => iso.split('-').reverse().join('/')
const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const mesTxt = (m: string) => `${MESES_CURTOS[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`

/**
 * Tudo o que precisa de correção na conciliação do extrato, com a empresa, o lançamento e a data:
 * dois créditos marcados para o mesmo honorário, erros, crédito de cliente sem honorário em aberto
 * (mostra o que já foi recebido e o outro crédito do extrato), valor diferente, pagador não encontrado
 * e crédito já importado antes (mostra onde foi registrado).
 */
export function inconsistencias(
  itens: ItemConciliacao[],
  { porChave, recebidos }: { porChave: Map<string, Linha>; recebidos: Linha[] },
): Inconsistencia[] {
  const r: Inconsistencia[] = []
  const porExtrato = new Map(recebidos.filter((l) => l.mensal?.extrato_id).map((l) => [l.mensal!.extrato_id!, l]))
  const recebidosPorCliente = new Map<string, Linha[]>()
  for (const l of [...recebidos].sort((a, b) => b.competencia.localeCompare(a.competencia)))
    recebidosPorCliente.set(l.cliente.id, [...(recebidosPorCliente.get(l.cliente.id) ?? []), l])
  const desc = (l: Lancamento) => `${dataBr(l.data)} · ${moeda(l.valor)}${l.descricao ? ` · ${l.descricao}` : ''}`

  // Dois ou mais créditos marcados para o mesmo honorário
  const porHonorario = new Map<string, number[]>()
  itens.forEach((it, i) => {
    if (it.marcado && it.chave) porHonorario.set(it.chave, [...(porHonorario.get(it.chave) ?? []), i])
  })
  const duplicados = new Set<number>()
  for (const [chave, idx] of porHonorario) {
    if (idx.length < 2) continue
    idx.forEach((i) => duplicados.add(i))
    const l = porChave.get(chave)
    const total = idx.reduce((s, i) => s + itens[i].lancamento.valor, 0)
    r.push({
      tipo: 'duplicado',
      cliente: l?.cliente ?? itens[idx[0]].cliente,
      competencia: l?.competencia ?? null,
      indices: idx,
      detalhe: `${idx.length} créditos (${moeda(total)}) para o honorário de ${l ? `${mesTxt(l.competencia)} (${moeda(l.aberto)} em aberto)` : 'um mesmo mês'}: ${idx
        .map((i) => desc(itens[i].lancamento))
        .join(' | ')}. Deixe marcado só um ou escolha outra competência para os demais.`,
    })
  }

  itens.forEach((it, i) => {
    if (duplicados.has(i)) return
    const l = it.chave ? porChave.get(it.chave) : undefined
    const cli = it.cliente ?? l?.cliente ?? null
    if (it.motivo === 'Já importado antes') {
      const ja = porExtrato.get(it.lancamento.id)
      r.push({
        tipo: 'ja_importado',
        cliente: ja?.cliente ?? cli,
        competencia: ja?.competencia ?? null,
        indices: [i],
        detalhe: ja
          ? `Já registrado como recebimento de ${ja.cliente.razao_social}, honorário de ${mesTxt(ja.competencia)}, recebido em ${dataBr(ja.mensal!.recebido_em!)}.`
          : 'Este crédito já foi usado numa importação anterior.',
      })
      return
    }
    if (it.nivel === 'info' || it.nivel === 'ok') return
    if (it.nivel === 'erro') {
      r.push({ tipo: 'erro', cliente: cli, competencia: l?.competencia ?? null, indices: [i], detalhe: it.motivo })
      return
    }
    // Advertências
    if (!l && it.cliente) {
      const outros = itens
        .map((x, j) => ({ x, j }))
        .filter(({ x, j }) => j !== i && x.chave && porChave.get(x.chave)?.cliente.id === it.cliente!.id)
      const pagos = (recebidosPorCliente.get(it.cliente.id) ?? []).slice(0, 3)
      const partes: string[] = []
      if (outros.length)
        partes.push(
          `Neste extrato, ${outros
            .map(({ x }) => `o crédito de ${desc(x.lancamento)} já vai para o honorário de ${mesTxt(porChave.get(x.chave)!.competencia)}`)
            .join('; ')}`,
        )
      if (pagos.length)
        partes.push(
          `Já recebidos: ${pagos
            .map((p) => `${mesTxt(p.competencia)} em ${dataBr(p.mensal!.recebido_em!)} (${moeda(p.recebido)}${p.mensal?.extrato_descricao ? ` · ${p.mensal.extrato_descricao}` : ''})`)
            .join('; ')}`,
        )
      if (!partes.length) partes.push('O cliente não tem honorário em aberto no controle.')
      r.push({ tipo: 'ja_recebido', cliente: it.cliente, competencia: null, indices: [i], detalhe: `${partes.join('. ')}.` })
      return
    }
    if (l && it.cliente) {
      const dif = Math.round((it.lancamento.valor - l.aberto) * 100) / 100
      r.push({
        tipo: 'valor',
        cliente: l.cliente,
        competencia: l.competencia,
        indices: [i],
        detalhe: `Crédito de ${moeda(it.lancamento.valor)} para o honorário de ${mesTxt(l.competencia)} com ${moeda(l.aberto)} em aberto (diferença de ${moeda(dif)}).`,
      })
      return
    }
    if (l) {
      r.push({
        tipo: 'confirmar',
        cliente: l.cliente,
        competencia: l.competencia,
        indices: [i],
        detalhe: `O nome do pagador não bate com nenhum cliente; o valor confere com o honorário de ${mesTxt(l.competencia)} de ${l.cliente.razao_social}. Confirme antes de marcar.`,
      })
      return
    }
    r.push({ tipo: 'sem_cliente', cliente: null, competencia: null, indices: [i], detalhe: it.motivo })
  })

  const ordem = Object.keys(TIPOS_INCONSISTENCIA) as TipoInconsistencia[]
  return r.sort((a, b) => ordem.indexOf(a.tipo) - ordem.indexOf(b.tipo) || itens[a.indices[0]].lancamento.data.localeCompare(itens[b.indices[0]].lancamento.data))
}
