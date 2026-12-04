// Leitor do relatório de notas fiscais de serviço (NFS-e) do Conta Azul (Vendas › Notas fiscais › Exportar).
// CSV com ";" em ISO-8859-1. Colunas usadas: Nome/Documento do cliente, Data de emissão (ou Data do RPS,
// quando a nota não saiu), RPS, Série, Número, Descrição do serviço, Status, Valor base, Valor total,
// ISS retido, Valor do ISS e as retenções federais. Também aceita .xlsx com o mesmo cabeçalho.
import { lerNumeroBR } from '../../lib/format'

export interface NotaImportada {
  chave: string
  serie: string | null
  rps: string | null
  numero: string | null
  data_emissao: string
  cnpj: string | null
  cliente_nome: string
  descricao: string | null
  status: string
  valor_base: number
  valor_total: number
  iss_retido: boolean
  valor_iss: number
  valor_retencoes: number
}

export interface ResultadoLeitura {
  notas: NotaImportada[]
  ignoradas: string[]
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

/** "25-11-2026", "25/11/2026" ou "2026-11-25" → "2026-11-25". */
export function dataNota(v: string | undefined): string | null {
  const s = (v ?? '').trim()
  let m = s.match(/^(\d{2})[-/.](\d{2})[-/.](\d{4})/)
  if (m) return `${m[3]}-${m[2]}-${m[1]}`
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null
}

const num = (v: string | undefined) => lerNumeroBR(v) ?? 0
const so = (v: string | undefined) => (v ?? '').replace(/\D/g, '') || null

export function lerRelatorioNfse(linhas: string[][], arquivo = ''): ResultadoLeitura {
  const iCab = linhas.findIndex((l) => l.some((c) => norm(c) === 'status') && l.some((c) => norm(c).startsWith('nome do cliente')))
  if (iCab < 0) throw new Error(`${arquivo || 'Arquivo'}: não parece o relatório de notas fiscais de serviço do Conta Azul (falta o cabeçalho "Nome do cliente" / "Status").`)
  const cab = linhas[iCab].map(norm)
  const col = (...nomes: string[]) => {
    for (const n of nomes) {
      const i = cab.indexOf(n)
      if (i >= 0) return i
    }
    return -1
  }
  const c = {
    nome: col('nome do cliente'),
    doc: col('documento do cliente', 'cnpj do cliente', 'cpf/cnpj'),
    emissao: col('data de emissao'),
    rps: col('data do rps'),
    nrps: col('rps'),
    serie: col('serie'),
    numero: col('numero'),
    desc: col('descricao do servico'),
    status: col('status'),
    base: col('valor base'),
    total: col('valor total'),
    issRet: col('iss retido'),
    iss: col('valor do iss'),
    ret: ['valor do inss', 'valor do pis', 'valor do cofins', 'valor do csll', 'valor do irrf'].map((n) => col(n)),
  }
  const notas: NotaImportada[] = []
  const ignoradas: string[] = []
  for (let i = iCab + 1; i < linhas.length; i++) {
    const l = linhas[i]
    const g = (k: number) => (k >= 0 ? (l[k] ?? '').trim() : '')
    const nome = g(c.nome)
    if (!nome) continue
    const data = dataNota(g(c.emissao)) ?? dataNota(g(c.rps))
    if (!data) {
      ignoradas.push(`Linha ${i + 1} (${nome}): sem data de emissão`)
      continue
    }
    const serie = g(c.serie) || null
    const rps = g(c.nrps) || null
    const numero = g(c.numero) || null
    const base = num(g(c.base))
    const total = c.total >= 0 && g(c.total) ? num(g(c.total)) : base
    const issRetido = /^s/i.test(norm(g(c.issRet)))
    notas.push({
      chave: rps ? `${serie ?? ''}|${rps}` : `${serie ?? ''}|n${numero ?? ''}|${so(g(c.doc)) ?? nome}|${data}`,
      serie,
      rps,
      numero,
      data_emissao: data,
      cnpj: so(g(c.doc)),
      cliente_nome: nome,
      descricao: g(c.desc).replace(/\s+/g, ' ').trim() || null,
      status: g(c.status) || 'Emitida',
      valor_base: base,
      valor_total: total,
      iss_retido: issRetido,
      valor_iss: num(g(c.iss)),
      valor_retencoes: Math.round(c.ret.reduce((s, k) => s + num(g(k)), 0) * 100) / 100,
    })
  }
  // A mesma chave repetida no arquivo: fica a última (situação mais recente)
  const unicas = new Map(notas.map((n) => [n.chave, n]))
  return { notas: [...unicas.values()], ignoradas }
}
