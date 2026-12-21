// Guias de Imposto, Relatórios de Apuração e Notas Fiscais emitidas: leitura do texto do PDF e do XML
// (funções puras, com testes). Acha os CNPJs (com dígito verificador conferido), identifica a empresa na Base de
// Clientes e tenta ler a competência, o tipo (guia, relatório de apuração ou nota fiscal), o tributo/modelo, o
// vencimento, o valor e, nas notas, número, emissão e destinatário/tomador. Tudo pode ser corrigido antes de salvar.

export type TipoDoc = 'guia' | 'relatorio' | 'nota'

export const NOME_TIPO: Record<TipoDoc, string> = { guia: 'Guia', relatorio: 'Relatório de apuração', nota: 'Nota fiscal emitida' }

export interface EmpresaBase {
  id: string
  codigo: number
  razao_social: string
  cnpj: string | null
}

export interface Identificacao {
  /** Empresa escolhida (null = não identificada: o usuário informa) */
  clienteId: string | null
  /** Como foi achada */
  como: 'cnpj' | 'raiz' | 'nenhum'
  /** Mais de uma empresa da base aparece no documento: conferir */
  ambigua: boolean
  /** CNPJs válidos lidos no documento, na ordem em que aparecem */
  cnpjs: string[]
}

export interface Leitura extends Identificacao {
  competencia: string | null
  tipo: TipoDoc
  /** Tributo (guias e relatórios) ou modelo da nota (NF-e, NFS-e, NFC-e, CT-e) */
  tributo: string
  vencimento: string | null
  valor: number | null
  /** Notas fiscais */
  numero: string | null
  emissao: string | null
  contraparte: string | null
}

const soDigitos = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '')

export function cnpjValido(c: string) {
  if (!/^\d{14}$/.test(c) || /^(\d)\1{13}$/.test(c)) return false
  const dv = (base: string) => {
    let soma = 0
    let peso = base.length - 7
    for (const d of base) {
      soma += Number(d) * peso--
      if (peso < 2) peso = 9
    }
    const r = soma % 11
    return r < 2 ? 0 : 11 - r
  }
  const d1 = dv(c.slice(0, 12))
  const d2 = dv(c.slice(0, 12) + d1)
  return c.endsWith(`${d1}${d2}`)
}

export const formatarCnpj = (c: string | null | undefined) => {
  const d = soDigitos(c)
  return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : (c ?? '')
}

/** CNPJs válidos do texto, sem repetir, na ordem em que aparecem (formatados ou só os 14 números). */
export function extrairCnpjs(texto: string): string[] {
  const vistos: string[] = []
  // Formatado (99.999.999/9999-99, aceitando espaços que o PDF às vezes coloca) ou 14 dígitos soltos
  const re = /(?<![\d])(\d{2}\s?\.\s?\d{3}\s?\.\s?\d{3}\s?\/\s?\d{4}\s?-\s?\d{2}|\d{14})(?![\d])/g
  for (const m of texto.matchAll(re)) {
    const c = soDigitos(m[1])
    if (cnpjValido(c) && !vistos.includes(c)) vistos.push(c)
  }
  return vistos
}

/**
 * Empresa do documento: o primeiro CNPJ do documento que está na base (o contribuinte costuma vir antes do
 * escritório, da prefeitura ou do órgão). Sem CNPJ igual, tenta a raiz (8 primeiros números), se só uma empresa
 * da base tiver essa raiz. `ambigua` avisa quando mais de uma empresa da base aparece.
 */
export function identificarEmpresa(cnpjs: string[], empresas: EmpresaBase[]): Identificacao {
  const porCnpj = new Map<string, EmpresaBase>()
  const porRaiz = new Map<string, EmpresaBase[]>()
  for (const e of empresas) {
    const c = soDigitos(e.cnpj)
    if (c.length !== 14) continue
    if (!porCnpj.has(c)) porCnpj.set(c, e)
    const r = c.slice(0, 8)
    porRaiz.set(r, [...(porRaiz.get(r) ?? []), e])
  }
  const exatas = [...new Set(cnpjs.map((c) => porCnpj.get(c)?.id).filter((x): x is string => !!x))]
  if (exatas.length) return { clienteId: exatas[0], como: 'cnpj', ambigua: exatas.length > 1, cnpjs }
  const raizes = [
    ...new Set(
      cnpjs
        .map((c) => porRaiz.get(c.slice(0, 8)))
        .filter((l): l is EmpresaBase[] => !!l && l.length === 1)
        .map((l) => l[0].id),
    ),
  ]
  if (raizes.length) return { clienteId: raizes[0], como: 'raiz', ambigua: raizes.length > 1, cnpjs }
  return { clienteId: null, como: 'nenhum', ambigua: false, cnpjs }
}

const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const MESES_CURTOS = MESES.map((m) => m.slice(0, 3))

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')

function comp(ano: number, mes: number) {
  if (mes < 1 || mes > 12 || ano < 2000 || ano > 2100) return null
  return `${ano}-${String(mes).padStart(2, '0')}`
}

/** Primeira competência que aparece no trecho: "Novembro/2026", "NOV/2026", "11/2026", "30/11/2026" ou "2026-11". */
export function competenciaDoTrecho(trecho: string): string | null {
  const t = semAcento(trecho).toLowerCase()
  const candidatos: { pos: number; c: string | null }[] = []
  for (const m of t.matchAll(/\b(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\s*(?:\/|-|de|\s)\s*(\d{4})\b/g)) {
    const i = m[1].length === 3 ? MESES_CURTOS.indexOf(m[1]) : MESES.indexOf(m[1])
    candidatos.push({ pos: m.index, c: comp(Number(m[2]), i + 1) })
  }
  for (const m of t.matchAll(/(?<![\d/])(\d{1,2})\/(\d{1,2})\/(\d{4})(?![\d])/g)) candidatos.push({ pos: m.index, c: comp(Number(m[3]), Number(m[2])) })
  for (const m of t.matchAll(/(?<![\d/])(\d{1,2})\/(\d{4})(?![\d/])/g)) candidatos.push({ pos: m.index, c: comp(Number(m[2]), Number(m[1])) })
  for (const m of t.matchAll(/(?<![\d])(\d{4})-(\d{2})(?![\d])/g)) candidatos.push({ pos: m.index, c: comp(Number(m[1]), Number(m[2])) })
  return candidatos.filter((x) => x.c).sort((a, b) => a.pos - b.pos)[0]?.c ?? null
}

const ROTULOS_COMPETENCIA = [
  /per[ií]odo\s+de\s+apura[çc][ãa]o(?:\s*\(\s*pa\s*\))?/gi,
  /compet[êe]ncia/gi,
  /m[êe]s\s*\/\s*ano(?:\s+de\s+refer[êe]ncia)?/gi,
  /refer[êe]ncia/gi,
  /\bPA\b\s*:/g,
  /per[ií]odo\s*:/gi,
]

/** Competência do documento: o que vem logo depois de "Período de Apuração", "Competência", "Referência"... */
export function lerCompetencia(texto: string): string | null {
  const t = texto.replace(/\s+/g, ' ')
  for (const re of ROTULOS_COMPETENCIA) {
    for (const m of t.matchAll(re)) {
      const c = competenciaDoTrecho(t.slice(m.index + m[0].length, m.index + m[0].length + 90))
      if (c) return c
    }
  }
  return null
}

/** Data (AAAA-MM-DD) depois de "Vencimento", "Pagar até", "Data limite"... */
export function lerVencimento(texto: string): string | null {
  const t = texto.replace(/\s+/g, ' ')
  const rotulos = [/pagar\s+(?:este\s+documento\s+)?at[ée]/gi, /(?:data\s+de\s+)?vencimento/gi, /data\s+limite(?:\s+para\s+pagamento)?/gi, /v[áa]lido\s+(?:para\s+pagamento\s+)?at[ée]/gi]
  for (const re of rotulos) {
    for (const m of t.matchAll(re)) {
      const d = t.slice(m.index + m[0].length, m.index + m[0].length + 80).match(/(?<![\d/])(\d{2})\/(\d{2})\/(\d{4})(?![\d])/)
      if (d && Number(d[2]) >= 1 && Number(d[2]) <= 12 && Number(d[1]) >= 1 && Number(d[1]) <= 31) return `${d[3]}-${d[2]}-${d[1]}`
    }
  }
  return null
}

const lerMoeda = (s: string) => Number(s.replace(/\./g, '').replace(',', '.'))

/** Valor depois de "Valor Total do Documento", "Total a Recolher", "Valor a Pagar"... */
export function lerValor(texto: string): number | null {
  const t = texto.replace(/\s+/g, ' ')
  const rotulos = [
    /valor\s+total\s+do\s+documento/gi,
    /total\s+a\s+(?:recolher|pagar)/gi,
    /valor\s+a\s+(?:recolher|pagar)/gi,
    /valor\s+(?:total|do\s+documento|cobrado|do\s+pagamento)/gi,
    /\btotal\b/gi,
  ]
  for (const re of rotulos) {
    for (const m of t.matchAll(re)) {
      const v = t.slice(m.index + m[0].length, m.index + m[0].length + 80).match(/(?<![\d,.])(\d{1,3}(?:\.\d{3})*,\d{2})(?![\d])/)
      if (v) return lerMoeda(v[1])
    }
  }
  return null
}

/** Guia (documento de pagamento) ou relatório de apuração (extrato, demonstrativo, livro, memória de cálculo). */
export function lerTipo(texto: string, nomeArquivo = ''): TipoDoc {
  const t = semAcento(`${nomeArquivo} ${texto}`).toLowerCase()
  const relatorio =
    /extrato\s+do\s+simples|declaracao\s+do\s+simples|pgdas|livro|registro\s+de\s+apuracao|demonstrativo\s+de\s+apuracao|relatorio|memoria\s+de\s+calculo|resumo\s+da\s+apuracao|apuracao\s+do\s+(?:icms|ipi|iss|pis|cofins|irpj|csll)|resumo\s+dos?\s+(?:impostos|tributos)|recibo\s+de\s+entrega/.test(
      t,
    )
  const guia =
    /documento\s+de\s+arrecadacao|\bdarf\b|\bgps\b|\bgnre\b|\bdare\b|\bdam\b|\bdae\b|guia\s+(?:de\s+)?(?:recolhimento|pagamento|do\s+fgts)|pagar\s+(?:este\s+documento\s+)?ate|linha\s+digitavel|autenticacao\s+mecanica|\bpix\b/.test(
      t,
    )
  // Linha digitável (47/48 números em grupos) também é sinal de guia; "DAS" só em maiúsculas ("das" é palavra comum)
  const sigla = /\b(?:DAS|DAS-MEI|DARF|GPS|GNRE|DARE|DAM|DAE)\b/.test(`${nomeArquivo} ${texto}`)
  const linhaDigitavel = /\d{11,12}[\s-]+\d{11,12}[\s-]+\d{11,12}[\s-]+\d{11,12}/.test(texto)
  const ehGuia = /documento\s+de\s+arrecadacao|\bguia\b/.test(t)
  const nota = /\bdanfe\b|\bdanfse\b|documento\s+auxiliar\s+d[ao]\s+(?:nota\s+fiscal|nfs-?e|conhecimento)|\bnfs-?e\b|nota\s+fiscal\s+(?:eletronica\s+)?de\s+servicos?|nota\s+fiscal\s+eletronica|chave\s+de\s+acesso|\bdacte\b/.test(t)
  if (relatorio && !ehGuia) return 'relatorio'
  if (nota && !ehGuia) return 'nota'
  if (guia || sigla || linhaDigitavel) return 'guia'
  return relatorio || /apuracao/.test(t) ? 'relatorio' : 'guia'
}

// Códigos de receita do DARF mais usados (IN RFB 2.005/2021 e tabela de códigos de receita da RFB)
const CODIGOS_DARF: Record<string, string> = {
  '2089': 'IRPJ',
  '0220': 'IRPJ',
  '3373': 'IRPJ',
  '2372': 'CSLL',
  '2484': 'CSLL',
  '6012': 'CSLL',
  '8109': 'PIS',
  '6912': 'PIS',
  '2172': 'COFINS',
  '5856': 'COFINS',
  '0561': 'IRRF',
  '1708': 'IRRF',
  '0588': 'IRRF',
  '3208': 'IRRF',
  '5952': 'CSRF (PIS/COFINS/CSLL retidos)',
  '5960': 'COFINS retida',
  '5979': 'PIS retido',
  '5987': 'CSLL retida',
  '1097': 'IPI',
  '5123': 'IPI',
  '0190': 'Carnê-Leão',
  '4600': 'ITR',
}

export const MODELOS_NOTA = ['NF-e', 'NFS-e', 'NFC-e', 'CT-e']

export const TRIBUTOS_SUGERIDOS = [
  'DAS - Simples Nacional',
  'DAS-MEI',
  'INSS (DCTFWeb)',
  'FGTS',
  'IRPJ',
  'CSLL',
  'PIS',
  'COFINS',
  'IRRF',
  'CSRF (PIS/COFINS/CSLL retidos)',
  'IPI',
  'ICMS',
  'ICMS-ST',
  'DIFAL',
  'ISS',
  'Parcelamento',
  'Outros',
]

/** Tributo pelo texto: DAS, DCTFWeb, FGTS, ICMS, ISS ou os códigos de receita do DARF. */
export function lerTributo(texto: string, nomeArquivo = ''): string {
  const t = semAcento(`${nomeArquivo} ${texto}`).toLowerCase()
  if (/parcelamento|parcela\s+\d+\s*(?:\/|de)\s*\d+/.test(t)) return 'Parcelamento'
  if (/das\s*-?\s*mei|microempreendedor\s+individual/.test(t)) return 'DAS-MEI'
  if (/simples\s+nacional|\bpgdas/.test(t) || /\bDAS\b/.test(`${nomeArquivo} ${texto}`)) return 'DAS - Simples Nacional'
  if (/fgts/.test(t)) return 'FGTS'
  if (/dctfweb|contribuic(?:ao|oes)\s+previdenciari|\bgps\b|\binss\b/.test(t)) return 'INSS (DCTFWeb)'
  if (/\bgnre\b|substituicao\s+tributaria|icms[\s-]*st\b/.test(t)) return 'ICMS-ST'
  if (/difal|diferencial\s+de\s+aliquota/.test(t)) return 'DIFAL'
  if (/\bicms\b|\bdare\b/.test(t)) return 'ICMS'
  if (/\biss(?:qn)?\b|imposto\s+sobre\s+servicos|\bdam\b|nfs-?e/.test(t)) return 'ISS'
  // DARF: códigos de receita (4 dígitos) que aparecem no documento
  const achados: string[] = []
  for (const m of t.matchAll(/(?<![\d.,/])(\d{4})(?:[-\s]?\d{2})?(?![\d.,/])/g)) {
    const n = CODIGOS_DARF[m[1]]
    if (n && !achados.includes(n)) achados.push(n)
  }
  if (achados.length) return achados.join(' / ')
  for (const [re, nome] of [
    [/\birpj\b|imposto\s+de\s+renda\s+(?:da\s+)?pessoa\s+juridica/, 'IRPJ'],
    [/\bcsll\b|contribuicao\s+social\s+sobre\s+o\s+lucro/, 'CSLL'],
    [/\bcofins\b/, 'COFINS'],
    [/\bpis\b/, 'PIS'],
    [/\birrf\b|imposto\s+de\s+renda\s+retido/, 'IRRF'],
    [/\bipi\b/, 'IPI'],
  ] as const) {
    if (nome === 'PIS' && achados.includes('COFINS')) continue
    if (re.test(t) && !achados.includes(nome)) achados.push(nome)
  }
  return achados.join(' / ')
}

/** Lê tudo do texto do documento. O nome do arquivo também é usado (CNPJ ou nome do tributo no nome). */
export function lerDocumento(texto: string, nomeArquivo: string, empresas: EmpresaBase[]): Leitura {
  const cnpjs = extrairCnpjs(`${texto}\n${nomeArquivo}`)
  const tipo = lerTipo(texto, nomeArquivo)
  if (tipo === 'nota') {
    const emissao = lerEmissao(texto)
    return {
      ...identificarEmpresa(cnpjs, empresas),
      competencia: emissao?.slice(0, 7) ?? lerCompetencia(texto) ?? competenciaDoTrecho(nomeArquivo.replace(/[_.]/g, ' ')),
      tipo,
      tributo: modeloDaNota(texto, nomeArquivo),
      vencimento: null,
      valor: lerValorNota(texto),
      numero: lerNumeroNota(texto),
      emissao,
      contraparte: null,
    }
  }
  return {
    ...identificarEmpresa(cnpjs, empresas),
    competencia: lerCompetencia(texto) ?? competenciaDoTrecho(nomeArquivo.replace(/[_.]/g, ' ')),
    tipo,
    tributo: lerTributo(texto, nomeArquivo),
    vencimento: lerVencimento(texto),
    valor: lerValor(texto),
    numero: null,
    emissao: null,
    contraparte: null,
  }
}

// ---------- Notas fiscais (PDF: DANFE / DANFSe / DACTE) ----------

export function modeloDaNota(texto: string, nomeArquivo = ''): string {
  const t = semAcento(`${nomeArquivo} ${texto}`).toLowerCase()
  if (/\bdacte\b|conhecimento\s+de\s+transporte|\bct-?e\b/.test(t)) return 'CT-e'
  if (/\bnfc-?e\b|nota\s+fiscal\s+de\s+consumidor/.test(t)) return 'NFC-e'
  if (/\bnfs-?e\b|\bdanfse\b|nota\s+fiscal\s+(?:eletronica\s+)?de\s+servicos?/.test(t)) return 'NFS-e'
  return 'NF-e'
}

/** Data de emissão (AAAA-MM-DD). */
export function lerEmissao(texto: string): string | null {
  const t = texto.replace(/\s+/g, ' ')
  for (const re of [/data\s+(?:e\s+hora\s+)?(?:de\s+|da\s+)?emiss[ãa]o(?:\s+da\s+nfs-?e)?/gi, /emitida\s+em/gi, /\bemiss[ãa]o\b/gi]) {
    for (const m of t.matchAll(re)) {
      const d = t.slice(m.index + m[0].length, m.index + m[0].length + 80).match(/(?<![\d/])(\d{2})\/(\d{2})\/(\d{4})(?![\d])/)
      if (d && Number(d[2]) >= 1 && Number(d[2]) <= 12) return `${d[3]}-${d[2]}-${d[1]}`
    }
  }
  return null
}

/** Número da nota: "Nº 000.001.234", "Número da NFS-e 123". */
export function lerNumeroNota(texto: string): string | null {
  const t = texto.replace(/\s+/g, ' ')
  for (const re of [/n[uú]mero\s+da\s+(?:nfs-?e|nota)\s*:?\s*/gi, /\bn(?:[º°o]|\.\s*[º°o]?)\.?\s*:?\s*(?=[\d.]+)/gi, /\bn[uú]mero\s*:?\s*(?=[\d.]+)/gi]) {
    for (const m of t.matchAll(re)) {
      const n = t.slice(m.index + m[0].length, m.index + m[0].length + 30).match(/^\s*(\d[\d.]{0,14})/)
      if (n) {
        const limpo = n[1].replace(/\./g, '').replace(/^0+(?=\d)/, '')
        if (limpo.length <= 12) return limpo
      }
    }
  }
  return null
}

export function lerValorNota(texto: string): number | null {
  const t = texto.replace(/\s+/g, ' ')
  const rotulos = [
    /valor\s+total\s+da\s+nota/gi,
    /valor\s+l[ií]quido\s+da\s+nfs-?e/gi,
    /valor\s+total\s+(?:do\s+servi[çc]o|dos\s+servi[çc]os|da\s+nfs-?e|da\s+presta[çc][ãa]o)/gi,
    /valor\s+(?:dos\s+servi[çc]os|do\s+servi[çc]o)/gi,
    /valor\s+l[ií]quido/gi,
    /valor\s+total/gi,
  ]
  for (const re of rotulos) {
    for (const m of t.matchAll(re)) {
      const v = t.slice(m.index + m[0].length, m.index + m[0].length + 80).match(/(?<![\d,.])(\d{1,3}(?:\.\d{3})*,\d{2})(?![\d])/)
      if (v) return lerMoeda(v[1])
    }
  }
  return null
}

// ---------- Notas fiscais (XML: NF-e, NFC-e, CT-e, NFS-e nacional e ABRASF) ----------

const conteudoTag = (xml: string, tag: string) => xml.match(new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([^<]*)</(?:\\w+:)?${tag}>`))?.[1]?.trim() ?? null
const blocoTag = (xml: string, tag: string) => xml.match(new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`))?.[1] ?? null
const primeiroBloco = (xml: string, tags: string[]) => {
  for (const t of tags) {
    const b = blocoTag(xml, t)
    if (b) return b
  }
  return null
}
const decodificar = (s: string | null) => s?.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'") ?? null
const docDo = (bloco: string | null) => (bloco ? (conteudoTag(bloco, 'CNPJ') ?? conteudoTag(bloco, 'Cnpj') ?? conteudoTag(bloco, 'CPF') ?? conteudoTag(bloco, 'Cpf')) : null)
const nomeDo = (bloco: string | null) => (bloco ? decodificar(conteudoTag(bloco, 'xNome') ?? conteudoTag(bloco, 'RazaoSocial') ?? conteudoTag(bloco, 'NomeRazaoSocial')) : null)
const dataIso = (s: string | null) => s?.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? null
const numeroXml = (s: string | null) => (s ? Number(s.replace(',', '.')) : null)

/** É um XML de nota fiscal que sabemos ler? */
export function ehXmlDeNota(xml: string) {
  return /<(?:\w+:)?(?:infNFe|infCte|infNFSe|InfNfse|CompNfse|Nfse|NFSe|infDPS|InfDeclaracaoPrestacaoServico)\b/.test(xml)
}

/**
 * Lê o XML da nota. A empresa é o emitente/prestador se estiver na base; senão o destinatário/tomador
 * (nota que o escritório emitiu para o cliente). Os demais CNPJs do XML entram depois.
 */
export function lerXml(xml: string, empresas: EmpresaBase[]): Leitura {
  let modelo = 'NF-e'
  let emit: string | null
  let dest: string | null
  let numero: string | null
  let emissao: string | null
  let valor: number | null
  if (/<(?:\w+:)?infNFe\b/.test(xml)) {
    modelo = conteudoTag(xml, 'mod') === '65' ? 'NFC-e' : 'NF-e'
    emit = blocoTag(xml, 'emit')
    dest = blocoTag(xml, 'dest')
    numero = conteudoTag(xml, 'nNF')
    emissao = dataIso(conteudoTag(xml, 'dhEmi') ?? conteudoTag(xml, 'dEmi'))
    valor = numeroXml(conteudoTag(blocoTag(xml, 'ICMSTot') ?? xml, 'vNF'))
  } else if (/<(?:\w+:)?infCte\b/.test(xml)) {
    modelo = 'CT-e'
    emit = blocoTag(xml, 'emit')
    dest = primeiroBloco(xml, ['toma', 'toma3', 'toma4', 'dest', 'rem'])
    numero = conteudoTag(xml, 'nCT')
    emissao = dataIso(conteudoTag(xml, 'dhEmi'))
    valor = numeroXml(conteudoTag(xml, 'vTPrest'))
  } else if (/<(?:\w+:)?(?:infNFSe|infDPS)\b/.test(xml)) {
    // NFS-e padrão nacional
    modelo = 'NFS-e'
    emit = primeiroBloco(xml, ['emit', 'prest'])
    dest = blocoTag(xml, 'toma')
    numero = conteudoTag(xml, 'nNFSe') ?? conteudoTag(xml, 'nDPS')
    emissao = dataIso(conteudoTag(xml, 'dhEmi') ?? conteudoTag(xml, 'dhProc') ?? conteudoTag(xml, 'dCompet'))
    valor = numeroXml(conteudoTag(xml, 'vLiq') ?? conteudoTag(xml, 'vServ'))
  } else {
    // NFS-e municipal (ABRASF e variações)
    modelo = 'NFS-e'
    emit = primeiroBloco(xml, ['PrestadorServico', 'Prestador', 'IdentificacaoPrestador'])
    dest = primeiroBloco(xml, ['TomadorServico', 'Tomador', 'IdentificacaoTomador'])
    numero = conteudoTag(blocoTag(xml, 'InfNfse') ?? xml, 'Numero')
    emissao = dataIso(conteudoTag(xml, 'DataEmissao') ?? conteudoTag(xml, 'Competencia'))
    valor = numeroXml(conteudoTag(xml, 'ValorLiquidoNfse') ?? conteudoTag(xml, 'ValorServicos'))
  }
  const cnpjEmit = docDo(emit)
  const cnpjDest = docDo(dest)
  const outros = extrairCnpjs(xml.replace(/<[^>]+>/g, ' '))
  const cnpjs = [...new Set([cnpjEmit, cnpjDest, ...outros].filter((c): c is string => !!c && c.length === 14 && cnpjValido(c)))]
  const id = identificarEmpresa(cnpjs, empresas)
  const empresa = empresas.find((e) => e.id === id.clienteId)
  const ehEmitente = !!empresa && soDigitos(empresa.cnpj).slice(0, 8) === (cnpjEmit ?? '').slice(0, 8)
  return {
    ...id,
    // emitente e destinatário clientes ao mesmo tempo: fica com o emitente, mas pede para conferir
    competencia: emissao?.slice(0, 7) ?? null,
    tipo: 'nota',
    tributo: modelo,
    vencimento: null,
    valor: valor !== null && Number.isFinite(valor) ? Math.round(valor * 100) / 100 : null,
    numero: numero?.replace(/^0+(?=\d)/, '') ?? null,
    emissao,
    contraparte: ehEmitente ? nomeDo(dest) : nomeDo(emit),
  }
}

/** "2026-11" → "Novembro/2026" */
export function nomeCompetencia(c: string) {
  const [a, m] = c.split('-')
  const nome = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'][Number(m) - 1]
  return nome ? `${nome}/${a}` : c
}

/** Mês anterior ao de hoje (competência que normalmente se está apurando). */
export function competenciaAnterior(hoje = new Date()) {
  const d = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
