import { useMemo, useState } from 'react'
import { FileSpreadsheet, Plus, Search } from 'lucide-react'
import { baixarArquivo, gerarXlsx, TIPO_XLSX } from '../../lib/planilha'
import { Select } from '../../components/ui'
import { PERIODICIDADES, ocorrencias, somarMes, valorMensalEquivalente, type DadosFluxo, type Recorrencia } from './calculo'
import { Painel, PontoConta, dataBR, moeda } from './componentes'

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export function Recorrentes({ dados, onEditar }: { dados: DadosFluxo; onEditar: (r: Partial<Recorrencia>) => void }) {
  const [tipo, setTipo] = useState('')
  const [status, setStatus] = useState('ativas')
  const [busca, setBusca] = useState('')
  const cats = useMemo(() => new Map(dados.categorias.map((c) => [c.id, c])), [dados.categorias])
  const contas = useMemo(() => new Map(dados.contas.map((c) => [c.id, c])), [dados.contas])
  const limite = `${somarMes(dados.hoje.slice(0, 7), 60)}-28`

  const linhas = useMemo(() => {
    const pagos = new Set(dados.lancamentos.filter((l) => l.recorrencia_id && l.ocorrencia).map((l) => `${l.recorrencia_id}|${l.ocorrencia}`))
    const q = semAcento(busca.trim())
    return dados.recorrencias
      .filter((r) => !tipo || r.tipo === tipo)
      .filter((r) => (status === 'ativas' ? r.ativo : status === 'inativas' ? !r.ativo : true))
      .filter((r) => !q || semAcento(`${r.descricao} ${r.fornecedor ?? ''} ${cats.get(r.categoria_id ?? '')?.nome ?? ''}`).includes(q))
      .map((r) => {
        const oc = ocorrencias(r, limite)
        const proximo = oc.find((o) => !pagos.has(`${r.id}|${o.data}`))
        const restantes = oc.filter((o) => !pagos.has(`${r.id}|${o.data}`)).length
        return { r, proximo, restantes, mensal: valorMensalEquivalente(r), encerrada: !proximo }
      })
      .sort((a, b) => a.r.tipo.localeCompare(b.r.tipo) || (a.proximo?.data ?? '9').localeCompare(b.proximo?.data ?? '9'))
  }, [dados, tipo, status, busca, cats, limite])

  const totais = useMemo(() => {
    const t = { despesa: 0, receita: 0, fixas: 0 }
    for (const l of linhas) {
      if (!l.r.ativo || l.encerrada) continue
      t[l.r.tipo] += l.mensal
      if (l.r.tipo === 'despesa' && cats.get(l.r.categoria_id ?? '')?.fixa) t.fixas += l.mensal
    }
    return t
  }, [linhas, cats])

  function exportar() {
    const arq = gerarXlsx({
      aba: 'Recorrentes',
      colunas: [
        { titulo: 'Tipo', largura: 10 },
        { titulo: 'Descrição', largura: 40 },
        { titulo: 'Fornecedor/pagador', largura: 26 },
        { titulo: 'Categoria', largura: 32 },
        { titulo: 'Conta', largura: 14 },
        { titulo: 'Valor', tipo: 'moeda', largura: 14 },
        { titulo: 'Periodicidade', largura: 18 },
        { titulo: 'Próximo vencimento', tipo: 'data', largura: 14 },
        { titulo: 'Equivalente mensal', tipo: 'moeda', largura: 16 },
        { titulo: 'Ativa', largura: 8 },
      ],
      linhas: linhas.map((l) => [
        l.r.tipo === 'despesa' ? 'Despesa' : 'Receita',
        l.r.descricao,
        l.r.fornecedor,
        cats.get(l.r.categoria_id ?? '')?.nome ?? '',
        contas.get(l.r.conta_id ?? '')?.nome ?? '',
        l.r.valor,
        PERIODICIDADES.find((p) => p.value === l.r.periodicidade)?.label ?? '',
        l.proximo?.data ?? null,
        l.mensal,
        l.r.ativo ? 'Sim' : 'Não',
      ]),
    })
    baixarArquivo('Despesas e receitas recorrentes.xlsx', arq, TIPO_XLSX)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/70">
        <Select
          value={tipo}
          onChange={setTipo}
          vazio="Despesas e receitas"
          opcoes={[
            { value: 'despesa', label: 'Só despesas' },
            { value: 'receita', label: 'Só receitas' },
          ]}
          className="input w-auto"
        />
        <Select
          value={status}
          onChange={setStatus}
          opcoes={[
            { value: 'ativas', label: 'Ativas' },
            { value: 'inativas', label: 'Inativas' },
            { value: 'todas', label: 'Todas' },
          ]}
          className="input w-auto"
        />
        <div className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-10" placeholder="Buscar descrição, fornecedor ou categoria" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <button className="btn-secondary" onClick={() => onEditar({ tipo: 'receita' })}>
          <Plus className="h-4 w-4" />
          Receita
        </button>
        <button className="btn-primary" onClick={() => onEditar({ tipo: 'despesa' })}>
          <Plus className="h-4 w-4" />
          Despesa
        </button>
        <button className="btn-primary from-emerald-500 to-emerald-600 shadow-emerald-500/20" onClick={exportar} disabled={!linhas.length}>
          <FileSpreadsheet className="h-4 w-4" />
          Excel
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
          <div className="text-sm text-slate-500">Despesas cadastradas (equivalente mensal)</div>
          <div className="mt-1 text-xl font-extrabold tabular-nums text-rose-600">{moeda(totais.despesa)}</div>
          <div className="text-xs text-slate-500">das quais fixas: {moeda(totais.fixas)}</div>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
          <div className="text-sm text-slate-500">Outras receitas cadastradas (equivalente mensal)</div>
          <div className="mt-1 text-xl font-extrabold tabular-nums text-emerald-700">{moeda(totais.receita)}</div>
          <div className="text-xs text-slate-500">Honorários vêm do Controle de Honorários (não cadastre aqui)</div>
        </div>
        <div className="rounded-2xl bg-white p-4 text-xs text-slate-600 shadow-sm ring-1 ring-slate-200/70">
          <b className="text-slate-800">Dica:</b> cadastre cada despesa uma vez, com valor e periodicidade (mensal, anual, parcelada, única). Os vencimentos aparecem na
          projeção e em Movimentos; na data do pagamento, clique em <b>Pagar</b> para dar baixa com o valor real. O DAS é calculado sozinho.
        </div>
      </div>

      <Painel>
        {linhas.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-400">Nenhuma despesa ou receita cadastrada. Comece pelas fixas: aluguel, sistemas, salários, pró-labore.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr>
                  <th className="px-2 py-2">Descrição</th>
                  <th className="px-2 py-2">Categoria</th>
                  <th className="px-2 py-2">Conta</th>
                  <th className="px-2 py-2">Periodicidade</th>
                  <th className="px-2 py-2 text-right">Valor</th>
                  <th className="px-2 py-2 text-right">Por mês</th>
                  <th className="px-2 py-2">Próximo vencimento</th>
                </tr>
              </thead>
              <tbody>
                {linhas.map(({ r, proximo, restantes, mensal, encerrada }) => (
                  <tr key={r.id} className={`cursor-pointer border-t border-slate-100 hover:bg-slate-50 ${!r.ativo || encerrada ? 'text-slate-400' : ''}`} onClick={() => onEditar(r)}>
                    <td className="px-2 py-2">
                      <span className={`mr-2 inline-block h-2 w-2 rounded-full ${r.tipo === 'receita' ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                      <b className="font-semibold">{r.descricao}</b>
                      {r.fornecedor && <span className="text-slate-500"> · {r.fornecedor}</span>}
                      {!r.ativo && <span className="ml-2 rounded bg-slate-100 px-1.5 text-[0.625rem] font-bold text-slate-500">INATIVA</span>}
                    </td>
                    <td className="px-2 py-2 text-slate-600">{cats.get(r.categoria_id ?? '')?.nome ?? <span className="text-amber-600">Sem categoria</span>}</td>
                    <td className="px-2 py-2 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        <PontoConta conta={contas.get(r.conta_id ?? '')} />
                        {contas.get(r.conta_id ?? '')?.nome ?? '—'}
                      </span>
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap">
                      {PERIODICIDADES.find((p) => p.value === r.periodicidade)?.label}
                      {r.periodicidade === 'parcelada' && ` · ${r.parcelas}x`}
                      {r.reajuste_pct ? ` · reaj. ${r.reajuste_pct}%/ano` : ''}
                    </td>
                    <td className="px-2 py-2 text-right font-semibold tabular-nums">{moeda(r.valor)}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-slate-500">{mensal ? moeda(mensal) : '—'}</td>
                    <td className="px-2 py-2 whitespace-nowrap">
                      {proximo ? (
                        <>
                          <span className={proximo.data < dados.hoje ? 'font-semibold text-rose-600' : ''}>{dataBR(proximo.data)}</span>
                          {proximo.total && proximo.total > 1 && <span className="text-xs text-slate-500"> · faltam {restantes}</span>}
                        </>
                      ) : (
                        <span className="text-xs">Encerrada / tudo pago</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Painel>
    </div>
  )
}
