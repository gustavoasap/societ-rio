// Relatório da projeção do Simples Nacional para PDF (janela de impressão → "Salvar como PDF", A4 paisagem).
import { Fragment, useState } from 'react'
import { ArrowLeft, FileDown } from 'lucide-react'
import { ANEXOS_SIMPLES, type Anexo, type TributoDas } from '../../tributario/engine/tabelas'
import { BASE_LEGAL, CURTO_ANEXO, NOME_ANEXO, NOME_REGRA, memoriaRbt12, r2, type Dados, type LinhaMes } from './calculo'
import { mesAno, type EmpresaExp } from './exportar'

const SECOES = [
  { id: 'resumo', label: 'Resumo mês a mês', padrao: true },
  { id: 'detalhe', label: 'Detalhe por atividade', padrao: true },
  { id: 'partilha', label: 'Partilha dos tributos', padrao: false },
  { id: 'memoria', label: 'Memória de cálculo da RBT12', padrao: true },
  { id: 'tabelas', label: 'Tabelas dos anexos', padrao: true },
  { id: 'base', label: 'Base legal', padrao: true },
] as const

const TRIBUTOS: TributoDas[] = ['IRPJ', 'CSLL', 'COFINS', 'PIS', 'CPP', 'ICMS', 'IPI', 'ISS']
const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const pct = (v: number | null, d = 4) => (v === null ? '—' : `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })}%`)
const br = (iso: string) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '')
const fmtCnpj = (c: string | null) => (c && c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : (c ?? ''))
const th = 'border-b border-slate-300 px-1.5 py-1 text-right text-[0.62rem] font-semibold uppercase text-slate-600'
const thL = th.replace('text-right', 'text-left')
const td = 'border-b border-slate-100 px-1.5 py-0.5 text-right tabular-nums whitespace-nowrap align-top'
const tdL = 'border-b border-slate-100 px-1.5 py-0.5 text-left align-top'

export function RelatorioProjecao({ dados, linhas, empresa, onVoltar }: { dados: Dados; linhas: LinhaMes[]; empresa: EmpresaExp; onVoltar: () => void }) {
  const [marcadas, setMarcadas] = useState<Set<string>>(() => new Set(SECOES.filter((s) => s.padrao).map((s) => s.id)))
  const [obs, setObs] = useState('')
  const ver = (id: string) => marcadas.has(id)
  const hoje = new Date().toISOString().slice(0, 7)
  const temFatorR = dados.atividades.some((a) => a.anexo === 'III_V')
  const comReceita = linhas.filter((l) => l.informado)
  const ultima = comReceita[comReceita.length - 1]
  const proxima = linhas.find((l) => ultima && l.mes === ultima.mes + 1)
  const totReceita = r2(linhas.reduce((t, l) => t + l.receita, 0))
  const totImposto = r2(linhas.reduce((t, l) => t + l.imposto, 0))
  const anexosUsados = [...new Set(linhas.flatMap((l) => l.atividades.map((a) => a.anexoAplicado)))] as Anexo[]
  const periodo = linhas.length ? `${mesAno(linhas[0].competencia)} a ${mesAno(linhas[linhas.length - 1].competencia)}` : ''

  function gerarPdf() {
    const t = document.title
    document.title = `Projecao Simples Nacional - ${String(empresa.codigo).padStart(3, '0')} - ${periodo.replace(/\//g, '-')}`
    window.print()
    document.title = t
  }

  const titulo = (t: string) => <h3 className="mb-2 text-sm font-bold text-asap-900 break-after-avoid">{t}</h3>

  return (
    <div className="min-h-screen bg-slate-100 pb-10 print:bg-white print:pb-0">
      <style>{`@media print { @page { size: A4 landscape; margin: 10mm; } }`}</style>
      <div className="no-print sticky top-0 z-20 border-b border-slate-200 bg-white/95 px-3 py-3 shadow-sm backdrop-blur sm:px-6">
        <div className="mx-auto flex max-w-[297mm] flex-wrap items-center gap-3">
          <button className="btn-secondary btn-sm" onClick={onVoltar}>
            <ArrowLeft className="h-4 w-4" /> Voltar à projeção
          </button>
          <h2 className="text-base font-bold text-slate-800">Relatório — {periodo}</h2>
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
            <h1 className="text-lg font-extrabold text-asap-900">Projeção de alíquota — Simples Nacional</h1>
            <p className="text-sm font-semibold">
              {String(empresa.codigo).padStart(3, '0')} - {empresa.razao_social}
            </p>
            <p className="text-slate-600">
              CNPJ {fmtCnpj(empresa.cnpj)} · Início de atividade {br(dados.inicio)} · Período {periodo}
            </p>
            <p className="text-slate-600">Atividades: {dados.atividades.map((a) => `${a.descricao} (${NOME_ANEXO[a.anexo]})`).join('; ')}</p>
          </div>
          <img src="/logo-asap.png" alt="ASAP Assessoria Contábil" className="h-10 w-auto rounded bg-asap-900 p-1.5" />
        </header>

        <section className="relatorio-bloco grid grid-cols-4 gap-3">
          {[
            { r: 'Faturamento no período', v: moeda(totReceita) },
            { r: 'Imposto (DAS) no período', v: moeda(totImposto) },
            { r: ultima ? `RBT12 de ${mesAno(ultima.competencia)}` : 'RBT12', v: ultima ? moeda(ultima.rbt12) : '—' },
            {
              r: proxima ? `Alíquota projetada de ${mesAno(proxima.competencia)}` : 'Alíquota projetada',
              v: proxima ? proxima.atividades.map((a) => `${CURTO_ANEXO[a.anexoAplicado]}: ${pct(a.efetiva)}`).join(' · ') : '—',
            },
          ].map((c) => (
            <div key={c.r} className="rounded-lg border border-slate-200 p-2.5">
              <p className="text-[0.62rem] font-semibold text-slate-500 uppercase">{c.r}</p>
              <p className="mt-0.5 text-sm font-bold text-slate-900">{c.v}</p>
            </div>
          ))}
        </section>

        {ver('resumo') && (
          <section className="relatorio-bloco">
            {titulo('Resumo mês a mês')}
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={thL}>Competência</th>
                  <th className={th}>Mês</th>
                  <th className={thL}>Regra da RBT12</th>
                  <th className={th}>Faturamento</th>
                  <th className={th}>RBT12</th>
                  {temFatorR && <th className={th}>Folha 12m</th>}
                  {temFatorR && <th className={th}>Fator R</th>}
                  {dados.atividades.map((a) => (
                    <th key={a.id} className={th}>
                      {a.descricao}
                      <br />
                      <span className="font-normal normal-case">faixa · alíq. efetiva</span>
                    </th>
                  ))}
                  <th className={th}>Imposto</th>
                  <th className={th}>Alíq. média</th>
                </tr>
              </thead>
              <tbody>
                {linhas.map((l) => (
                  <tr key={l.competencia} className={l.informado ? '' : 'text-slate-400'}>
                    <td className={tdL}>{mesAno(l.competencia)}</td>
                    <td className={td}>{l.mes}º</td>
                    <td className={tdL}>{NOME_REGRA[l.regra]}</td>
                    <td className={td}>{l.informado ? moeda(l.receita) : l.competencia > hoje ? 'projeção' : 'sem faturamento'}</td>
                    <td className={td}>{moeda(l.rbt12)}</td>
                    {temFatorR && <td className={td}>{moeda(l.folha12 ?? 0)}</td>}
                    {temFatorR && <td className={td}>{pct(l.fatorR, 2)}</td>}
                    {l.atividades.map((a) => (
                      <td key={a.atividade.id} className={td}>
                        {a.atividade.anexo === 'III_V' ? `${CURTO_ANEXO[a.anexoAplicado]} · ` : ''}
                        {a.faixa}ª · {pct(a.efetiva)}
                      </td>
                    ))}
                    <td className={`${td} font-semibold`}>{moeda(l.imposto)}</td>
                    <td className={td}>{l.receita ? pct(l.aliquotaMedia) : '—'}</td>
                  </tr>
                ))}
                <tr className="font-bold">
                  <td className={tdL} colSpan={3}>
                    Total
                  </td>
                  <td className={td}>{moeda(totReceita)}</td>
                  <td className={td} colSpan={1 + (temFatorR ? 2 : 0) + dados.atividades.length} />
                  <td className={td}>{moeda(totImposto)}</td>
                  <td className={td}>{totReceita ? pct(totImposto / totReceita) : '—'}</td>
                </tr>
              </tbody>
            </table>
          </section>
        )}

        {ver('detalhe') && (
          <section>
            {titulo('Detalhe por atividade')}
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={thL}>Competência</th>
                  <th className={thL}>Atividade</th>
                  <th className={thL}>Anexo</th>
                  <th className={th}>Receita</th>
                  <th className={th}>RBT12</th>
                  <th className={th}>Faixa</th>
                  <th className={th}>Alíq. nominal</th>
                  <th className={th}>Parcela a deduzir</th>
                  <th className={th}>Alíq. efetiva</th>
                  <th className={th}>Imposto</th>
                </tr>
              </thead>
              <tbody>
                {linhas.map((l) => (
                  <Fragment key={l.competencia}>
                    {l.atividades.map((a, i) => (
                      <tr key={a.atividade.id} className={i === l.atividades.length - 1 ? 'border-b border-slate-300' : ''}>
                        <td className={tdL}>{i === 0 ? mesAno(l.competencia) : ''}</td>
                        <td className={tdL}>{a.atividade.descricao}</td>
                        <td className={tdL}>
                          {CURTO_ANEXO[a.anexoAplicado]}
                          {a.atividade.anexo === 'III_V' ? ' (Fator R)' : ''}
                        </td>
                        <td className={td}>{moeda(a.receita)}</td>
                        <td className={td}>{moeda(l.rbt12)}</td>
                        <td className={td}>{a.faixa}ª</td>
                        <td className={td}>{pct(a.nominal, 2)}</td>
                        <td className={td}>{moeda(a.deduzir)}</td>
                        <td className={td}>{pct(a.efetiva)}</td>
                        <td className={td}>{moeda(a.imposto)}</td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {ver('partilha') && (
          <section>
            {titulo('Partilha dos tributos no DAS')}
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={thL}>Competência</th>
                  <th className={thL}>Atividade</th>
                  {TRIBUTOS.map((t) => (
                    <th key={t} className={th}>
                      {t}
                    </th>
                  ))}
                  <th className={th}>Total</th>
                </tr>
              </thead>
              <tbody>
                {linhas
                  .filter((l) => l.imposto)
                  .flatMap((l) =>
                    l.atividades
                      .filter((a) => a.imposto)
                      .map((a) => (
                        <tr key={`${l.competencia}-${a.atividade.id}`}>
                          <td className={tdL}>{mesAno(l.competencia)}</td>
                          <td className={tdL}>{a.atividade.descricao}</td>
                          {TRIBUTOS.map((t) => (
                            <td key={t} className={td}>
                              {a.tributos[t] ? moeda(a.tributos[t]!) : '—'}
                            </td>
                          ))}
                          <td className={`${td} font-semibold`}>{moeda(a.imposto)}</td>
                        </tr>
                      )),
                  )}
              </tbody>
            </table>
            <p className="mt-1 text-[0.65rem] text-slate-500">Percentuais de partilha dos Anexos da LC 123/2006 (redação da LC 155/2016), com o ISS limitado a 5% da receita.</p>
          </section>
        )}

        {ver('memoria') && (
          <section className="relatorio-bloco">
            {titulo('Memória de cálculo da RBT12')}
            <ul className="space-y-0.5">
              {linhas.map((l) => (
                <li key={l.competencia}>
                  <b>{mesAno(l.competencia)}</b> — {memoriaRbt12(l)}
                  {l.alertas.length > 0 && <span className="text-amber-700"> · {l.alertas.join(' ')}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}

        {ver('tabelas') && (
          <section className="relatorio-bloco">
            {titulo('Tabelas dos anexos utilizados')}
            <div className="grid grid-cols-2 gap-4">
              {(anexosUsados.length ? anexosUsados : (['I'] as Anexo[])).map((an) => (
                <table key={an} className="w-full border-collapse">
                  <thead>
                    <tr>
                      <th className={thL} colSpan={4}>
                        {ANEXOS_SIMPLES[an].nome}
                      </th>
                    </tr>
                    <tr>
                      <th className={thL}>Faixa</th>
                      <th className={th}>RBT12 até</th>
                      <th className={th}>Alíq. nominal</th>
                      <th className={th}>Parcela a deduzir</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ANEXOS_SIMPLES[an].faixas.map((f, i) => (
                      <tr key={i}>
                        <td className={tdL}>{i + 1}ª</td>
                        <td className={td}>{moeda(f.ate)}</td>
                        <td className={td}>{pct(f.nominal, 2)}</td>
                        <td className={td}>{moeda(f.deduzir)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ))}
            </div>
          </section>
        )}

        {obs.trim() && (
          <section className="relatorio-bloco">
            {titulo('Observações')}
            <p className="whitespace-pre-line">{obs}</p>
          </section>
        )}

        {ver('base') && (
          <section className="relatorio-bloco">
            {titulo('Base legal')}
            <ul className="space-y-1">
              {BASE_LEGAL.map((b) => (
                <li key={b.sigla}>
                  <b>{b.sigla}</b> — {b.texto} <span className="text-slate-500">({b.url})</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <footer className="border-t border-slate-200 pt-2 text-[0.65rem] text-slate-500">
          ASAP Assessoria Contábil · Projeção gerada em {new Date().toLocaleString('pt-BR')}. Nos meses sem faturamento informado, a alíquota é a projetada a partir dos meses anteriores.
        </footer>
      </article>
    </div>
  )
}
