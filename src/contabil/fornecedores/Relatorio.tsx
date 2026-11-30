// Relatório da Conciliação de Fornecedores para PDF (janela de impressão do navegador → "Salvar como PDF").
// Vale para um mês, um ano, o período escolhido na tela ou datas livres: resumo e ponte de saldos, indicadores,
// evolução mês a mês, composição do saldo por fornecedor, notas conciliadas e não conciliadas, pagamentos,
// pendências, ajustes a lançar (com o lançamento), pagamentos manuais, anotações, movimento do razão e base normativa.
import { useMemo, useState, type ReactNode } from 'react'
import { ArrowLeft, FileDown } from 'lucide-react'
import {
  SALDO_ANTERIOR,
  TIPOS_AJUSTE,
  composicao,
  diasEntre,
  mesesEntre,
  partesDe,
  r2,
  restante,
  resumir,
  resumoConciliacao,
  situacoes,
  zero,
  type Dados,
  type Lanc,
  type Periodo,
} from './conciliacao'
import { comoFoi, motivo, refNota } from './textos'
import { fmtCnpj, fmtMoeda } from '../cmv/util'

export interface EmpresaRel {
  codigo: number
  razao_social: string
  cnpj: string | null
}

const SECOES = [
  { id: 'resumo', label: 'Resumo e ponte de saldos', padrao: true },
  { id: 'indicadores', label: 'Indicadores', padrao: true },
  { id: 'evolucao', label: 'Evolução mês a mês', padrao: true },
  { id: 'composicao', label: 'Composição do saldo por fornecedor', padrao: true },
  { id: 'conciliadas', label: 'Notas conciliadas', padrao: true },
  { id: 'abertas', label: 'Notas não conciliadas', padrao: true },
  { id: 'pagamentos', label: 'Pagamentos do período', padrao: true },
  { id: 'pendencias', label: 'Pagamentos sem nota', padrao: true },
  { id: 'ajustes', label: 'Ajustes a lançar', padrao: true },
  { id: 'manuais', label: 'Pagamentos manuais', padrao: true },
  { id: 'anotacoes', label: 'Anotações', padrao: true },
  { id: 'razao', label: 'Movimento do razão', padrao: false },
  { id: 'base', label: 'Base normativa', padrao: true },
] as const

const br = (iso: string) => (iso ? iso.split('-').reverse().join('/') : '')
const th = 'border-b border-slate-300 px-1.5 py-1 text-right text-[0.62rem] font-semibold uppercase text-slate-600'
const thL = th.replace('text-right', 'text-left')
const td = 'border-b border-slate-100 px-1.5 py-0.5 text-right tabular-nums whitespace-nowrap align-top'
const tdL = 'border-b border-slate-100 px-1.5 py-0.5 text-left align-top'
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—')

export function RelatorioConciliacao({ dados, empresa, conta, per, onVoltar }: { dados: Dados; empresa: EmpresaRel; conta: string; per: Periodo; onVoltar: () => void }) {
  const [marcadas, setMarcadas] = useState<Set<string>>(() => new Set(SECOES.filter((s) => s.padrao).map((s) => s.id)))
  const [obs, setObs] = useState('')
  const ver = (id: string) => marcadas.has(id)

  const r = useMemo(() => resumir(dados, per.ini, per.fim, conta), [dados, per, conta])
  const rc = useMemo(() => resumoConciliacao(dados, per.ini, per.fim), [dados, per])
  const sits = useMemo(() => situacoes(dados, per.fim).filter((s) => s.existe || s.pago || s.ajustes), [dados, per.fim])
  const titPorId = useMemo(() => new Map(sits.map((s) => [s.t.id, s])), [sits])
  const meses = useMemo(() => mesesEntre(per.ini, per.fim), [per])
  const evolucao = useMemo(() => meses.map((m) => ({ m, x: resumir(dados, m.ini, m.fim, conta) })), [meses, dados, conta])
  const comp = useMemo(() => composicao(dados, per.fim), [dados, per.fim])
  const noPer = (d: string) => d >= per.ini && d <= per.fim
  const pagamentos = dados.lancs.filter((l) => l.d > 0 && noPer(l.data) && !l.manual)
  const manuais = dados.lancs.filter((l) => l.manual && noPer(l.data))
  const razao = dados.lancs.filter((l) => !l.manual && noPer(l.data))
  const anotadas = sits.filter((s) => s.t.obs || s.t.ajustes.some((a) => a.obs))
  const pagAnotados = dados.lancs.filter((l) => l.obs && noPer(l.data))
  const antigas = rc.naoConciliadas.filter((s) => s.aberto > 0.005 && s.t.id !== SALDO_ANTERIOR && diasEntre(s.t.data, ref) > 90)
  // dias em aberto contados até o fim do período, sem passar de hoje
  const ref = per.fim < new Date().toISOString().slice(0, 10) ? per.fim : new Date().toISOString().slice(0, 10)
  const conciliado = zero(r.diferenca)
  const totAberto = r2(rc.naoConciliadas.reduce((t, s) => t + s.aberto, 0))
  const totConc = r2(rc.conciliadas.reduce((t, s) => t + s.valor, 0))

  const nomeNota = (id: string) => {
    const s = titPorId.get(id)
    return s ? refNota(s) : 'nota'
  }
  const ondeFoi = (l: Lanc) => {
    const ps = partesDe(l)
    const partes = ps.map((p) => `${nomeNota(p.tit)}${ps.length > 1 || !zero(p.valor - l.d) ? ` (${fmtMoeda(p.valor)})` : ''}`)
    if (l.ajuste) partes.push(TIPOS_AJUSTE[l.ajuste.tipo].nome)
    if (restante(l) > 0.005 && !l.ajuste) partes.push(`SEM NOTA: ${fmtMoeda(restante(l))}`)
    return partes.join('; ')
  }

  function gerarPdf() {
    const t = document.title
    document.title = `Conciliação fornecedores - ${String(empresa.codigo).padStart(3, '0')} - ${per.curto.replace(/\//g, '-')}`
    window.print()
    document.title = t
  }

  return (
    <div className="min-h-screen bg-slate-100 pb-10 print:bg-white print:pb-0">
      <style>{`@media print { @page { size: A4 landscape; margin: 10mm; } }`}</style>
      <div className="no-print sticky top-0 z-20 border-b border-slate-200 bg-white/95 px-3 py-3 shadow-sm backdrop-blur sm:px-6">
        <div className="mx-auto flex max-w-[297mm] flex-wrap items-center gap-3">
          <button className="btn-secondary btn-sm" onClick={onVoltar}>
            <ArrowLeft className="h-4 w-4" /> Voltar à conciliação
          </button>
          <h2 className="text-base font-bold text-slate-800">Relatório — {per.rotulo}</h2>
          <button className="btn-primary ml-auto" onClick={gerarPdf}>
            <FileDown className="h-4 w-4" /> Gerar PDF
          </button>
        </div>
        <div className="mx-auto mt-2 max-w-[297mm] space-y-2">
          <p className="text-xs text-slate-500">Escolha as seções e clique em Gerar PDF — na janela de impressão, selecione “Salvar como PDF” (A4 paisagem).</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-slate-700">
            {SECOES.map((s) => (
              <label key={s.id} className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={marcadas.has(s.id)}
                  onChange={(e) =>
                    setMarcadas((m) => {
                      const n = new Set(m)
                      if (e.target.checked) n.add(s.id)
                      else n.delete(s.id)
                      return n
                    })
                  }
                />
                {s.label}
              </label>
            ))}
          </div>
          <textarea className="input min-h-14 text-sm" placeholder="Observações do contador (saem no relatório)" value={obs} onChange={(e) => setObs(e.target.value)} />
        </div>
      </div>

      <article className="relatorio mx-auto mt-5 max-w-[297mm] space-y-6 bg-white p-8 text-[0.75rem] leading-relaxed text-slate-800 shadow-lg ring-1 ring-slate-200 print:mt-0 print:max-w-none print:p-0 print:text-[9.5px] print:shadow-none print:ring-0">
        <header className="flex items-start justify-between gap-6 border-b border-slate-300 pb-3">
          <div>
            <p className="text-[0.7rem] font-semibold tracking-wider text-brand-700 uppercase">Conciliação da conta de fornecedores</p>
            <h1 className="mt-0.5 text-xl font-extrabold tracking-tight text-slate-900">{empresa.razao_social}</h1>
            <p className="text-slate-600">
              {empresa.cnpj ? `CNPJ ${fmtCnpj(empresa.cnpj)} · ` : ''}Código {String(empresa.codigo).padStart(3, '0')} · Conta: <strong>{conta}</strong>
            </p>
            <p className="text-slate-600">
              Período: <strong>{per.rotulo}</strong> ({br(per.ini)} a {br(per.fim)}) · Emitido em {new Date().toLocaleDateString('pt-BR')} às{' '}
              {new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
            </p>
          </div>
          <img src="/logo-asap.png" alt="ASAP Assessoria Contábil" className="h-10 w-auto shrink-0 rounded bg-asap-900 p-1.5" />
        </header>

        {ver('resumo') && (
          <Bloco titulo="1. Resumo e ponte de saldos">
            <div className="grid grid-cols-4 gap-2 print:grid-cols-7 sm:grid-cols-7">
              {(
                [
                  ['Saldo anterior', r.saldoAnterior, `razão em ${br(diaAntes(per.ini))}`],
                  ['(+) Notas lançadas', r.creditos, 'créditos do período'],
                  ['(−) Pagamentos', r.debitos, 'débitos do período'],
                  ['(=) Saldo no razão', r.saldoContabil, `em ${br(per.fim)}`],
                  ['(±) Ajustes a lançar', r.ajustesAcum, `${r.ajustesAte.length} ajuste(s) até o fim`],
                  ['Saldo que deve ficar', r.deveFicar, 'notas em aberto'],
                  ['Diferença a explicar', Math.abs(r.diferenca), conciliado ? 'conciliado' : `${r.pendentes.length} pagamento(s) sem nota`],
                ] as [string, number, string][]
              ).map(([rot, val, sub], i) => (
                <div key={rot} className={`rounded-lg border px-2.5 py-2 ${i === 5 ? 'border-brand-300 bg-brand-50' : i === 6 ? (conciliado ? 'border-emerald-300 bg-emerald-50' : 'border-rose-300 bg-rose-50') : 'border-slate-200'}`}>
                  <div className="text-[0.6rem] font-semibold tracking-wide text-slate-500 uppercase">{rot}</div>
                  <div className="text-sm font-extrabold text-slate-900 tabular-nums">{fmtMoeda(val)}</div>
                  <div className="text-[0.65rem] text-slate-500">{sub}</div>
                </div>
              ))}
            </div>
            <table className="mt-3 w-full max-w-xl border-collapse">
              <tbody>
                <LinhaPonte rot={`Saldo no razão em ${br(per.fim)}`} v={r.saldoContabil} />
                {r.ajustesAte.length > 0 && <LinhaPonte rot="(±) Ajustes a lançar (acumulados até o fim do período)" v={r.ajustesAcum} />}
                <LinhaPonte rot="(=) Saldo ajustado" v={r.saldoAjustado} forte />
                <LinhaPonte rot="Saldo que deve ficar na conta (soma das notas em aberto)" v={r.deveFicar} forte />
                <LinhaPonte rot="Diferença (pagamentos ainda sem nota identificada)" v={r.diferenca} />
              </tbody>
            </table>
            <p className={`mt-2 rounded px-2 py-1.5 font-semibold ${conciliado ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>
              {conciliado
                ? r.ajustesAte.length
                  ? `Conta conciliada. Após contabilizar os ajustes (${fmtMoeda(r.ajustesAcum)}), o saldo da conta deve ser ${fmtMoeda(r.deveFicar)}.`
                  : `Conta conciliada: o saldo do razão confere com as notas em aberto (${fmtMoeda(r.deveFicar)}).`
                : `Conta com diferença de ${fmtMoeda(Math.abs(r.diferenca))}: ${r.pendentes.length} pagamento(s) sem nota até ${br(per.fim)} (ver "Pagamentos sem nota").`}
            </p>
          </Bloco>
        )}

        {ver('indicadores') && (
          <Bloco titulo="2. Indicadores do período">
            <table className="w-full max-w-3xl border-collapse">
              <tbody>
                <Indicador rot="Notas lançadas no período" v={`${rc.notasPeriodo.total} (${fmtMoeda(rc.notasPeriodo.valor)})`} />
                <Indicador rot="… conciliadas" v={`${rc.notasPeriodo.conciliadas} — ${pct(rc.notasPeriodo.conciliadas, rc.notasPeriodo.total)} (${fmtMoeda(rc.notasPeriodo.valorConciliado)})`} />
                <Indicador rot="Notas conciliadas no período (inclui de meses anteriores)" v={`${rc.conciliadas.length} (${fmtMoeda(totConc)})`} />
                <Indicador rot="Notas em aberto no fim do período" v={`${rc.naoConciliadas.length} (saldo ${fmtMoeda(totAberto)})`} />
                <Indicador rot="… em aberto há mais de 90 dias" v={`${antigas.length} (${fmtMoeda(r2(antigas.reduce((t, s) => t + s.aberto, 0)))})`} />
                <Indicador rot="… pagas a maior (saldo devedor)" v={String(rc.naoConciliadas.filter((s) => s.status === 'pago_maior').length)} />
                <Indicador rot="Pagamentos do razão no período" v={`${rc.pagamentosPeriodo.total} (${fmtMoeda(rc.pagamentosPeriodo.valor)})`} />
                <Indicador
                  rot="… com nota ou classificação"
                  v={`${rc.pagamentosPeriodo.vinculados + rc.pagamentosPeriodo.classificados} — ${pct(rc.pagamentosPeriodo.vinculados + rc.pagamentosPeriodo.classificados, rc.pagamentosPeriodo.total)}`}
                />
                <Indicador rot="… sem nota" v={`${rc.pagamentosPeriodo.semNota.length} (${fmtMoeda(rc.pagamentosPeriodo.valorSemNota)})`} />
                <Indicador rot="Pagamentos manuais (não estão no razão)" v={`${manuais.length} (${fmtMoeda(r2(manuais.reduce((t, l) => t + l.d, 0)))})`} />
                <Indicador rot="Maiores saldos em aberto" v={comp.slice(0, 3).map((g) => `${g.forn} (${fmtMoeda(g.aberto)})`).join(' · ') || '—'} />
              </tbody>
            </table>
          </Bloco>
        )}

        {ver('evolucao') && meses.length > 1 && (
          <Bloco titulo="3. Evolução mês a mês">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={thL}>Mês</th>
                  <th className={th}>Saldo anterior</th>
                  <th className={th}>(+) Notas</th>
                  <th className={th}>(−) Pagamentos</th>
                  <th className={th}>Saldo no razão</th>
                  <th className={th}>Ajustes acum.</th>
                  <th className={th}>Deve ficar</th>
                  <th className={th}>Diferença</th>
                </tr>
              </thead>
              <tbody>
                {evolucao.map(({ m, x }) => (
                  <tr key={m.ini}>
                    <td className={tdL}>{m.curto}</td>
                    <td className={td}>{fmtMoeda(x.saldoAnterior)}</td>
                    <td className={td}>{fmtMoeda(x.creditos)}</td>
                    <td className={td}>{fmtMoeda(x.debitos)}</td>
                    <td className={td}>{fmtMoeda(x.saldoContabil)}</td>
                    <td className={td}>{fmtMoeda(x.ajustesAcum)}</td>
                    <td className={`${td} font-semibold`}>{fmtMoeda(x.deveFicar)}</td>
                    <td className={`${td} ${zero(x.diferenca) ? 'text-emerald-700' : 'text-rose-700'}`}>{zero(x.diferenca) ? 'OK' : fmtMoeda(x.diferenca)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-semibold">
                  <td className={tdL}>Período</td>
                  <td className={td}>{fmtMoeda(r.saldoAnterior)}</td>
                  <td className={td}>{fmtMoeda(r.creditos)}</td>
                  <td className={td}>{fmtMoeda(r.debitos)}</td>
                  <td className={td}>{fmtMoeda(r.saldoContabil)}</td>
                  <td className={td}>{fmtMoeda(r.ajustesAcum)}</td>
                  <td className={td}>{fmtMoeda(r.deveFicar)}</td>
                  <td className={td}>{zero(r.diferenca) ? 'OK' : fmtMoeda(r.diferenca)}</td>
                </tr>
              </tfoot>
            </table>
          </Bloco>
        )}

        {ver('composicao') && (
          <Bloco titulo={`4. Composição do saldo em ${br(per.fim)} — por fornecedor`} quebra>
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={thL}>Fornecedor / nota</th>
                  <th className={thL}>Data</th>
                  <th className={th}>Valor da nota</th>
                  <th className={th}>Pago</th>
                  <th className={th}>Ajustes</th>
                  <th className={th}>Em aberto</th>
                  <th className={th}>Dias</th>
                  <th className={th}>% do saldo</th>
                </tr>
              </thead>
              <tbody>
                {comp.map((g) => [
                  <tr key={g.forn} className="bg-slate-50 font-semibold">
                    <td className={tdL}>{g.forn}</td>
                    <td className={tdL}>{g.titulos.length} nota(s)</td>
                    <td className={td} />
                    <td className={td} />
                    <td className={td} />
                    <td className={td}>{fmtMoeda(g.aberto)}</td>
                    <td className={td} />
                    <td className={td}>{pct(g.aberto, r.deveFicar)}</td>
                  </tr>,
                  ...g.titulos.map((s) => (
                    <tr key={s.t.id}>
                      <td className={`${tdL} pl-5`}>{s.t.id === SALDO_ANTERIOR ? 'Saldo anterior não detalhado' : s.t.nf ? `NF ${s.t.nf}` : '(sem número)'}</td>
                      <td className={tdL}>{br(s.t.data)}</td>
                      <td className={td}>{fmtMoeda(s.valor)}</td>
                      <td className={td}>{fmtMoeda(s.pago)}</td>
                      <td className={td}>{s.ajustes ? fmtMoeda(s.ajustes) : '—'}</td>
                      <td className={td}>{fmtMoeda(s.aberto)}</td>
                      <td className={td}>{diasEntre(s.t.data, ref)}</td>
                      <td className={td} />
                    </tr>
                  )),
                ])}
              </tbody>
              <tfoot>
                <tr className="font-bold">
                  <td className={tdL} colSpan={5}>
                    Saldo que deve ficar na conta
                  </td>
                  <td className={td}>{fmtMoeda(r.deveFicar)}</td>
                  <td className={td} />
                  <td className={td}>100%</td>
                </tr>
              </tfoot>
            </table>
          </Bloco>
        )}

        {ver('conciliadas') && (
          <Bloco titulo={`5. Notas conciliadas no período — ${rc.conciliadas.length} nota(s), ${fmtMoeda(totConc)}`}>
            <Vazio vazio={!rc.conciliadas.length} texto="Nenhuma nota conciliada no período.">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className={thL}>Data</th>
                    <th className={thL}>Fornecedor</th>
                    <th className={thL}>NF</th>
                    <th className={th}>Valor</th>
                    <th className={th}>Pago</th>
                    <th className={th}>Ajustes</th>
                    <th className={thL}>Como foi conciliada</th>
                  </tr>
                </thead>
                <tbody>
                  {rc.conciliadas.map((s) => (
                    <tr key={s.t.id}>
                      <td className={tdL}>{br(s.t.data)}</td>
                      <td className={tdL}>{s.t.forn}</td>
                      <td className={tdL}>{s.t.nf}</td>
                      <td className={td}>{fmtMoeda(s.valor)}</td>
                      <td className={td}>{fmtMoeda(s.pago)}</td>
                      <td className={td}>{s.ajustes ? fmtMoeda(s.ajustes) : '—'}</td>
                      <td className={tdL}>{comoFoi(s)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Vazio>
          </Bloco>
        )}

        {ver('abertas') && (
          <Bloco titulo={`6. Notas não conciliadas em ${br(per.fim)} — ${rc.naoConciliadas.length} nota(s), saldo ${fmtMoeda(totAberto)}`}>
            <Vazio vazio={!rc.naoConciliadas.length} texto="Nenhuma nota em aberto.">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className={thL}>Data</th>
                    <th className={thL}>Fornecedor</th>
                    <th className={thL}>NF</th>
                    <th className={th}>Valor</th>
                    <th className={th}>Pago</th>
                    <th className={th}>Saldo</th>
                    <th className={th}>Dias</th>
                    <th className={thL}>O que falta</th>
                    <th className={thL}>Anotações</th>
                  </tr>
                </thead>
                <tbody>
                  {rc.naoConciliadas.map((s) => (
                    <tr key={s.t.id}>
                      <td className={tdL}>{br(s.t.data)}</td>
                      <td className={tdL}>{s.t.id === SALDO_ANTERIOR ? 'Saldo anterior (não detalhado)' : s.t.forn}</td>
                      <td className={tdL}>{s.t.nf}</td>
                      <td className={td}>{fmtMoeda(s.valor)}</td>
                      <td className={td}>{fmtMoeda(s.pago)}</td>
                      <td className={`${td} font-semibold ${s.aberto < 0 ? 'text-rose-700' : ''}`}>{fmtMoeda(s.aberto)}</td>
                      <td className={`${td} ${diasEntre(s.t.data, ref) > 90 ? 'font-semibold text-amber-700' : ''}`}>{diasEntre(s.t.data, ref)}</td>
                      <td className={tdL}>{motivo(s)}</td>
                      <td className={tdL}>{s.t.obs}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Vazio>
          </Bloco>
        )}

        {ver('pagamentos') && (
          <Bloco titulo={`7. Pagamentos do período (razão) — ${pagamentos.length}, ${fmtMoeda(r2(pagamentos.reduce((t, l) => t + l.d, 0)))}`} quebra>
            <Vazio vazio={!pagamentos.length} texto="Nenhum pagamento no período.">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className={thL}>Data</th>
                    <th className={thL}>Histórico</th>
                    <th className={th}>Valor</th>
                    <th className={thL}>Nota(s) / classificação</th>
                  </tr>
                </thead>
                <tbody>
                  {pagamentos.map((l) => (
                    <tr key={l.id}>
                      <td className={tdL}>{br(l.data)}</td>
                      <td className={tdL}>{l.hist}</td>
                      <td className={td}>{fmtMoeda(l.d)}</td>
                      <td className={`${tdL} ${restante(l) > 0.005 && !l.ajuste ? 'text-rose-700' : ''}`}>{ondeFoi(l)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Vazio>
          </Bloco>
        )}

        {ver('pendencias') && (
          <Bloco titulo={`8. Pagamentos sem nota até ${br(per.fim)} — ${r.pendentes.length}, ${fmtMoeda(r.pendenteValor)}`}>
            <Vazio vazio={!r.pendentes.length} texto="Nenhum pagamento sem nota.">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className={thL}>Data</th>
                    <th className={thL}>Histórico</th>
                    <th className={th}>Valor</th>
                    <th className={th}>Sem nota</th>
                    <th className={thL}>Anotação</th>
                  </tr>
                </thead>
                <tbody>
                  {r.pendentes.map((l) => (
                    <tr key={l.id}>
                      <td className={tdL}>{br(l.data)}</td>
                      <td className={tdL}>{l.hist}</td>
                      <td className={td}>{fmtMoeda(l.d)}</td>
                      <td className={td}>{fmtMoeda(restante(l))}</td>
                      <td className={tdL}>{l.obs}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-1 text-slate-500">Vincular à nota correspondente ou classificar (adiantamento a fornecedor, juros/multa, pagamento de outra natureza).</p>
            </Vazio>
          </Bloco>
        )}

        {ver('ajustes') && (
          <Bloco titulo={`9. Ajustes a lançar no período — ${r.ajustesPeriodo.length}, efeito ${fmtMoeda(r2(r.ajustesPeriodo.reduce((t, a) => t + a.efeito * a.valor, 0)))}`}>
            <Vazio vazio={!r.ajustesPeriodo.length} texto="Nenhum ajuste no período.">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className={thL}>Data</th>
                    <th className={thL}>Débito</th>
                    <th className={thL}>Crédito</th>
                    <th className={th}>Valor</th>
                    <th className={thL}>Histórico</th>
                    <th className={thL}>Justificativa</th>
                  </tr>
                </thead>
                <tbody>
                  {r.ajustesPeriodo.map((a) => (
                    <tr key={a.id}>
                      <td className={tdL}>{br(a.data)}</td>
                      <td className={tdL}>{a.debito}</td>
                      <td className={tdL}>{a.credito}</td>
                      <td className={td}>{fmtMoeda(a.valor)}</td>
                      <td className={tdL}>{a.descricao}</td>
                      <td className={tdL}>{a.obs}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {r.ajustesAte.length > r.ajustesPeriodo.length && (
                <p className="mt-1 text-slate-500">
                  Há mais {r.ajustesAte.length - r.ajustesPeriodo.length} ajuste(s) de períodos anteriores ainda considerados no saldo (total acumulado {fmtMoeda(r.ajustesAcum)}).
                </p>
              )}
            </Vazio>
          </Bloco>
        )}

        {ver('manuais') && manuais.length > 0 && (
          <Bloco titulo={`10. Pagamentos manuais (não estão no razão) — ${manuais.length}`}>
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={thL}>Data</th>
                  <th className={thL}>Histórico</th>
                  <th className={th}>Valor</th>
                  <th className={thL}>Pago por</th>
                  <th className={thL}>Nota(s)</th>
                  <th className={thL}>Anotação</th>
                </tr>
              </thead>
              <tbody>
                {manuais.map((l) => (
                  <tr key={l.id}>
                    <td className={tdL}>{br(l.data)}</td>
                    <td className={tdL}>{l.hist}</td>
                    <td className={td}>{fmtMoeda(l.d)}</td>
                    <td className={tdL}>{l.contra}</td>
                    <td className={tdL}>{ondeFoi(l)}</td>
                    <td className={tdL}>{l.obs}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Bloco>
        )}

        {ver('anotacoes') && (anotadas.length > 0 || pagAnotados.length > 0) && (
          <Bloco titulo="11. Anotações">
            <ul className="list-disc space-y-0.5 pl-5">
              {anotadas.map((s) => (
                <li key={s.t.id}>
                  <strong>{refNota(s)}</strong>
                  {s.t.obs && <> — {s.t.obs}</>}
                  {s.t.ajustes
                    .filter((a) => a.obs)
                    .map((a) => (
                      <span key={a.id}>
                        {' '}
                        · {TIPOS_AJUSTE[a.tipo].nome}: {a.obs}
                      </span>
                    ))}
                </li>
              ))}
              {pagAnotados.map((l) => (
                <li key={l.id}>
                  <strong>
                    Pagamento {br(l.data)} — {fmtMoeda(l.d)}
                  </strong>{' '}
                  ({l.hist}) — {l.obs}
                </li>
              ))}
            </ul>
          </Bloco>
        )}

        {ver('razao') && (
          <Bloco titulo={`12. Movimento do razão no período — ${razao.length} lançamento(s)`} quebra>
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={thL}>Data</th>
                  <th className={thL}>Histórico</th>
                  <th className={th}>Débito</th>
                  <th className={th}>Crédito</th>
                  <th className={th}>Saldo</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className={tdL} colSpan={4}>
                    Saldo anterior
                  </td>
                  <td className={td}>{fmtMoeda(r.saldoAnterior)}</td>
                </tr>
                {(() => {
                  let s = r.saldoAnterior
                  return razao.map((l) => {
                    s = r2(s + l.c - l.d)
                    return (
                      <tr key={l.id}>
                        <td className={tdL}>{br(l.data)}</td>
                        <td className={tdL}>{l.hist}</td>
                        <td className={td}>{l.d ? fmtMoeda(l.d) : ''}</td>
                        <td className={td}>{l.c ? fmtMoeda(l.c) : ''}</td>
                        <td className={td}>{fmtMoeda(s)}</td>
                      </tr>
                    )
                  })
                })()}
              </tbody>
            </table>
          </Bloco>
        )}

        {obs.trim() && (
          <Bloco titulo="Observações do contador">
            <p className="whitespace-pre-line">{obs}</p>
          </Bloco>
        )}

        {ver('base') && (
          <Bloco titulo="Base normativa">
            <ul className="space-y-0.5">
              <li>
                <strong>Lei nº 6.404/1976, arts. 177 e 184</strong> — escrituração pelo regime de competência; obrigações registradas pelo valor atualizado na data do balanço.
              </li>
              <li>
                <strong>Código Civil, arts. 1.179 a 1.195</strong> — escrituração uniforme, com base em documentos, e levantamento anual do balanço.
              </li>
              <li>
                <strong>NBC ITG 2000 (R1)</strong> — escrituração contábil com base em documentação hábil; saldos passíveis de verificação.
              </li>
              <li>
                <strong>Decreto nº 9.580/2018 (RIR/2018), art. 311</strong> — despesas operacionais necessárias, usuais e normais (despesa paga pelo sócio: documento em nome da empresa e registro na conta corrente do sócio).
              </li>
              <li>
                <strong>Decreto nº 6.306/2007 (IOF), arts. 7º e 13</strong> — mútuo entre pessoa jurídica e pessoa física, inclusive saldos de conta corrente com sócios.
              </li>
            </ul>
          </Bloco>
        )}

        <section className="relatorio-bloco grid grid-cols-2 gap-16 pt-10">
          <div className="border-t border-slate-400 pt-1 text-center text-slate-600">Responsável técnico — ASAP Assessoria Contábil</div>
          <div className="border-t border-slate-400 pt-1 text-center text-slate-600">Ciente — representante da empresa</div>
        </section>
      </article>
    </div>
  )
}

const diaAntes = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

function Bloco({ titulo, children, quebra }: { titulo: string; children: ReactNode; quebra?: boolean }) {
  return (
    <section className={quebra ? 'relatorio-quebra' : ''}>
      <h2 className="mb-2 border-b border-slate-200 pb-1 text-sm font-bold text-slate-900">{titulo}</h2>
      {children}
    </section>
  )
}

function Vazio({ vazio, texto, children }: { vazio: boolean; texto: string; children: ReactNode }) {
  return vazio ? <p className="text-slate-500">{texto}</p> : <>{children}</>
}

function LinhaPonte({ rot, v, forte }: { rot: string; v: number; forte?: boolean }) {
  return (
    <tr className={forte ? 'font-bold' : ''}>
      <td className={tdL}>{rot}</td>
      <td className={td}>{fmtMoeda(v)}</td>
    </tr>
  )
}

function Indicador({ rot, v }: { rot: string; v: string }) {
  return (
    <tr>
      <td className={tdL}>{rot}</td>
      <td className={`${tdL} font-semibold`}>{v}</td>
    </tr>
  )
}
