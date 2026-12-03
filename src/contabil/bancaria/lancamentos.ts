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

/** Trechos da regra (separados por ";"): basta um aparecer na descrição; cada trecho exige todas as suas palavras, na ordem. */
export function regraCasa(r: Pick<Regra, 'texto' | 'natureza' | 'ativo'>, m: Pick<MovimentoLido, 'descricao' | 'documento' | 'natureza'>) {
  if (!r.ativo) return false
  if (r.natureza !== 'A' && r.natureza !== m.natureza) return false
  const alvo = ` ${normalizar(`${m.descricao} ${m.documento}`)} `
  const alvoDig = `${m.descricao} ${m.documento}`.replace(/\D/g, '')
  return r.texto
    .split(';')
    .map((t) => t.trim())
    .filter(Boolean)
    .some((t) => {
      // CNPJ/CPF: compara só os dígitos
      const dig = t.replace(/\D/g, '')
      if (/^[\d./-]+$/.test(t) && dig.length >= 11) return alvoDig.includes(dig)
      const n = normalizar(t)
      if (!n) return false
      // palavras na ordem, com limite de palavra no começo
      const re = new RegExp(`\\b${n.split(' ').map(escapar).join('\\b.*\\b')}`)
      return re.test(alvo)
    })
}

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Regra que vale para o movimento: as da empresa antes das gerais; entre elas, o trecho mais longo (mais específico). */
export function regraPara(regras: Regra[], m: Pick<MovimentoLido, 'descricao' | 'documento' | 'natureza'>, clienteId: string) {
  const tam = (r: Regra) => Math.max(...r.texto.split(';').map((t) => normalizar(t).length))
  return (
    regras
      .filter((r) => (r.cliente_id === clienteId || r.cliente_id === null) && regraCasa(r, m))
      .sort((a, b) => Number(b.cliente_id === clienteId) - Number(a.cliente_id === clienteId) || Number(b.natureza !== 'A') - Number(a.natureza !== 'A') || tam(b) - tam(a))[0] ?? null
  )
}

/** Complemento sugerido pela regra ({descricao} vira a descrição do extrato; vazio = descrição do extrato). */
export function complementoDaRegra(r: Regra | null, descricao: string) {
  const c = r?.complemento?.trim()
  if (!c) return limparDescricao(descricao)
  return c.replace(/\{descri[cç][aã]o\}/gi, limparDescricao(descricao))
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
  cnpj: string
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

/** CNPJ/CPF citado na descrição (14 ou 11 dígitos), para a coluna CNPJ. */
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
        cnpj: cnpjDaDescricao(m.descricao),
      }
    })
}
