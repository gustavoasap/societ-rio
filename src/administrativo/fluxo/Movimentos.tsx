import { useMemo, useState } from 'react'
import { ArrowLeftRight, ChevronLeft, ChevronRight, FileSpreadsheet, Pencil, Plus, Search } from 'lucide-react'
import { baixarArquivo, gerarXlsx, TIPO_XLSX, type ValorCelula } from '../../lib/planilha'
import { Select } from '../../components/ui'
import { CampoMes } from '../../components/CampoData'
import { ROTULO_ORIGEM, mesDe, movimentosPrevistos, movimentosRealizados, somarMes, type DadosFluxo, type Movimento } from './calculo'
import { Painel, PontoConta, Valor, dataBR, moeda } from './componentes'
import type { LancamentoInicial } from './Modais'

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export function Movimentos({ dados, contaInicial, onLancar }: { dados: DadosFluxo; contaInicial: string; onLancar: (l: LancamentoInicial) => void }) {
  const atual = mesDe(dados.hoje)
  const [mes, setMes] = useState(atual)
  const [conta, setConta] = useState(contaInicial)
  const [tipo, setTipo] = useState('')
  const [sit, setSit] = useState('')
  const [busca, setBusca] = useState('')

  const cats = useMemo(() => new Map(dados.categorias.map((c) => [c.id, c])), [dados.categorias])
  const contas = useMemo(() => new Map(dados.contas.map((c) => [c.id, c])), [dados.contas])
  const todos = useMemo(() => {
    const real = movimentosRealizados(dados)
    const prev = movimentosPrevistos(dados, { ate: mes < atual ? atual : mes })
    return [...real, ...prev]
  }, [dados, mes, atual])

  const lista = useMemo(() => {
    const q = semAcento(busca.trim())
    return todos
      .filter((m) => (sit === 'atrasado' ? m.atrasado : mesDe(m.data) === mes))
      .filter((m) => !conta || m.conta_id === conta)
      .filter((m) => !tipo || (tipo === 'transferencia' ? m.transferencia : !m.transferencia && (tipo === 'entrada' ? m.sinal > 0 : m.sinal < 0)))
      .filter((m) => !sit || sit === 'atrasado' || (sit === 'realizado' ? m.realizado : !m.realizado))
      .filter((m) => !q || semAcento(`${m.descricao} ${cats.get(m.categoria_id ?? '')?.nome ?? ''}`).includes(q))
      .sort((a, b) => a.data.localeCompare(b.data) || Number(b.realizado) - Number(a.realizado))
  }, [todos, mes, conta, tipo, sit, busca, cats])

  const tot = useMemo(() => {
    const t = { entR: 0, saiR: 0, entP: 0, saiP: 0 }
    for (const m of lista) {
      if (m.transferencia && !conta) continue
      if (m.sinal > 0) t[m.realizado ? 'entR' : 'entP'] += m.valor
      else t[m.realizado ? 'saiR' : 'saiP'] += m.valor
    }
    return t
  }, [lista, conta])

  function baixar(m: Movimento) {
    if (m.origem === 'recorrencia') {
      const r = dados.recorrencias.find((x) => x.id === m.recorrencia_id)
      onLancar({
        tipo: m.sinal > 0 ? 'entrada' : 'saida',
        conta_id: m.conta_id ?? undefined,
        data: dados.hoje,
        valor: m.valor,
        descricao: m.descricao,
        categoria_id: m.categoria_id,
        recorrencia_id: m.recorrencia_id,
        ocorrencia: m.vencimento,
        origem: 'recorrencia',
        observacao: r?.fornecedor ?? null,
      })
    } else if (m.origem === 'das' || m.origem === 'iss_fixo')
      onLancar({ tipo: 'saida', conta_id: m.conta_id ?? undefined, data: dados.hoje, valor: m.valor, descricao: m.descricao.replace(' (projetado)', ''), categoria_id: m.categoria_id, competencia: m.competencia })
  }

  function editar(m: Movimento) {
    const l = dados.lancamentos.find((x) => x.id === m.lancamento_id)
    if (l) onLancar(l)
  }

  function exportar() {
    const linhas: ValorCelula[][] = lista.map((m) => [
      m.data,
      m.descricao,
      m.transferencia ? 'Transferência' : (cats.get(m.categoria_id ?? '')?.nome ?? 'Sem categoria'),
      contas.get(m.conta_id ?? '')?.nome ?? '',
      ROTULO_ORIGEM[m.origem],
      m.realizado ? 'Realizado' : m.atrasado ? 'Vencido sem baixa' : 'Previsto',
      { valor: m.sinal * m.valor, destaque: m.sinal > 0 ? 'positivo' : 'negativo' },
    ])
    const arq = gerarXlsx({
      aba: 'Movimentos',
      colunas: [
        { titulo: 'Data', tipo: 'data', largura: 12 },
        { titulo: 'Descrição', largura: 60 },
        { titulo: 'Categoria', largura: 34 },
        { titulo: 'Conta', largura: 16 },
        { titulo: 'Origem', largura: 22 },
        { titulo: 'Situação', largura: 18 },
        { titulo: 'Valor', tipo: 'moeda', largura: 16 },
      ],
      linhas,
    })
    baixarArquivo(`Movimentos ${sit === 'atrasado' ? 'vencidos' : mes}.xlsx`, arq, TIPO_XLSX)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/70">
        <div className="flex items-center gap-1">
          <button className="btn-secondary px-2.5" onClick={() => setMes((m) => somarMes(m, -1))} aria-label="Mês anterior" title="Mês anterior">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <CampoMes value={mes} onChange={setMes} />
          <button className="btn-secondary px-2.5" onClick={() => setMes((m) => somarMes(m, 1))} aria-label="Próximo mês" title="Próximo mês">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        <Select value={conta} onChange={setConta} vazio="Todas as contas" opcoes={dados.contas.map((c) => ({ value: c.id, label: c.nome }))} className="input w-auto" />
        <Select
          value={tipo}
          onChange={setTipo}
          vazio="Entradas e saídas"
          opcoes={[
            { value: 'entrada', label: 'Só entradas' },
            { value: 'saida', label: 'Só saídas' },
            { value: 'transferencia', label: 'Transferências' },
          ]}
          className="input w-auto"
        />
        <Select
          value={sit}
          onChange={setSit}
          vazio="Realizado e previsto"
          opcoes={[
            { value: 'realizado', label: 'Só realizado' },
            { value: 'previsto', label: 'Só previsto' },
            { value: 'atrasado', label: 'Vencidos sem baixa (todos)' },
          ]}
          className="input w-auto"
        />
        <div className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-10" placeholder="Buscar descrição ou categoria" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <button className="btn-secondary" onClick={() => onLancar({ tipo: 'transferencia', conta_id: conta || undefined })}>
          <ArrowLeftRight className="h-4 w-4" />
          Transferência
        </button>
        <button className="btn-primary" onClick={() => onLancar({ tipo: 'saida', conta_id: conta || undefined })}>
          <Plus className="h-4 w-4" />
          Lançamento
        </button>
        <button className="btn-primary from-emerald-500 to-emerald-600 shadow-emerald-500/20" onClick={exportar} disabled={!lista.length}>
          <FileSpreadsheet className="h-4 w-4" />
          Excel
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { r: 'Entradas realizadas', v: tot.entR, c: 'text-emerald-700' },
          { r: 'Saídas realizadas', v: -tot.saiR, c: 'text-rose-600' },
          { r: 'Entradas previstas', v: tot.entP, c: 'text-emerald-600/80' },
          { r: 'Saídas previstas', v: -tot.saiP, c: 'text-rose-500/80' },
        ].map((k) => (
          <div key={k.r} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
            <div className="text-sm text-slate-500">{k.r}</div>
            <div className={`mt-1 text-lg font-extrabold tabular-nums ${k.c}`}>{moeda(k.v)}</div>
          </div>
        ))}
      </div>

      <Painel>
        {lista.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-400">Nenhum movimento com esses filtros.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr>
                  <th className="px-2 py-2">Data</th>
                  <th className="px-2 py-2">Descrição</th>
                  <th className="px-2 py-2">Categoria</th>
                  <th className="px-2 py-2">Conta</th>
                  <th className="px-2 py-2">Situação</th>
                  <th className="px-2 py-2 text-right">Valor</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {lista.map((m) => {
                  const c = contas.get(m.conta_id ?? '')
                  const podeBaixar = !m.realizado && (m.origem === 'recorrencia' || m.origem === 'das' || m.origem === 'iss_fixo')
                  return (
                    <tr key={m.id} className={`border-t border-slate-100 ${m.realizado ? '' : 'bg-slate-50/50 text-slate-600'}`}>
                      <td className="px-2 py-2 whitespace-nowrap tabular-nums">
                        {dataBR(m.data)}
                        {m.atrasado && m.vencimento && <div className="text-[0.6875rem] font-semibold text-rose-600">venceu {dataBR(m.vencimento)}</div>}
                      </td>
                      <td className="px-2 py-2">
                        {m.descricao}
                        <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[0.625rem] font-semibold text-slate-500">{ROTULO_ORIGEM[m.origem]}</span>
                      </td>
                      <td className="px-2 py-2 text-slate-600">{m.transferencia ? 'Transferência' : (cats.get(m.categoria_id ?? '')?.nome ?? <span className="text-amber-600">Sem categoria</span>)}</td>
                      <td className="px-2 py-2 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <PontoConta conta={c} />
                          {c?.nome ?? <span className="text-amber-600">Sem conta</span>}
                        </span>
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap">
                        {m.realizado ? (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">Realizado</span>
                        ) : m.atrasado ? (
                          <span className="rounded-full bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700">Vencido</span>
                        ) : (
                          <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">Previsto</span>
                        )}
                      </td>
                      <td className="px-2 py-2 text-right font-bold">
                        <Valor v={m.sinal * m.valor} />
                      </td>
                      <td className="px-2 py-2 text-right whitespace-nowrap">
                        {podeBaixar && (
                          <button className="btn-secondary btn-sm" onClick={() => baixar(m)}>
                            {m.sinal > 0 ? 'Receber' : 'Pagar'}
                          </button>
                        )}
                        {m.origem === 'lancamento' && (
                          <button className="icon-btn" onClick={() => editar(m)} aria-label="Editar" title="Editar">
                            <Pencil className="h-4 w-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-xs text-slate-500">
          Honorários recebidos vêm do Controle de Honorários e cauções/taxas/certificados do Acompanhamento de Caução: edite lá. Para pagar um previsto por outro valor ou
          outra conta, ajuste na baixa.
        </p>
      </Painel>
    </div>
  )
}
