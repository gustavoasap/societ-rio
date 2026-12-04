// Relatório do limite do MEI para PDF (janela de impressão → "Salvar como PDF", A4 retrato).
// Padrão ASAP: logo branca sobre o azul-marinho no cabeçalho e o rodapé institucional em todas as páginas.
import { Fragment, useState } from 'react'
import { ArrowLeft, FileDown } from 'lucide-react'
import { BASE_LEGAL, MESES, METODO, fonteLimite, orientacao, r2, type ResultadoMei } from './calculo'
import { RODAPE_ASAP, br, fmtCnpj, nomeEmpresa, notasDoAno, type EmpresaRel } from './exportar'

const SECOES = [
  { id: 'geral', label: 'Quadro geral', padrao: true },
  { id: 'grafico', label: 'Gráfico por empresa', padrao: true },
  { id: 'mensal', label: 'Detalhe mês a mês', padrao: true },
  { id: 'notas', label: 'Notas consideradas', padrao: true },
  { id: 'metodo', label: 'Metodologia e base legal', padrao: true },
] as const

const moeda = (v: number | null) => (v === null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))
const pct = (v: number) => `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
const COR_STATUS = ['bg-emerald-50 text-emerald-700', 'bg-amber-50 text-amber-800', 'bg-orange-50 text-orange-700', 'bg-rose-50 text-rose-700', 'bg-rose-700 text-white']
const COR_BARRA = ['#0f9f6e', '#d79a00', '#e8590c', '#d92d20', '#b42318']
const th = 'border-b border-slate-300 px-1.5 py-1 text-right text-[0.6rem] font-semibold uppercase text-slate-600'
const thL = th.replace('text-right', 'text-left')
const td = 'border-b border-slate-100 px-1.5 py-0.5 text-right tabular-nums whitespace-nowrap'
const tdL = 'border-b border-slate-100 px-1.5 py-0.5 text-left'

export function Selo({ k, t }: { k: number; t: string }) {
  return <span className={`inline-block rounded-full px-2 py-0.5 text-[0.65rem] font-bold whitespace-nowrap ${COR_STATUS[k]}`}>{t}</span>
}

/** Barras do faturamento do mês e linha do acumulado contra o limite. */
export function GraficoMei({ c, altura = 150 }: { c: ResultadoMei; altura?: number }) {
  const W = 640
  const H = altura
  const top = 12
  const base = H - 20
  const esq = 8
  const larg = (W - esq * 2) / 12
  const max = Math.max(c.limite * 1.05, c.total, ...c.meses.map((l) => l.acumulado), 1)
  const y = (v: number) => base - (Math.max(0, v) / max) * (base - top)
  const maxMes = Math.max(...c.meses.map((l) => l.total), 1)
  const yb = (v: number) => base - (Math.max(0, v) / maxMes) * (base - top) * 0.55
  const pontos = c.meses.map((l, i) => `${esq + larg * i + larg / 2},${y(l.acumulado)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Faturamento mês a mês e acumulado contra o limite">
      {c.limite > 0 && (
        <>
          <line x1={esq} x2={W - esq} y1={y(c.limite)} y2={y(c.limite)} stroke="#d92d20" strokeDasharray="5 4" strokeWidth="1.2" />
          <text x={W - esq} y={y(c.limite) - 4} textAnchor="end" fontSize="10" fill="#b42318">
            Limite {moeda(c.limite)}
          </text>
        </>
      )}
      {c.meses.map((l, i) => (
        <g key={l.mes}>
          <rect x={esq + larg * i + larg * 0.2} y={yb(l.total)} width={larg * 0.6} height={Math.max(0, base - yb(l.total))} rx="2" fill={l.ativo ? '#7fb3e6' : '#cbd5e1'} />
          <text x={esq + larg * i + larg / 2} y={H - 6} textAnchor="middle" fontSize="10" fill="#64748b">
            {MESES[i]}
          </text>
        </g>
      ))}
      <polyline points={pontos} fill="none" stroke="#111d38" strokeWidth="2" />
      {c.meses.map((l, i) => (
        <circle key={l.mes} cx={esq + larg * i + larg / 2} cy={y(l.acumulado)} r="2.5" fill={l.acumulado > c.limite && c.limite ? '#d92d20' : '#111d38'} />
      ))}
    </svg>
  )
}

export function RelatorioMei({ empresas, ano, canceladas, onVoltar }: { empresas: EmpresaRel[]; ano: number; canceladas: Record<string, unknown>; onVoltar: () => void }) {
  const [marcadas, setMarcadas] = useState<Set<string>>(() => new Set(SECOES.filter((s) => s.padrao).map((s) => s.id)))
  const [obs, setObs] = useState('')
  const ver = (id: string) => marcadas.has(id)
  const uma = empresas.length === 1
  const titulo = uma ? nomeEmpresa(empresas[0]) : `${empresas.length} empresas acompanhadas`
  const atencao = empresas.filter((e) => e.calc.status.k >= 1).sort((a, b) => b.calc.p - a.calc.p)
  const totFat = r2(empresas.reduce((t, e) => t + e.calc.total, 0))

  function gerarPdf() {
    const t = document.title
    document.title = `Limite do MEI ${ano} - ${uma ? `${String(empresas[0].codigo).padStart(3, '0')} ${empresas[0].razao_social}` : 'Todas as empresas'}`
    window.print()
    document.title = t
  }

  const h3 = (t: string) => <h3 className="mb-2 text-sm font-bold text-asap-900 break-after-avoid">{t}</h3>

  return (
    <div className="min-h-screen bg-slate-100 pb-10 print:bg-white print:pb-0">
      <style>{`@media print {
        @page { size: A4 portrait; margin: 10mm 10mm 16mm; }
        .rodape-asap { position: fixed; bottom: 0; left: 0; right: 0; }
        .relatorio { padding-bottom: 10mm; }
      }`}</style>
      <div className="no-print sticky top-0 z-20 border-b border-slate-200 bg-white/95 px-3 py-3 shadow-sm backdrop-blur sm:px-6">
        <div className="mx-auto flex max-w-[210mm] flex-wrap items-center gap-3">
          <button className="btn-secondary btn-sm" onClick={onVoltar}>
            <ArrowLeft className="h-4 w-4" /> Voltar
          </button>
          <h2 className="text-base font-bold text-slate-800">Relatório do limite do MEI — {ano}</h2>
          <button className="btn-primary ml-auto" onClick={gerarPdf}>
            <FileDown className="h-4 w-4" /> Gerar PDF
          </button>
        </div>
        <div className="mx-auto mt-2 max-w-[210mm] space-y-2">
          <p className="text-xs text-slate-500">Escolha as seções e clique em Gerar PDF — na janela de impressão, selecione “Salvar como PDF” (A4 retrato).</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-slate-700">
            {SECOES.filter((s) => s.id !== 'geral' || !uma).map((s) => (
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

      <article className="relatorio mx-auto mt-5 max-w-[210mm] space-y-5 bg-white p-8 text-[0.75rem] leading-relaxed text-slate-800 shadow-lg ring-1 ring-slate-200 print:mt-0 print:max-w-none print:p-0 print:text-[9.5px] print:shadow-none print:ring-0">
        <header className="flex items-center justify-between gap-6 rounded-lg bg-asap-900 px-5 py-4 text-white">
          <div>
            <h1 className="text-lg font-extrabold">Acompanhamento do limite do MEI — {ano}</h1>
            <p className="text-sm font-semibold text-white/90">{titulo}</p>
            <p className="text-white/70">
              Limite anual de {ano}: {moeda(empresas[0]?.calc.anual ?? 0)} ({fonteLimite(ano)}) · Gerado em {new Date().toLocaleString('pt-BR')}
            </p>
          </div>
          <img src="/logo-asap.png" alt="ASAP Assessoria Contábil" className="h-10 w-auto" />
        </header>

        {!uma && ver('geral') && (
          <section className="relatorio-bloco space-y-3">
            <div className="grid grid-cols-4 gap-3">
              {[
                { r: 'Empresas acompanhadas', v: String(empresas.length) },
                { r: 'Faturamento somado', v: moeda(totFat) },
                { r: 'Em atenção ou perto', v: String(empresas.filter((e) => e.calc.status.k === 1 || e.calc.status.k === 2).length) },
                { r: 'Com excesso', v: String(empresas.filter((e) => e.calc.status.k >= 3).length) },
              ].map((c) => (
                <div key={c.r} className="rounded-lg border border-slate-200 p-2.5">
                  <p className="text-[0.6rem] font-semibold text-slate-500 uppercase">{c.r}</p>
                  <p className="mt-0.5 text-sm font-bold text-slate-900">{c.v}</p>
                </div>
              ))}
            </div>
            {h3('Quadro geral')}
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={thL}>Empresa</th>
                  <th className={th}>Limite</th>
                  <th className={th}>Faturamento</th>
                  <th className={th}>Falta</th>
                  <th className={th}>% usado</th>
                  <th className={th}>Projeção</th>
                  <th className={thL}>Situação</th>
                </tr>
              </thead>
              <tbody>
                {empresas.map((e) => (
                  <tr key={nomeEmpresa(e)}>
                    <td className={tdL}>
                      {nomeEmpresa(e)}
                      {e.calc.proporcional && <span className="text-slate-500"> · proporcional ({e.calc.mesesAtivos} meses)</span>}
                    </td>
                    <td className={td}>{moeda(e.calc.limite)}</td>
                    <td className={td}>{moeda(e.calc.total)}</td>
                    <td className={`${td} ${e.calc.saldo < 0 ? 'font-bold text-rose-700' : ''}`}>{moeda(e.calc.saldo)}</td>
                    <td className={td}>{pct(e.calc.p)}</td>
                    <td className={td}>{moeda(e.calc.projecao)}</td>
                    <td className={tdL}>
                      <Selo k={e.calc.status.k} t={e.calc.status.t} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {atencao.length > 0 && (
              <div>
                {h3('Pontos de atenção')}
                <ul className="list-disc space-y-1 pl-5">
                  {atencao.map((e) => {
                    const o = orientacao(e.calc, Number(e.inicio.slice(0, 4)) === ano && e.calc.inicioMes > 1)
                    return (
                      <li key={nomeEmpresa(e)}>
                        <b>{nomeEmpresa(e)}</b> — {o ? `${o.titulo}. ${o.texto}` : e.calc.status.t}
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}
          </section>
        )}

        {empresas.map((e, idx) => {
          const c = e.calc
          const o = orientacao(c, Number(e.inicio.slice(0, 4)) === ano && c.inicioMes > 1)
          const notas = notasDoAno(e, canceladas)
          return (
            <section key={nomeEmpresa(e)} className={`space-y-3 ${!uma && (idx > 0 || ver('geral')) ? 'relatorio-quebra' : ''}`}>
              <div className="relatorio-bloco space-y-3">
                <div className="flex items-start justify-between gap-4 border-b border-slate-300 pb-2">
                  <div>
                    <h2 className="text-base font-extrabold text-asap-900">{nomeEmpresa(e)}</h2>
                    <p className="text-slate-600">
                      CNPJ {fmtCnpj(e.cnpj) || '—'} · Início de atividade {br(e.inicio) || '—'}
                      {c.proporcional ? ` · Limite proporcional: ${c.mesesAtivos} meses × ${moeda(c.mensal)}` : ''}
                    </p>
                  </div>
                  <Selo k={c.status.k} t={c.status.t} />
                </div>
                <div className="grid grid-cols-5 gap-2">
                  {[
                    { r: `Limite de ${ano}`, v: moeda(c.limite) },
                    { r: 'Faturamento', v: moeda(c.total) },
                    { r: c.saldo < 0 ? 'Excesso' : 'Falta para o limite', v: moeda(Math.abs(c.saldo)) },
                    { r: '% usado', v: pct(c.p) },
                    { r: c.projecao !== null ? 'Projeção do ano' : 'Pode faturar por mês', v: moeda(c.projecao ?? c.porMes) },
                  ].map((k) => (
                    <div key={k.r} className="rounded-lg border border-slate-200 p-2">
                      <p className="text-[0.58rem] font-semibold text-slate-500 uppercase">{k.r}</p>
                      <p className="mt-0.5 text-[0.8rem] font-bold text-slate-900">{k.v}</p>
                    </div>
                  ))}
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full" style={{ width: `${Math.min(100, c.p * 100)}%`, background: COR_BARRA[c.status.k] }} />
                </div>
                {o && (
                  <div className={`rounded-lg p-2.5 ${c.status.k >= 3 ? 'bg-rose-50 text-rose-900' : 'bg-amber-50 text-amber-900'}`}>
                    <p className="font-bold">{o.titulo}</p>
                    <p>{o.texto}</p>
                    <p className="mt-0.5 text-[0.65rem] opacity-80">{o.base}</p>
                  </div>
                )}
                {c.porMes !== null && c.status.k < 3 && <p className="text-slate-600">Para não passar do limite, pode faturar em média até {moeda(c.porMes)} por mês até dezembro.</p>}
                {ver('grafico') && (
                  <div>
                    <GraficoMei c={c} />
                    <p className="text-[0.62rem] text-slate-500">Barras: faturamento do mês · Linha: acumulado no ano · Tracejado: limite.</p>
                  </div>
                )}
              </div>

              {ver('mensal') && (
                <div className="relatorio-bloco">
                  {h3('Detalhe mês a mês')}
                  <table className="w-full border-collapse">
                    <thead>
                      <tr>
                        <th className={thL}>Mês</th>
                        <th className={th}>Notas</th>
                        <th className={th}>Mercadorias</th>
                        <th className={th}>Serviços</th>
                        <th className={th}>Devoluções</th>
                        <th className={th}>Sem nota</th>
                        <th className={th}>Total do mês</th>
                        <th className={th}>Acumulado</th>
                        <th className={th}>Falta</th>
                        <th className={th}>% usado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.meses.map((l) => (
                        <tr key={l.mes} className={l.ativo ? '' : 'text-slate-400'}>
                          <td className={tdL}>
                            {MESES[l.mes - 1]}/{ano}
                            {!l.ativo && ' (antes do início)'}
                          </td>
                          <td className={td}>{l.qtd || ''}</td>
                          <td className={td}>{l.mercadorias ? moeda(l.mercadorias) : '—'}</td>
                          <td className={td}>{l.servicos ? moeda(l.servicos) : '—'}</td>
                          <td className={td}>{l.devolucoes ? moeda(-l.devolucoes) : '—'}</td>
                          <td className={td}>{l.semNota ? moeda(l.semNota) : '—'}</td>
                          <td className={`${td} font-semibold`}>{moeda(l.total)}</td>
                          <td className={td}>{moeda(l.acumulado)}</td>
                          <td className={`${td} ${l.saldo < 0 ? 'font-bold text-rose-700' : ''}`}>{moeda(l.saldo)}</td>
                          <td className={td}>{c.limite ? pct(l.acumulado / c.limite) : '—'}</td>
                        </tr>
                      ))}
                      <tr className="font-bold">
                        <td className={tdL}>Total</td>
                        <td className={td}>{c.meses.reduce((t, l) => t + l.qtd, 0)}</td>
                        <td className={td}>{moeda(r2(c.meses.reduce((t, l) => t + l.mercadorias, 0)))}</td>
                        <td className={td}>{moeda(r2(c.meses.reduce((t, l) => t + l.servicos, 0)))}</td>
                        <td className={td}>{moeda(-r2(c.meses.reduce((t, l) => t + l.devolucoes, 0)))}</td>
                        <td className={td}>{moeda(r2(c.meses.reduce((t, l) => t + l.semNota, 0)))}</td>
                        <td className={td}>{moeda(c.total)}</td>
                        <td className={td} />
                        <td className={td}>{moeda(c.saldo)}</td>
                        <td className={td}>{pct(c.p)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}

              {ver('notas') && notas.length > 0 && (
                <div>
                  {h3(`Notas consideradas (${notas.length})`)}
                  <table className="w-full border-collapse">
                    <thead>
                      <tr>
                        <th className={thL}>Data</th>
                        <th className={thL}>Tipo</th>
                        <th className={thL}>Número</th>
                        <th className={thL}>Destinatário / tomador</th>
                        <th className={thL}>CFOP</th>
                        <th className={th}>Valor</th>
                        <th className={thL}>Situação</th>
                      </tr>
                    </thead>
                    <tbody>
                      {notas.map((n) => (
                        <Fragment key={n.chave}>
                          <tr className={n.cancelada ? 'text-slate-400 line-through' : ''}>
                            <td className={tdL}>{br(n.d)}</td>
                            <td className={tdL}>{n.t === 'DEV' ? 'Devolução' : n.t}</td>
                            <td className={tdL}>{n.n}</td>
                            <td className={tdL}>{n.c ?? ''}</td>
                            <td className={tdL}>{n.cfop ?? ''}</td>
                            <td className={td}>{moeda(n.t === 'DEV' ? -n.v : n.v)}</td>
                            <td className={tdL}>{n.cancelada ? 'Cancelada' : n.t === 'DEV' ? 'Abate' : 'Considerada'}</td>
                          </tr>
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )
        })}

        {obs.trim() && (
          <section className="relatorio-bloco">
            {h3('Observações')}
            <p className="whitespace-pre-line">{obs}</p>
          </section>
        )}

        {ver('metodo') && (
          <section className="relatorio-bloco relatorio-quebra space-y-2">
            {h3('Metodologia')}
            <ol className="list-decimal space-y-1 pl-5">
              {METODO.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ol>
            {h3('Base legal')}
            <ul className="space-y-1">
              {BASE_LEGAL.map((b) => (
                <li key={b.sigla}>
                  <b>{b.sigla}</b> — {b.texto} <span className="text-slate-500">({b.url})</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <footer className="rodape-asap border-t border-slate-200 bg-white pt-1.5 text-center text-[0.65rem] text-slate-500">{RODAPE_ASAP}</footer>
      </article>
    </div>
  )
}
