import { Fragment, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, FileSpreadsheet } from 'lucide-react'
import { baixarArquivo, gerarXlsx, TIPO_XLSX, type ValorCelula } from '../../lib/planilha'
import { Select } from '../../components/ui'
import { CampoMes } from '../../components/CampoData'
import { AGRUPAMENTOS, agrupar, projetar, r2, type Agrupamento, type Cenario, type Categoria, type DadosFluxo, type LinhaProjecao, type Simulacao } from './calculo'
import { Painel, Valor, moeda } from './componentes'

export const CENARIOS: { value: Cenario; label: string }[] = [
  { value: 'realista', label: 'Cenário realista' },
  { value: 'pessimista', label: 'Cenário pessimista' },
  { value: 'otimista', label: 'Cenário otimista' },
]

interface Grupo {
  nome: string
  sinal: 1 | -1
  categorias: { id: string; nome: string }[]
}

function montarGrupos(linhas: LinhaProjecao[], categorias: Categoria[]) {
  const usadas = new Set<string>()
  for (const l of linhas) for (const [k, v] of l.porCategoria) if (Math.abs(v) > 0.004) usadas.add(k)
  const cat = new Map(categorias.map((c) => [c.id, c]))
  const grupos: Grupo[] = []
  const add = (sinal: 1 | -1, nome: string, id: string, nomeCat: string) => {
    let g = grupos.find((x) => x.nome === nome && x.sinal === sinal)
    if (!g) {
      g = { nome, sinal, categorias: [] }
      grupos.push(g)
    }
    g.categorias.push({ id, nome: nomeCat })
  }
  const ordenadas = categorias.filter((c) => usadas.has(c.id)).sort((a, b) => a.ordem - b.ordem)
  for (const c of ordenadas) add(c.tipo === 'receita' ? 1 : -1, c.grupo, c.id, c.nome)
  if (usadas.has('')) {
    // Sem categoria: separa pelo sinal (pode haver entrada e saída)
    const ent = linhas.some((l) => (l.porCategoria.get('') ?? 0) > 0)
    const sai = linhas.some((l) => (l.porCategoria.get('') ?? 0) < 0)
    if (ent) add(1, 'Sem categoria', '', 'Sem categoria')
    if (sai) add(-1, 'Sem categoria', '', 'Sem categoria')
  }
  for (const id of usadas) if (id && !cat.has(id)) add(-1, 'Outras', id, 'Categoria excluída')
  return grupos
}

/** Valor da categoria na linha, só do lado do grupo (o "sem categoria" pode ter entradas e saídas). */
const valorCat = (l: LinhaProjecao, id: string, sinal: 1 | -1) => {
  const v = l.porCategoria.get(id) ?? 0
  return id === '' ? (sinal > 0 ? Math.max(0, v) : Math.min(0, v)) : v
}

export function Projecao({
  dados,
  comprometido,
  contaInicial,
  cenario,
  setCenario,
  simulacoes,
}: {
  dados: DadosFluxo
  comprometido: number
  contaInicial: string
  cenario: Cenario
  setCenario: (c: Cenario) => void
  simulacoes: Simulacao[]
}) {
  const atual = dados.hoje.slice(0, 7)
  const [conta, setConta] = useState(contaInicial)
  const [ag, setAg] = useState<Agrupamento>('mensal')
  const inicioPadrao = useMemo(() => {
    const datas = dados.contas.filter((c) => c.data_saldo_inicial).map((c) => (c.data_saldo_inicial as string).slice(0, 7)).sort()
    return datas[0] && datas[0] < atual ? datas[0] : atual
  }, [dados.contas, atual])
  const [de, setDe] = useState(inicioPadrao)
  const [ate, setAte] = useState(() => {
    const [a, m] = atual.split('-').map(Number)
    const d = new Date(a, m - 1 + Math.max(3, dados.config.horizonte_meses) - 1, 1)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  })
  const [comSim, setComSim] = useState(true)
  const [abertos, setAbertos] = useState<Set<string>>(new Set())
  const ativas = simulacoes.filter((s) => s.ativa)

  const linhas = useMemo(() => {
    const mensal = projetar(dados, { de: de <= ate ? de : ate, ate: de <= ate ? ate : de, cenario, contaId: conta || null, simulacoes: comSim ? ativas : [] })
    return agrupar(mensal, ag)
  }, [dados, de, ate, cenario, conta, comSim, ativas, ag])
  const grupos = useMemo(() => montarGrupos(linhas, dados.categorias), [linhas, dados.categorias])
  const mostraCaucao = !conta || conta === dados.config.conta_caucao_id
  const alternar = (k: string) =>
    setAbertos((s) => {
      const n = new Set(s)
      if (n.has(k)) n.delete(k)
      else n.add(k)
      return n
    })

  const nomeConta = conta ? (dados.contas.find((c) => c.id === conta)?.nome ?? '') : 'Empresa toda'

  function exportar() {
    const rows: ValorCelula[][] = []
    const linha = (rotulo: string, f: (l: LinhaProjecao) => number, destaque?: 'negrito') =>
      rows.push([destaque ? { valor: rotulo, destaque } : rotulo, ...linhas.map((l) => (destaque ? { valor: f(l), destaque } : f(l)))])
    rows.push(['Situação', ...linhas.map((l) => (l.situacao === 'realizado' ? 'Realizado' : l.situacao === 'parcial' ? 'Realizado + previsto' : 'Previsto'))])
    linha('Saldo inicial', (l) => l.saldoInicial, 'negrito')
    linha('(+) ENTRADAS', (l) => l.entradas, 'negrito')
    for (const g of grupos.filter((g) => g.sinal > 0)) for (const c of g.categorias) linha(`   ${g.nome} · ${c.nome}`, (l) => valorCat(l, c.id, 1))
    linha('(−) SAÍDAS', (l) => -l.saidas, 'negrito')
    for (const g of grupos.filter((g) => g.sinal < 0)) for (const c of g.categorias) linha(`   ${g.nome} · ${c.nome}`, (l) => valorCat(l, c.id, -1))
    linha('(=) Resultado', (l) => l.resultado, 'negrito')
    if (conta) linha('(±) Transferências entre contas', (l) => l.transferencias)
    linha('Saldo final', (l) => l.saldoFinal, 'negrito')
    if (mostraCaucao) {
      linha('(−) Cauções de clientes (hoje)', () => -comprometido)
      linha('Caixa livre', (l) => r2(l.saldoFinal - comprometido), 'negrito')
    }
    const arq = gerarXlsx({
      aba: 'Fluxo de caixa',
      colunas: [{ titulo: `Fluxo de caixa - ${nomeConta} - ${CENARIOS.find((c) => c.value === cenario)?.label}`, largura: 58 }, ...linhas.map((l) => ({ titulo: l.periodo, tipo: 'moeda' as const, largura: 15 }))],
      linhas: rows,
    })
    baixarArquivo(`Fluxo de caixa - ${nomeConta} - ${de} a ${ate}.xlsx`, arq, TIPO_XLSX)
  }

  const th = 'px-3 py-2 text-right font-semibold whitespace-nowrap'
  const td = 'px-3 py-1.5 text-right tabular-nums whitespace-nowrap'
  const LinhaTotal = ({ rotulo, f, forte, cor }: { rotulo: string; f: (l: LinhaProjecao) => number; forte?: boolean; cor?: boolean }) => (
    <tr className={`border-t border-slate-200 ${forte ? 'bg-slate-50 font-bold' : ''}`}>
      <td className="sticky left-0 z-10 bg-inherit px-3 py-2 text-left whitespace-nowrap">{rotulo}</td>
      {linhas.map((l) => (
        <td key={l.periodo} className={td}>
          {cor ? <Valor v={f(l)} /> : moeda(f(l))}
        </td>
      ))}
    </tr>
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/70">
        <Select value={conta} onChange={setConta} vazio="Empresa toda (todas as contas)" opcoes={dados.contas.map((c) => ({ value: c.id, label: c.nome }))} className="input w-auto" />
        <Select value={ag} onChange={(v) => setAg(v as Agrupamento)} opcoes={AGRUPAMENTOS.map((a) => ({ value: a.value, label: a.label }))} className="input w-auto" />
        <Select value={cenario} onChange={(v) => setCenario(v as Cenario)} opcoes={CENARIOS} className="input w-auto" />
        <span className="text-sm text-slate-500">de</span>
        <CampoMes value={de} onChange={setDe} />
        <span className="text-sm text-slate-500">até</span>
        <CampoMes value={ate} onChange={setAte} />
        {ativas.length > 0 && (
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <input type="checkbox" checked={comSim} onChange={(e) => setComSim(e.target.checked)} />
            Com simulações ({ativas.length})
          </label>
        )}
        <button className="btn-primary ml-auto from-emerald-500 to-emerald-600 shadow-emerald-500/20" onClick={exportar}>
          <FileSpreadsheet className="h-4 w-4" />
          Excel
        </button>
      </div>

      <Painel>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-500">
              <tr>
                <th className="sticky left-0 z-10 bg-white px-3 py-2 text-left">{nomeConta}</th>
                {linhas.map((l) => (
                  <th key={l.periodo} className={th}>
                    <div className="text-slate-800">{l.periodo}</div>
                    <div
                      className={`mt-0.5 inline-block rounded px-1.5 text-[0.625rem] font-bold ${l.situacao === 'realizado' ? 'bg-slate-100 text-slate-600' : l.situacao === 'parcial' ? 'bg-amber-100 text-amber-800' : 'bg-brand-50 text-brand-700'}`}
                    >
                      {l.situacao === 'realizado' ? 'Realizado' : l.situacao === 'parcial' ? 'Parcial' : 'Previsto'}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <LinhaTotal rotulo="Saldo inicial" f={(l) => l.saldoInicial} forte />
              {([1, -1] as const).map((sinal) => (
                <Fragment key={sinal}>
                  <tr className="border-t border-slate-200 font-bold">
                    <td className={`sticky left-0 z-10 bg-white px-3 py-2 text-left ${sinal > 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{sinal > 0 ? '(+) Entradas' : '(−) Saídas'}</td>
                    {linhas.map((l) => (
                      <td key={l.periodo} className={`${td} ${sinal > 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                        {moeda(sinal > 0 ? l.entradas : -l.saidas)}
                        {(sinal > 0 ? l.previstoEntradas : l.previstoSaidas) > 0 && l.situacao !== 'previsto' && (
                          <div className="text-[0.625rem] font-medium text-slate-400">prev. {moeda(sinal > 0 ? l.previstoEntradas : -l.previstoSaidas)}</div>
                        )}
                      </td>
                    ))}
                  </tr>
                  {grupos
                    .filter((g) => g.sinal === sinal)
                    .map((g) => {
                      const k = `${sinal}|${g.nome}`
                      const aberto = abertos.has(k)
                      return (
                        <Fragment key={k}>
                          <tr className="cursor-pointer border-t border-slate-100 hover:bg-slate-50" onClick={() => alternar(k)}>
                            <td className="sticky left-0 z-10 bg-white px-3 py-1.5 text-left font-semibold text-slate-700">
                              <span className="inline-flex items-center gap-1">
                                {aberto ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                                {g.nome}
                              </span>
                            </td>
                            {linhas.map((l) => (
                              <td key={l.periodo} className={`${td} font-semibold text-slate-700`}>
                                {moeda(g.categorias.reduce((s, c) => s + valorCat(l, c.id, sinal), 0))}
                              </td>
                            ))}
                          </tr>
                          {aberto &&
                            g.categorias.map((c) => (
                              <tr key={`${k}|${c.id}`} className="border-t border-slate-50 text-slate-500">
                                <td className="sticky left-0 z-10 bg-white py-1 pr-3 pl-9 text-left">{c.nome}</td>
                                {linhas.map((l) => (
                                  <td key={l.periodo} className={`${td} py-1`}>
                                    {moeda(valorCat(l, c.id, sinal))}
                                  </td>
                                ))}
                              </tr>
                            ))}
                        </Fragment>
                      )
                    })}
                </Fragment>
              ))}
              <LinhaTotal rotulo="(=) Resultado do período" f={(l) => l.resultado} forte cor />
              {conta && <LinhaTotal rotulo="(±) Transferências entre contas" f={(l) => l.transferencias} cor />}
              <LinhaTotal rotulo="Saldo final" f={(l) => l.saldoFinal} forte cor />
              {mostraCaucao && comprometido > 0 && (
                <>
                  <LinhaTotal rotulo="(−) Cauções de clientes (saldo de hoje)" f={() => -comprometido} />
                  <LinhaTotal rotulo="Caixa livre" f={(l) => r2(l.saldoFinal - comprometido)} forte cor />
                </>
              )}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Realizado = lançamentos, honorários recebidos (Controle de Honorários) e cauções (Acompanhamento de Caução). Previsto = vencimentos das recorrências não baixados,
          honorários a receber (cadastro × % de recebimento), DAS e simulações. Pagamentos vencidos sem baixa entram no mês atual. Clique num grupo para abrir as categorias.
        </p>
      </Painel>
    </div>
  )
}
