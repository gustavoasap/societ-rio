// PDF das respostas, gerado no navegador (nada passa por outro servidor): uma seção por página.
import { semAcentos } from '../gerador'
import { montarBlocos } from './motor'
import type { Estrutura, Respostas } from './tipos'

const M = 16
const L = 210
const A = 297

/** A fonte padrão do PDF só tem caracteres latinos: troca os parecidos e tira emojis e símbolos. */
export const textoPdf = (t: string) =>
  t
    .normalize('NFC')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00a0/g, ' ')
    .replace(/[^\n\x20-\x7e\u00a1-\u00ff]/g, '')

/** Sem acentos: alguns navegadores descartam o nome do arquivo quando há caracteres especiais. */
export const nomeArquivoPdf = (formulario: string, cliente: string) =>
  `${semAcentos(`${cliente} - ${formulario}`).replace(/[^\x20-\x7e]/g, '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()}.pdf`

async function logo(): Promise<string | null> {
  try {
    const b = await (await fetch('/logo-asap.png')).blob()
    return await new Promise((ok, falha) => {
      const l = new FileReader()
      l.onload = () => ok(l.result as string)
      l.onerror = falha
      l.readAsDataURL(b)
    })
  } catch {
    return null
  }
}

export interface DadosPdf {
  formulario: string
  cliente: string
  estrutura: Estrutura
  respostas: Respostas
  data: Date
}

export async function montarPdf({ formulario, cliente, estrutura, respostas, data }: DadosPdf) {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const img = await logo()
  const quando = data.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
  let y = 0

  const cabecalho = (titulo: string) => {
    doc.setFillColor(17, 29, 56).rect(0, 0, L, 26, 'F')
    if (img) doc.addImage(img, 'PNG', M, 7.5, 44, 11.1, 'logo')
    doc.setTextColor(255).setFont('helvetica', 'normal').setFontSize(8.5)
    doc.text(doc.splitTextToSize(textoPdf(formulario), 105), L - M, 11, { align: 'right' })
    doc.setTextColor(17, 29, 56).setFont('helvetica', 'bold').setFontSize(15)
    const t = doc.splitTextToSize(textoPdf(titulo), L - 2 * M) as string[]
    doc.text(t, M, 38)
    y = 38 + (t.length - 1) * 6.5 + 5
    doc.setTextColor(110).setFont('helvetica', 'normal').setFontSize(9)
    doc.text(doc.splitTextToSize(textoPdf(`Cliente: ${cliente}   |   Enviado em ${quando}`), L - 2 * M), M, y)
    y += 4
    doc.setDrawColor(58, 102, 255).setLineWidth(0.6).line(M, y, L - M, y)
    y += 8
  }

  montarBlocos(estrutura, respostas).forEach((b, i) => {
    if (i) doc.addPage()
    cabecalho(b.titulo)
    const espaco = (h: number) => {
      if (y + h <= A - 18) return
      doc.addPage()
      cabecalho(`${b.titulo} (continuação)`)
    }
    if (b.aviso) {
      const t = doc.setFont('helvetica', 'italic').setFontSize(9).setTextColor(90).splitTextToSize(textoPdf(b.aviso), L - 2 * M) as string[]
      doc.text(t, M, y)
      y += t.length * 4.2 + 4
    }
    for (const l of b.linhas) {
      if (l.grupo) {
        espaco(16)
        doc.setFont('helvetica', 'bold').setFontSize(10.5).setTextColor(36, 73, 245)
        doc.text(textoPdf(l.valor ? `${l.rotulo} (${l.valor})` : l.rotulo), M, y + 2)
        y += 8
        continue
      }
      doc.setFont('helvetica', 'bold').setFontSize(8.5)
      const rotulo = doc.splitTextToSize(textoPdf(l.rotulo), 56) as string[]
      doc.setFont('helvetica', 'normal').setFontSize(10)
      const valor = doc.splitTextToSize(textoPdf(l.valor) || '-', L - 2 * M - 60) as string[]
      let resto = valor
      let primeiro = true
      // Resposta maior que a página continua na seguinte
      while (resto.length) {
        espaco(Math.max(primeiro ? rotulo.length * 3.8 : 0, Math.min(resto.length, 3) * 4.6) + 2)
        const parte = resto.slice(0, Math.max(1, Math.floor((A - 18 - y) / 4.6)))
        if (primeiro) {
          doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(100)
          doc.text(rotulo, M, y)
        }
        doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(25)
        doc.text(parte, M + 60, y)
        y += Math.max(primeiro ? rotulo.length * 3.8 : 0, parte.length * 4.6)
        resto = resto.slice(parte.length)
        primeiro = false
      }
      doc.setDrawColor(228).setLineWidth(0.2).line(M, y - 1.2, L - M, y - 1.2)
      y += 4
    }
  })

  const total = doc.getNumberOfPages()
  for (let p = 1; p <= total; p++) {
    doc.setPage(p).setFont('helvetica', 'normal').setFontSize(8).setTextColor(140)
    doc.text('ASAP Assessoria Contábil', M, A - 9)
    doc.text(`Página ${p} de ${total}`, L - M, A - 9, { align: 'right' })
  }
  return doc
}

export async function baixarPdf(d: DadosPdf) {
  const url = URL.createObjectURL((await montarPdf(d)).output('blob'))
  const a = document.createElement('a')
  a.href = url
  a.download = nomeArquivoPdf(d.formulario, d.cliente)
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
