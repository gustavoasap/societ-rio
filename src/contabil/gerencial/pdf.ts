// Leitura do balancete e da DRE em PDF (gerados pelo sistema contábil). O texto de cada página é agrupado em linhas
// pela posição; cada linha com classificação + 4 valores vira uma conta do balancete, e cada linha com descrição + valor
// vira uma linha da DRE. O razão em PDF ainda não é lido (use Excel/CSV).
import { importarModulo } from '../../lib/importar'
import { juntarLetras, limparContas, periodoDoCabecalho, tipoDoTexto, type ArquivoLido, type ContaBal, type LinhaDreLida } from './leitura'
import { numeroDe } from '../fornecedores/razao'

const r2 = (v: number) => Math.round(v * 100) / 100
const NUM = String.raw`\(?-?[\d.]+,\d{2}\)?`

/** Linhas de texto do PDF, na ordem de leitura (de cima para baixo, da esquerda para a direita). */
export async function linhasDoPdf(dados: ArrayBuffer | Uint8Array): Promise<string[]> {
  const pdfjs = await importarModulo(() => import('pdfjs-dist'))
  const worker = await importarModulo(() => import('pdfjs-dist/build/pdf.worker.min.mjs?url'))
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const doc = await pdfjs.getDocument({ data: dados instanceof Uint8Array ? dados : new Uint8Array(dados) }).promise
  const linhas: string[] = []
  for (let p = 1; p <= doc.numPages; p++) {
    const pag = await doc.getPage(p)
    const conteudo = await pag.getTextContent()
    linhas.push(...agruparLinhas(conteudo.items as { str?: string; transform?: number[] }[]))
  }
  return linhas
}

/** Agrupa os pedaços de texto do pdf.js em linhas pela coordenada vertical. Exportada para teste. */
export function agruparLinhas(itens: { str?: string; transform?: number[] }[]): string[] {
  const porY: { y: number; partes: { x: number; t: string }[] }[] = []
  for (const it of itens) {
    if (!it.str || !it.str.trim() || !it.transform) continue
    const y = it.transform[5]
    const x = it.transform[4]
    let l = porY.find((g) => Math.abs(g.y - y) <= 2.5)
    if (!l) {
      l = { y, partes: [] }
      porY.push(l)
    }
    l.partes.push({ x, t: it.str })
  }
  return porY
    .sort((a, b) => b.y - a.y)
    .map((l) =>
      l.partes
        .sort((a, b) => a.x - b.x)
        .map((p) => p.t.trim())
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
}

// ---------------------------------------------------------------- balancete

// classificação · [S/A] · [código reduzido] · descrição · saldo anterior [D/C] · débito · crédito · saldo atual [D/C]
const RE_BAL = new RegExp(String.raw`^(\d+(?:\.\d+)+)\s+(?:([SA])\s+)?(?:(\d+)\s+)?(.+?)\s+(${NUM})\s*([DC])?\s+(${NUM})\s+(${NUM})\s+(${NUM})\s*([DC])?$`)

const comLado = (v: string, lado: string | undefined) => {
  const n = numeroDe(v) ?? 0
  return lado === 'C' ? -Math.abs(n) : lado === 'D' ? Math.abs(n) : n
}

export function balanceteDeLinhas(linhas: string[]): ContaBal[] {
  const contas: ContaBal[] = []
  for (const l of linhas) {
    const m = l.match(RE_BAL)
    if (!m) continue
    const [, cls, sa, cod, nome, ant, ladoAnt, d, c, atual, ladoAtual] = m
    contas.push({
      cls,
      cod: cod ?? '',
      nome: nome.trim(),
      ant: r2(comLado(ant, ladoAnt)),
      d: r2(Math.abs(numeroDe(d) ?? 0)),
      c: r2(Math.abs(numeroDe(c) ?? 0)),
      atual: r2(comLado(atual, ladoAtual)),
      sint: sa ? sa === 'S' : undefined,
    })
  }
  return limparContas(contas)
}

// ---------------------------------------------------------------- DRE

const IGNORAR_DRE = /^(empresa|cidade|cnpj|cpf|crc|p[aá]gina|unidade monet|s[oó]cio|contador|hist[oó]rico\b|e-?mail|termos|responsabilidades|declaro|em cumprimento|conformidade|assinamos|[aà]s exig|compet[eê]ncia|inventário|foram sob)/i

/** Linha da DRE: descrição seguida do valor (e, às vezes, da coluna de %). */
const RE_DRE = new RegExp(String.raw`^(.*?[A-Za-zÀ-ú)].*?)\s+(${NUM})\s*([DC])?(?:\s+-?[\d.]+,\d+)?\s*$`)

export function dreDeLinhas(linhas: string[]): LinhaDreLida[] {
  const r: LinhaDreLida[] = []
  for (const bruta of linhas) {
    const l = bruta.trim()
    if (!l || IGNORAR_DRE.test(l) || /ASSESSORIA|Tel:|WhatsApp/i.test(l)) continue
    const m = l.match(RE_DRE)
    if (!m) continue
    const desc = m[1].replace(/^[\s=+\-–]+/, '').trim()
    if (desc.length < 3 || /\d{2}\/\d{2}\/\d{4}/.test(desc)) continue
    let v = numeroDe(m[2]) ?? 0
    if (m[3] === 'D') v = -Math.abs(v)
    r.push({ desc: juntarLetras(desc), valor: r2(v) })
  }
  return r
}

/** Lê o PDF já convertido em linhas: reconhece tipo e período e devolve o conteúdo. */
export function lerLinhasPdf(linhas: string[]): ArquivoLido {
  const topo = linhas.slice(0, 25).join(' ')
  const tipo = tipoDoTexto(topo)
  if (!tipo) throw new Error('Não reconheci o PDF. Envie o Balancete ou a DRE gerados pelo sistema contábil.')
  if (tipo === 'razao') throw new Error('Razão em PDF ainda não é lido aqui. Exporte o razão em Excel (.xlsx) ou .csv.')
  const per = periodoDoCabecalho(topo)
  const semPer = per ? [] : ['Período não encontrado no cabeçalho: informe as datas.']
  if (tipo === 'balancete') {
    const contas = balanceteDeLinhas(linhas)
    if (!contas.length) throw new Error('Nenhuma conta encontrada no PDF do balancete (esperado: classificação, descrição, saldo anterior, débito, crédito e saldo atual).')
    return { tipo, ini: per?.ini ?? '', fim: per?.fim ?? '', balancete: contas, avisos: semPer }
  }
  const dre = dreDeLinhas(linhas)
  if (!dre.length) throw new Error('Nenhuma linha com valor encontrada no PDF da DRE.')
  return { tipo, ini: per?.ini ?? '', fim: per?.fim ?? '', dre, avisos: semPer }
}
