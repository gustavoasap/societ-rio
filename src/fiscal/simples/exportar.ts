// Excel detalhado da projeção do Simples Nacional.
import { gerarXlsxAbas, type AbaPlanilha } from '../../lib/planilha'
import { ANEXOS_SIMPLES, type Anexo, type TributoDas } from '../../tributario/engine/tabelas'
import { BASE_LEGAL, CURTO_ANEXO, NOME_ANEXO, NOME_REGRA, memoriaRbt12, r2, type Dados, type LinhaMes } from './calculo'

export interface EmpresaExp {
  codigo: number
  razao_social: string
  cnpj: string | null
}

const TRIBUTOS: TributoDas[] = ['IRPJ', 'CSLL', 'COFINS', 'PIS', 'CPP', 'ICMS', 'IPI', 'ISS']
export const mesAno = (c: string) => `${c.slice(5, 7)}/${c.slice(0, 4)}`
const br = (iso: string) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '')
const fmtCnpj = (c: string | null) => (c && c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : (c ?? ''))

export function planilhaProjecao(dados: Dados, linhas: LinhaMes[], empresa: EmpresaExp) {
  const temFatorR = dados.atividades.some((a) => a.anexo === 'III_V')
  const somaCol = (f: (l: LinhaMes) => number) => r2(linhas.reduce((t, l) => t + f(l), 0))

  const empresaAba: AbaPlanilha = {
    aba: 'Empresa',
    colunas: [
      { titulo: 'Item', largura: 34 },
      { titulo: 'Informação', largura: 90 },
    ],
    linhas: [
      ['Empresa', `${String(empresa.codigo).padStart(3, '0')} - ${empresa.razao_social}`],
      ['CNPJ', fmtCnpj(empresa.cnpj)],
      ['Início de atividade', br(dados.inicio)],
      ['Período do cálculo', linhas.length ? `${mesAno(linhas[0].competencia)} a ${mesAno(linhas[linhas.length - 1].competencia)}` : ''],
      ...dados.atividades.map((a, i) => [`Atividade ${i + 1}`, `${a.descricao} — ${NOME_ANEXO[a.anexo]}`]),
      ['Gerado em', new Date().toLocaleString('pt-BR')],
      ['', ''],
      ['Como a RBT12 é calculada', ''],
      ['1º mês de atividade', NOME_REGRA.inicio + ' (Res. CGSN 140/2018, art. 22, §2º, I)'],
      ['2º ao 12º mês', NOME_REGRA.media + ' (Res. CGSN 140/2018, art. 22, §2º, II)'],
      ['A partir do 13º mês', NOME_REGRA.rbt12 + ' (LC 123/2006, art. 18, §1º)'],
      ['Alíquota efetiva', '(RBT12 × alíquota nominal − parcela a deduzir) ÷ RBT12 (LC 123/2006, art. 18, §1º-A)'],
      ['Várias atividades', 'A faixa sai da RBT12 total da empresa; cada receita usa a tabela do seu anexo (LC 123/2006, art. 18, §4º)'],
      ...(temFatorR ? [['Fator R', 'Folha 12 meses ÷ RBT12 ≥ 28% → Anexo III; abaixo → Anexo V (LC 123/2006, art. 18, §§5º-J e 5º-M)']] : []),
    ],
  }

  const resumo: AbaPlanilha = {
    aba: 'Resumo mensal',
    colunas: [
      { titulo: 'Competência', largura: 12 },
      { titulo: 'Mês de atividade', tipo: 'numero', largura: 10 },
      { titulo: 'Regra da RBT12', largura: 32 },
      { titulo: 'Faturamento do mês', tipo: 'moeda', largura: 18 },
      { titulo: 'RBT12', tipo: 'moeda', largura: 18 },
      ...(temFatorR
        ? [
            { titulo: 'Folha do mês', tipo: 'moeda' as const, largura: 16 },
            { titulo: 'Folha 12 meses', tipo: 'moeda' as const, largura: 16 },
            { titulo: 'Fator R', tipo: 'percentual' as const, largura: 11 },
          ]
        : []),
      { titulo: 'Imposto (DAS)', tipo: 'moeda', largura: 16 },
      { titulo: 'Alíquota média do mês', tipo: 'percentual', largura: 12 },
      { titulo: 'Memória da RBT12', largura: 60 },
      { titulo: 'Alertas', largura: 60 },
    ],
    linhas: linhas.map((l) => [
      mesAno(l.competencia),
      l.mes,
      NOME_REGRA[l.regra],
      l.informado ? l.receita : null,
      l.rbt12,
      ...(temFatorR ? [l.folha || null, l.folha12, l.fatorR] : []),
      l.imposto,
      l.receita ? l.aliquotaMedia : null,
      memoriaRbt12(l),
      l.alertas.join(' | '),
    ]),
    total: ['Total', null, '', somaCol((l) => l.receita), null, ...(temFatorR ? [somaCol((l) => l.folha), null, null] : []), somaCol((l) => l.imposto), null, '', ''],
  }

  const detalhe: AbaPlanilha = {
    aba: 'Detalhe por atividade',
    colunas: [
      { titulo: 'Competência', largura: 12 },
      { titulo: 'Mês de atividade', tipo: 'numero', largura: 10 },
      { titulo: 'Atividade', largura: 30 },
      { titulo: 'Anexo informado', largura: 13 },
      { titulo: 'Anexo aplicado', largura: 13 },
      { titulo: 'Receita', tipo: 'moeda', largura: 16 },
      { titulo: 'RBT12 (empresa)', tipo: 'moeda', largura: 16 },
      { titulo: 'Faixa', tipo: 'numero', largura: 7 },
      { titulo: 'Alíquota nominal', tipo: 'percentual', largura: 11 },
      { titulo: 'Parcela a deduzir', tipo: 'moeda', largura: 14 },
      { titulo: 'Alíquota efetiva', tipo: 'percentual', largura: 11 },
      { titulo: 'Imposto', tipo: 'moeda', largura: 14 },
      ...TRIBUTOS.map((t) => ({ titulo: t, tipo: 'moeda' as const, largura: 12 })),
    ],
    linhas: linhas.flatMap((l) =>
      l.atividades.map((a) => [
        mesAno(l.competencia),
        l.mes,
        a.atividade.descricao,
        CURTO_ANEXO[a.atividade.anexo],
        CURTO_ANEXO[a.anexoAplicado],
        a.receita || null,
        l.rbt12,
        a.faixa,
        a.nominal,
        a.deduzir,
        a.efetiva,
        a.imposto,
        ...TRIBUTOS.map((t) => a.tributos[t] || null),
      ]),
    ),
    total: [
      'Total', null, '', '', '',
      somaCol((l) => l.atividades.reduce((t, a) => t + a.receita, 0)),
      null, null, null, null, null,
      somaCol((l) => l.imposto),
      ...TRIBUTOS.map((t) => somaCol((l) => l.atividades.reduce((s, a) => s + (a.tributos[t] ?? 0), 0))),
    ],
  }

  const anexosUsados = [...new Set(linhas.flatMap((l) => l.atividades.map((a) => a.anexoAplicado)))] as Anexo[]
  const tabelas: AbaPlanilha = {
    aba: 'Tabelas dos anexos',
    colunas: [
      { titulo: 'Anexo', largura: 40 },
      { titulo: 'Faixa', tipo: 'numero', largura: 7 },
      { titulo: 'RBT12 de', tipo: 'moeda', largura: 16 },
      { titulo: 'RBT12 até', tipo: 'moeda', largura: 16 },
      { titulo: 'Alíquota nominal', tipo: 'percentual', largura: 12 },
      { titulo: 'Parcela a deduzir', tipo: 'moeda', largura: 16 },
    ],
    linhas: (anexosUsados.length ? anexosUsados : (['I'] as Anexo[])).flatMap((an) =>
      ANEXOS_SIMPLES[an].faixas.map((f, i, arr) => [ANEXOS_SIMPLES[an].nome, i + 1, i ? arr[i - 1].ate + 0.01 : 0, f.ate, f.nominal, f.deduzir]),
    ),
  }

  const legal: AbaPlanilha = {
    aba: 'Base legal',
    colunas: [
      { titulo: 'Norma', largura: 48 },
      { titulo: 'O que diz', largura: 100 },
      { titulo: 'Link', largura: 60 },
    ],
    linhas: BASE_LEGAL.map((b) => [b.sigla, b.texto, b.url]),
  }

  return gerarXlsxAbas([empresaAba, resumo, detalhe, tabelas, legal])
}
