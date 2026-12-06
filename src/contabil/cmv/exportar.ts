// Planilha da apuração de CMV: resultado por NCM, memória por CFOP, notas, filtros e base legal.
import { gerarXlsxAbas, type AbaPlanilha } from '../../lib/planilha'
import {
  NOME_TRATAMENTO,
  resumoCfops,
  resumoNotas,
  resumoParceiros,
  type ConfigCmv,
  type EstoqueNcm,
  type MovCmv,
  type OrigemEI,
  type ResultadoCmv,
} from './calculo'
import { BASE_LEGAL, ORIGEM_EI, fmtNcm, nomeMes } from './util'

export function planilhaCmv(p: {
  empresa: string
  cnpj: string
  competencia: string
  status: string
  res: ResultadoCmv
  movimento: MovCmv[]
  estoque: EstoqueNcm[]
  origem: OrigemEI
  config: ConfigCmv
}) {
  const { res, config } = p
  const unit = (v: number, q: number) => (q ? Math.round((v / q) * 10000) / 10000 : 0)
  const ncm: AbaPlanilha = {
    aba: 'CMV por NCM',
    colunas: [
      { titulo: 'NCM', largura: 12 },
      { titulo: 'Descrição (exemplo)', largura: 40 },
      { titulo: 'Unid.', largura: 8 },
      { titulo: 'EI Qtd', tipo: 'numero' },
      { titulo: 'EI V. Unit.', tipo: 'moeda' },
      { titulo: 'EI Total', tipo: 'moeda' },
      { titulo: 'Compras Qtd', tipo: 'numero' },
      { titulo: 'Compras Total', tipo: 'moeda' },
      { titulo: 'Dev. Compra Qtd', tipo: 'numero' },
      { titulo: 'Dev. Compra Total', tipo: 'moeda' },
      { titulo: 'Compras Líq. Qtd', tipo: 'numero' },
      { titulo: 'Compras Líq. V. Unit.', tipo: 'moeda' },
      { titulo: 'Compras Líq. Total', tipo: 'moeda' },
      { titulo: 'Disponível Qtd', tipo: 'numero' },
      { titulo: 'Disponível Total', tipo: 'moeda' },
      { titulo: 'Custo Médio', tipo: 'moeda' },
      { titulo: 'Vendas Qtd', tipo: 'numero' },
      { titulo: 'Dev. Venda Qtd', tipo: 'numero' },
      { titulo: 'Saídas Líq. Qtd', tipo: 'numero' },
      { titulo: 'EF Qtd', tipo: 'numero' },
      { titulo: 'EF V. Unit.', tipo: 'moeda' },
      { titulo: 'EF Total', tipo: 'moeda' },
      { titulo: 'CMV', tipo: 'moeda' },
      { titulo: 'Receita Líquida', tipo: 'moeda' },
      { titulo: 'Lucro Bruto', tipo: 'moeda' },
      { titulo: 'Memória de cálculo', largura: 90 },
      { titulo: 'Alerta', largura: 40 },
    ],
    linhas: res.linhas.map((l) => [
      fmtNcm(l.ncm),
      l.desc,
      l.unidades.join('/'),
      l.eiQ,
      unit(l.eiV, l.eiQ),
      l.eiV,
      l.compQ,
      l.compV,
      l.devCompQ,
      l.devCompV,
      l.liqQ,
      unit(l.liqV, l.liqQ),
      l.liqV,
      l.dispQ,
      l.dispV,
      Math.round(l.custoMedio * 10000) / 10000,
      l.vendQ,
      l.devVendQ,
      l.saidaQ,
      l.efQ,
      unit(l.efV, l.efQ),
      l.efV,
      l.cmv,
      l.receita,
      Math.round((l.receita - l.cmv) * 100) / 100,
      memoriaTexto(l),
      [l.negativo ? 'Saídas maiores que o disponível (estoque zerado)' : '', l.unidades.length > 1 ? `Unidades diferentes: ${l.unidades.join(', ')}` : ''].filter(Boolean).join(' · '),
    ]),
    total: [
      'TOTAL', '', '', null, null, res.totais.eiV, null, res.totais.compV, null, res.totais.devCompV, null, null, res.totais.liqV, null, res.totais.dispV, null, null, null, null, null, null,
      res.totais.efV, res.totais.cmv, res.totais.receita, Math.round((res.totais.receita - res.totais.cmv) * 100) / 100,
      `CMV = ${res.totais.eiV.toFixed(2)} + ${res.totais.liqV.toFixed(2)} − ${res.totais.efV.toFixed(2)} = ${res.totais.cmv.toFixed(2)}`, '',
    ],
  }
  const memo: AbaPlanilha = {
    aba: 'Memória por CFOP',
    colunas: [{ titulo: 'NCM', largura: 12 }, { titulo: 'CFOP', largura: 8 }, { titulo: 'Tratamento', largura: 38 }, { titulo: 'Quantidade', tipo: 'numero' }, { titulo: 'Valor', tipo: 'moeda' }],
    linhas: res.linhas.flatMap((l) => l.memo.map((m) => [fmtNcm(l.ncm), m.cfop, `${NOME_TRATAMENTO[m.tratamento]}${m.kit ? ` — kit/vínculo: ${m.kit}` : ''}`, m.qtd, m.valor])),
  }
  const notas: AbaPlanilha = {
    aba: 'Notas de compra',
    colunas: [
      { titulo: 'Considerada', largura: 12 },
      { titulo: 'Tipo', largura: 16 },
      { titulo: 'Data', tipo: 'data' },
      { titulo: 'Nota', largura: 12 },
      { titulo: 'Fornecedor', largura: 40 },
      { titulo: 'CNPJ/CPF', largura: 18 },
      { titulo: 'CFOPs', largura: 14 },
      { titulo: 'Quantidade', tipo: 'numero' },
      { titulo: 'Custo', tipo: 'moeda' },
    ],
    linhas: resumoNotas(p.movimento, config).map((n) => [
      n.cedidaPara ? `Não — cedida à empresa ${String(n.cedidaPara.codigo).padStart(3, '0')} (intercompany)` : n.veioDeEmpresa ? `Sim — veio da empresa ${String(n.veioDeEmpresa.codigo).padStart(3, '0')} (intercompany, sem crédito)` : n.foraPorCfop ? `Não — CFOP ${n.foraPorCfop} desconsiderado` : n.movidaPara ? `Não — levada para ${n.movidaPara.slice(5)}/${n.movidaPara.slice(0, 4)}` : n.excluida ? 'Não' : n.veioDe ? `Sim — veio de ${n.veioDe.slice(5)}/${n.veioDe.slice(0, 4)}` : n.ajustada ? 'Sim — itens ajustados à mão' : 'Sim',
      n.tratamento === 'compra' ? 'Compra' : 'Devolução de compra',
      n.data || null,
      n.nota,
      n.nome,
      n.doc,
      n.cfops.join(', '),
      n.qtd,
      n.custo,
    ]),
  }
  const cfops = resumoCfops(p.movimento, config)
  const excluidos = resumoParceiros(p.movimento, config).filter((x) => x.excluido)
  const parametros: AbaPlanilha = {
    aba: 'Parâmetros',
    colunas: [{ titulo: 'Item', largura: 40 }, { titulo: 'Valor', largura: 90 }],
    linhas: [
      ['Empresa', p.empresa],
      ['CNPJ (matriz)', p.cnpj],
      ['Competência', nomeMes(p.competencia)],
      ['Situação', p.status === 'fechada' ? 'Fechada' : 'Aberta'],
      ['Método', 'Custo médio ponderado mensal por NCM (inventário periódico)'],
      ['Fórmula', 'Custo médio = (EI R$ + Compras líq. R$) ÷ (EI qtd + Compras líq. qtd); EF = (Disponível qtd − Saídas líq. qtd) × Custo médio; CMV = EI + Compras líquidas − EF'],
      ['Estoque inicial', ORIGEM_EI[p.origem]],
      ['Impostos tirados do custo', [config.deduzir.icms && 'ICMS', config.deduzir.pis && 'PIS', config.deduzir.cofins && 'COFINS'].filter(Boolean).join(', ') || 'Nenhum (ficam no custo)'],
      ...cfops.map((c) => [`CFOP ${c.cfop}`, `${NOME_TRATAMENTO[c.tratamento]}${c.tratamento !== c.padrao ? ' (alterado)' : ''}`]),
      ['Fornecedores/clientes desconsiderados', excluidos.map((x) => `${x.nome}${x.doc ? ` (${x.doc})` : ''}`).join('; ') || 'Nenhum'],
      ['Notas desconsideradas', String(config.notasExcluidas.length)],
      ...(config.estoqueDeOutra ?? []).map((r) => [`Estoque de outra empresa: ${r.desc.slice(0, 40)}`, `${r.chave.startsWith('N:') ? `todas as vendas do NCM ${fmtNcm(r.ncmVenda)}` : `produto ${r.chave.slice(2)}`} → baixa e CMV na empresa ${String(r.empresa.codigo).padStart(3, '0')} (aqui só a receita)`]),
      ...Object.values(config.baixasDeOutras ?? {})
        .filter((b) => b.itens.length)
        .map((b) => [`Baixas de vendas da empresa ${String(b.codigo).padStart(3, '0')}`, b.itens.map((i) => `${fmtNcm(i.ncm)}: ${i.qtd} un.`).join('; ')]),
      ['Produtos desconsiderados', (config.produtosExcluidos ?? []).map((k) => k.replace(/^[PD]:/, '')).join('; ') || 'Nenhum'],
      ['Notas levadas para outra competência', String(Object.keys(config.notasMovidas ?? {}).length)],
      ...(config.vinculos ?? []).map((v) => [
        `Vínculo: ${v.desc || v.chave}`,
        `${v.chave.startsWith('N:') ? `todas as vendas do NCM ${fmtNcm(v.ncmVenda)}` : `produto ${v.chave.slice(2)}`} → ${v.componentes.map((c) => `${c.fator}× NCM ${fmtNcm(c.ncm)}`).join(' + ')}`,
      ]),
      ...BASE_LEGAL.map((b) => [b.sigla, `${b.texto} — ${b.url}`]),
    ],
  }
  const ei: AbaPlanilha = {
    aba: 'Estoque inicial',
    colunas: [{ titulo: 'NCM', largura: 12 }, { titulo: 'Descrição', largura: 40 }, { titulo: 'Quantidade', tipo: 'numero' }, { titulo: 'Valor total', tipo: 'moeda' }],
    linhas: p.estoque.map((e) => [fmtNcm(e.ncm), e.desc, e.qtd, e.valor]),
  }
  const comEf = res.linhas.filter((l) => l.efQ !== 0 || l.efV !== 0)
  const ef: AbaPlanilha = {
    aba: 'Estoque final',
    colunas: [
      { titulo: 'NCM', largura: 12 },
      { titulo: 'Descrição', largura: 45 },
      { titulo: 'Unid.', largura: 8 },
      { titulo: 'Quantidade', tipo: 'numero' },
      { titulo: 'Custo médio', tipo: 'moeda' },
      { titulo: 'Valor total', tipo: 'moeda' },
    ],
    linhas: comEf.map((l) => [fmtNcm(l.ncm), l.desc, l.unidades.join('/'), l.efQ, Math.round(l.custoMedio * 10000) / 10000, l.efV]),
    total: ['TOTAL', `${comEf.length} NCM`, '', null, null, res.totais.efV],
  }
  return gerarXlsxAbas([ncm, ef, memo, notas, ei, parametros])
}

/** Memória de cálculo do NCM em texto. */
export function memoriaTexto(l: ResultadoCmv['linhas'][number]) {
  const n = (v: number, d = 2) => v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })
  const q = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 4 })
  const partes = [
    `Compras líq. = ${n(l.compV)} − ${n(l.devCompV)} = ${n(l.liqV)} (${q(l.compQ)} − ${q(l.devCompQ)} = ${q(l.liqQ)} un.)`,
    l.dispQ > 0 ? `Custo médio = (${n(l.eiV)} + ${n(l.liqV)}) ÷ (${q(l.eiQ)} + ${q(l.liqQ)}) = ${n(l.custoMedio, 4)}` : 'Sem quantidade disponível: custo médio indefinido',
    `Saídas líq. = ${q(l.vendQ)} − ${q(l.devVendQ)} = ${q(l.saidaQ)} un.`,
    l.negativo ? `EF = 0 (saídas maiores que o disponível)` : `EF = (${q(l.dispQ)} − ${q(l.saidaQ)}) × ${n(l.custoMedio, 4)} = ${n(l.efV)}`,
    `CMV = ${n(l.eiV)} + ${n(l.liqV)} − ${n(l.efV)} = ${n(l.cmv)}`,
  ]
  return partes.join(' | ')
}
