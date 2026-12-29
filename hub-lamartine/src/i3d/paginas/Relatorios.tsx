import { useMemo, useState, type ReactNode } from 'react'
import { Download } from 'lucide-react'
import { GraficoMensal, Legenda } from '../../components/Grafico'
import { Cabecalho, Progresso, Segmentado } from '../../components/ui'
import { hoje, mesAtual, somarMesesAoMes, ultimoDia } from '../../lib/datas'
import { dataBR, mesAbreviado, mesPorExtenso, moeda, percentual } from '../../lib/formato'
import { calcularDre, calcularRetorno, drePorProduto, resultadoVendas, totalDaCompra, type Dre } from '../../lib/i3d/calculos'
import { Kpi, Tabela, dentroDe, usePeriodo } from '../comum'
import { nomeItem, porId, useI3D } from '../contexto'

type Aba = 'dre' | 'produto' | 'venda' | 'mes' | 'retorno'

function baixarCSV(nome: string, linhas: (string | number)[][]) {
  const fmt = (c: string | number) => (typeof c === 'number' ? c.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false }) : c.replace(/"/g, '""'))
  const csv = '﻿' + linhas.map((l) => l.map((c) => `"${fmt(c)}"`).join(';')).join('\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  a.download = `${nome}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}

function BotaoCSV({ onClick }: { onClick: () => void }) {
  return (
    <button className="btn-secondary btn-sm" onClick={onClick}>
      <Download className="h-3.5 w-3.5" /> Excel/CSV
    </button>
  )
}

export function Relatorios() {
  const [aba, setAba] = useState<Aba>('dre')
  return (
    <div className="space-y-5">
      <Cabecalho titulo="Relatórios" descricao="Lucratividade da operação: DRE gerencial, por produto, por venda, por mês e retorno do investimento." />
      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <div className="min-w-[34rem] sm:max-w-2xl">
          <Segmentado
            valor={aba}
            onChange={setAba}
            opcoes={[
              { value: 'dre', label: 'DRE' },
              { value: 'produto', label: 'Por produto' },
              { value: 'venda', label: 'Por venda' },
              { value: 'mes', label: 'Por mês' },
              { value: 'retorno', label: 'Retorno' },
            ]}
          />
        </div>
      </div>
      {aba === 'dre' && <DreGerencial />}
      {aba === 'produto' && <PorProduto />}
      {aba === 'venda' && <PorVenda />}
      {aba === 'mes' && <PorMes />}
      {aba === 'retorno' && <RetornoInvestimento />}
    </div>
  )
}

// ------------------------------------------------------------------ DRE gerencial

const neg = (v: number) => (v ? -v : 0)

function linhasDre(d: Dre): { rotulo: string; valor: number; nivel: 'total' | 'linha' | 'sub' | 'info'; sinal?: '+' | '−' }[] {
  return [
    { rotulo: 'Receita bruta', valor: d.receitaBruta, nivel: 'total' },
    { rotulo: 'Venda de peças', valor: d.receitaProdutos, nivel: 'sub' },
    ...(d.fretesCobrados ? [{ rotulo: 'Fretes cobrados', valor: d.fretesCobrados, nivel: 'sub' as const }] : []),
    { rotulo: 'Deduções', valor: neg(d.descontos + d.taxas + d.impostos), nivel: 'linha', sinal: '−' },
    ...(d.descontos ? [{ rotulo: 'Descontos', valor: neg(d.descontos), nivel: 'sub' as const }] : []),
    ...(d.taxas ? [{ rotulo: 'Comissões e tarifas de marketplace', valor: neg(d.taxas), nivel: 'sub' as const }] : []),
    ...(d.impostos ? [{ rotulo: 'Impostos sobre vendas', valor: neg(d.impostos), nivel: 'sub' as const }] : []),
    { rotulo: 'Receita líquida', valor: d.receitaLiquida, nivel: 'total' },
    { rotulo: 'Custo das mercadorias vendidas (CMV)', valor: neg(d.cmv), nivel: 'linha', sinal: '−' },
    { rotulo: 'Lucro bruto', valor: d.lucroBruto, nivel: 'total' },
    ...(d.fretesPagos ? [{ rotulo: 'Fretes pagos nas vendas', valor: neg(d.fretesPagos), nivel: 'linha' as const, sinal: '−' as const }] : []),
    { rotulo: 'Despesas gerais', valor: neg(d.totalDespesas), nivel: 'linha', sinal: '−' },
    ...d.despesas.map((x) => ({ rotulo: x.rotulo, valor: neg(x.valor), nivel: 'sub' as const })),
    ...(d.semVenda.length
      ? [
          { rotulo: 'Filamento de impressões não vendidas', valor: neg(d.totalSemVenda), nivel: 'linha' as const, sinal: '−' as const },
          ...d.semVenda.map((x) => ({ rotulo: x.rotulo, valor: neg(x.valor), nivel: 'sub' as const })),
        ]
      : []),
    { rotulo: 'Resultado operacional', valor: d.resultado, nivel: 'total' },
    { rotulo: 'Depreciação estimada das impressoras', valor: neg(d.depreciacao), nivel: 'linha', sinal: '−' },
    { rotulo: 'Resultado após depreciação', valor: d.resultadoAposDepreciacao, nivel: 'total' },
    ...(d.foraDoResultado.length
      ? [
          { rotulo: 'Fora do resultado (tipos marcados para não contabilizar)', valor: d.totalForaDoResultado, nivel: 'info' as const },
          ...d.foraDoResultado.map((x) => ({ rotulo: x.rotulo, valor: x.valor, nivel: 'info' as const })),
        ]
      : []),
  ]
}

function DreGerencial() {
  const { b, estoque, produtos } = useI3D()
  const { periodo, seletor, rotulo } = usePeriodo('mes')
  const d = useMemo(() => calcularDre(b, estoque, produtos, periodo), [b, estoque, produtos, periodo])
  const linhas = linhasDre(d)
  const pct = (v: number) => (d.receitaBruta ? percentual(v / d.receitaBruta, 1) : '—')

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {seletor}
        <BotaoCSV onClick={() => baixarCSV(`dre-impressao3d-${rotulo.replace(/\s+/g, '-')}`, [['DRE gerencial – Impressão 3D', rotulo], ['Conta', 'Valor (R$)', '% da receita bruta'], ...linhas.map((l) => [l.nivel === 'sub' ? `   ${l.rotulo}` : l.rotulo, l.valor, d.receitaBruta ? (l.valor / d.receitaBruta) * 100 : 0])])} />
      </div>
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-superficie">
        {linhas.map((l, i) => (
          <div
            key={i}
            className={`flex items-center gap-3 px-4 ${l.nivel === 'total' ? 'border-t border-slate-200 bg-slate-50 py-2.5 font-semibold text-slate-900 first:border-t-0' : l.nivel === 'sub' ? 'py-1.5 pl-8 text-sm text-slate-500' : l.nivel === 'info' ? 'py-1.5 text-xs text-slate-400 italic' : 'py-2 text-sm text-slate-800'}`}
          >
            <span className="min-w-0 flex-1">
              {l.sinal && <span className="mr-1 text-slate-400">(−)</span>}
              {l.rotulo}
            </span>
            <span className={`tabular-nums ${l.nivel === 'total' && l.valor < 0 ? 'text-rose-700' : ''}`}>{moeda(l.valor)}</span>
            <span className="hidden w-16 text-right text-xs text-slate-400 tabular-nums sm:block">{pct(l.valor)}</span>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3 text-sm text-slate-600 sm:grid-cols-2">
        <p className="cartao">
          <b className="font-medium text-slate-900">CMV</b> = custo médio do filamento usado nas peças vendidas. <b className="font-medium text-slate-900">Custo das mercadorias impressas</b> no período: {moeda(d.cmi)} ({d.pecasImpressas} peças) —
          a diferença para o CMV está nas peças prontas em estoque.
        </p>
        <p className="cartao">
          A <b className="font-medium text-slate-900">depreciação</b> usa as horas impressas × (valor ÷ vida útil) de cada impressora. Fica abaixo do resultado porque a compra da impressora já aparece no retorno do investimento.
        </p>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ por produto

function PorProduto() {
  const { b, produtos } = useI3D()
  const { periodo, seletor, rotulo } = usePeriodo('ano')
  const linhas = useMemo(() => drePorProduto(b, produtos, periodo), [b, produtos, periodo])
  const tot = linhas.reduce((s, l) => ({ q: s.q + l.quantidade, r: s.r + l.receita, d: s.d + l.deducoes, c: s.c + l.cmv, l: s.l + l.lucro }), { q: 0, r: 0, d: 0, c: 0, l: 0 })
  const maior = Math.max(1, ...linhas.map((l) => Math.abs(l.lucro)))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {seletor}
        <BotaoCSV
          onClick={() =>
            baixarCSV(`dre-por-produto-${rotulo.replace(/\s+/g, '-')}`, [
              ['Produto', 'Qtd', 'Receita', 'Taxas/fretes/descontos', 'CMV', 'Lucro', 'Margem %'],
              ...linhas.map((l) => [nomeItem(l, b), l.quantidade, l.receita, l.deducoes, l.cmv, l.lucro, (l.margem ?? 0) * 100]),
            ])
          }
        />
      </div>
      {linhas.length === 0 ? (
        <p className="text-sm text-slate-500">Nenhuma venda no período.</p>
      ) : (
        <Tabela
          cabecalho={
            <tr>
              <th className="px-3 py-2">Produto</th>
              <th className="px-3 py-2 text-right">Qtd</th>
              <th className="px-3 py-2 text-right">Receita</th>
              <th className="hidden px-3 py-2 text-right sm:table-cell">Taxas e fretes</th>
              <th className="hidden px-3 py-2 text-right sm:table-cell">CMV</th>
              <th className="px-3 py-2 text-right">Lucro</th>
              <th className="px-3 py-2 text-right">Margem</th>
            </tr>
          }
          rodape={
            <tr>
              <td className="px-3 py-2.5">Total</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{tot.q}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{moeda(tot.r)}</td>
              <td className="hidden px-3 py-2.5 text-right tabular-nums sm:table-cell">{moeda(tot.d)}</td>
              <td className="hidden px-3 py-2.5 text-right tabular-nums sm:table-cell">{moeda(tot.c)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{moeda(tot.l)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{tot.r ? percentual(tot.l / tot.r) : '—'}</td>
            </tr>
          }
        >
          {linhas.map((l) => (
            <tr key={l.chave}>
              <td className="px-3 py-2.5">
                <div className="font-medium text-slate-900">{nomeItem(l, b)}</div>
                <div className="mt-1 w-28">
                  <Progresso fracao={Math.abs(l.lucro) / maior} cor={l.lucro >= 0 ? 'bg-emerald-500' : 'bg-rose-500'} />
                </div>
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums">{l.quantidade}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{moeda(l.receita)}</td>
              <td className="hidden px-3 py-2.5 text-right text-slate-600 tabular-nums sm:table-cell">{moeda(l.deducoes)}</td>
              <td className="hidden px-3 py-2.5 text-right text-slate-600 tabular-nums sm:table-cell">
                {moeda(l.cmv)}
                {l.estimado ? '*' : ''}
              </td>
              <td className={`px-3 py-2.5 text-right font-medium tabular-nums ${l.lucro >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{moeda(l.lucro)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{l.margem === null ? '—' : percentual(l.margem)}</td>
            </tr>
          ))}
        </Tabela>
      )}
      <p className="text-xs text-slate-500">Lucro do produto = receita − taxas, impostos, descontos e frete líquido da venda (divididos pelo valor de cada item) − CMV. Despesas gerais não entram aqui. * custo estimado: venda sem impressão registrada.</p>
    </div>
  )
}

// ------------------------------------------------------------------ por venda

function PorVenda() {
  const { b, produtos } = useI3D()
  const { periodo, seletor, rotulo } = usePeriodo('mes')
  const canais = porId(b.canais)
  const lista = resultadoVendas(b, produtos)
    .filter((r) => dentroDe(r.venda.data, periodo))
    .sort((a, c) => a.venda.data.localeCompare(c.venda.data))
  const desc = (id: string) =>
    b.vendaItens
      .filter((i) => i.venda_id === id)
      .map((i) => `${i.quantidade}× ${nomeItem(i, b)}`)
      .join(', ')

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {seletor}
        <BotaoCSV
          onClick={() =>
            baixarCSV(`vendas-impressao3d-${rotulo.replace(/\s+/g, '-')}`, [
              ['Data', 'Itens', 'Canal', 'Cliente', 'Receita bruta', 'Deduções', 'Receita líquida', 'CMV', 'Frete pago', 'Lucro', 'Margem %'],
              ...lista.map((r) => [dataBR(r.venda.data), desc(r.venda.id), canais.get(r.venda.canal_id)?.nome ?? '', r.venda.cliente ?? '', r.receitaBruta, r.deducoes, r.receitaLiquida, r.cmv, r.fretePago, r.lucro, (r.margem ?? 0) * 100]),
            ])
          }
        />
      </div>
      {lista.length === 0 ? (
        <p className="text-sm text-slate-500">Nenhuma venda no período.</p>
      ) : (
        <Tabela
          cabecalho={
            <tr>
              <th className="px-3 py-2">Venda</th>
              <th className="px-3 py-2 text-right">Bruto</th>
              <th className="hidden px-3 py-2 text-right sm:table-cell">Deduções</th>
              <th className="hidden px-3 py-2 text-right sm:table-cell">CMV</th>
              <th className="px-3 py-2 text-right">Lucro</th>
            </tr>
          }
        >
          {lista.map((r) => (
            <tr key={r.venda.id}>
              <td className="px-3 py-2.5">
                <div className="font-medium text-slate-900">{desc(r.venda.id)}</div>
                <div className="text-xs text-slate-500">
                  {dataBR(r.venda.data)} · {canais.get(r.venda.canal_id)?.nome}
                  {r.venda.cliente ? ` · ${r.venda.cliente}` : ''}
                </div>
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums">{moeda(r.receitaBruta)}</td>
              <td className="hidden px-3 py-2.5 text-right text-slate-600 tabular-nums sm:table-cell">{moeda(r.deducoes + r.fretePago)}</td>
              <td className="hidden px-3 py-2.5 text-right text-slate-600 tabular-nums sm:table-cell">{moeda(r.cmv)}</td>
              <td className={`px-3 py-2.5 text-right font-medium tabular-nums ${r.lucro >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                {moeda(r.lucro)}
                <div className="text-xs font-normal text-slate-500">{r.margem === null ? '' : percentual(r.margem)}</div>
              </td>
            </tr>
          ))}
        </Tabela>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ por mês

function PorMes() {
  const { b, estoque, produtos } = useI3D()
  const [ano, setAno] = useState(Number(mesAtual().slice(0, 4)))
  const meses = useMemo(
    () =>
      Array.from({ length: 12 }, (_, i) => {
        const mes = `${ano}-${String(i + 1).padStart(2, '0')}`
        return { mes, d: calcularDre(b, estoque, produtos, { inicio: `${mes}-01`, fim: ultimoDia(mes) }) }
      }),
    [b, estoque, produtos, ano],
  )
  const ate = mesAtual()
  const visiveis = meses.filter((m) => m.mes <= ate || m.d.vendas > 0 || m.d.totalDespesas > 0)
  const tot = calcularDre(b, estoque, produtos, { inicio: `${ano}-01-01`, fim: `${ano}-12-31` })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-0.5 rounded-lg border border-slate-200 bg-superficie p-0.5">
          <button className="icon-btn" onClick={() => setAno(ano - 1)} aria-label="Ano anterior">
            ‹
          </button>
          <span className="min-w-20 px-2 text-center text-sm font-medium text-slate-900">{ano}</span>
          <button className="icon-btn" onClick={() => setAno(ano + 1)} aria-label="Próximo ano">
            ›
          </button>
        </div>
        <BotaoCSV
          onClick={() =>
            baixarCSV(`dre-mensal-impressao3d-${ano}`, [
              ['Conta', ...meses.map((m) => mesAbreviado(m.mes)), 'Total'],
              ...linhasDre(tot).map((l, i) => [l.nivel === 'sub' ? `   ${l.rotulo}` : l.rotulo, ...meses.map((m) => linhasDre(m.d).find((x) => x.rotulo === l.rotulo)?.valor ?? 0), linhasDre(tot)[i].valor]),
            ])
          }
        />
      </div>
      <div className="cartao">
        <GraficoMensal meses={visiveis.map((m) => ({ mes: m.mes, receitas: m.d.receitaLiquida, despesas: m.d.cmv + m.d.totalDespesas + m.d.totalSemVenda + m.d.fretesPagos, resultado: m.d.resultado }))} />
        <Legenda />
      </div>
      <Tabela
        cabecalho={
          <tr>
            <th className="px-3 py-2">Mês</th>
            <th className="px-3 py-2 text-right">Receita bruta</th>
            <th className="hidden px-3 py-2 text-right sm:table-cell">CMV</th>
            <th className="hidden px-3 py-2 text-right sm:table-cell">Despesas e perdas</th>
            <th className="px-3 py-2 text-right">Resultado</th>
            <th className="px-3 py-2 text-right">Margem</th>
          </tr>
        }
        rodape={
          <tr>
            <td className="px-3 py-2.5">{ano}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{moeda(tot.receitaBruta)}</td>
            <td className="hidden px-3 py-2.5 text-right tabular-nums sm:table-cell">{moeda(tot.cmv)}</td>
            <td className="hidden px-3 py-2.5 text-right tabular-nums sm:table-cell">{moeda(tot.totalDespesas + tot.totalSemVenda + tot.fretesPagos)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{moeda(tot.resultado)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{tot.receitaBruta ? percentual(tot.resultado / tot.receitaBruta) : '—'}</td>
          </tr>
        }
      >
        {visiveis.map(({ mes, d }) => (
          <tr key={mes}>
            <td className="px-3 py-2.5 font-medium text-slate-900 first-letter:uppercase">{mesPorExtenso(mes).replace(/ de \d+$/, '')}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{moeda(d.receitaBruta)}</td>
            <td className="hidden px-3 py-2.5 text-right text-slate-600 tabular-nums sm:table-cell">{moeda(d.cmv)}</td>
            <td className="hidden px-3 py-2.5 text-right text-slate-600 tabular-nums sm:table-cell">{moeda(d.totalDespesas + d.totalSemVenda + d.fretesPagos)}</td>
            <td className={`px-3 py-2.5 text-right font-medium tabular-nums ${d.resultado > 0 ? 'text-emerald-700' : d.resultado < 0 ? 'text-rose-700' : ''}`}>{moeda(d.resultado)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{d.receitaBruta ? percentual(d.resultado / d.receitaBruta) : '—'}</td>
          </tr>
        ))}
      </Tabela>
    </div>
  )
}

// ------------------------------------------------------------------ retorno do investimento

function RetornoInvestimento() {
  const { b, estoque, produtos } = useI3D()
  const r = useMemo(() => calcularRetorno(b, estoque, produtos, hoje()), [b, estoque, produtos])

  // fluxo de caixa acumulado mês a mês, do primeiro gasto até hoje
  const fluxo = useMemo(() => {
    const saidas = new Map<string, number>()
    const entradas = new Map<string, number>()
    const add = (m: Map<string, number>, data: string, v: number) => m.set(data.slice(0, 7), (m.get(data.slice(0, 7)) ?? 0) + v)
    for (const e of b.equipamentos) add(saidas, e.data_compra, e.valor)
    for (const c of b.compras) add(saidas, c.data, totalDaCompra(c, b.compraItens.filter((i) => i.compra_id === c.id)))
    for (const d of b.despesas) add(saidas, d.data, d.valor)
    for (const v of resultadoVendas(b, produtos)) {
      add(entradas, v.venda.data, v.receitaLiquida)
      add(saidas, v.venda.data, v.fretePago)
    }
    const todos = [...saidas.keys(), ...entradas.keys()].sort()
    if (!todos.length) return []
    const linhas: { mes: string; entrou: number; saiu: number; acumulado: number }[] = []
    let acc = 0
    for (let m = todos[0]; m <= mesAtual() || m <= todos[todos.length - 1]; m = somarMesesAoMes(m, 1)) {
      const entrou = entradas.get(m) ?? 0
      const saiu = saidas.get(m) ?? 0
      acc += entrou - saiu
      linhas.push({ mes: m, entrou, saiu, acumulado: acc })
      if (linhas.length > 240) break
    }
    return linhas
  }, [b, produtos])
  const virou = fluxo.find((l, i) => l.acumulado >= 0 && i > 0 && fluxo[i - 1].acumulado < 0)

  const bloco = (titulo: string, children: ReactNode) => (
    <div className="cartao space-y-2">
      <h3 className="text-sm font-medium text-slate-500">{titulo}</h3>
      {children}
    </div>
  )
  const linha = (rotulo: string, valor: number, forte = false) => (
    <div className={`flex justify-between text-sm ${forte ? 'border-t border-slate-200 pt-2 font-semibold text-slate-900' : 'text-slate-600'}`}>
      <span>{rotulo}</span>
      <span className="tabular-nums">{moeda(valor)}</span>
    </div>
  )

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi rotulo="Total investido" valor={moeda(r.totalInvestido)} />
        <Kpi rotulo="Já voltou (vendas líquidas)" valor={moeda(r.recebido)} detalhe={percentual(Math.min(1, r.fracaoRecuperada))} />
        <Kpi rotulo="Lucro acumulado" valor={moeda(r.lucroAcumulado)} tom={r.lucroAcumulado > 0 ? 'positivo' : r.lucroAcumulado < 0 ? 'negativo' : 'neutro'} detalhe="vendas − CMV − taxas − despesas" />
        <Kpi
          rotulo={r.faltaRecuperar > 0 ? 'Falta recuperar' : 'Operação paga'}
          valor={moeda(r.faltaRecuperar)}
          tom={r.faltaRecuperar > 0 ? 'neutro' : 'positivo'}
          detalhe={r.faltaRecuperar <= 0 ? 'Daqui em diante, 100% lucro' : r.mesesParaRetorno ? `≈ ${r.mesesParaRetorno} ${r.mesesParaRetorno === 1 ? 'mês' : 'meses'} no ritmo atual` : 'Sem lucro recente para projetar'}
        />
      </div>
      <div className="cartao space-y-2">
        <div className="flex justify-between text-sm">
          <span className="text-slate-600">Recuperado</span>
          <span className="font-medium text-slate-900 tabular-nums">{percentual(Math.min(1, r.fracaoRecuperada), 1)}</span>
        </div>
        <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100">
          <div className="h-full rounded-full bg-marca" style={{ width: `${Math.min(100, r.fracaoRecuperada * 100)}%` }} />
        </div>
        <p className="text-sm text-slate-600">
          Você gastou {moeda(r.totalInvestido)} e já recebeu {moeda(r.recebido)} líquidos das vendas. Desse valor, {moeda(r.lucroAcumulado)} é lucro (o resto pagou o filamento das peças vendidas, as taxas e as despesas). Ainda há{' '}
          {moeda(r.estoqueMateriais + r.estoqueProdutos)} parados em estoque, que viram dinheiro quando forem impressos e vendidos.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {bloco(
          'Para onde foi o dinheiro',
          <>
            {linha('Equipamentos', r.equipamentos)}
            {linha('Materiais comprados', r.materiais)}
            {linha('Despesas gerais e fretes', r.despesas)}
            {linha('Total investido', r.totalInvestido, true)}
          </>,
        )}
        {bloco(
          'O que você tem hoje',
          <>
            {linha('Filamento e materiais em estoque', r.estoqueMateriais)}
            {linha('Peças prontas em estoque', r.estoqueProdutos)}
            {linha('Equipamentos (valor de compra)', r.equipamentos)}
            {linha('Lucro médio mensal (últimos 3 meses)', r.lucroMensalMedio ?? 0, true)}
          </>,
        )}
      </div>
      {fluxo.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-base font-semibold text-slate-900">Caixa acumulado mês a mês</h3>
          {virou && <p className="text-sm text-emerald-700">O caixa ficou positivo em {mesPorExtenso(virou.mes)}.</p>}
          <Tabela
            cabecalho={
              <tr>
                <th className="px-3 py-2">Mês</th>
                <th className="px-3 py-2 text-right">Entrou</th>
                <th className="px-3 py-2 text-right">Saiu</th>
                <th className="px-3 py-2 text-right">Acumulado</th>
              </tr>
            }
          >
            {fluxo.map((l) => (
              <tr key={l.mes}>
                <td className="px-3 py-2 font-medium text-slate-900">{mesAbreviado(l.mes)}</td>
                <td className="px-3 py-2 text-right text-emerald-700 tabular-nums">{l.entrou ? moeda(l.entrou) : '—'}</td>
                <td className="px-3 py-2 text-right text-rose-700 tabular-nums">{l.saiu ? moeda(l.saiu) : '—'}</td>
                <td className={`px-3 py-2 text-right font-medium tabular-nums ${l.acumulado >= 0 ? 'text-emerald-700' : 'text-slate-900'}`}>{moeda(l.acumulado)}</td>
              </tr>
            ))}
          </Tabela>
        </section>
      )}
    </div>
  )
}
