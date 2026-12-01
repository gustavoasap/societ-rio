// Texto de um PDF no navegador (pdf.js), linha a linha — usado para ler a MAED no recibo da DCTFWeb.
import { importarModulo } from '../../lib/importar'

export async function textoDoPdf(bytes: Uint8Array): Promise<string> {
  const pdfjs = await importarModulo(() => import('pdfjs-dist'))
  const worker = await importarModulo(() => import('pdfjs-dist/build/pdf.worker.min.mjs?url'))
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const doc = await pdfjs.getDocument({ data: bytes }).promise
  const linhas: string[] = []
  for (let p = 1; p <= doc.numPages; p++) {
    const conteudo = await (await doc.getPage(p)).getTextContent()
    const porY = new Map<number, { x: number; t: string }[]>()
    for (const item of conteudo.items) {
      if (!('str' in item) || !item.str.trim()) continue
      const y = Math.round(item.transform[5] / 3) * 3
      porY.set(y, [...(porY.get(y) ?? []), { x: item.transform[4], t: item.str }])
    }
    ;[...porY.entries()].sort((a, b) => b[0] - a[0]).forEach(([, itens]) => linhas.push(itens.sort((a, b) => a.x - b.x).map((i) => i.t).join(' ')))
  }
  return linhas.join('\n')
}

export const base64ParaBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
