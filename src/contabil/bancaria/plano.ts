// Leitura do plano de contas e dos históricos padrão (Excel/CSV exportados do sistema contábil) e busca de
// conta pelo código reduzido, pelo código completo (classificação, com ou sem pontos) ou pelo nome.
import type { ContaPlano, Historico } from './tipos'

export const semAcento = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()

const digitos = (s: string) => s.replace(/\D/g, '')

/** Número do Excel lido como texto ("126" ou "126.0" → "126"). */
export function codigoTexto(v: string) {
  const t = (v ?? '').toString().trim()
  if (/^\d+\.0+$/.test(t)) return t.replace(/\.0+$/, '')
  return t
}

export interface MapaPlano {
  /** Linha do cabeçalho (-1 = sem cabeçalho). */
  cabecalho: number
  reduzido: number
  classificacao: number
  descricao: number
  tipo: number
}

export interface MapaHistorico {
  cabecalho: number
  codigo: number
  descricao: number
}

const ehClassificacao = (v: string) => /^\d+([.\-/]\d+)+$/.test(v.trim())
const ehInteiro = (v: string) => /^\d+$/.test(codigoTexto(v))
const ehTexto = (v: string) => /[a-zA-ZÀ-ÿ]{3,}/.test(v)

function porConteudo(linhas: string[][], inicio: number) {
  const amostra = linhas.slice(inicio, inicio + 200).filter((l) => l.some((c) => c?.trim()))
  const ncol = Math.max(0, ...amostra.map((l) => l.length))
  const taxa = (i: number, f: (v: string) => boolean) => {
    const vals = amostra.map((l) => l[i] ?? '').filter((v) => v.trim())
    return vals.length ? vals.filter(f).length / vals.length : 0
  }
  const cols = Array.from({ length: ncol }, (_, i) => i)
  const melhor = (f: (v: string) => boolean, excluir: number[] = [], min = 0.6) => {
    const r = cols.filter((i) => !excluir.includes(i)).map((i) => ({ i, t: taxa(i, f) }))
    r.sort((a, b) => b.t - a.t)
    return r[0] && r[0].t >= min ? r[0].i : -1
  }
  const tamanhoMedio = (i: number) => {
    const vals = amostra.map((l) => l[i] ?? '').filter((v) => v.trim())
    return vals.length ? vals.reduce((s, v) => s + v.length, 0) / vals.length : 0
  }
  return { cols, melhor, tamanhoMedio, taxa }
}

/** Descobre as colunas do plano de contas (pelo cabeçalho ou, sem cabeçalho, pelo conteúdo). */
export function detectarMapaPlano(linhas: string[][]): MapaPlano {
  const cab = linhas.slice(0, 30).findIndex((l) => {
    const c = l.map((x) => semAcento(x ?? ''))
    return c.some((x) => /classif|reduz|^cod|codigo|^conta/.test(x)) && c.some((x) => /descri|nome|titulo|^conta$/.test(x))
  })
  const m: MapaPlano = { cabecalho: cab, reduzido: -1, classificacao: -1, descricao: -1, tipo: -1 }
  if (cab >= 0) {
    const c = linhas[cab].map((x) => semAcento(x ?? ''))
    const achar = (re: RegExp, excluir: number[] = []) => c.findIndex((x, i) => !excluir.includes(i) && re.test(x))
    m.reduzido = achar(/reduz|^red\b|^cod\.? ?red/)
    m.classificacao = achar(/classif|estrutur|mascara|completo|conta contabil/, [m.reduzido])
    m.descricao = achar(/descri|nome|titulo/, [m.reduzido, m.classificacao])
    m.tipo = achar(/^tipo|sintet|analit|^a\/s|^s\/a|^grau/, [m.reduzido, m.classificacao, m.descricao])
    const usados = () => [m.reduzido, m.classificacao, m.descricao, m.tipo]
    // "Código"/"Conta" sozinho: é a classificação se tiver pontos, senão o reduzido
    const generico = achar(/^cod|codigo|^conta/, usados())
    if (generico >= 0) {
      const vals = linhas.slice(cab + 1, cab + 60).map((l) => l[generico] ?? '').filter((v) => v.trim())
      const comPonto = vals.filter(ehClassificacao).length > vals.length / 2
      if (comPonto && m.classificacao < 0) m.classificacao = generico
      else if (!comPonto && m.reduzido < 0) m.reduzido = generico
    }
    if (m.descricao < 0) m.descricao = achar(/^conta$/, usados())
  }
  // completa o que faltou pelo conteúdo
  const { melhor, cols, tamanhoMedio } = porConteudo(linhas, cab + 1)
  if (m.classificacao < 0) m.classificacao = melhor(ehClassificacao, [m.reduzido, m.descricao, m.tipo])
  if (m.reduzido < 0) m.reduzido = melhor(ehInteiro, [m.classificacao, m.descricao, m.tipo])
  if (m.descricao < 0) {
    const textos = cols.filter((i) => ![m.reduzido, m.classificacao, m.tipo].includes(i)).sort((a, b) => tamanhoMedio(b) - tamanhoMedio(a))
    m.descricao = textos.find((i) => porConteudo(linhas, cab + 1).taxa(i, ehTexto) > 0.5) ?? -1
  }
  if (m.tipo < 0) m.tipo = melhor((v) => /^(a|s|analitica|sintetica|analítica|sintética)$/i.test(v.trim()), [m.reduzido, m.classificacao, m.descricao], 0.8)
  return m
}

/** Converte as linhas do arquivo em contas. Sem coluna de tipo, é sintética a conta que tem filhas. */
export function lerPlano(linhas: string[][], mapa = detectarMapaPlano(linhas)) {
  const avisos: string[] = []
  const contas: ContaPlano[] = []
  if (mapa.descricao < 0 || (mapa.reduzido < 0 && mapa.classificacao < 0)) return { contas, mapa, avisos: ['Não encontrei as colunas de código e descrição. Ajuste as colunas abaixo.'] }
  for (const l of linhas.slice(mapa.cabecalho + 1)) {
    const red = mapa.reduzido >= 0 ? codigoTexto(l[mapa.reduzido] ?? '') : ''
    const cls = mapa.classificacao >= 0 ? (l[mapa.classificacao] ?? '').trim() : ''
    const desc = (l[mapa.descricao] ?? '').trim()
    if (!desc || (!red && !cls)) continue
    if (red && !/^[\w.-]+$/.test(red)) continue
    const t = mapa.tipo >= 0 ? semAcento(l[mapa.tipo] ?? '') : ''
    const tipo: 'A' | 'S' | null = t.startsWith('s') ? 'S' : t.startsWith('a') ? 'A' : null
    contas.push({ reduzido: red || digitos(cls), classificacao: cls, descricao: desc, tipo: tipo ?? 'A' })
  }
  if (mapa.tipo < 0) {
    const classes = contas.map((c) => c.classificacao).filter(Boolean)
    for (const c of contas) if (c.classificacao && classes.some((o) => o !== c.classificacao && o.startsWith(`${c.classificacao}.`))) c.tipo = 'S'
  }
  // reduzidos repetidos no arquivo: fica o primeiro
  const vistos = new Set<string>()
  const unicas = contas.filter((c) => (vistos.has(c.reduzido) ? false : (vistos.add(c.reduzido), true)))
  if (unicas.length < contas.length) avisos.push(`${contas.length - unicas.length} conta(s) com código reduzido repetido no arquivo foram ignoradas.`)
  if (mapa.reduzido < 0) avisos.push('O arquivo não tem a coluna do código reduzido: usei os números da classificação como código.')
  return { contas: unicas, mapa, avisos }
}

export function detectarMapaHistorico(linhas: string[][]): MapaHistorico {
  const cab = linhas.slice(0, 30).findIndex((l) => {
    const c = l.map((x) => semAcento(x ?? ''))
    return c.some((x) => /^cod|codigo/.test(x)) && c.some((x) => /descri|historico|texto|nome/.test(x))
  })
  const m: MapaHistorico = { cabecalho: cab, codigo: -1, descricao: -1 }
  if (cab >= 0) {
    const c = linhas[cab].map((x) => semAcento(x ?? ''))
    m.codigo = c.findIndex((x) => /^cod|codigo/.test(x))
    m.descricao = c.findIndex((x, i) => i !== m.codigo && /descri|historico|texto|nome/.test(x))
  }
  const { melhor, cols, tamanhoMedio } = porConteudo(linhas, cab + 1)
  if (m.codigo < 0) m.codigo = melhor(ehInteiro, [m.descricao])
  if (m.descricao < 0) m.descricao = cols.filter((i) => i !== m.codigo).sort((a, b) => tamanhoMedio(b) - tamanhoMedio(a))[0] ?? -1
  return m
}

export function lerHistoricos(linhas: string[][], mapa = detectarMapaHistorico(linhas)) {
  const hist: Historico[] = []
  if (mapa.codigo < 0 || mapa.descricao < 0) return { historicos: hist, mapa, avisos: ['Não encontrei as colunas de código e descrição. Ajuste as colunas abaixo.'] }
  const vistos = new Set<string>()
  for (const l of linhas.slice(mapa.cabecalho + 1)) {
    const codigo = codigoTexto(l[mapa.codigo] ?? '')
    const descricao = (l[mapa.descricao] ?? '').trim()
    if (!codigo || !descricao || !/^[\w.-]+$/.test(codigo) || vistos.has(codigo)) continue
    vistos.add(codigo)
    hist.push({ codigo, descricao })
  }
  return { historicos: hist, mapa, avisos: [] as string[] }
}

/** Só o que ainda não existe (pelo código reduzido / código do histórico): importar de novo não duplica. */
export function novasContas(existentes: ContaPlano[], lidas: ContaPlano[]) {
  const red = new Set(existentes.map((c) => c.reduzido))
  const cls = new Set(existentes.map((c) => digitos(c.classificacao)).filter(Boolean))
  return lidas.filter((c) => !red.has(c.reduzido) && !(c.classificacao && cls.has(digitos(c.classificacao))))
}

export function novosHistoricos(existentes: Historico[], lidos: Historico[]) {
  const cod = new Set(existentes.map((h) => h.codigo))
  return lidos.filter((h) => !cod.has(h.codigo))
}

/**
 * Conta digitada pelo usuário ou vinda de um arquivo: confere o código reduzido e o código completo
 * (classificação, com ou sem pontos). Ex.: "126", "2.1.1.01.001" ou "21101001".
 */
export function resolverConta(plano: ContaPlano[], texto: string): ContaPlano | null {
  const t = codigoTexto(texto ?? '').trim()
  if (!t) return null
  const exata = plano.find((c) => c.reduzido === t) ?? plano.find((c) => c.classificacao === t)
  if (exata) return exata
  const d = digitos(t)
  if (!d) return null
  if (/^\d+$/.test(t)) {
    const semZeros = plano.find((c) => /^\d+$/.test(c.reduzido) && Number(c.reduzido) === Number(t))
    if (semZeros) return semZeros
  }
  return plano.find((c) => c.classificacao && digitos(c.classificacao) === d) ?? null
}

/** Sugestões para o campo de conta: código reduzido, classificação ou palavras do nome. */
export function buscarContas(plano: ContaPlano[], termo: string, limite = 30): ContaPlano[] {
  const t = semAcento(termo)
  if (!t) return plano.filter((c) => c.tipo === 'A').slice(0, limite)
  const d = digitos(t)
  const palavras = t.split(/\s+/).filter(Boolean)
  const pontos = (c: ContaPlano) => {
    if (c.reduzido === t) return 100
    if (c.classificacao === t || (d && /^[\d.\s-]+$/.test(t) && digitos(c.classificacao) === d)) return 95
    if (/^[\d.\s-]+$/.test(t)) {
      if (c.reduzido.startsWith(t)) return 70
      if (c.classificacao.startsWith(t) || (d && digitos(c.classificacao).startsWith(d))) return 60
      return 0
    }
    const nome = semAcento(c.descricao)
    if (!palavras.every((p) => nome.includes(p))) return 0
    return nome.startsWith(palavras[0]) ? 50 : 40
  }
  return plano
    .map((c) => ({ c, p: pontos(c) + (c.tipo === 'A' ? 1 : 0) }))
    .filter((x) => x.p > 1)
    .sort((a, b) => b.p - a.p || a.c.classificacao.localeCompare(b.c.classificacao, 'pt-BR', { numeric: true }))
    .slice(0, limite)
    .map((x) => x.c)
}

export function buscarHistoricos(hist: Historico[], termo: string, limite = 30): Historico[] {
  const t = semAcento(termo)
  if (!t) return hist.slice(0, limite)
  const palavras = t.split(/\s+/).filter(Boolean)
  return hist
    .map((h) => {
      if (h.codigo === t) return { h, p: 100 }
      if (/^\d+$/.test(t)) return { h, p: h.codigo.startsWith(t) ? 60 : 0 }
      const d = semAcento(h.descricao)
      return { h, p: palavras.every((p) => d.includes(p)) ? 40 : 0 }
    })
    .filter((x) => x.p > 0)
    .sort((a, b) => b.p - a.p || a.h.codigo.localeCompare(b.h.codigo, 'pt-BR', { numeric: true }))
    .slice(0, limite)
    .map((x) => x.h)
}

/** Conta do plano cujo nome lembra o banco (para sugerir a conta contábil do banco). */
export function sugerirContaDoBanco(plano: ContaPlano[], nomeBanco: string): ContaPlano | null {
  const chave = semAcento(nomeBanco)
    .replace(/\b(banco|bco|s\.?a\.?|do|da|de)\b/g, ' ')
    .trim()
    .split(/\s+/)[0]
  if (!chave || chave.length < 2) return null
  return plano.find((c) => c.tipo === 'A' && new RegExp(`\\b${chave}`).test(semAcento(c.descricao))) ?? null
}
