// Leitura do Registro de Entradas / Saídas — Detalhado (Excel exportado pelo sistema contábil) para a Calculadora de CMV.
// Agrega os itens por CFOP × NCM × unidade × parceiro. As entradas também ficam por nota (para marcar notas que não entram no CMV).
// Saídas para pessoa física ficam agrupadas em "Consumidores pessoa física" (marketplace gera milhares de CPFs).
import { lerXlsx } from '../../tributario/importacao/xlsx'
import {
  acharCabecalho,
  cabecalhoDoArquivo,
  coluna,
  competenciaDe,
  dataDe,
  normalizar,
  numero,
  texto,
  tipoDestinatario,
} from '../../tributario/importacao/relatorios'
import { tratamentoPadrao, type ArquivoCmv, type MovCmv, type TipoMov } from './calculo'

export const NOME_PF = 'Consumidores pessoa física'

export interface RelatorioCmv {
  arquivo: ArquivoCmv
  /** Linhas de todas as competências do arquivo (a tela guarda só as do mês da apuração). */
  linhas: (MovCmv & { comp: string })[]
  avisos: string[]
}

/** Lê o relatório detalhado de entradas ou saídas. */
export function lerRelatorioCmv(dados: Uint8Array, nomeArquivo: string, id: string): RelatorioCmv {
  const celulas = lerXlsx(dados)
  const cab = cabecalhoDoArquivo(celulas)
  const titulo = cab.topo.split('\n').find((t) => /registro|resumo/i.test(t))?.trim() ?? ''
  const tn = normalizar(titulo)
  if (tn.includes('resumo')) throw new Error('Este é o Resumo por CFOP. Para o CMV envie o Registro de Entradas ou de Saídas DETALHADO (por item, com NCM e quantidade).')
  if (tn.includes('servico')) throw new Error('Registro de Serviços não tem mercadorias. Envie o Registro de Entradas ou de Saídas detalhado.')
  let t: TipoMov
  if (tn.includes('saida')) t = 'S'
  else if (tn.includes('entrada')) t = 'E'
  else throw new Error(`Relatório não reconhecido${titulo ? `: "${titulo}"` : ''}. Envie o Registro de Entradas ou de Saídas detalhado.`)

  const achado = acharCabecalho(celulas, ['cfop'])
  if (!achado) throw new Error('Cabeçalho com a coluna CFOP não encontrado.')
  const ix = achado.indice
  const c = {
    data: coluna(ix, 'Dt. Escrituração', 'Dt. Entrada', 'Dt. Saída', 'Dt. Emissão', 'Data Emissão', 'Data'),
    cfop: coluna(ix, 'CFOP'),
    ncm: coluna(ix, 'Código do NCM', 'NCM'),
    total: coluna(ix, 'Vr Total Item', 'Valor Total', 'Vr. Total'),
    contabil: coluna(ix, 'Vr. Contábil', 'Valor Contábil'),
    desconto: coluna(ix, 'Desconto'),
    frete: coluna(ix, 'Frete'),
    seguro: coluna(ix, 'Seguro'),
    outras: coluna(ix, 'Outras Desp.', 'Outras Despesas'),
    icms: coluna(ix, 'VR ICMS', 'ICMS'),
    st: coluna(ix, 'ICMS ST'),
    ipi: coluna(ix, 'VR IPI', 'IPI'),
    pis: coluna(ix, 'Vr. PIS'),
    cofins: coluna(ix, 'Vr. COFINS'),
    documento: coluna(ix, 'CNPJ/CPF Forn/Cliente', 'CNPJ/CPF', 'CNPJ', 'CPF/CNPJ'),
    ie: coluna(ix, 'Inscrição Estadual', 'IE'),
    produto: coluna(ix, 'Nome Produto', 'Descrição', 'Produto'),
    codigo: coluna(ix, 'Código', 'Código Produto', 'Cód. Produto'),
    nome: coluna(ix, 'Nome Forn/Cliente', 'Nome Fornecedor/Cliente', 'Cliente', 'Fornecedor'),
    unidade: coluna(ix, 'Unid.', 'Unidade', 'Un'),
    quantidade: coluna(ix, 'Quantidade', 'Qtde', 'Qtd'),
    nota: coluna(ix, 'N° NF', 'Nº NF', 'N NF', 'Número NF', 'Nota Fiscal', 'NF'),
  }
  if (c.data < 0) throw new Error('Coluna de data não encontrada no relatório.')
  if (c.ncm < 0) throw new Error('Coluna de NCM não encontrada. Exporte o relatório detalhado com o NCM do item.')
  if (c.quantidade < 0) throw new Error('Coluna de quantidade não encontrada. Exporte o relatório detalhado com a quantidade do item.')
  if (c.total < 0 && c.contabil < 0) throw new Error('Coluna de valor não encontrada no relatório.')

  const mapa = new Map<string, MovCmv & { comp: string }>()
  const avisos: string[] = []
  let semData = 0
  let semNcm = 0
  let registros = 0
  for (let i = achado.linha + 1; i < celulas.length; i++) {
    const l = celulas[i] ?? []
    const cfop = texto(l[c.cfop]).replace(/\D/g, '')
    if (cfop.length !== 4) continue
    const comp = competenciaDe(l[c.data])
    if (!comp) {
      semData++
      continue
    }
    const v = (j: number) => (j >= 0 ? numero(l[j]) : 0)
    const ncm = texto(l[c.ncm]).replace(/\D/g, '') || 'SEM NCM'
    if (ncm === 'SEM NCM') semNcm++
    const prod = c.total >= 0 ? v(c.total) : v(c.contabil) - v(c.ipi) - v(c.st)
    // custo de aquisição: produtos − desconto + frete + seguro + outras despesas + IPI + ICMS-ST
    const custo = prod - v(c.desconto) + v(c.frete) + v(c.seguro) + v(c.outras) + v(c.ipi) + v(c.st)
    const valor = c.contabil >= 0 ? v(c.contabil) : custo
    const tipoParc = c.documento >= 0 ? tipoDestinatario(l[c.documento], c.ie >= 0 ? l[c.ie] : null) : ''
    let doc = c.documento >= 0 ? texto(l[c.documento]).replace(/\D/g, '') : ''
    let nome = c.nome >= 0 ? texto(l[c.nome]) : ''
    if (t === 'S' && tipoParc === 'PF') {
      doc = ''
      nome = NOME_PF
    }
    // nota guardada nas compras e devoluções de compra (para marcar as que não entram no CMV)
    const porNota = ['compra', 'dev_compra'].includes(tratamentoPadrao(cfop))
    const nota = porNota && c.nota >= 0 ? texto(l[c.nota]).replace(/\.0+$/, '') : ''
    const data = porNota ? (dataDe(l[c.data]) ?? '') : ''
    const un = c.unidade >= 0 ? texto(l[c.unidade]).toUpperCase() : ''
    const cod = c.codigo >= 0 ? texto(l[c.codigo]).replace(/\.0+$/, '') : ''
    const k = [comp, cfop, ncm, un, doc, doc ? '' : nome, nota, cod].join('|')
    const m = mapa.get(k) ?? {
      comp,
      arq: id,
      t,
      cfop,
      ncm,
      desc: c.produto >= 0 ? texto(l[c.produto]) : '',
      cod: cod || undefined,
      un,
      doc,
      nome,
      nota: nota || undefined,
      data: data || undefined,
      qtd: 0,
      custo: 0,
      icms: 0,
      pis: 0,
      cofins: 0,
      valor: 0,
      n: 0,
    }
    m.qtd += v(c.quantidade)
    m.custo += custo
    m.icms += v(c.icms)
    m.pis += v(c.pis)
    m.cofins += v(c.cofins)
    m.valor += valor
    m.n++
    mapa.set(k, m)
    registros++
  }
  if (semData) avisos.push(`${semData} linha(s) sem data válida foram ignoradas.`)
  if (semNcm) avisos.push(`${semNcm} item(ns) sem NCM ficaram agrupados em "SEM NCM".`)
  if (!registros) avisos.push('Nenhum item encontrado no arquivo.')

  const r2 = (n: number) => Math.round(n * 100) / 100
  const linhas = [...mapa.values()].map((m) => ({
    ...m,
    qtd: Math.round(m.qtd * 10000) / 10000,
    custo: r2(m.custo),
    icms: r2(m.icms),
    pis: r2(m.pis),
    cofins: r2(m.cofins),
    valor: r2(m.valor),
  }))
  const comps = [...new Set(linhas.map((l) => l.comp))].sort()
  return {
    arquivo: {
      id,
      nome: nomeArquivo,
      t,
      cnpj: cab.cnpj,
      empresa: cab.empresa,
      competencias: comps,
      itens: registros,
      importado_em: new Date().toISOString(),
    },
    linhas,
    avisos,
  }
}
