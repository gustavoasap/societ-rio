// Guias de Imposto, Relatórios de Apuração e Notas Fiscais emitidas: leitura dos arquivos no navegador e gravação no Supabase
// (bucket privado `guias-impostos` + tabela `fis_guias`).
import { zipSync } from 'fflate'
import { supabase } from '../../lib/supabase'
import { importarModulo } from '../../lib/importar'
import { textoComOcr } from '../../administrativo/ocr'
import { extrairCnpjs, type TipoDoc } from './leitura'

export const BUCKET = 'guias-impostos'
export const LIMITE = 25 * 1024 * 1024

export interface Guia {
  id: string
  cliente_id: string
  competencia: string
  tipo: TipoDoc
  tributo: string
  vencimento: string | null
  valor: number | null
  numero: string | null
  emissao: string | null
  contraparte: string | null
  cnpj_lido: string | null
  caminho: string
  nome: string
  tamanho: number
  created_at: string
}

export const CAMPOS = 'id, cliente_id, competencia, tipo, tributo, vencimento, valor, numero, emissao, contraparte, cnpj_lido, caminho, nome, tamanho, created_at'

export const tamanhoArquivo = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

export async function hashArquivo(buf: ArrayBuffer) {
  const h = await crypto.subtle.digest('SHA-256', buf)
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Texto das primeiras páginas do PDF. Se não houver texto com CNPJ (guia escaneada / foto), lê pela imagem (OCR).
 * O pdf.js toma posse do buffer, por isso cada leitura usa uma cópia.
 */
export async function textoDoPdf(buf: ArrayBuffer, progresso?: (m: string) => void): Promise<string> {
  const pdfjs = await importarModulo(() => import('pdfjs-dist'))
  const worker = await importarModulo(() => import('pdfjs-dist/build/pdf.worker.min.mjs?url'))
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf.slice(0)) }).promise
  const partes: string[] = []
  for (let p = 1; p <= Math.min(doc.numPages, 4); p++) {
    const c = await (await doc.getPage(p)).getTextContent()
    partes.push(c.items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : ' ') : '')).join(''))
  }
  await doc.destroy().catch(() => {})
  const texto = partes.join('\n')
  if (extrairCnpjs(texto).length || texto.replace(/\s/g, '').length > 400) return texto
  progresso?.('lendo a imagem (OCR)...')
  const ocr = await textoComOcr(buf.slice(0), { maxPaginas: 2, bastou: (t) => extrairCnpjs(t).length > 0 })
  return `${texto}\n${ocr}`
}

/** Texto do XML respeitando a codificação declarada (UTF-8 ou ISO-8859-1). */
export function textoDoXml(buf: ArrayBuffer) {
  const inicio = new TextDecoder('latin1').decode(buf.slice(0, 200))
  const cod = inicio.match(/encoding=["']([\w-]+)["']/i)?.[1]?.toLowerCase() ?? 'utf-8'
  try {
    return new TextDecoder(cod).decode(buf)
  } catch {
    return new TextDecoder('utf-8').decode(buf)
  }
}

export const tipoMime = (nome: string) => (/\.xml$/i.test(nome) ? 'application/xml' : 'application/pdf')

function nomeSeguro(nome: string) {
  const base = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_').slice(-120)
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${base || 'arquivo.pdf'}`
}

export interface NovaGuia {
  cliente_id: string
  competencia: string
  tipo: TipoDoc
  tributo: string
  vencimento: string | null
  valor: number | null
  numero: string | null
  emissao: string | null
  contraparte: string | null
  cnpj_lido: string | null
  hash: string
}

/** Envia o arquivo e grava o registro. 'repetido' = esse mesmo arquivo já está salvo para a empresa. */
export async function salvarGuia(arquivo: File, dados: NovaGuia): Promise<'ok' | 'repetido'> {
  const { data: existe } = await supabase.from('fis_guias').select('id').eq('cliente_id', dados.cliente_id).eq('hash', dados.hash).maybeSingle()
  if (existe) return 'repetido'
  const caminho = `${dados.cliente_id}/${dados.competencia}/${nomeSeguro(arquivo.name)}`
  const { error } = await supabase.storage.from(BUCKET).upload(caminho, arquivo, { contentType: tipoMime(arquivo.name), upsert: false })
  if (error) throw new Error(error.message)
  const { error: e2 } = await supabase.from('fis_guias').insert({ ...dados, caminho, nome: arquivo.name, tamanho: arquivo.size })
  if (e2) {
    await supabase.storage.from(BUCKET).remove([caminho])
    if (e2.code === '23505') return 'repetido'
    throw new Error(e2.message)
  }
  return 'ok'
}

export async function baixarGuia(g: Pick<Guia, 'caminho' | 'nome'>) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(g.caminho, 120, { download: g.nome })
  if (error || !data) throw new Error(error?.message ?? 'Não foi possível baixar o arquivo.')
  window.open(data.signedUrl, '_blank', 'noopener')
}

/** Junta os arquivos num .zip (sem recomprimir os PDFs). Nomes repetidos ganham (2), (3)... */
export async function zipGuias(guias: Pick<Guia, 'caminho' | 'nome'>[], progresso?: (feitos: number) => void) {
  const arquivos: Record<string, [Uint8Array, { level: 0 }]> = {}
  let feitos = 0
  for (const g of guias) {
    const { data, error } = await supabase.storage.from(BUCKET).download(g.caminho)
    if (error || !data) throw new Error(`${g.nome}: ${error?.message ?? 'não foi possível baixar.'}`)
    let nome = g.nome.replace(/[\\/:*?"<>|]+/g, '_')
    for (let n = 2; arquivos[nome]; n++) nome = g.nome.replace(/(\.[^.]+)?$/, ` (${n})$1`)
    arquivos[nome] = [new Uint8Array(await data.arrayBuffer()), { level: 0 }]
    progresso?.(++feitos)
  }
  return zipSync(arquivos)
}

export async function excluirGuia(g: Pick<Guia, 'id' | 'caminho'>) {
  const { error } = await supabase.storage.from(BUCKET).remove([g.caminho])
  if (error) throw new Error(error.message)
  const { error: e2 } = await supabase.from('fis_guias').delete().eq('id', g.id)
  if (e2) throw new Error(e2.message)
}
