// Leitura da NF-e de compra para a apuração da antecipação: XML (completo e confiável) ou PDF do DANFE (melhor
// esforço, pelo texto do PDF). Traz NF, Estado de origem e destino, NCM, produto, valor unitário, quantidade e
// alíquota interestadual de cada item, e os CNPJs do emitente e do destinatário para conferir com a empresa.
import { cnpjValido, extrairCnpjs } from '../guias/leitura'
import { itemVazio, soDigitos, sugerirAliqInter, UFS, type Item } from './calculo'

export interface NotaLida {
  arquivo: string
  origem: 'xml' | 'pdf'
  chave: string
  nf: string
  /** AAAA-MM-DD */
  emissao: string
  emitCnpj: string
  emitNome: string
  destCnpj: string
  ufOrigem: string
  ufDestino: string
  itens: Item[]
  avisos: string[]
}

/** Código IBGE da UF (2 primeiros números da chave de acesso). */
const UF_IBGE: Record<string, string> = {
  '11': 'RO', '12': 'AC', '13': 'AM', '14': 'RR', '15': 'PA', '16': 'AP', '17': 'TO', '21': 'MA', '22': 'PI', '23': 'CE', '24': 'RN', '25': 'PB',
  '26': 'PE', '27': 'AL', '28': 'SE', '29': 'BA', '31': 'MG', '32': 'ES', '33': 'RJ', '35': 'SP', '41': 'PR', '42': 'SC', '43': 'RS', '50': 'MS',
  '51': 'MT', '52': 'GO', '53': 'DF',
}

/** Origem da mercadoria (1º dígito do CST/CSOSN): 1, 2, 3 e 8 são importados → 4% (Res. SF 13/2012). */
const importado = (orig: string) => ['1', '2', '3', '8'].includes(orig)

/** Alíquota interestadual do item: a destacada (se for 4, 7 ou 12%), senão 4% para importado, senão pela rota. */
export function aliqInterDoItem(pICMS: number | null, orig: string, ufO: string, ufD: string): number | null {
  if (pICMS !== null) {
    const p = Math.round(pICMS * 100) / 100
    if (p === 4 || p === 7 || p === 12) return p / 100
  }
  if (importado(orig)) return 0.04
  return sugerirAliqInter(ufO, ufD)
}

const num = (s: string | null | undefined) => {
  const n = Number((s ?? '').trim())
  return (s ?? '').trim() && Number.isFinite(n) ? n : null
}

/** NF-e em XML (nfeProc ou NFe). Um arquivo pode ter mais de uma nota. */
export function lerNfeXml(doc: Document, arquivo: string): NotaLida[] {
  if (!doc?.documentElement || doc.getElementsByTagName('parsererror').length) return []
  const todos = (el: Document | Element, t: string) => Array.from(el.getElementsByTagNameNS('*', t))
  const um = (el: Document | Element | null | undefined, t: string) => (el ? (el.getElementsByTagNameNS('*', t)[0] ?? null) : null)
  const txt = (el: Document | Element | null | undefined, t: string) => (um(el, t)?.textContent ?? '').trim()
  const out: NotaLida[] = []
  for (const inf of todos(doc, 'infNFe')) {
    const ide = um(inf, 'ide')
    const emit = um(inf, 'emit')
    const dest = um(inf, 'dest')
    const ufO = txt(um(emit, 'enderEmit'), 'UF')
    const ufD = txt(um(dest, 'enderDest'), 'UF')
    const nf = txt(ide, 'nNF')
    const avisos: string[] = []
    if (txt(ide, 'mod') && txt(ide, 'mod') !== '55') avisos.push(`Modelo ${txt(ide, 'mod')} (não é NF-e modelo 55).`)
    if (txt(ide, 'tpNF') === '0') avisos.push('Nota de entrada emitida pelo próprio destinatário/fornecedor (tpNF = 0): confira.')
    const itens = todos(inf, 'det').map((det) => {
      const prod = um(det, 'prod')
      const icms = um(det, 'ICMS')
      const grupo = icms ? ((Array.from(icms.childNodes).find((c) => c.nodeType === 1) as Element | undefined) ?? null) : null
      const orig = txt(grupo, 'orig')
      return itemVazio({
        nf,
        ufOrigem: ufO,
        ufDestino: ufD,
        ncm: soDigitos(txt(prod, 'NCM')),
        produto: txt(prod, 'xProd'),
        valorUnit: num(txt(prod, 'vUnCom')),
        quantidade: num(txt(prod, 'qCom')),
        aliqInter: aliqInterDoItem(num(txt(grupo, 'pICMS')), orig, ufO, ufD),
      })
    })
    out.push({
      arquivo,
      origem: 'xml',
      chave: (inf.getAttribute('Id') ?? '').replace(/^NFe/, ''),
      nf,
      emissao: (txt(ide, 'dhEmi') || txt(ide, 'dEmi')).slice(0, 10),
      emitCnpj: soDigitos(txt(emit, 'CNPJ') || txt(emit, 'CPF')),
      emitNome: txt(emit, 'xNome'),
      destCnpj: soDigitos(txt(dest, 'CNPJ') || txt(dest, 'CPF')),
      ufOrigem: ufO,
      ufDestino: ufD,
      itens,
      avisos,
    })
  }
  return out
}

const valorBR = (s: string) => {
  const n = Number(s.replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

// Linha de item do DANFE: [código] descrição NCM CST/CSOSN CFOP UN QTD V.UNIT V.TOTAL [BC V.ICMS V.IPI ALÍQ.ICMS ALÍQ.IPI]
const RE_ITEM = /^(.*?)\s(\d{8})\s+(\d{3,4})\s+(\d{4})\s+(\S{1,6})\s+(\d{1,3}(?:\.\d{3})*,\d{2,4})\s+(\d{1,3}(?:\.\d{3})*,\d{2,10})\s+(\d{1,3}(?:\.\d{3})*,\d{2})((?:\s+\d{1,3}(?:\.\d{3})*,\d{2,4})*)\s*$/
const FIM_ITENS = /DADOS ADICIONAIS|C[AÁ]LCULO DO ISSQN|INFORMA[CÇ][OÕ]ES COMPLEMENTARES|RESERVADO AO FISCO/i
const CABECALHO = /DADOS D[OA]S? PRODUTOS|C[OÓ]DIGO|DESCRI[CÇ][AÃ]O|NCM|CFOP|V\.\s?UNIT|QUANT/i

/** DANFE em PDF: lê pelas linhas de texto do PDF. A chave de acesso dá o número, o CNPJ e a UF do emitente. */
export function lerDanfeLinhas(linhas: string[], arquivo: string): NotaLida | null {
  const texto = linhas.join('\n')
  const chave = texto.replace(/(\d)[ .](?=\d)/g, '$1').match(/(?<!\d)(\d{44})(?!\d)/)?.[1] ?? ''
  if (!chave && !/DANFE|NF-?e/i.test(texto)) return null
  const avisos = ['Lido do PDF (DANFE): confira os itens. O XML é mais preciso.']
  const emitCnpj = chave ? chave.slice(6, 20) : ''
  const ufO = chave ? (UF_IBGE[chave.slice(0, 2)] ?? '') : ''
  const nf = chave ? String(Number(chave.slice(25, 34))) : (texto.match(/N[º°o]\.?\s*:?\s*([\d.]{1,11})/)?.[1] ?? '').replace(/\./g, '')
  const cnpjs = extrairCnpjs(texto)
  const destCnpj = cnpjs.find((c) => c !== emitCnpj) ?? ''
  // UF do destinatário: primeira sigla de UF nas linhas do quadro "Destinatário/Remetente"
  let ufD = ''
  const iDest = linhas.findIndex((l) => /DESTINAT[AÁ]RIO/i.test(l))
  if (iDest >= 0)
    for (const l of linhas.slice(iDest + 1, iDest + 10)) {
      const uf = l.match(/(?:^|\s)([A-Z]{2})(?=\s|$)/g)?.map((x) => x.trim()).find((x) => (UFS as readonly string[]).includes(x))
      if (uf) {
        ufD = uf
        break
      }
    }
  if (!ufD) avisos.push('Não encontrei a UF do destinatário: confira o Estado de destino.')
  const emissao = (() => {
    const m = texto.match(/EMISS[AÃ]O[^\d]{0,40}(\d{2})\/(\d{2})\/(\d{4})/i)
    return m ? `${m[3]}-${m[2]}-${m[1]}` : ''
  })()

  const itens: Item[] = []
  let dentro = false
  for (const l of linhas) {
    if (/DADOS D[OA]S? PRODUTOS/i.test(l)) dentro = true
    if (FIM_ITENS.test(l)) dentro = false
    const m = l.match(RE_ITEM)
    if (m) {
      dentro = true
      const resto = [...(m[9] ?? '').matchAll(/\d{1,3}(?:\.\d{3})*,\d{2,4}/g)].map((x) => valorBR(x[0]) ?? 0)
      // as duas últimas colunas são a alíquota do ICMS e a do IPI
      const pICMS = resto.length >= 2 ? resto[resto.length - 2] : null
      let desc = m[1].trim().split(/\s+/)
      if (desc.length > 1 && /\d/.test(desc[0])) desc = desc.slice(1) // código do produto
      itens.push(
        itemVazio({
          nf,
          ufOrigem: ufO,
          ufDestino: ufD || 'SP',
          ncm: m[2],
          produto: desc.join(' '),
          quantidade: valorBR(m[6]),
          valorUnit: valorBR(m[7]),
          aliqInter: aliqInterDoItem(pICMS, m[3][0], ufO, ufD),
        }),
      )
      continue
    }
    // descrição quebrada em mais de uma linha
    const ult = itens[itens.length - 1]
    if (dentro && ult && l.trim() && l.length < 90 && !CABECALHO.test(l) && !/\d+,\d{2}/.test(l)) ult.produto = `${ult.produto} ${l.trim()}`.trim()
  }
  if (!itens.length) avisos.push('Não consegui ler os itens deste PDF. Use o XML da nota.')
  return { arquivo, origem: 'pdf', chave, nf, emissao, emitCnpj, emitNome: '', destCnpj, ufOrigem: ufO, ufDestino: ufD, itens, avisos }
}

export type Conferencia = { situacao: 'ok' | 'filial' | 'outra' | 'venda' | 'sem'; texto: string }

/** O destinatário tem de ser a empresa apurada (ou uma filial, mesma raiz do CNPJ). */
export function conferirEmpresa(n: NotaLida, cnpjEmpresa: string | null): Conferencia {
  const emp = soDigitos(cnpjEmpresa ?? '')
  if (!emp) return { situacao: 'sem', texto: 'A empresa está sem CNPJ na Base de Clientes: não deu para conferir.' }
  if (n.emitCnpj === emp) return { situacao: 'venda', texto: 'A empresa é a EMITENTE desta nota (venda/saída), não a compradora.' }
  if (n.destCnpj === emp) return { situacao: 'ok', texto: 'Destinatário confere com a empresa.' }
  if (n.destCnpj.length === 14 && n.destCnpj.slice(0, 8) === emp.slice(0, 8)) return { situacao: 'filial', texto: 'Destinatário é outro estabelecimento da mesma empresa (mesma raiz de CNPJ).' }
  if (!n.destCnpj) return { situacao: 'outra', texto: 'Não encontrei o CNPJ do destinatário na nota.' }
  return { situacao: 'outra', texto: `Destinatário (${cnpjValido(n.destCnpj) ? n.destCnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : n.destCnpj}) não é a empresa selecionada.` }
}

/** Linhas de texto do PDF, agrupadas pela altura na página (pdf.js, carregado só quando usado). */
async function linhasDoPdf(buf: ArrayBuffer): Promise<string[]> {
  const { importarModulo } = await import('../../lib/importar')
  const pdfjs = await importarModulo(() => import('pdfjs-dist'))
  const worker = await importarModulo(() => import('pdfjs-dist/build/pdf.worker.min.mjs?url'))
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise
  const linhas: string[] = []
  for (let p = 1; p <= doc.numPages; p++) {
    const conteudo = await (await doc.getPage(p)).getTextContent()
    const porY = new Map<number, { x: number; t: string }[]>()
    for (const it of conteudo.items) {
      if (!('str' in it) || !it.str.trim()) continue
      const y = Math.round(it.transform[5] / 3) * 3
      porY.set(y, [...(porY.get(y) ?? []), { x: it.transform[4], t: it.str.trim() }])
    }
    for (const [, its] of [...porY.entries()].sort((a, b) => b[0] - a[0]))
      linhas.push(
        its
          .sort((a, b) => a.x - b.x)
          .map((i) => i.t)
          .join(' '),
      )
  }
  await doc.destroy().catch(() => {})
  return linhas
}

/** Lê vários arquivos (XML, PDF ou .zip com eles). */
export async function lerArquivosNota(arquivos: File[]): Promise<{ notas: NotaLida[]; erros: string[] }> {
  const notas: NotaLida[] = []
  const erros: string[] = []
  const lerUm = async (nome: string, dados: Uint8Array) => {
    const ext = nome.toLowerCase().split('.').pop()
    try {
      if (ext === 'xml') {
        const doc = new DOMParser().parseFromString(new TextDecoder().decode(dados), 'application/xml')
        const lidas = lerNfeXml(doc, nome)
        if (!lidas.length) erros.push(`${nome}: não é o XML de uma NF-e.`)
        notas.push(...lidas)
      } else if (ext === 'pdf') {
        const n = lerDanfeLinhas(await linhasDoPdf(dados.slice().buffer), nome)
        if (n) notas.push(n)
        else erros.push(`${nome}: não parece um DANFE de NF-e.`)
      } else if (ext === 'zip') {
        const { unzipSync } = await import('fflate')
        for (const [n, d] of Object.entries(unzipSync(dados))) if (/\.(xml|pdf)$/i.test(n)) await lerUm(n.split('/').pop() ?? n, d)
      } else erros.push(`${nome}: envie XML, PDF ou .zip.`)
    } catch (e) {
      erros.push(`${nome}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  for (const f of arquivos) await lerUm(f.name, new Uint8Array(await f.arrayBuffer()))
  // XML e PDF da mesma nota: fica o XML
  const porChave = new Map<string, NotaLida>()
  const semChave: NotaLida[] = []
  for (const n of notas) {
    if (!n.chave) semChave.push(n)
    else if (!porChave.has(n.chave) || (porChave.get(n.chave)!.origem === 'pdf' && n.origem === 'xml')) porChave.set(n.chave, n)
  }
  return { notas: [...porChave.values(), ...semChave], erros }
}
