// Relatório Gerencial em PDF (janela de impressão do navegador → "Salvar como PDF"), em linguagem simples para o cliente.
import { useMemo, useState, type ReactNode } from 'react'
import { ArrowLeft, FileDown } from 'lucide-react'
import {
  alertas,
  br,
  fmtP,
  fmtR,
  fmtValor,
  resumoSimples,
  situacaoGeral,
  variacao,
  type Alerta,
  type Analise,
  type Balanco,
  type DadosGer,
  type Dre,
  type Extras,
} from './calculo'
import { GRUPOS, GRUPOS_BALANCO, type Grupo } from './plano'
import { BarraSegmentada, BarrasHorizontais, Colunas, Semaforo } from './graficos'
import { COR } from './cores'
import { fmtCnpj } from '../cmv/util'

export interface EmpresaRel {
  codigo: number
  razao_social: string
  cnpj: string | null
  regime_tributario?: string | null
}

const SECOES = [
  { id: 'resumo', label: 'Resumo em 1 minuto' },
  { id: 'resultado', label: 'Como a empresa ganhou (ou perdeu) dinheiro' },
  { id: 'comparativos', label: 'Comparativos' },
  { id: 'evolucao', label: 'Evolução mês a mês' },
  { id: 'despesas', label: 'Para onde foi o dinheiro' },
  { id: 'balanco', label: 'O que a empresa tem e o que deve' },
  { id: 'caixa', label: 'Dinheiro em caixa (fluxo de caixa)' },
  { id: 'indicadores', label: 'Indicadores' },
  { id: 'equilibrio', label: 'Ponto de equilíbrio' },
  { id: 'impostos', label: 'Impostos' },
  { id: 'operacao', label: 'Clientes, estoques e fornecedores' },
  { id: 'alertas', label: 'Alertas e recomendações' },
  { id: 'anexos', label: 'Anexos: DRE e balanço detalhados' },
  { id: 'conferencia', label: 'Conferência e fontes' },
  { id: 'glossario', label: 'Glossário' },
] as const

const REGIME: Record<string, string> = { simples: 'Simples Nacional', simples_puro: 'Simples Nacional Puro', simples_hibrido: 'Simples Nacional Híbrido', mei: 'MEI', presumido: 'Lucro Presumido', real: 'Lucro Real', outro: 'Outro' }

const RECOMENDA: Record<string, string> = {
  'Prejuízo no período': 'Revisar a formação de preços, renegociar custos com fornecedores e cortar despesas que não trazem retorno. Acompanhar mês a mês até o resultado voltar a ser positivo.',
  'Lucro baixo': 'Analisar as maiores despesas e a margem de cada produto/serviço; pequenos ajustes de preço ou custo têm grande efeito no lucro.',
  'Queda no faturamento': 'Entender a causa (sazonalidade, perda de clientes, concorrência) e avaliar ações comerciais. Ajustar despesas ao novo patamar de vendas.',
  'Despesas crescendo mais que as vendas': 'Rever os contratos e gastos que mais cresceram e definir um teto mensal para as despesas fixas.',
  'Juros e tarifas pesando': 'Negociar tarifas com o banco, trocar dívidas caras por linhas mais baratas e evitar cheque especial e atraso de boletos.',
  'Folha de pagamento alta': 'Avaliar a produtividade da equipe, horas extras e a possibilidade de rever a estrutura.',
  'Despesa concentrada': 'Verificar se esse gasto pode ser renegociado, substituído ou reduzido.',
  'Patrimônio dos sócios negativo': 'A empresa depende de terceiros para se manter. É importante gerar lucro, renegociar dívidas e, se possível, aportar capital.',
  'Contas de curto prazo maiores que os recursos': 'Organizar um fluxo de caixa semanal, alongar prazos com fornecedores e bancos e acelerar o recebimento de clientes.',
  'Endividamento elevado': 'Evitar novas dívidas, priorizar a quitação das mais caras e reter parte do lucro na empresa.',
  'Caixa curto': 'Montar uma reserva equivalente a pelo menos 1 a 3 meses de gastos, controlando retiradas e antecipando recebimentos.',
  'Recebimento demorado': 'Rever prazos concedidos, intensificar a cobrança e oferecer desconto para pagamento à vista.',
  'Fornecedores em aberto há mais de 90 dias': 'Confirmar com os fornecedores se as notas foram pagas (por outra conta ou pelo sócio) e regularizar os lançamentos.',
  'CMV diferente do contábil': 'Conferir o inventário do estoque e as notas de compra do período.',
}

const GLOSSARIO: [string, string][] = [
  ['Faturamento (receita bruta)', 'Tudo o que a empresa vendeu no período, antes de qualquer desconto ou imposto.'],
  ['Impostos sobre vendas (deduções)', 'Impostos que incidem sobre a venda (Simples Nacional, ICMS, PIS, COFINS, ISS) e devoluções de clientes.'],
  ['Receita líquida', 'O faturamento depois de tirar os impostos sobre vendas e as devoluções.'],
  ['Custo das vendas (CMV/CPV/CSP)', 'Quanto custou a mercadoria vendida, o produto fabricado ou o serviço prestado.'],
  ['Lucro bruto', 'O que sobra das vendas depois de pagar o custo do que foi vendido.'],
  ['Despesas operacionais', 'Gastos para manter a empresa funcionando: pessoal, aluguel, energia, sistemas, marketing, taxas.'],
  ['Depreciação', 'O desgaste dos bens (máquinas, veículos, computadores) ao longo do tempo. É despesa, mas não sai do caixa no mês.'],
  ['Resultado financeiro', 'Rendimentos de aplicações menos juros, tarifas bancárias e encargos pagos.'],
  ['Lucro líquido', 'O que realmente sobra no fim, depois de todos os custos, despesas, juros e impostos.'],
  ['EBITDA', 'Lucro da operação antes de juros, impostos sobre o lucro e depreciação. Aproxima o quanto a operação gera de dinheiro.'],
  ['Ativo', 'Tudo o que a empresa tem: dinheiro, valores a receber, estoques, máquinas, veículos, imóveis.'],
  ['Passivo', 'Tudo o que a empresa deve: fornecedores, impostos, salários, empréstimos.'],
  ['Patrimônio líquido', 'A parte da empresa que pertence aos sócios: o que ela tem menos o que deve.'],
  ['Curto prazo / longo prazo', 'Curto prazo: vence ou será recebido em até 12 meses. Longo prazo: depois de 12 meses.'],
  ['Capital de giro', 'Os recursos usados no dia a dia (dinheiro, clientes, estoques) menos as contas de curto prazo.'],
  ['Liquidez', 'A capacidade de pagar as contas em dia.'],
  ['Ponto de equilíbrio', 'Quanto a empresa precisa faturar para não ter lucro nem prejuízo.'],
  ['Margem', 'Quanto sobra, em porcentagem, de cada venda.'],
]

const th = 'border-b border-slate-300 px-1.5 py-1 text-right text-[0.62rem] font-semibold uppercase text-slate-600'
const thL = th.replace('text-right', 'text-left')
const td = 'border-b border-slate-100 px-1.5 py-0.5 text-right tabular-nums whitespace-nowrap align-top'
const tdL = 'border-b border-slate-100 px-1.5 py-0.5 text-left align-top'
const pctDe = (v: number, base: number) => (base ? fmtP(v / base) : '—')

export function RelatorioGerencial({ a, dados, empresa, extras, obsInicial, onObs, onVoltar }: { a: Analise; dados: DadosGer; empresa: EmpresaRel; extras: Extras; obsInicial: string; onObs: (t: string) => void; onVoltar: () => void }) {
  const [marcadas, setMarcadas] = useState<Set<string>>(() => new Set(SECOES.map((s) => s.id)))
  const [obs, setObs] = useState(obsInicial)
  const ver = (id: string) => marcadas.has(id)
  const al = useMemo(() => alertas(a, extras), [a, extras])
  const geral = useMemo(() => situacaoGeral(a, al), [a, al])
  const frases = useMemo(() => resumoSimples(a), [a])
  const { dre, bal, balIni, per } = a
  // numeração fixa das seções que entram no relatório (na ordem do sumário)
  const temDados: Record<string, boolean> = {
    resumo: true,
    resultado: !!dre,
    comparativos: !!dre && !!(a.anterior?.dre || a.anoAnterior?.dre),
    evolucao: a.mensal.some((m) => m.dre),
    despesas: !!dre?.detalhada,
    balanco: !!bal,
    caixa: !!a.fluxo,
    indicadores: a.ind.length > 0,
    equilibrio: !!a.pe && !!dre,
    impostos: !!dre,
    operacao: !!(bal || extras.cmv || extras.fornecedores),
    alertas: true,
    anexos: !!(dre?.detalhada || bal),
    conferencia: true,
    glossario: true,
  }
  const incluidas = SECOES.filter((s) => marcadas.has(s.id) && temDados[s.id])
  const numDe = (id: string) => incluidas.findIndex((s) => s.id === id) + 1

  function gerarPdf() {
    const t = document.title
    document.title = `Relatório gerencial - ${String(empresa.codigo).padStart(3, '0')} - ${per.curto.replace(/\//g, '-')}`
    window.print()
    document.title = t
  }

  return (
    <div className="min-h-screen bg-slate-100 pb-10 print:bg-white print:pb-0">
      <style>{`@media print { @page { size: A4 portrait; margin: 12mm; } }`}</style>
      <div className="no-print sticky top-0 z-20 border-b border-slate-200 bg-white/95 px-3 py-3 shadow-sm backdrop-blur sm:px-6">
        <div className="mx-auto flex max-w-[210mm] flex-wrap items-center gap-3">
          <button className="btn-secondary btn-sm" onClick={onVoltar}>
            <ArrowLeft className="h-4 w-4" /> Voltar
          </button>
          <h2 className="text-base font-bold text-slate-800">Relatório gerencial — {per.rotulo}</h2>
          <button className="btn-primary ml-auto" onClick={gerarPdf}>
            <FileDown className="h-4 w-4" /> Gerar PDF
          </button>
        </div>
        <div className="mx-auto mt-2 max-w-[210mm] space-y-2">
          <p className="text-xs text-slate-500">Escolha as seções e clique em Gerar PDF — na janela de impressão, selecione “Salvar como PDF” (A4 retrato).</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-slate-700">
            {SECOES.map((s) => (
              <label key={s.id} className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={marcadas.has(s.id)}
                  onChange={(e) =>
                    setMarcadas((m) => {
                      const x = new Set(m)
                      if (e.target.checked) x.add(s.id)
                      else x.delete(s.id)
                      return x
                    })
                  }
                />
                {s.label}
              </label>
            ))}
          </div>
          <textarea
            className="input min-h-16 text-sm"
            placeholder="Mensagem do contador para o cliente (sai no relatório). Ex.: contexto do período, recomendações específicas, próximos passos."
            value={obs}
            onChange={(e) => setObs(e.target.value)}
            onBlur={() => onObs(obs)}
          />
          {a.avisos.length > 0 && (
            <div className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {a.avisos.map((x) => (
                <div key={x}>• {x}</div>
              ))}
            </div>
          )}
        </div>
      </div>

      <article className="relatorio mx-auto mt-5 max-w-[210mm] space-y-7 bg-white p-10 text-[0.78rem] leading-relaxed text-slate-800 shadow-lg ring-1 ring-slate-200 print:mt-0 print:max-w-none print:p-0 print:text-[10px] print:shadow-none print:ring-0">
        {/* CAPA */}
        <section className="flex min-h-[250mm] flex-col justify-between print:min-h-[265mm]">
          <div className="flex items-center justify-between">
            <img src="/logo-asap.png" alt="ASAP Assessoria Contábil" className="h-12 w-auto rounded bg-asap-900 p-2" />
            <span className="text-xs text-slate-500">Emitido em {new Date().toLocaleDateString('pt-BR')}</span>
          </div>
          <div>
            <p className="text-sm font-semibold tracking-widest text-brand-700 uppercase">Relatório gerencial</p>
            <h1 className="mt-2 text-4xl font-extrabold tracking-tight text-slate-900">{empresa.razao_social}</h1>
            <p className="mt-2 text-base text-slate-600">
              {empresa.cnpj ? `CNPJ ${fmtCnpj(empresa.cnpj)}` : ''}
              {empresa.regime_tributario ? ` · ${REGIME[empresa.regime_tributario] ?? empresa.regime_tributario}` : ''}
            </p>
            <p className="mt-6 text-2xl font-bold text-slate-800">{per.rotulo}</p>
            <p className="text-sm text-slate-500">
              {br(per.ini)} a {br(per.fim)}
            </p>
            <div className="mt-8 grid max-w-xl grid-cols-2 gap-3">
              {dre && <Grande rot="Faturamento" valor={fmtR(dre.receitaBruta)} />}
              {dre && <Grande rot={dre.lucroLiquido >= 0 ? 'Lucro' : 'Prejuízo'} valor={fmtR(Math.abs(dre.lucroLiquido))} />}
              {bal && <Grande rot="Caixa e bancos" valor={fmtR(bal.grupos.disponivel)} />}
              <div className="rounded-xl border border-slate-200 p-3">
                <div className="text-[0.65rem] font-semibold tracking-wide text-slate-500 uppercase">Situação geral</div>
                <div className="mt-1">
                  <Semaforo situacao={geral.situacao} />
                </div>
                <div className="mt-1 text-xs text-slate-600">{geral.texto}</div>
              </div>
            </div>
          </div>
          <div className="border-t border-slate-200 pt-3 text-xs text-slate-500">
            Preparado por ASAP Assessoria Contábil a partir dos registros contábeis da empresa. Linguagem simplificada para facilitar a leitura; os detalhes técnicos estão nos anexos.
          </div>
        </section>

        {/* SUMÁRIO */}
        <section className="relatorio-quebra">
          <h2 className="mb-3 text-lg font-extrabold text-slate-900">O que você vai encontrar neste relatório</h2>
          <ul className="grid grid-cols-2 gap-x-8 gap-y-1 text-sm text-slate-700">
            {incluidas.map((s, i) => (
              <li key={s.id}>
                <b className="mr-1.5 text-brand-700">{i + 1}.</b>
                {s.label}
              </li>
            ))}
          </ul>
          <div className="mt-4 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
            <b>Como ler os sinais:</b> <Semaforo situacao="bom" /> está saudável · <Semaforo situacao="atencao" /> merece acompanhamento · <Semaforo situacao="ruim" /> pede ação ·{' '}
            <Semaforo situacao="neutro" /> apenas informativo.
          </div>
        </section>

        {ver('resumo') && (
          <Secao n={numDe('resumo')} titulo="Resumo em 1 minuto" sub="Os principais números do período, em poucas palavras.">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 print:grid-cols-4">
              {dre && <Cartao rot="Faturamento" valor={fmtR(dre.receitaBruta)} sub="tudo o que foi vendido" />}
              {dre && <Cartao rot={dre.lucroLiquido >= 0 ? 'Lucro do período' : 'Prejuízo do período'} valor={fmtR(Math.abs(dre.lucroLiquido))} sub={`${pctDe(dre.lucroLiquido, dre.receitaBruta)} do faturamento`} destaque={dre.lucroLiquido >= 0 ? 'bom' : 'ruim'} />}
              {bal && <Cartao rot="Dinheiro em caixa e bancos" valor={fmtR(bal.grupos.disponivel)} sub={`em ${br(bal.data)}`} />}
              {bal && <Cartao rot="Dívidas e contas a pagar" valor={fmtR(bal.passivoCirculante + bal.passivoNaoCirculante)} sub={`${fmtR(bal.passivoCirculante)} em até 12 meses`} />}
            </div>
            <ul className="mt-3 space-y-1.5 text-[0.85rem]">
              {frases.map((f) => (
                <li key={f} className="flex gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-600" />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
            {al.length > 0 && (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
                  <div className="mb-1 text-xs font-bold text-emerald-800 uppercase">Pontos positivos</div>
                  {al.filter((x) => x.nivel === 'positivo').map((x) => (
                    <p key={x.titulo} className="text-xs">
                      <b>{x.titulo}.</b> {x.texto}
                    </p>
                  ))}
                  {!al.some((x) => x.nivel === 'positivo') && <p className="text-xs text-slate-500">—</p>}
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3">
                  <div className="mb-1 text-xs font-bold text-amber-800 uppercase">Pontos de atenção</div>
                  {al.filter((x) => x.nivel !== 'positivo').map((x) => (
                    <p key={x.titulo} className="text-xs">
                      <b>{x.titulo}.</b> {x.texto}
                    </p>
                  ))}
                  {!al.some((x) => x.nivel !== 'positivo') && <p className="text-xs text-slate-500">Nenhum ponto relevante.</p>}
                </div>
              </div>
            )}
            {obs.trim() && (
              <div className="mt-3 rounded-xl border-l-4 border-brand-600 bg-brand-50/50 p-3">
                <div className="mb-1 text-xs font-bold text-brand-800 uppercase">Mensagem do contador</div>
                <p className="whitespace-pre-line">{obs}</p>
              </div>
            )}
          </Secao>
        )}

        {ver('resultado') && dre && (
          <Secao n={numDe('resultado')} titulo="Como a empresa ganhou (ou perdeu) dinheiro" sub="A Demonstração do Resultado (DRE) explicada passo a passo." quebra>
            <CadaCem dre={dre} />
            <table className="mt-4 w-full border-collapse">
              <thead>
                <tr>
                  <th className={thL}>Etapa</th>
                  <th className={th}>Valor</th>
                  <th className={th}>% do faturamento</th>
                  <th className={thL}>O que significa</th>
                </tr>
              </thead>
              <tbody>
                <Etapa rot="Faturamento (receita bruta)" v={dre.receitaBruta} base={dre.receitaBruta} txt="Tudo o que foi vendido no período." forte />
                <Etapa rot="(−) Impostos sobre vendas e devoluções" v={-dre.deducoes} base={dre.receitaBruta} txt="Impostos cobrados sobre cada venda e devoluções de clientes." />
                <Etapa rot="(=) Receita líquida" v={dre.receitaLiquida} base={dre.receitaBruta} txt="O que efetivamente fica das vendas." forte />
                <Etapa rot="(−) Custo do que foi vendido" v={-dre.custos} base={dre.receitaBruta} txt="Mercadorias, matéria-prima ou custo do serviço." />
                <Etapa rot="(=) Lucro bruto" v={dre.lucroBruto} base={dre.receitaBruta} txt="Quanto sobra para pagar as despesas da empresa." forte />
                {dre.detalhada ? (
                  <>
                    <Etapa rot="(−) Pessoal" v={-dre.pessoal} base={dre.receitaBruta} txt="Salários, encargos, benefícios e pró-labore." />
                    <Etapa rot="(−) Despesas administrativas" v={-dre.administrativas} base={dre.receitaBruta} txt="Aluguel, energia, internet, sistemas, contabilidade, materiais." />
                    <Etapa rot="(−) Despesas com vendas" v={-dre.vendas} base={dre.receitaBruta} txt="Comissões, marketing, fretes e taxas de plataformas." />
                    <Etapa rot="(−) Impostos e taxas" v={-dre.tributos} base={dre.receitaBruta} txt="Taxas e impostos que não incidem sobre a venda (IPTU, IPVA, alvarás)." />
                    <Etapa rot="(−) Depreciação" v={-dre.depreciacao} base={dre.receitaBruta} txt="Desgaste dos bens; não sai do caixa no período." />
                  </>
                ) : (
                  <Etapa rot="(−) Despesas operacionais" v={-dre.despesasOperacionais} base={dre.receitaBruta} txt="Gastos para manter a empresa funcionando." />
                )}
                {(dre.outrasReceitas !== 0 || dre.outrasDespesas !== 0) && (
                  <Etapa rot="(±) Outras receitas e despesas" v={dre.outrasReceitas - dre.outrasDespesas} base={dre.receitaBruta} txt="Entradas e saídas fora da atividade principal." />
                )}
                <Etapa rot="(=) Resultado da operação" v={dre.resultadoOperacional} base={dre.receitaBruta} txt="Lucro (ou prejuízo) da atividade principal." forte />
                <Etapa rot="(±) Resultado financeiro" v={dre.resultadoFinanceiro} base={dre.receitaBruta} txt="Rendimentos de aplicações menos juros e tarifas bancárias." />
                <Etapa rot="(−) Imposto de renda e contribuição social" v={-dre.irCsll} base={dre.receitaBruta} txt="Impostos sobre o lucro (quando aplicáveis ao regime)." />
                <Etapa rot={dre.lucroLiquido >= 0 ? '(=) Lucro líquido' : '(=) Prejuízo líquido'} v={dre.lucroLiquido} base={dre.receitaBruta} txt="O que realmente sobrou (ou faltou) no fim." forte />
              </tbody>
            </table>
            <p className="mt-2 text-slate-600">
              {dre.lucroLiquido >= 0
                ? `Em resumo: de tudo o que vendeu, a empresa ficou com ${pctDe(dre.lucroLiquido, dre.receitaBruta)} de lucro. O maior peso foi ${maiorPeso(dre)}.`
                : `Em resumo: os custos e despesas superaram as vendas em ${fmtR(-dre.lucroLiquido)}. O maior peso foi ${maiorPeso(dre)}.`}
            </p>
          </Secao>
        )}

        {ver('comparativos') && dre && (a.anterior?.dre || a.anoAnterior?.dre) && (
          <Secao n={numDe('comparativos')} titulo="Comparativos" sub="Como o período se compara com o anterior e com o mesmo período do ano passado.">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={thL}>Item</th>
                  <th className={th}>{per.curto}</th>
                  {a.anterior?.dre && (
                    <>
                      <th className={th}>{a.anterior.per.curto}</th>
                      <th className={th}>Variação</th>
                    </>
                  )}
                  {a.anoAnterior?.dre && (
                    <>
                      <th className={th}>{a.anoAnterior.per.curto}</th>
                      <th className={th}>Variação</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ['Faturamento', (d: Dre) => d.receitaBruta, true],
                    ['Receita líquida', (d: Dre) => d.receitaLiquida, true],
                    ['Custo das vendas', (d: Dre) => d.custos, false],
                    ['Lucro bruto', (d: Dre) => d.lucroBruto, true],
                    ['Despesas operacionais', (d: Dre) => d.despesasOperacionais, false],
                    ['Resultado financeiro', (d: Dre) => d.resultadoFinanceiro, true],
                    ['Lucro (prejuízo) líquido', (d: Dre) => d.lucroLiquido, true],
                  ] as [string, (d: Dre) => number, boolean][]
                ).map(([rot, f, sobeBom]) => (
                  <tr key={rot}>
                    <td className={tdL}>{rot}</td>
                    <td className={`${td} font-semibold`}>{fmtR(f(dre))}</td>
                    {a.anterior?.dre && (
                      <>
                        <td className={td}>{fmtR(f(a.anterior.dre))}</td>
                        <Var v={variacao(f(dre), f(a.anterior.dre))} sobeBom={sobeBom} />
                      </>
                    )}
                    {a.anoAnterior?.dre && (
                      <>
                        <td className={td}>{fmtR(f(a.anoAnterior.dre))}</td>
                        <Var v={variacao(f(dre), f(a.anoAnterior.dre))} sobeBom={sobeBom} />
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="mt-2 list-disc space-y-0.5 pl-5 text-slate-600">
              {a.anterior?.dre && <li>{fraseComparacao('em relação a ' + a.anterior.per.rotulo, dre, a.anterior.dre)}</li>}
              {a.anoAnterior?.dre && <li>{fraseComparacao('em relação ao mesmo período do ano anterior', dre, a.anoAnterior.dre)}</li>}
            </ul>
          </Secao>
        )}

        {ver('evolucao') && a.mensal.some((m) => m.dre) && (
          <Secao n={numDe('evolucao')} titulo="Evolução mês a mês" sub="Vendas, gastos e resultado de cada mês do período.">
            <Colunas
              categorias={a.mensal.map((m) => m.per.curto)}
              series={[
                { nome: 'Faturamento', cor: COR.receita, valores: a.mensal.map((m) => m.dre?.receitaBruta ?? null) },
                { nome: 'Custos e despesas', cor: COR.gasto, valores: a.mensal.map((m) => (m.dre ? m.dre.receitaBruta - m.dre.lucroLiquido : null)) },
              ]}
            />
            <div className="mt-3 text-xs font-semibold text-slate-700">Resultado (lucro ou prejuízo) de cada mês</div>
            <Colunas categorias={a.mensal.map((m) => m.per.curto)} series={[{ nome: 'Resultado', cor: COR.resultado, valores: a.mensal.map((m) => m.dre?.lucroLiquido ?? null) }]} altura={170} />
            <table className="mt-2 w-full border-collapse">
              <thead>
                <tr>
                  <th className={thL}>Mês</th>
                  <th className={th}>Faturamento</th>
                  <th className={th}>Custos</th>
                  <th className={th}>Despesas</th>
                  <th className={th}>Resultado</th>
                  <th className={th}>Margem</th>
                  <th className={th}>Caixa no fim</th>
                </tr>
              </thead>
              <tbody>
                {a.mensal.map((m) => (
                  <tr key={m.per.ini}>
                    <td className={tdL}>{m.per.curto}</td>
                    <td className={td}>{m.dre ? fmtR(m.dre.receitaBruta) : '—'}</td>
                    <td className={td}>{m.dre ? fmtR(m.dre.custos) : '—'}</td>
                    <td className={td}>{m.dre ? fmtR(m.dre.despesasOperacionais + m.dre.deducoes) : '—'}</td>
                    <td className={`${td} font-semibold ${m.dre && m.dre.lucroLiquido < 0 ? 'text-rose-700' : ''}`}>{m.dre ? fmtR(m.dre.lucroLiquido) : '—'}</td>
                    <td className={td}>{m.dre ? pctDe(m.dre.lucroLiquido, m.dre.receitaBruta) : '—'}</td>
                    <td className={td}>{m.caixa !== null ? fmtR(m.caixa) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {a.mensal.some((m) => !m.dre) && <p className="mt-1 text-slate-500">Meses com “—” não têm balancete ou razão mensal importado.</p>}
          </Secao>
        )}

        {ver('despesas') && dre && dre.detalhada && <Despesas a={a} dados={dados} />}

        {ver('balanco') && bal && (
          <Secao n={numDe('balanco')} titulo="O que a empresa tem e o que deve" sub={`Posição em ${br(bal.data)} (balanço patrimonial simplificado).`} quebra>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="mb-1 text-xs font-bold text-slate-700">O que a empresa tem — {fmtR(bal.ativoTotal)}</div>
                <BarraSegmentada
                  partes={[
                    { nome: 'Caixa e bancos', valor: bal.grupos.disponivel, cor: COR.receita, valorTexto: fmtR(bal.grupos.disponivel) },
                    { nome: 'A receber de clientes', valor: bal.grupos.clientes, cor: COR.gasto, valorTexto: fmtR(bal.grupos.clientes) },
                    { nome: 'Estoques', valor: bal.grupos.estoques, cor: COR.resultado, valorTexto: fmtR(bal.grupos.estoques) },
                    { nome: 'Bens (imobilizado/intangível)', valor: bal.grupos.imobilizado + bal.grupos.intangivel, cor: COR.amarelo, valorTexto: fmtR(bal.grupos.imobilizado + bal.grupos.intangivel) },
                    {
                      nome: 'Outros',
                      valor: bal.grupos.tributos_recuperar + bal.grupos.outros_ac + bal.grupos.rlp + bal.grupos.investimentos,
                      cor: COR.violeta,
                      valorTexto: fmtR(bal.grupos.tributos_recuperar + bal.grupos.outros_ac + bal.grupos.rlp + bal.grupos.investimentos),
                    },
                  ]}
                />
              </div>
              <div>
                <div className="mb-1 text-xs font-bold text-slate-700">De onde vieram os recursos — {fmtR(bal.passivoTotal)}</div>
                <BarraSegmentada
                  partes={[
                    { nome: 'Dívidas de curto prazo', valor: bal.passivoCirculante, cor: COR.gasto, valorTexto: fmtR(bal.passivoCirculante) },
                    { nome: 'Dívidas de longo prazo', valor: bal.passivoNaoCirculante, cor: COR.magenta, valorTexto: fmtR(bal.passivoNaoCirculante) },
                    { nome: 'Dos sócios (patrimônio)', valor: Math.max(0, bal.patrimonioLiquido), cor: COR.resultado, valorTexto: fmtR(bal.patrimonioLiquido) },
                  ]}
                />
              </div>
            </div>
            <table className="mt-4 w-full border-collapse">
              <thead>
                <tr>
                  <th className={thL}>Grupo</th>
                  {balIni && <th className={th}>{br(balIni.data)}</th>}
                  <th className={th}>{br(bal.data)}</th>
                  {balIni && <th className={th}>Variação</th>}
                </tr>
              </thead>
              <tbody>
                <LinhaBal rot="O QUE A EMPRESA TEM (ATIVO)" ini={balIni?.ativoTotal} fim={bal.ativoTotal} forte />
                {(['disponivel', 'clientes', 'estoques', 'tributos_recuperar', 'outros_ac', 'rlp', 'investimentos', 'imobilizado', 'intangivel'] as Grupo[])
                  .filter((g) => bal.grupos[g] || balIni?.grupos[g])
                  .map((g) => (
                    <LinhaBal key={g} rot={GRUPOS[g].simples} ini={balIni?.grupos[g]} fim={bal.grupos[g]} />
                  ))}
                <LinhaBal rot="O QUE A EMPRESA DEVE (PASSIVO)" ini={balIni ? balIni.passivoCirculante + balIni.passivoNaoCirculante : undefined} fim={bal.passivoCirculante + bal.passivoNaoCirculante} forte />
                {(['fornecedores', 'emprestimos_cp', 'trabalhistas', 'tributarias', 'outros_pc', 'emprestimos_lp', 'outros_pnc'] as Grupo[])
                  .filter((g) => bal.grupos[g] || balIni?.grupos[g])
                  .map((g) => (
                    <LinhaBal key={g} rot={GRUPOS[g].simples} ini={balIni?.grupos[g]} fim={bal.grupos[g]} />
                  ))}
                <LinhaBal rot="PATRIMÔNIO DOS SÓCIOS" ini={balIni?.patrimonioLiquido} fim={bal.patrimonioLiquido} forte />
              </tbody>
            </table>
            <p className="mt-2 text-slate-600">
              {bal.patrimonioLiquido >= 0
                ? `De tudo o que a empresa tem, ${pctDe(bal.patrimonioLiquido, bal.ativoTotal)} pertence aos sócios e ${pctDe(bal.passivoCirculante + bal.passivoNaoCirculante, bal.ativoTotal)} está comprometido com dívidas.`
                : `As dívidas (${fmtR(bal.passivoCirculante + bal.passivoNaoCirculante)}) são maiores do que tudo o que a empresa tem (${fmtR(bal.ativoTotal)}).`}
              {bal.resultadoAberto !== 0 && ` O patrimônio já inclui o resultado do exercício ainda não encerrado (${fmtR(bal.resultadoAberto)}).`}
            </p>
          </Secao>
        )}

        {ver('caixa') && a.fluxo && (
          <Secao n={numDe('caixa')} titulo="Dinheiro em caixa" sub="De onde veio e para onde foi o dinheiro no período (fluxo de caixa simplificado).">
            <div className="grid grid-cols-3 gap-2">
              <Cartao rot="Caixa no início" valor={fmtR(a.fluxo.caixaInicial)} sub={br(balIni!.data)} />
              <Cartao rot="Variação no período" valor={fmtR(a.fluxo.variacaoReal)} sub={a.fluxo.variacaoReal >= 0 ? 'o caixa aumentou' : 'o caixa diminuiu'} destaque={a.fluxo.variacaoReal >= 0 ? 'bom' : 'ruim'} />
              <Cartao rot="Caixa no fim" valor={fmtR(a.fluxo.caixaFinal)} sub={br(bal!.data)} />
            </div>
            <table className="mt-3 w-full border-collapse">
              <tbody>
                <LinhaFluxo rot={a.fluxo.lucro >= 0 ? 'Lucro do período' : 'Prejuízo do período'} v={a.fluxo.lucro} txt="Ponto de partida: o resultado da DRE." />
                <LinhaFluxo rot="(+) Depreciação" v={a.fluxo.depreciacao} txt="É despesa, mas não saiu dinheiro do caixa." />
                <LinhaFluxo rot="Clientes" v={a.fluxo.clientes} txt={a.fluxo.clientes < 0 ? 'Vendeu mais a prazo do que recebeu: dinheiro ficou com os clientes.' : 'Recebeu de clientes mais do que vendeu a prazo.'} />
                <LinhaFluxo rot="Estoques" v={a.fluxo.estoques} txt={a.fluxo.estoques < 0 ? 'Comprou mais do que vendeu: dinheiro ficou parado no estoque.' : 'Vendeu parte do estoque: liberou dinheiro.'} />
                <LinhaFluxo rot="Outros valores a receber" v={a.fluxo.outrosAtivos} txt="Impostos a recuperar, adiantamentos e outros." />
                <LinhaFluxo rot="Fornecedores" v={a.fluxo.fornecedores} txt={a.fluxo.fornecedores > 0 ? 'Comprou a prazo e ainda não pagou: ajudou o caixa.' : 'Pagou fornecedores além das compras do período.'} />
                <LinhaFluxo rot="Impostos, salários e outras contas" v={a.fluxo.obrigacoes} txt="Variação das contas a pagar do dia a dia." />
                <LinhaFluxo rot="= Caixa gerado pela operação" v={a.fluxo.operacional} forte txt="Quanto o negócio em si gerou (ou consumiu) de dinheiro." />
                <LinhaFluxo rot="Investimentos em bens" v={a.fluxo.investimentos} txt="Compra (−) ou venda (+) de máquinas, veículos, equipamentos e outros investimentos." />
                <LinhaFluxo rot="Empréstimos" v={a.fluxo.emprestimos} txt="Novos empréstimos (+) ou pagamento de empréstimos (−), inclusive de sócios." />
                <LinhaFluxo rot="Sócios (aportes e retiradas)" v={a.fluxo.socios} txt="Aportes de capital (+) ou distribuição de lucros e retiradas (−)." />
                <LinhaFluxo rot="= Variação do caixa" v={a.fluxo.variacaoCalculada} forte txt="Soma de tudo acima." />
                {Math.abs(a.fluxo.diferenca) > 1 && <LinhaFluxo rot="Diferença de classificação" v={a.fluxo.diferenca} txt="Valores em contas sem grupo definido; revise a classificação para zerar." />}
              </tbody>
            </table>
          </Secao>
        )}

        {ver('indicadores') && a.ind.length > 0 && (
          <Secao n={numDe('indicadores')} titulo="Indicadores" sub="Termômetros da saúde da empresa, com o que cada um significa." quebra>
            {(['Liquidez', 'Endividamento', 'Rentabilidade', 'Prazos', 'Estrutura de custos'] as const).map((g) => {
              const lista = a.ind.filter((i) => i.grupo === g && i.valor !== null)
              if (!lista.length) return null
              return (
                <div key={g} className="mb-3">
                  <div className="mb-1 text-xs font-bold tracking-wide text-slate-500 uppercase">{g === 'Liquidez' ? 'Capacidade de pagar as contas (liquidez)' : g === 'Endividamento' ? 'Dívidas (endividamento)' : g === 'Rentabilidade' ? 'Lucratividade (rentabilidade)' : g === 'Prazos' ? 'Prazos (ciclo do dinheiro)' : 'Para onde vão as vendas'}</div>
                  <div className="space-y-1.5">
                    {lista.map((i) => (
                      <div key={i.id} className="relatorio-bloco grid grid-cols-[11rem_6.5rem_minmax(0,1fr)] gap-3 rounded-lg border border-slate-200 p-2">
                        <div>
                          <div className="font-bold text-slate-900">{i.nome}</div>
                          <div className="mt-0.5">
                            <Semaforo situacao={i.situacao} />
                          </div>
                        </div>
                        <div className="text-right text-base font-extrabold text-slate-900 tabular-nums">{fmtValor(i.valor, i.formato)}</div>
                        <div>
                          <div className="text-slate-800">{i.leitura}</div>
                          <div className="mt-0.5 text-[0.68rem] text-slate-500">
                            {i.oQueE} <i>Cálculo: {i.formula}.</i>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
            {a.meses < 12 && <p className="text-slate-500">Os indicadores de rentabilidade e prazos usam os números do período ({a.dias} dias); para comparar com o ano, considere a sazonalidade do negócio.</p>}
          </Secao>
        )}

        {ver('equilibrio') && a.pe && dre && (
          <Secao n={numDe('equilibrio')} titulo="Ponto de equilíbrio" sub="Quanto a empresa precisa vender para não ter lucro nem prejuízo (estimativa).">
            <div className="grid grid-cols-3 gap-2">
              <Cartao rot="Faturamento necessário no período" valor={a.pe.pontoEquilibrio !== null ? fmtR(a.pe.pontoEquilibrio) : '—'} sub={a.meses > 1 && a.pe.pontoEquilibrio !== null ? `cerca de ${fmtR(a.pe.pontoEquilibrio / a.meses)} por mês` : ''} />
              <Cartao rot="Faturamento realizado" valor={fmtR(dre.receitaBruta)} />
              <Cartao
                rot="Margem de segurança"
                valor={a.pe.folga !== null ? fmtP(a.pe.folga) : '—'}
                sub={a.pe.folga === null ? '' : a.pe.folga >= 0 ? 'quanto as vendas podem cair sem prejuízo' : 'quanto as vendas precisam crescer'}
                destaque={a.pe.folga !== null ? (a.pe.folga >= 0.2 ? 'bom' : a.pe.folga >= 0 ? 'atencao' : 'ruim') : undefined}
              />
            </div>
            <p className="mt-2 text-slate-600">
              Gastos que variam com as vendas (impostos sobre vendas, custo das mercadorias e despesas de venda) consumiram {pctDe(a.pe.custosVariaveis, dre.receitaBruta)} do faturamento, sobrando{' '}
              {a.pe.margemContribuicaoPct !== null ? fmtP(a.pe.margemContribuicaoPct) : '—'} de cada venda para pagar os gastos fixos ({fmtR(a.pe.custosFixos)} no período: pessoal, administrativas, taxas, depreciação e
              juros). {a.pe.pontoEquilibrio !== null ? `Por isso, a empresa precisa faturar ao menos ${fmtR(a.pe.pontoEquilibrio)} no período para cobrir tudo.` : 'Com a margem atual, as vendas não cobrem os gastos variáveis.'}
            </p>
            <p className="mt-1 text-[0.68rem] text-slate-500">Estimativa feita com a separação padrão entre gastos fixos e variáveis; pode ser refinada com o detalhamento de cada despesa.</p>
          </Secao>
        )}

        {ver('impostos') && dre && <Impostos dre={dre} regime={empresa.regime_tributario ?? null} />}

        {ver('operacao') && (bal || extras.cmv || extras.fornecedores) && <Operacao a={a} extras={extras} />}

        {ver('alertas') && <AlertasSecao al={al} />}

        {ver('anexos') && (dre?.detalhada || bal) && <Anexos dre={dre} bal={bal} />}

        {ver('conferencia') && <Conferencia a={a} dados={dados} />}

        {ver('glossario') && (
          <Secao n={numDe('glossario')} titulo="Glossário" sub="Os termos usados neste relatório, em palavras simples.">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5">
              {GLOSSARIO.map(([t, d]) => (
                <div key={t} className="relatorio-bloco">
                  <dt className="font-bold text-slate-900">{t}</dt>
                  <dd className="text-slate-600">{d}</dd>
                </div>
              ))}
            </dl>
          </Secao>
        )}

        <section className="relatorio-bloco grid grid-cols-2 gap-16 pt-8">
          <div className="border-t border-slate-400 pt-1 text-center text-slate-600">Responsável técnico — ASAP Assessoria Contábil</div>
          <div className="border-t border-slate-400 pt-1 text-center text-slate-600">Ciente — {empresa.razao_social}</div>
        </section>
      </article>
    </div>
  )

  // ---- seções em componentes próprios (numeradas por numDe)
  function Despesas({ a, dados }: { a: Analise; dados: DadosGer }) {
    const dre = a.dre!
    const gastos = dre.contas.filter((c) => GRUPOS[c.grupo].natureza === 'despesa' && c.grupo !== 'deducoes')
    const total = gastos.reduce((s, c) => s + c.valor, 0)
    const top = gastos.slice(0, 12)
    const porGrupo = (['custos', 'pessoal', 'administrativas', 'vendas', 'tributos', 'depreciacao', 'desp_financeiras', 'outras_despesas', 'ir_csll'] as Grupo[])
      .map((g) => ({ g, v: gastos.filter((c) => c.grupo === g).reduce((s, c) => s + c.valor, 0) }))
      .filter((x) => x.v > 0)
    // maiores lançamentos do razão nas contas que mais pesaram
    const razoes = dados.bases.filter((b) => b.tipo === 'razao' && b.razao)
    const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    const detalhes = top.slice(0, 5).flatMap((c) => {
      const lancs = razoes.flatMap((b) => b.razao!.filter((k) => (k.cls ? k.cls === c.cls : norm(k.conta) === norm(c.nome))).flatMap((k) => k.top)).filter((l) => l.data >= a.per.ini && l.data <= a.per.fim && l.d > 0)
      return lancs.length ? [{ conta: c.nome, lancs: lancs.sort((x, y) => y.d - x.d).slice(0, 5) }] : []
    })
    return (
      <Secao n={numDe('despesas')} titulo="Para onde foi o dinheiro" sub={`Custos e despesas do período: ${fmtR(total)}.`}>
        <BarraSegmentada partes={porGrupo.map((x, i) => ({ nome: GRUPOS[x.g].simples, valor: x.v, cor: [COR.gasto, COR.receita, COR.resultado, COR.amarelo, COR.magenta, COR.verde, COR.violeta, COR.vermelho][i % 8], valorTexto: fmtR(x.v) }))} />
        <div className="mt-4 mb-1 text-xs font-bold text-slate-700">As {top.length} maiores contas de gasto</div>
        <BarrasHorizontais itens={top.map((c) => ({ nome: c.nome, valor: c.valor }))} formatar={fmtR} />
        <table className="mt-3 w-full border-collapse">
          <thead>
            <tr>
              <th className={thL}>Conta</th>
              <th className={thL}>Tipo de gasto</th>
              <th className={th}>Valor</th>
              <th className={th}>% dos gastos</th>
              <th className={th}>% do faturamento</th>
            </tr>
          </thead>
          <tbody>
            {top.map((c) => (
              <tr key={c.cls}>
                <td className={tdL}>{c.nome}</td>
                <td className={tdL}>{GRUPOS[c.grupo].simples}</td>
                <td className={td}>{fmtR(c.valor)}</td>
                <td className={td}>{pctDe(c.valor, total)}</td>
                <td className={td}>{pctDe(c.valor, dre.receitaBruta)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {detalhes.length > 0 && (
          <>
            <div className="mt-4 mb-1 text-xs font-bold text-slate-700">Maiores lançamentos nessas contas (razão)</div>
            {detalhes.map((d) => (
              <div key={d.conta} className="relatorio-bloco mb-2">
                <div className="font-semibold text-slate-800">{d.conta}</div>
                <table className="w-full border-collapse">
                  <tbody>
                    {d.lancs.map((l, i) => (
                      <tr key={i}>
                        <td className={`${tdL} w-20`}>{br(l.data)}</td>
                        <td className={tdL}>{l.hist}</td>
                        <td className={td}>{fmtR(l.d)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </>
        )}
      </Secao>
    )
  }

  function Impostos({ dre, regime }: { dre: Dre; regime: string | null }) {
    const total = dre.deducoes + dre.tributos + dre.irCsll
    const contas = dre.contas.filter((c) => c.grupo === 'deducoes' || c.grupo === 'tributos' || c.grupo === 'ir_csll')
    return (
      <Secao n={numDe('impostos')} titulo="Impostos" sub={`Quanto a empresa pagou (ou provisionou) de impostos no período${regime ? ` — regime: ${REGIME[regime] ?? regime}` : ''}.`}>
        <div className="grid grid-cols-4 gap-2">
          <Cartao rot="Total de impostos" valor={fmtR(total)} sub={`${pctDe(total, dre.receitaBruta)} do faturamento`} />
          <Cartao rot="Sobre as vendas" valor={fmtR(dre.deducoes)} sub="Simples, ICMS, PIS, COFINS, ISS e devoluções" />
          <Cartao rot="Taxas e outros impostos" valor={fmtR(dre.tributos)} sub="IPTU, IPVA, alvarás..." />
          <Cartao rot="Sobre o lucro" valor={fmtR(dre.irCsll)} sub="IRPJ e CSLL" />
        </div>
        {contas.length > 0 && (
          <table className="mt-3 w-full border-collapse">
            <thead>
              <tr>
                <th className={thL}>Conta</th>
                <th className={th}>Valor</th>
                <th className={th}>% do faturamento</th>
              </tr>
            </thead>
            <tbody>
              {contas.map((c) => (
                <tr key={c.cls}>
                  <td className={tdL}>{c.nome}</td>
                  <td className={td}>{fmtR(c.valor)}</td>
                  <td className={td}>{pctDe(c.valor, dre.receitaBruta)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-2 text-slate-600">De cada R$ 100 faturados, cerca de R$ {dre.receitaBruta ? ((total / dre.receitaBruta) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : '0'} foram para impostos. As deduções podem incluir devoluções de vendas, quando lançadas no mesmo grupo.</p>
      </Secao>
    )
  }

  function Operacao({ a, extras }: { a: Analise; extras: Extras }) {
    const bal = a.bal
    const ind = (id: string) => a.ind.find((i) => i.id === id)
    return (
      <Secao n={numDe('operacao')} titulo="Clientes, estoques e fornecedores" sub="O dinheiro que circula no dia a dia da operação.">
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="text-xs font-bold text-slate-700 uppercase">Clientes</div>
            <div className="mt-1 text-lg font-extrabold">{bal ? fmtR(bal.grupos.clientes) : '—'}</div>
            <div className="text-xs text-slate-500">a receber em {bal ? br(bal.data) : '—'}</div>
            {ind('pmr')?.valor != null && <p className="mt-1 text-xs">{ind('pmr')!.leitura}</p>}
          </div>
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="text-xs font-bold text-slate-700 uppercase">Estoques</div>
            <div className="mt-1 text-lg font-extrabold">{bal ? fmtR(bal.grupos.estoques) : extras.cmv ? fmtR(extras.cmv.estoqueFinal) : '—'}</div>
            <div className="text-xs text-slate-500">em mercadorias</div>
            {ind('pme')?.valor != null && <p className="mt-1 text-xs">{ind('pme')!.leitura}</p>}
            {extras.cmv && (
              <p className="mt-1 text-xs text-slate-600">
                Calculadora de CMV ({extras.cmv.meses} mês(es)): CMV {fmtR(extras.cmv.cmv)}, estoque inicial {fmtR(extras.cmv.estoqueInicial)} e final {fmtR(extras.cmv.estoqueFinal)}
                {extras.cmv.receita > 0 && `, margem bruta das mercadorias de ${fmtP((extras.cmv.receita - extras.cmv.cmv) / extras.cmv.receita)}`}.
              </p>
            )}
          </div>
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="text-xs font-bold text-slate-700 uppercase">Fornecedores</div>
            <div className="mt-1 text-lg font-extrabold">{bal ? fmtR(bal.grupos.fornecedores) : extras.fornecedores ? fmtR(extras.fornecedores.saldoContabil) : '—'}</div>
            <div className="text-xs text-slate-500">a pagar</div>
            {ind('pmp')?.valor != null && <p className="mt-1 text-xs">{ind('pmp')!.leitura}</p>}
            {extras.fornecedores && (
              <p className="mt-1 text-xs text-slate-600">
                Conciliação de fornecedores: {extras.fornecedores.abertas} nota(s) em aberto somando {fmtR(extras.fornecedores.deveFicar)}
                {extras.fornecedores.antigas > 0 && `, ${extras.fornecedores.antigas} há mais de 90 dias (${fmtR(extras.fornecedores.valorAntigas)})`}
                {extras.fornecedores.pendentes > 0 && `; ${extras.fornecedores.pendentes} pagamento(s) ainda sem nota identificada`}.
              </p>
            )}
          </div>
        </div>
        {extras.fornecedores && extras.fornecedores.maiores.length > 0 && (
          <>
            <div className="mt-3 mb-1 text-xs font-bold text-slate-700">Maiores saldos a pagar por fornecedor</div>
            <BarrasHorizontais itens={extras.fornecedores.maiores.map((m) => ({ nome: m.forn, valor: m.aberto }))} cor={COR.receita} formatar={fmtR} />
          </>
        )}
        {ind('ciclo')?.valor != null && <p className="mt-2 text-slate-600">{ind('ciclo')!.leitura}</p>}
      </Secao>
    )
  }

  function AlertasSecao({ al }: { al: Alerta[] }) {
    return (
      <Secao n={numDe('alertas')} titulo="Alertas e recomendações" sub="O que merece atenção e sugestões práticas.">
        {!al.length && <p className="text-slate-500">Nenhum alerta relevante no período.</p>}
        <div className="space-y-2">
          {al.map((x) => (
            <div key={x.titulo} className={`relatorio-bloco rounded-lg border-l-4 p-2.5 ${x.nivel === 'critico' ? 'border-rose-500 bg-rose-50/60' : x.nivel === 'atencao' ? 'border-amber-500 bg-amber-50/60' : 'border-emerald-500 bg-emerald-50/60'}`}>
              <div className="flex items-center gap-2">
                <Semaforo situacao={x.nivel === 'critico' ? 'ruim' : x.nivel === 'atencao' ? 'atencao' : 'bom'} />
                <b className="text-slate-900">{x.titulo}</b>
              </div>
              <p className="mt-1">{x.texto}</p>
              {x.nivel !== 'positivo' && RECOMENDA[x.titulo] && (
                <p className="mt-1 text-slate-700">
                  <b>O que fazer:</b> {RECOMENDA[x.titulo]}
                </p>
              )}
            </div>
          ))}
        </div>
      </Secao>
    )
  }

  function Anexos({ dre, bal }: { dre: Dre | null; bal: Balanco | null }) {
    return (
      <Secao n={numDe('anexos')} titulo="Anexos: DRE e balanço detalhados" sub="Contas contábeis que compõem cada grupo (para consulta técnica)." quebra>
        {dre?.detalhada && (
          <>
            <div className="mb-1 text-xs font-bold text-slate-700">Demonstração do resultado por conta</div>
            <table className="w-full border-collapse">
              <tbody>
                {(['receita', 'deducoes', 'custos', 'pessoal', 'administrativas', 'vendas', 'tributos', 'depreciacao', 'outras_receitas', 'outras_despesas', 'rec_financeiras', 'desp_financeiras', 'ir_csll'] as Grupo[]).map((g) => {
                  const cs = dre.contas.filter((c) => c.grupo === g)
                  if (!cs.length) return null
                  return [
                    <tr key={g} className="bg-slate-50 font-semibold">
                      <td className={tdL} colSpan={2}>
                        {GRUPOS[g].nome}
                      </td>
                      <td className={td}>{fmtR(cs.reduce((s, c) => s + c.valor, 0))}</td>
                    </tr>,
                    ...cs.map((c) => (
                      <tr key={c.cls}>
                        <td className={`${tdL} w-28 text-slate-500`}>{c.cls}</td>
                        <td className={tdL}>{c.nome}</td>
                        <td className={td}>{fmtR(c.valor)}</td>
                      </tr>
                    )),
                  ]
                })}
              </tbody>
            </table>
          </>
        )}
        {bal && (
          <>
            <div className="mt-4 mb-1 text-xs font-bold text-slate-700">Balanço patrimonial por conta em {br(bal.data)}</div>
            <table className="w-full border-collapse">
              <tbody>
                {GRUPOS_BALANCO.map((g) => {
                  const cs = bal.contas.filter((c) => c.grupo === g)
                  if (!cs.length) return null
                  return [
                    <tr key={g} className="bg-slate-50 font-semibold">
                      <td className={tdL} colSpan={2}>
                        {GRUPOS[g].secao} — {GRUPOS[g].nome}
                      </td>
                      <td className={td}>{fmtR(bal.grupos[g])}</td>
                    </tr>,
                    ...cs.map((c) => (
                      <tr key={c.cls}>
                        <td className={`${tdL} w-28 text-slate-500`}>{c.cls}</td>
                        <td className={tdL}>{c.nome}</td>
                        <td className={td}>{fmtR(c.valor)}</td>
                      </tr>
                    )),
                  ]
                })}
                {bal.resultadoAberto !== 0 && (
                  <tr className="bg-slate-50 font-semibold">
                    <td className={tdL} colSpan={2}>
                      Patrimônio líquido — Resultado do exercício em andamento
                    </td>
                    <td className={td}>{fmtR(bal.resultadoAberto)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </>
        )}
      </Secao>
    )
  }

  function Conferencia({ a, dados }: { a: Analise; dados: DadosGer }) {
    const duvidas = a.plano.filter((c) => !c.sintetica && c.duvida).length
    const usadas = dados.bases.filter((b) => b.fim >= a.per.ini && b.ini <= a.per.fim)
    return (
      <Secao n={numDe('conferencia')} titulo="Conferência e fontes" sub="Checagens técnicas feitas na montagem do relatório.">
        <ul className="list-disc space-y-0.5 pl-5">
          <li>Resultado: {a.dre ? `${a.dre.fonte}${a.dre.detalhada ? '' : ' (somente linhas principais)'}` : 'sem dados'}.</li>
          <li>Balanço: {a.bal ? a.bal.fonte : 'sem balancete na data final'}{a.balIni ? `; saldo inicial: ${a.balIni.fonte}` : ''}.</li>
          {a.bal && <li>Balanço fecha (ativo = passivo + patrimônio): {Math.abs(a.bal.diferenca) <= 1 ? 'sim' : `não — diferença de ${fmtR(a.bal.diferenca)}`}.</li>}
          {a.dre && a.dreArquivo && a.dre.detalhada && <li>Lucro pelo balancete × DRE importada: {fmtR(a.dre.lucroLiquido)} × {fmtR(a.dreArquivo.lucroLiquido)}.</li>}
          {a.fluxo && <li>Fluxo de caixa × variação real do caixa: diferença de {fmtR(a.fluxo.diferenca)}.</li>}
          <li>Contas com classificação automática a conferir: {duvidas}.</li>
          <li>Arquivos considerados: {usadas.map((b) => `${b.tipo} ${br(b.ini)}–${br(b.fim)} (${b.nome})`).join('; ') || '—'}.</li>
          {a.avisos.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
        <p className="mt-2 text-[0.68rem] text-slate-500">
          Base normativa: Lei nº 6.404/1976 (arts. 176 a 188 — demonstrações financeiras), NBC TG 1000 (R1) — Contabilidade para pequenas e médias empresas, NBC TG 26 (R5) — Apresentação das
          demonstrações contábeis, NBC TG 03 (R3) — Demonstração dos fluxos de caixa, e NBC ITG 2000 (R1) — Escrituração contábil. Os indicadores são de uso gerencial e não substituem as
          demonstrações contábeis oficiais.
        </p>
      </Secao>
    )
  }
}

// ---------------------------------------------------------------- componentes de apoio

function Secao({ n, titulo, sub, children, quebra }: { n: number; titulo: string; sub?: string; children: ReactNode; quebra?: boolean }) {
  return (
    <section className={quebra ? 'relatorio-quebra' : ''}>
      <div className="mb-3 border-b-2 border-brand-600 pb-1.5">
        <h2 className="text-lg font-extrabold text-slate-900">
          <span className="mr-2 text-brand-700">{n}.</span>
          {titulo}
        </h2>
        {sub && <p className="text-xs text-slate-500">{sub}</p>}
      </div>
      {children}
    </section>
  )
}

function Grande({ rot, valor }: { rot: string; valor: string }) {
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <div className="text-[0.65rem] font-semibold tracking-wide text-slate-500 uppercase">{rot}</div>
      <div className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">{valor}</div>
    </div>
  )
}

function Cartao({ rot, valor, sub, destaque }: { rot: string; valor: string; sub?: string; destaque?: 'bom' | 'atencao' | 'ruim' }) {
  const borda = destaque === 'bom' ? 'border-emerald-300 bg-emerald-50/50' : destaque === 'ruim' ? 'border-rose-300 bg-rose-50/50' : destaque === 'atencao' ? 'border-amber-300 bg-amber-50/50' : 'border-slate-200'
  return (
    <div className={`relatorio-bloco rounded-lg border px-2.5 py-2 ${borda}`}>
      <div className="text-[0.6rem] font-semibold tracking-wide text-slate-500 uppercase">{rot}</div>
      <div className="text-base font-extrabold text-slate-900 tabular-nums">{valor}</div>
      {sub && <div className="text-[0.65rem] text-slate-500">{sub}</div>}
    </div>
  )
}

function Etapa({ rot, v, base, txt, forte }: { rot: string; v: number; base: number; txt: string; forte?: boolean }) {
  return (
    <tr className={forte ? 'bg-slate-50 font-bold' : ''}>
      <td className={tdL}>{rot}</td>
      <td className={`${td} ${v < 0 && forte ? 'text-rose-700' : ''}`}>{fmtR(v)}</td>
      <td className={td}>{pctDe(v, base)}</td>
      <td className={`${tdL} font-normal text-slate-600`}>{txt}</td>
    </tr>
  )
}

function Var({ v, sobeBom }: { v: number | null; sobeBom: boolean }) {
  if (v === null) return <td className={td}>—</td>
  const bom = sobeBom ? v >= 0 : v <= 0
  return <td className={`${td} font-semibold ${bom ? 'text-emerald-700' : 'text-rose-700'}`}>{`${v >= 0 ? '▲' : '▼'} ${fmtP(Math.abs(v), 0)}`}</td>
}

function LinhaBal({ rot, ini, fim, forte }: { rot: string; ini?: number; fim: number; forte?: boolean }) {
  return (
    <tr className={forte ? 'bg-slate-50 font-bold' : ''}>
      <td className={tdL}>{rot}</td>
      {ini !== undefined && <td className={td}>{fmtR(ini)}</td>}
      <td className={td}>{fmtR(fim)}</td>
      {ini !== undefined && <td className={td}>{fmtR(fim - ini)}</td>}
    </tr>
  )
}

function LinhaFluxo({ rot, v, txt, forte }: { rot: string; v: number; txt: string; forte?: boolean }) {
  return (
    <tr className={forte ? 'bg-slate-50 font-bold' : ''}>
      <td className={tdL}>{rot}</td>
      <td className={`${td} ${v < 0 ? 'text-rose-700' : v > 0 ? 'text-emerald-700' : ''}`}>{fmtR(v)}</td>
      <td className={`${tdL} font-normal text-slate-600`}>{txt}</td>
    </tr>
  )
}

/** "De cada R$ 100 faturados": para onde foi cada parte. */
function CadaCem({ dre }: { dre: Dre }) {
  const b = dre.receitaBruta
  if (b <= 0) return null
  const fin = Math.max(0, dre.despFinanceiras - dre.recFinanceiras)
  const outras = Math.max(0, dre.outrasDespesas - dre.outrasReceitas)
  const partes = [
    { nome: 'Impostos sobre vendas', valor: dre.deducoes, cor: COR.vermelho },
    { nome: 'Custo do que foi vendido', valor: dre.custos, cor: COR.gasto },
    { nome: 'Pessoal', valor: dre.pessoal, cor: COR.receita },
    { nome: 'Administrativas', valor: dre.administrativas, cor: COR.violeta },
    { nome: 'Vendas', valor: dre.vendas, cor: COR.magenta },
    { nome: 'Taxas e depreciação', valor: dre.tributos + dre.depreciacao, cor: COR.amarelo },
    { nome: 'Juros, IR/CSLL e outras', valor: fin + outras + dre.irCsll, cor: COR.verde },
    { nome: 'Lucro', valor: Math.max(0, dre.lucroLiquido), cor: COR.resultado },
  ].filter((p) => p.valor > 0)
  const soma = partes.reduce((s, p) => s + p.valor, 0)
  return (
    <div className="rounded-xl bg-slate-50 p-3">
      <div className="mb-1.5 text-sm font-bold text-slate-800">De cada R$ 100,00 faturados, para onde foi o dinheiro</div>
      <BarraSegmentada partes={partes.map((p) => ({ ...p, valorTexto: `R$ ${((p.valor / b) * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` }))} total={Math.max(soma, b)} />
      {dre.lucroLiquido < 0 && <p className="mt-1 text-xs text-rose-700">Os gastos passaram do faturamento: faltaram R$ {((-dre.lucroLiquido / b) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} a cada R$ 100,00 vendidos.</p>}
    </div>
  )
}

function maiorPeso(dre: Dre) {
  const itens: [string, number][] = [
    ['o custo do que foi vendido', dre.custos],
    ['a folha de pagamento', dre.pessoal],
    ['as despesas administrativas', dre.administrativas],
    ['os impostos sobre as vendas', dre.deducoes],
    ['as despesas com vendas', dre.vendas],
  ]
  const [nome, v] = itens.sort((x, y) => y[1] - x[1])[0]
  return dre.receitaBruta ? `${nome} (${fmtP(v / dre.receitaBruta)} do faturamento)` : nome
}

function fraseComparacao(quando: string, d: Dre, ant: Dre) {
  const vr = variacao(d.receitaBruta, ant.receitaBruta)
  const dl = d.lucroLiquido - ant.lucroLiquido
  return `${quando[0].toUpperCase()}${quando.slice(1)}, o faturamento ${vr === null ? 'não pôde ser comparado' : `${vr >= 0 ? 'cresceu' : 'caiu'} ${fmtP(Math.abs(vr), 0)}`} e o resultado ${dl >= 0 ? `melhorou ${fmtR(dl)}` : `piorou ${fmtR(-dl)}`}.`
}
