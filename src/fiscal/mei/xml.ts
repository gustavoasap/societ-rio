// Leitura dos XMLs de notas do MEI: NF-e (55), NFC-e (65), NFS-e padrão nacional, NFS-e municipal (ABRASF)
// e eventos de cancelamento. Recebe o XML já convertido em Document (DOMParser no navegador, xmldom nos testes).
import { r2, type NotaMei } from './calculo'

export type ItemXml =
  | { k: 'ign'; arquivo: string; motivo: string }
  | { k: 'cancel'; chave: string }
  | {
      k: 'nfe'
      arquivo: string
      chave: string
      t: 'NF-e' | 'NFC-e'
      n: string
      d: string
      emit: { cnpj: string; nome: string }
      dest: { cnpj: string; nome: string }
      venda: number
      devCompra: number
      devVenda: number
      cfops: string
      cancelada: boolean
    }
  | { k: 'nfse'; arquivo: string; chave: string; n: string; d: string; emit: { cnpj: string; nome: string }; tomador: string; /** CNPJ/CPF do tomador (só dígitos) */ tomadorDoc?: string; v: number; cancelada: boolean }

const soDig = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '')
const num = (s: string) => {
  const x = parseFloat(s.replace(',', '.'))
  return Number.isFinite(x) ? x : 0
}

/** Natureza do CFOP para a receita do MEI. */
export function classeCfop(cfop: string): 'venda' | 'devCompra' | 'devVenda' | 'outro' {
  const c = soDig(cfop)
  if (c.length !== 4) return 'outro'
  const o = c[0]
  const r = Number(c.slice(1))
  if ('567'.includes(o)) {
    if (
      (r >= 101 && r <= 125) ||
      (r >= 401 && r <= 405) ||
      r === 501 ||
      r === 502 ||
      (r >= 651 && r <= 656) ||
      r === 667 ||
      (r >= 251 && r <= 258) ||
      (r >= 301 && r <= 307) ||
      (r >= 351 && r <= 360) ||
      r === 932 ||
      r === 933
    )
      return 'venda'
    if ([201, 202, 410, 411].includes(r)) return 'devCompra'
    return 'outro'
  }
  if ('123'.includes(o) && [201, 202, 203, 204, 410, 411].includes(r)) return 'devVenda'
  return 'outro'
}

export function lerXml(doc: Document, arquivo: string): ItemXml[] {
  if (!doc?.documentElement || doc.getElementsByTagName('parsererror').length) return [{ k: 'ign', arquivo, motivo: 'Arquivo não é um XML válido' }]
  const todos = (el: Document | Element, t: string) => Array.from(el.getElementsByTagNameNS('*', t))
  const um = (el: Document | Element | null | undefined, t: string) => (el ? (el.getElementsByTagNameNS('*', t)[0] ?? null) : null)
  const txt = (el: Document | Element | null | undefined, t: string) => (um(el, t)?.textContent ?? '').trim()
  const out: ItemXml[] = []

  // Eventos de cancelamento de NF-e / NFC-e (110111 = cancelamento, 110112 = cancelamento por substituição)
  for (const ev of todos(doc, 'infEvento')) {
    const chave = txt(ev, 'chNFe')
    const tp = txt(ev, 'tpEvento')
    if (chave && (tp === '110111' || tp === '110112')) out.push({ k: 'cancel', chave })
  }

  // NF-e e NFC-e
  for (const inf of todos(doc, 'infNFe')) {
    const ide = um(inf, 'ide')
    const emit = um(inf, 'emit')
    const dest = um(inf, 'dest')
    const chave = (inf.getAttribute('Id') ?? '').replace(/^NFe/, '') || `NFe-${soDig(txt(emit, 'CNPJ'))}-${txt(ide, 'nNF')}`
    const tpNF = txt(ide, 'tpNF')
    const stat = txt(doc, 'cStat')
    let venda = 0
    let devCompra = 0
    let devVenda = 0
    const cfops = new Set<string>()
    for (const det of todos(inf, 'det')) {
      const p = um(det, 'prod')
      const cfop = txt(p, 'CFOP')
      cfops.add(cfop)
      const v = num(txt(p, 'vProd')) + num(txt(p, 'vFrete')) + num(txt(p, 'vSeg')) + num(txt(p, 'vOutro')) - num(txt(p, 'vDesc'))
      const cl = classeCfop(cfop)
      if (cl === 'venda' && tpNF === '1') venda += v
      else if (cl === 'devCompra' && tpNF === '1') devCompra += v
      else if (cl === 'devVenda') devVenda += v
    }
    out.push({
      k: 'nfe',
      arquivo,
      chave,
      t: txt(ide, 'mod') === '65' ? 'NFC-e' : 'NF-e',
      n: txt(ide, 'nNF'),
      d: (txt(ide, 'dhEmi') || txt(ide, 'dEmi')).slice(0, 10),
      emit: { cnpj: soDig(txt(emit, 'CNPJ') || txt(emit, 'CPF')), nome: txt(emit, 'xNome') },
      dest: { cnpj: soDig(txt(dest, 'CNPJ') || txt(dest, 'CPF')), nome: txt(dest, 'xNome') },
      venda: r2(venda),
      devCompra: r2(devCompra),
      devVenda: r2(devVenda),
      cfops: [...cfops].filter(Boolean).join(', '),
      cancelada: stat === '101' || stat === '151',
    })
  }

  // NFS-e padrão nacional
  for (const inf of todos(doc, 'infNFSe')) {
    const emit = um(inf, 'emit')
    const prest = um(inf, 'prest')
    const toma = um(inf, 'toma')
    const cnpj = soDig(txt(emit, 'CNPJ') || txt(prest, 'CNPJ') || txt(emit, 'CPF'))
    const v = num(txt(um(inf, 'vServPrest'), 'vServ')) - num(txt(inf, 'vDescIncond'))
    out.push({
      k: 'nfse',
      arquivo,
      chave: (inf.getAttribute('Id') ?? '').replace(/^NFS/, '') || `NFSE-${cnpj}-${txt(inf, 'nNFSe')}`,
      n: txt(inf, 'nNFSe'),
      d: (txt(inf, 'dCompet') || txt(inf, 'dhEmi') || txt(inf, 'dhProc')).slice(0, 10),
      emit: { cnpj, nome: txt(emit, 'xNome') },
      tomador: txt(toma, 'xNome'),
      tomadorDoc: soDig(txt(toma, 'CNPJ') || txt(toma, 'CPF')),
      v: r2(v),
      cancelada: false,
    })
  }
  // Eventos da NFS-e nacional: e101101 = cancelamento, e105102 = cancelamento por substituição
  for (const el of todos(doc, 'infPedReg')) {
    const chave = txt(el, 'chNFSe')
    if (chave && (um(el, 'e101101') || um(el, 'e105102'))) out.push({ k: 'cancel', chave })
  }

  // NFS-e municipal (ABRASF)
  for (const inf of todos(doc, 'InfNfse')) {
    const n = txt(inf, 'Numero')
    const prest = um(inf, 'PrestadorServico') ?? um(inf, 'Prestador')
    const toma = um(inf, 'TomadorServico') ?? um(inf, 'Tomador')
    const cnpj = soDig(txt(prest, 'Cnpj') || txt(prest, 'Cpf'))
    const val = um(inf, 'Valores')
    const v = num(txt(val, 'ValorServicos')) - num(txt(val, 'DescontoIncondicionado'))
    let cancelada = false
    for (let p = inf.parentNode as Element | null; p && p.nodeType === 1; p = p.parentNode as Element | null) {
      if (um(p, 'NfseCancelamento')) {
        cancelada = true
        break
      }
      if (p.localName === 'CompNfse') break
    }
    out.push({
      k: 'nfse',
      arquivo,
      chave: `NFSE-${cnpj}-${n}-${soDig(txt(inf, 'CodigoMunicipio'))}`,
      n,
      d: (txt(inf, 'Competencia') || txt(inf, 'DataEmissao')).slice(0, 10),
      emit: { cnpj, nome: txt(prest, 'RazaoSocial') },
      tomador: txt(toma, 'RazaoSocial'),
      tomadorDoc: soDig(txt(toma, 'Cnpj') || txt(toma, 'Cpf')),
      v: r2(v),
      cancelada,
    })
  }

  if (!out.length) out.push({ k: 'ign', arquivo, motivo: 'Não é NF-e, NFC-e, NFS-e nem evento de cancelamento' })
  return out
}

export interface PlanoImportacao {
  /** Notas novas por cliente (id do cliente → chave → nota). */
  porCliente: Map<string, Record<string, NotaMei>>
  canceladas: string[]
  ignoradas: { arquivo: string; motivo: string }[]
  /** Empresas da Base de Clientes que emitiram notas, mas não estão no acompanhamento. */
  foraDoAcompanhamento: Map<string, { clienteId: string; nome: string; qtd: number }>
}

/**
 * Distribui as notas lidas entre as empresas acompanhadas (pelo CNPJ).
 * - Venda/serviço: entra na empresa emitente.
 * - Devolução de compra feita pelo cliente (CFOP x201/x202/x410/x411 de saída): abate a empresa destinatária.
 * - Devolução de venda emitida pela própria empresa (entrada 1/2/3 201...): abate a emitente.
 * - Nota de compra (emitente de fora e destinatário acompanhado): ignorada.
 */
export function planejarImportacao(itens: ItemXml[], acompanhadas: Map<string, string>, base: Map<string, { id: string; nome: string }>): PlanoImportacao {
  const porCliente = new Map<string, Record<string, NotaMei>>()
  const canceladas = new Set<string>()
  const ignoradas: PlanoImportacao['ignoradas'] = []
  const fora = new Map<string, { clienteId: string; nome: string; qtd: number }>()
  const add = (clienteId: string, chave: string, nota: NotaMei, arquivo: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nota.d)) return ignoradas.push({ arquivo, motivo: 'Nota sem data de emissão' })
    if (!porCliente.has(clienteId)) porCliente.set(clienteId, {})
    porCliente.get(clienteId)![chave] = nota
  }
  const naoAcompanhada = (cnpj: string, nome: string, arquivo: string) => {
    const b = base.get(cnpj)
    if (b) {
      const f = fora.get(cnpj) ?? { clienteId: b.id, nome: b.nome, qtd: 0 }
      f.qtd++
      fora.set(cnpj, f)
      ignoradas.push({ arquivo, motivo: `Empresa da base fora do acompanhamento: ${b.nome}` })
    } else ignoradas.push({ arquivo, motivo: `Emitente fora da Base de Clientes: ${nome || cnpj}` })
  }

  for (const it of itens) {
    if (it.k === 'ign') {
      ignoradas.push({ arquivo: it.arquivo, motivo: it.motivo })
      continue
    }
    if (it.k === 'cancel') {
      canceladas.add(it.chave)
      continue
    }
    if (it.cancelada) {
      canceladas.add(it.chave)
      continue
    }
    if (it.k === 'nfse') {
      if (!it.emit.cnpj) {
        ignoradas.push({ arquivo: it.arquivo, motivo: 'NFS-e sem CNPJ do prestador' })
        continue
      }
      const id = acompanhadas.get(it.emit.cnpj)
      if (!id) naoAcompanhada(it.emit.cnpj, it.emit.nome, it.arquivo)
      else add(id, it.chave, { n: it.n, d: it.d, v: it.v, t: 'NFS-e', c: it.tomador || undefined }, it.arquivo)
      continue
    }
    const idEmit = acompanhadas.get(it.emit.cnpj)
    const idDest = acompanhadas.get(it.dest.cnpj)
    let usou = false
    if (it.venda > 0) {
      if (idEmit) {
        add(idEmit, it.chave, { n: it.n, d: it.d, v: it.venda, t: it.t, c: it.dest.nome || undefined, cfop: it.cfops }, it.arquivo)
        usou = true
      } else if (!base.has(it.emit.cnpj) && (idDest || base.has(it.dest.cnpj))) {
        ignoradas.push({ arquivo: it.arquivo, motivo: `Nota de compra (entrada) de ${it.dest.nome || it.dest.cnpj}` })
        usou = true
      } else {
        naoAcompanhada(it.emit.cnpj, it.emit.nome, it.arquivo)
        usou = true
      }
    }
    if (it.devCompra > 0 && idDest) {
      add(idDest, `${it.chave}-D`, { n: it.n, d: it.d, v: it.devCompra, t: 'DEV', c: it.emit.nome || undefined, cfop: it.cfops }, it.arquivo)
      usou = true
    }
    if (it.devVenda > 0 && idEmit) {
      add(idEmit, `${it.chave}-D`, { n: it.n, d: it.d, v: it.devVenda, t: 'DEV', c: it.dest.nome || undefined, cfop: it.cfops }, it.arquivo)
      usou = true
    }
    if (!usou)
      ignoradas.push({
        arquivo: it.arquivo,
        motivo: it.devCompra > 0 || it.devVenda > 0 ? 'Devolução de empresa fora do acompanhamento' : `Sem CFOP de receita (remessa, transferência, bonificação etc.): ${it.cfops || '—'}`,
      })
  }
  return { porCliente, canceladas: [...canceladas], ignoradas, foraDoAcompanhamento: fora }
}
