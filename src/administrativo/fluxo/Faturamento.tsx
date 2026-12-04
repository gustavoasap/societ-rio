import { useMemo, useState } from 'react'
import { FileSpreadsheet, FileUp, Search } from 'lucide-react'
import { baixarArquivo, gerarXlsxAbas, TIPO_XLSX } from '../../lib/planilha'
import { CampoMes } from '../../components/CampoData'
import { calcularDas, calcularFatores, faturamentoPorMes, mesDe, notaValida, r2, rotuloMes, somarMes, type DadosFluxo } from './calculo'
import { Kpi, Painel, dataBR, moeda, pct } from './componentes'
import type { Nfse } from './dados'
import type { LancamentoInicial } from './Modais'

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export function Faturamento({ dados, nfse, onImportar, onPagarDas }: { dados: DadosFluxo; nfse: Nfse[]; onImportar: () => void; onPagarDas: (l: LancamentoInicial) => void }) {
  const atual = mesDe(dados.hoje)
  const [mesNotas, setMesNotas] = useState(() => {
    const ult = [...nfse].reverse().find(notaValida)
    return ult ? mesDe(ult.data_emissao) : atual
  })
  const [busca, setBusca] = useState('')
  const fatores = useMemo(() => calcularFatores(dados), [dados])
  const das = useMemo(() => calcularDas(dados, somarMes(atual, 2), fatores), [dados, atual, fatores])
  const fat = useMemo(() => faturamentoPorMes(dados.notas), [dados.notas])
  const catDas = dados.categorias.find((c) => c.chave === 'das')?.id
  const pagos = useMemo(() => {
    const m = new Map<string, number>()
    for (const l of dados.lancamentos) if (catDas && l.categoria_id === catDas && l.competencia) m.set(mesDe(l.competencia), (m.get(mesDe(l.competencia)) ?? 0) + l.valor)
    return m
  }, [dados.lancamentos, catDas])
  const hon = useMemo(() => new Map(dados.honorarios.map((h) => [h.mes, h])), [dados.honorarios])
  const qtdNotas = useMemo(() => {
    const m = new Map<string, { notas: number; clientes: Set<string> }>()
    for (const n of nfse)
      if (notaValida(n)) {
        const k = mesDe(n.data_emissao)
        const g = m.get(k) ?? { notas: 0, clientes: new Set<string>() }
        g.notas++
        g.clientes.add(n.cnpj ?? n.cliente_nome)
        m.set(k, g)
      }
    return m
  }, [nfse])

  const linhas = [...das].reverse()
  const ultimoFechado = das.filter((l) => l.competencia < atual).pop()
  const rbt12Atual = das.find((l) => l.competencia === atual)?.rbt12 ?? 0
  const fat12 = r2([...fat.entries()].filter(([m]) => m < atual && m >= somarMes(atual, -12)).reduce((s, [, v]) => s + v, 0))

  const notasMes = useMemo(() => {
    const q = semAcento(busca.trim())
    return nfse
      .filter((n) => mesDe(n.data_emissao) === mesNotas)
      .filter((n) => !q || semAcento(`${n.cliente_nome} ${n.cnpj ?? ''} ${n.numero ?? ''} ${n.descricao ?? ''}`).includes(q))
      .sort((a, b) => b.valor_total - a.valor_total)
  }, [nfse, mesNotas, busca])

  function exportar() {
    const arq = gerarXlsxAbas([
      {
        aba: 'Faturamento e DAS',
        colunas: [
          { titulo: 'Competência', largura: 12 },
          { titulo: 'Honorário cadastrado', tipo: 'moeda', largura: 18 },
          { titulo: 'Faturado (NFs)', tipo: 'moeda', largura: 16 },
          { titulo: 'Recebido', tipo: 'moeda', largura: 16 },
          { titulo: 'Receita do DAS', tipo: 'moeda', largura: 16 },
          { titulo: 'Projetada?', largura: 10 },
          { titulo: 'RBT12', tipo: 'moeda', largura: 16 },
          { titulo: 'Alíquota efetiva', tipo: 'percentual', largura: 14 },
          { titulo: 'DAS', tipo: 'moeda', largura: 14 },
          { titulo: 'Vencimento', tipo: 'data', largura: 12 },
          { titulo: 'Pago', tipo: 'moeda', largura: 14 },
        ],
        linhas: linhas.map((l) => [
          rotuloMes(l.competencia),
          hon.get(l.competencia)?.previsto ?? null,
          fat.get(l.competencia) ?? null,
          hon.get(l.competencia)?.recebido ?? null,
          l.receita,
          l.projetada ? 'Sim' : 'Não',
          l.rbt12,
          l.aliquota,
          l.das,
          l.vencimento,
          pagos.get(l.competencia) ?? null,
        ]),
      },
      {
        aba: 'Notas fiscais',
        colunas: [
          { titulo: 'Emissão', tipo: 'data', largura: 12 },
          { titulo: 'Número', largura: 10 },
          { titulo: 'Cliente', largura: 44 },
          { titulo: 'CNPJ', largura: 18 },
          { titulo: 'Descrição', largura: 50 },
          { titulo: 'Status', largura: 20 },
          { titulo: 'Valor', tipo: 'moeda', largura: 14 },
        ],
        linhas: nfse.map((n) => [n.data_emissao, n.numero, n.cliente_nome, n.cnpj, n.descricao, n.status, n.valor_total]),
      },
    ])
    baixarArquivo('Faturamento e DAS.xlsx', arq, TIPO_XLSX)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-slate-600">
          Faturamento = NFS-e emitidas no Conta Azul. É a base do DAS (regime de competência). Recebido = Controle de Honorários.
        </p>
        <button className="btn-secondary ml-auto" onClick={onImportar}>
          <FileUp className="h-4 w-4" />
          Importar NFS-e do Conta Azul
        </button>
        <button className="btn-primary from-emerald-500 to-emerald-600 shadow-emerald-500/20" onClick={exportar}>
          <FileSpreadsheet className="h-4 w-4" />
          Excel
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi rotulo="Faturado nos últimos 12 meses" valor={moeda(fat12)} detalhe={`RBT12 usada em ${rotuloMes(atual)}: ${moeda(rbt12Atual)}`} />
        <Kpi rotulo="Alíquota efetiva (último mês fechado)" valor={pct(ultimoFechado?.aliquota ?? 0, 2)} detalhe={`Anexo ${dados.config.anexo}${dados.config.iss_fixo ? ' sem ISS' : ''}`} />
        <Kpi rotulo={`DAS de ${ultimoFechado ? rotuloMes(ultimoFechado.competencia) : '—'}`} valor={moeda(ultimoFechado?.das ?? 0)} detalhe={ultimoFechado ? `Vence em ${dataBR(ultimoFechado.vencimento)}` : undefined} />
        <Kpi
          rotulo="Do cadastrado, vira nota / dinheiro"
          valor={`${pct(fatores.faturamento, 0)} / ${pct(fatores.recebimento, 0)}`}
          detalhe={fatores.meses.length ? `Base: ${fatores.meses.map(rotuloMes).join(', ')}${dados.config.fator_recebimento !== null ? ' (fixado nas configurações)' : ''}` : 'Sem meses fechados'}
        />
      </div>

      <Painel titulo="Faturamento × honorários × DAS por competência">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="text-right text-xs text-slate-500">
              <tr>
                <th className="px-2 py-2 text-left">Competência</th>
                <th className="px-2 py-2">Cadastrado</th>
                <th className="px-2 py-2">Faturado (NFs)</th>
                <th className="px-2 py-2">Notas</th>
                <th className="px-2 py-2">Recebido</th>
                <th className="px-2 py-2">RBT12</th>
                <th className="px-2 py-2">Alíquota</th>
                <th className="px-2 py-2">DAS</th>
                <th className="px-2 py-2">Vencimento</th>
                <th className="px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => {
                const h = hon.get(l.competencia)
                const pago = pagos.get(l.competencia)
                const q = qtdNotas.get(l.competencia)
                return (
                  <tr key={l.competencia} className={`border-t border-slate-100 text-right tabular-nums ${l.projetada ? 'text-slate-500' : ''}`}>
                    <td className="px-2 py-2 text-left font-semibold whitespace-nowrap">
                      {rotuloMes(l.competencia)}
                      {l.projetada && <span className="ml-2 rounded bg-brand-50 px-1.5 text-[0.625rem] font-bold text-brand-700">PROJEÇÃO</span>}
                    </td>
                    <td className="px-2 py-2">{h ? moeda(h.previsto) : '—'}</td>
                    <td className="px-2 py-2 font-semibold">
                      {moeda(fat.get(l.competencia) ?? 0)}
                      {l.projetada && <div className="text-[0.6875rem] font-normal">DAS sobre {moeda(l.receita)}</div>}
                    </td>
                    <td className="px-2 py-2 text-slate-500">{q ? `${q.notas} · ${q.clientes.size} cli.` : ''}</td>
                    <td className="px-2 py-2">{h && h.recebido ? moeda(h.recebido) : '—'}</td>
                    <td className="px-2 py-2">{moeda(l.rbt12)}</td>
                    <td className="px-2 py-2">{pct(l.aliquota, 2)}</td>
                    <td className="px-2 py-2 font-bold text-slate-900">{moeda(l.das)}</td>
                    <td className="px-2 py-2 whitespace-nowrap">{dataBR(l.vencimento)}</td>
                    <td className="px-2 py-2 whitespace-nowrap">
                      {pago ? (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">Pago {moeda(pago)}</span>
                      ) : l.competencia < atual && l.das > 0 ? (
                        <button
                          className="btn-secondary btn-sm"
                          onClick={() =>
                            onPagarDas({
                              tipo: 'saida',
                              conta_id: dados.config.conta_honorarios_id ?? undefined,
                              data: dados.hoje,
                              valor: l.das,
                              descricao: `DAS ${l.competencia.slice(5, 7)}/${l.competencia.slice(0, 4)}`,
                              categoria_id: catDas ?? null,
                              competencia: `${l.competencia}-01`,
                            })
                          }
                        >
                          Registrar pagamento
                        </button>
                      ) : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          DAS = receita do mês × alíquota efetiva pela RBT12 (LC 123/2006, art. 18; nos 12 primeiros meses, Res. CGSN 140/2018, art. 22). Meses futuros: honorário cadastrado ×{' '}
          {pct(fatores.faturamento, 0)}. Confira o valor no PGDAS-D antes de pagar; DAS de meses antes do início do controle não entram no caixa.
        </p>
      </Painel>

      <Painel
        titulo="Notas fiscais emitidas"
        acoes={
          <>
            <CampoMes value={mesNotas} onChange={setMesNotas} />
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input w-64 pl-9" placeholder="Cliente, CNPJ, número" value={busca} onChange={(e) => setBusca(e.target.value)} />
            </div>
          </>
        }
      >
        {nfse.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-400">Nenhuma nota importada. Importe o relatório de NFS-e do Conta Azul.</p>
        ) : (
          <div className="max-h-[480px] overflow-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="sticky top-0 bg-white text-left text-xs text-slate-500">
                <tr>
                  <th className="px-2 py-2">Emissão</th>
                  <th className="px-2 py-2">Nº</th>
                  <th className="px-2 py-2">Cliente</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2 text-right">Valor</th>
                </tr>
              </thead>
              <tbody>
                {notasMes.map((n) => (
                  <tr key={n.id} className={`border-t border-slate-100 ${notaValida(n) ? '' : 'text-slate-400 line-through'}`}>
                    <td className="px-2 py-1.5 tabular-nums">{dataBR(n.data_emissao)}</td>
                    <td className="px-2 py-1.5 tabular-nums">{n.numero}</td>
                    <td className="px-2 py-1.5">
                      {n.cliente_nome}
                      {!n.cliente_id && <span className="ml-2 rounded bg-amber-50 px-1.5 text-[0.625rem] font-bold text-amber-700">FORA DA BASE</span>}
                    </td>
                    <td className="px-2 py-1.5 text-xs">{n.status}</td>
                    <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{moeda(n.valor_total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {notasMes.length === 0 && <p className="p-4 text-center text-sm text-slate-400">Nenhuma nota neste mês.</p>}
          </div>
        )}
      </Painel>
    </div>
  )
}
