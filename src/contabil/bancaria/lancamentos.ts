// Regras de classificação (lançamentos padrão), montagem do lançamento contábil e filtros de período.
//
// Partida dobrada a partir do extrato:
//   - crédito no extrato (entrada)  → Débito = conta do banco · Crédito = contrapartida
//   - débito no extrato (saída)     → Débito = contrapartida  · Crédito = conta do banco
import type { ContaBancaria, Movimento, MovimentoLido, Regra } from './tipos'

export const normalizar = (s: string) =>
  (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

type Teste = { dig: string } | { re: RegExp }
// trechos já convertidos em expressão regular (a mesma regra é testada em milhares de movimentos)
const cacheTestes = new Map<string, Teste[]>()
function testesDe(texto: string): Teste[] {
  let t = cacheTestes.get(texto)
  if (!t) {
    t = texto
      .split(';')
      .map((x) => x.trim())
      .filter(Boolean)
      .map((x): Teste | null => {
        const dig = x.replace(/\D/g, '')
        // CNPJ/CPF: compara só os dígitos
        if (/^[\d./-]+$/.test(x) && dig.length >= 11) return { dig }
        const n = normalizar(x)
        // palavras na ordem, com limite de palavra no começo
        return n ? { re: new RegExp(`\\b${n.split(' ').map(escapar).join('\\b.*\\b')}`) } : null
      })
      .filter((x): x is Teste => !!x)
    cacheTestes.set(texto, t)
  }
  return t
}

/** Trechos da regra (separados por ";"): basta um aparecer na descrição; cada trecho exige todas as suas palavras, na ordem. */
export function regraCasa(r: Pick<Regra, 'texto' | 'natureza' | 'ativo'>, m: Pick<MovimentoLido, 'descricao' | 'documento' | 'natureza'>) {
  if (!r.ativo) return false
  if (r.natureza !== 'A' && r.natureza !== m.natureza) return false
  const testes = testesDe(r.texto)
  if (!testes.length) return false
  const alvo = ` ${normalizar(`${m.descricao} ${m.documento}`)} `
  let alvoDig: string | null = null
  return testes.some((t) => {
    if ('dig' in t) return (alvoDig ??= `${m.descricao} ${m.documento}`.replace(/\D/g, '')).includes(t.dig)
    return t.re.test(alvo)
  })
}

/** A regra vale para a empresa? 2 = só desta empresa · 1 = empresas escolhidas · 0 = todas · -1 = não vale. */
export function alcance(r: Pick<Regra, 'cliente_id' | 'clientes'>, clienteId: string) {
  if (r.cliente_id) return r.cliente_id === clienteId ? 2 : -1
  const lista = r.clientes ?? []
  if (!lista.length) return 0
  return lista.includes(clienteId) ? 1 : -1
}

/** Regra que vale para o movimento: as da empresa antes das escolhidas e das gerais; entre elas, a de trecho mais longo (mais específica). */
export function regraPara(regras: Regra[], m: Pick<MovimentoLido, 'descricao' | 'documento' | 'natureza'>, clienteId: string) {
  const tam = (r: Regra) => Math.max(...r.texto.split(';').map((t) => normalizar(t).length))
  let melhor: Regra | null = null
  let chave: [number, number, number] = [-1, -1, -1]
  for (const r of regras) {
    const a = alcance(r, clienteId)
    if (a < 0 || !regraCasa(r, m)) continue
    const k: [number, number, number] = [a, Number(r.natureza !== 'A'), tam(r)]
    if (k[0] > chave[0] || (k[0] === chave[0] && (k[1] > chave[1] || (k[1] === chave[1] && k[2] > chave[2])))) {
      melhor = r
      chave = k
    }
  }
  return melhor
}

export const MARCA_DESCRICAO = '{descricao}'
const RE_MARCA = /\{descri[cç][aã]o\}/gi

/** Complemento sugerido pela regra ({descricao} vira a descrição do extrato; vazio = descrição do extrato). */
export function complementoDaRegra(r: Pick<Regra, 'complemento'> | null, descricao: string) {
  const c = r?.complemento?.trim()
  if (!c) return limparDescricao(descricao)
  return c.replace(RE_MARCA, limparDescricao(descricao)).replace(/\s+/g, ' ').trim()
}

/** Forma do complemento no cadastro do lançamento padrão. */
export type ModoComplemento = 'descricao' | 'texto_antes' | 'texto_depois' | 'so_texto'

export function lerModoComplemento(c: string): { modo: ModoComplemento; texto: string } {
  const t = (c ?? '').trim()
  if (!t || /^\{descri[cç][aã]o\}$/i.test(t)) return { modo: 'descricao', texto: '' }
  const m = t.match(/^\{descri[cç][aã]o\}\s*(.*)$/i)
  if (m) return { modo: 'texto_depois', texto: m[1] }
  const n = t.match(/^(.*?)\s*\{descri[cç][aã]o\}$/i)
  if (n) return { modo: 'texto_antes', texto: n[1] }
  return { modo: 'so_texto', texto: t.replace(RE_MARCA, '').trim() }
}

export function montarComplemento(modo: ModoComplemento, texto: string) {
  const t = texto.trim()
  if (modo === 'descricao' || !t) return ''
  if (modo === 'texto_antes') return `${t} ${MARCA_DESCRICAO}`
  if (modo === 'texto_depois') return `${MARCA_DESCRICAO} ${t}`
  return t
}

/** Tira do texto do extrato o que não ajuda no histórico (datas, horários, espaços repetidos). */
export function limparDescricao(d: string) {
  return (d ?? '')
    .replace(/\b\d{2}\/\d{2}(\/\d{2,4})?\b/g, ' ')
    .replace(/\b\d{2}:\d{2}(:\d{2})?\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Classificação a aplicar num movimento recém-importado (regra ou os históricos padrão da conta bancária). */
export function classificar(m: MovimentoLido, regras: Regra[], conta: ContaBancaria, clienteId: string) {
  const r = regraPara(regras, m, clienteId)
  const histConta = m.natureza === 'C' ? conta.historico_credito : conta.historico_debito
  return {
    contrapartida: r?.conta ?? '',
    historico: r?.historico || histConta || '',
    complemento: complementoDaRegra(r, m.descricao),
    tem_nf: r?.tem_nf ?? false,
    regra_id: r?.id ?? null,
  }
}

/** Texto do complemento como vai para o arquivo: complemento + "NF nº ..." quando tem nota. */
export function complementoFinal(m: Pick<Movimento, 'complemento' | 'tem_nf' | 'nf_numero'>) {
  const base = (m.complemento ?? '').trim()
  if (!m.tem_nf || !m.nf_numero.trim()) return base
  const nf = `NF ${m.nf_numero.trim()}`
  return base.toUpperCase().includes(nf.toUpperCase()) ? base : `${base}${base ? ' - ' : ''}${nf}`
}

export function partidas(m: Pick<Movimento, 'natureza' | 'contrapartida'>, contaBanco: string) {
  return m.natureza === 'C' ? { debito: contaBanco, credito: m.contrapartida } : { debito: m.contrapartida, credito: contaBanco }
}

/** Sugestão de trecho para um lançamento padrão novo, a partir da descrição (sem PIX/TED, datas e números soltos). */
export function sugerirTextoRegra(descricao: string) {
  const genericas = new Set(
    'PIX TED DOC TEF TRANSF TRANSFERENCIA RECEBIDO RECEBIDA RECEB ENVIADO ENVIADA ENV EMITIDO PAGAMENTO PAGTO PGTO PAG CREDITO DEBITO DEB CRED SISPAG QR CODE QRCODE BOLETO TIT TITULO COMPRA CARTAO ELO VISA MASTER DE DA DO DAS DOS E EM P PARA CONTA CC AG INTERNET BANKING APP MOBILE AUT AUTORIZADO LIQUIDACAO COBRANCA REMETENTE DESTINATARIO FAVORECIDO'.split(
      ' ',
    ),
  )
  const palavras = normalizar(limparDescricao(descricao))
    .split(' ')
    .filter((p) => p.length >= 2 && !/^\d+$/.test(p) && !genericas.has(p))
  return palavras.slice(0, 4).join(' ')
}

// ------------------------------------------------------------------------------------------------
// Períodos
// ------------------------------------------------------------------------------------------------

export type TipoPeriodo = 'dia' | 'semana' | 'mes' | 'bimestre' | 'trimestre' | 'semestre' | 'ano' | 'livre'

export const NOMES_PERIODO: Record<TipoPeriodo, string> = {
  dia: 'Dia',
  semana: 'Semana',
  mes: 'Mês',
  bimestre: 'Bimestre',
  trimestre: 'Trimestre',
  semestre: 'Semestre',
  ano: 'Ano',
  livre: 'Personalizado',
}

export interface Periodo {
  tipo: TipoPeriodo
  ini: string
  fim: string
}

const iso = (d: Date) => d.toISOString().slice(0, 10)
const utc = (s: string) => {
  const [a, m, d] = s.split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, d))
}
const MESES_POR: Record<string, number> = { mes: 1, bimestre: 2, trimestre: 3, semestre: 6, ano: 12 }

/** Período do tipo escolhido que contém a data (semana de segunda a domingo). */
export function periodoDe(tipo: TipoPeriodo, data: string, livre?: { ini: string; fim: string }): Periodo {
  const d = utc(data)
  if (tipo === 'livre') return { tipo, ini: livre?.ini ?? data, fim: livre?.fim ?? data }
  if (tipo === 'dia') return { tipo, ini: data, fim: data }
  if (tipo === 'semana') {
    const dow = (d.getUTCDay() + 6) % 7
    const ini = new Date(d.getTime() - dow * 86_400_000)
    return { tipo, ini: iso(ini), fim: iso(new Date(ini.getTime() + 6 * 86_400_000)) }
  }
  const n = MESES_POR[tipo]
  const m0 = Math.floor(d.getUTCMonth() / n) * n
  const ini = new Date(Date.UTC(d.getUTCFullYear(), m0, 1))
  const fim = new Date(Date.UTC(d.getUTCFullYear(), m0 + n, 0))
  return { tipo, ini: iso(ini), fim: iso(fim) }
}

/** Período anterior (-1) ou seguinte (+1). */
export function deslocar(p: Periodo, passo: 1 | -1): Periodo {
  if (p.tipo === 'livre') {
    const dias = Math.round((utc(p.fim).getTime() - utc(p.ini).getTime()) / 86_400_000) + 1
    const ini = new Date(utc(p.ini).getTime() + passo * dias * 86_400_000)
    return { tipo: 'livre', ini: iso(ini), fim: iso(new Date(ini.getTime() + (dias - 1) * 86_400_000)) }
  }
  const base = passo === 1 ? new Date(utc(p.fim).getTime() + 86_400_000) : new Date(utc(p.ini).getTime() - 86_400_000)
  return periodoDe(p.tipo, iso(base))
}

const MESES_NOME = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
export const dataBr = (s: string) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '')

export function rotuloPeriodo(p: Periodo) {
  const [a, m] = p.ini.split('-').map(Number)
  switch (p.tipo) {
    case 'dia':
      return dataBr(p.ini)
    case 'mes':
      return `${MESES_NOME[m - 1]} de ${a}`
    case 'bimestre':
      return `${Math.ceil(m / 2)}º bimestre de ${a}`
    case 'trimestre':
      return `${Math.ceil(m / 3)}º trimestre de ${a}`
    case 'semestre':
      return `${Math.ceil(m / 6)}º semestre de ${a}`
    case 'ano':
      return String(a)
    default:
      return `${dataBr(p.ini)} a ${dataBr(p.fim)}`
  }
}

// ------------------------------------------------------------------------------------------------
// Exportação
// ------------------------------------------------------------------------------------------------

export const CABECALHO_EXPORTACAO = ['Data', 'Conta', 'Valor', 'Debito', 'Credito', 'Historico', 'SCP', 'Departamento', 'Documento', 'CNPJ'] as const

export interface LinhaExportacao {
  data: string
  complemento: string
  valor: number
  debito: string
  credito: string
  historico: string
  documento: string
}

/** Pendências que impedem exportar o movimento. */
export function pendencias(m: Movimento, conta: ContaBancaria | undefined) {
  const p: string[] = []
  if (!conta?.conta_contabil) p.push('conta contábil do banco não cadastrada')
  if (!m.contrapartida) p.push('sem conta (classificação)')
  if (!m.historico) p.push('sem histórico padrão')
  if (m.tem_nf && !m.nf_numero.trim()) p.push('"Tem NF" sem o número')
  return p
}

/** CNPJ/CPF citado na descrição (14 ou 11 dígitos). */
export function cnpjDaDescricao(d: string) {
  const fmt = d.match(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/)?.[0] ?? d.match(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/)?.[0]
  if (fmt) return fmt.replace(/\D/g, '')
  return d.match(/(?<!\d)\d{14}(?!\d)/)?.[0] ?? ''
}

export function linhasExportacao(movs: Movimento[], contas: Map<string, ContaBancaria>): LinhaExportacao[] {
  return [...movs]
    .sort((a, b) => a.data.localeCompare(b.data))
    .map((m) => {
      const cb = contas.get(m.conta_bancaria_id)
      const { debito, credito } = partidas(m, cb?.conta_contabil ?? '')
      return {
        data: m.data,
        complemento: complementoFinal(m),
        valor: m.valor,
        debito,
        credito,
        historico: m.historico,
        documento: m.tem_nf ? m.nf_numero.trim() : '',
      }
    })
}

// ---------- busca na tabela ----------

/** Minúsculas e sem acento, para "pendência" achar "PENDENCIA". */
export const normalizarBusca = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

/**
 * O movimento combina com a busca? Procura na descrição do extrato, complemento, NF, documento, valor e
 * também na conta (código, classificação e nome) e no histórico padrão (código e texto). Várias palavras:
 * todas precisam aparecer (em qualquer campo).
 */
export function combinaBusca(
  m: Pick<Movimento, 'descricao' | 'documento' | 'complemento' | 'nf_numero' | 'contrapartida' | 'historico' | 'valor'> & { obs_cliente?: string },
  termo: string,
  cat: { conta: (r: string) => { classificacao: string; descricao: string } | undefined; historico: (c: string) => { descricao: string } | undefined },
) {
  const palavras = normalizarBusca(termo).split(/\s+/).filter(Boolean)
  if (!palavras.length) return true
  const c = m.contrapartida ? cat.conta(m.contrapartida) : undefined
  const h = m.historico ? cat.historico(m.historico) : undefined
  const texto = normalizarBusca(
    [m.descricao, m.obs_cliente ?? '', m.documento, m.complemento, m.nf_numero, m.contrapartida, c?.classificacao, c?.descricao, m.historico, h?.descricao, m.valor.toFixed(2).replace('.', ',')].join(' | '),
  )
  return palavras.every((p) => texto.includes(p))
}
