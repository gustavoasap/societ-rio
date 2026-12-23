// Relatório da Antecipação de ICMS para PDF (janela de impressão → "Salvar como PDF", A4 paisagem).
// Feito para o cliente: resumo em destaque, explicação do cálculo em linguagem simples, tabela por NF e base legal.
import { Fragment, useState } from 'react'
import { ArrowLeft, FileDown } from 'lucide-react'
import { BASE_LEGAL, calcularItem, faixaPercentual, fmtNcm, frasePara, memoria, porNota, r2, totalizar, type Item, type ItemCalculado } from './calculo'
import { fmtCnpj, mesAno, nomeEmpresa, type EmpresaExp } from './exportar'

const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const pct = (v: number | null, d = 2) => (v === null ? '—' : `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })}%`)
const qtd = (v: number | null) => (v === null ? '—' : v.toLocaleString('pt-BR', { maximumFractionDigits: 4 }))
const th = 'border-b border-slate-300 px-1.5 py-1 text-right text-[0.6rem] font-semibold uppercase text-slate-600 align-bottom'
const thL = th.replace('text-right', 'text-left')
const td = 'border-b border-slate-100 px-1.5 py-0.5 text-right tabular-nums whitespace-nowrap align-top'
const tdL = 'border-b border-slate-100 px-1.5 py-0.5 text-left align-top'

type Props =
  | { modo: 'apuracao'; itens: Item[]; empresa: EmpresaExp; competencia: string; observacoes: string; onVoltar: () => void }
  | { modo: 'projecao'; itens: Item[]; titulo: string; cliente: string; observacoes: string; onVoltar: () => void }

export function RelatorioAntecipacao(props: Props) {
  const { itens, onVoltar } = props
  const apuracao = props.modo === 'apuracao'
  const [verMemoria, setVerMemoria] = useState(true)
  const [verLegal, setVerLegal] = useState(true)
  const [obs, setObs] = useState(props.observacoes)
  const calc = itens.map(calcularItem)
  const t = totalizar(calc)
  const notas = porNota(calc)
  const temSt = calc.some((c) => c.item.st)
  const faixa = faixaPercentual(calc)
  const exemplo = calc.find((c) => c.completo && c.item.st) ?? calc.find((c) => c.temPercentual && c.item.st) ?? calc.find((c) => c.completo) ?? calc.find((c) => c.temPercentual)
  const exemploSemSt = exemplo?.item.st ? (calc.find((c) => c.completo && !c.item.st) ?? calc.find((c) => c.temPercentual && !c.item.st)) : undefined
  const tituloDoc = apuracao ? 'Apuração da antecipação de ICMS' : 'Projeção da antecipação de ICMS'
  const sub = props.modo === 'apuracao' ? `Competência ${mesAno(props.competencia)}` : props.titulo || 'Simulação para cotação'

  function gerarPdf() {
    const titulo = document.title
    document.title =
      props.modo === 'apuracao'
        ? `Antecipacao ICMS - ${String(props.empresa.codigo).padStart(3, '0')} - ${mesAno(props.competencia).replace('/', '-')}`
        : `Projecao Antecipacao ICMS - ${(props.titulo || 'cotacao').replace(/[\\/:*?"<>|]/g, '-')}`
    window.print()
    document.title = titulo
  }

  const titulo = (s: string) => <h3 className="mb-2 text-sm font-bold text-asap-900 break-after-avoid">{s}</h3>

  return (
    <div className="min-h-screen bg-slate-100 pb-10 print:bg-white print:pb-0">
      <style>{`@media print { @page { size: A4 landscape; margin: 10mm; } }`}</style>
      <div className="no-print sticky top-0 z-20 border-b border-slate-200 bg-white/95 px-3 py-3 shadow-sm backdrop-blur sm:px-6">
        <div className="mx-auto flex max-w-[297mm] flex-wrap items-center gap-3">
          <button className="btn-secondary btn-sm" onClick={onVoltar}>
            <ArrowLeft className="h-4 w-4" /> Voltar
          </button>
          <h2 className="text-base font-bold text-slate-800">
            Relatório — {sub}
          </h2>
          <button className="btn-primary ml-auto" onClick={gerarPdf}>
            <FileDown className="h-4 w-4" /> Gerar PDF
          </button>
        </div>
        <div className="mx-auto mt-2 max-w-[297mm] space-y-2">
          <p className="text-xs text-slate-500">Clique em Gerar PDF — na janela de impressão, selecione “Salvar como PDF” (A4 paisagem).</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-slate-700">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input type="checkbox" checked={verMemoria} onChange={(e) => setVerMemoria(e.target.checked)} /> Como foi calculado (item a item)
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input type="checkbox" checked={verLegal} onChange={(e) => setVerLegal(e.target.checked)} /> Base legal
            </label>
          </div>
          <textarea className="input min-h-14 text-sm" placeholder="Observações para o cliente (saem no relatório)" value={obs} onChange={(e) => setObs(e.target.value)} />
        </div>
      </div>

      <article className="relatorio mx-auto mt-5 max-w-[297mm] space-y-6 bg-white p-8 text-[0.75rem] leading-relaxed text-slate-800 shadow-lg ring-1 ring-slate-200 print:mt-0 print:max-w-none print:p-0 print:text-[9px] print:shadow-none print:ring-0">
        <header className="flex items-start justify-between gap-6 border-b border-slate-300 pb-3">
          <div>
            <h1 className="text-lg font-extrabold text-asap-900">{tituloDoc}</h1>
            {props.modo === 'apuracao' ? (
              <>
                <p className="text-sm font-semibold">{nomeEmpresa(props.empresa)}</p>
                <p className="text-slate-600">
                  CNPJ {fmtCnpj(props.empresa.cnpj)} · Competência {mesAno(props.competencia)} · {t.notas} nota(s) fiscal(is), {t.itens} item(ns)
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-semibold">{props.titulo || 'Simulação para cotação'}</p>
                <p className="text-slate-600">
                  {props.cliente ? `${props.cliente} · ` : ''}Gerado em {new Date().toLocaleDateString('pt-BR')}
                </p>
              </>
            )}
          </div>
          <img src="/logo-asap.png" alt="ASAP Assessoria Contábil" className="h-10 w-auto rounded bg-asap-900 p-1.5" />
        </header>

        <section className="relatorio-bloco grid grid-cols-4 gap-3">
          {[
            { r: apuracao ? 'Valor das compras' : 'Valor da compra', v: moeda(t.valorTotal) },
            { r: 'ICMS já destacado pelo fornecedor', v: moeda(t.icmsInter) },
            apuracao || t.completos
              ? { r: apuracao ? 'Antecipação de ICMS a recolher' : 'Antecipação de ICMS estimada', v: moeda(t.antecipacao), forte: true }
              : { r: '% de antecipação', v: faixa ? (faixa.min === faixa.max ? pct(faixa.min) : `${pct(faixa.min)} a ${pct(faixa.max)}`) : '—', forte: true },
            apuracao
              ? { r: 'Peso sobre as compras', v: `${pct(t.percentualMedio)} — R$ ${(t.percentualMedio * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} a cada R$ 100,00` }
              : { r: 'Custo da compra com a antecipação', v: moeda(r2(t.valorTotal + t.antecipacao)) },
          ].map((c) => (
            <div key={c.r} className={`rounded-lg border p-2.5 ${c.forte ? 'border-brand-300 bg-brand-50' : 'border-slate-200'}`}>
              <p className="text-[0.62rem] font-semibold text-slate-500 uppercase">{c.r}</p>
              <p className={`mt-0.5 font-bold text-slate-900 ${c.forte ? 'text-base' : 'text-sm'}`}>{c.v}</p>
            </div>
          ))}
        </section>

        {obs.trim() && (
          <section className="relatorio-bloco rounded-lg bg-amber-50 p-3 whitespace-pre-line">
            <b>Observações: </b>
            {obs.trim()}
          </section>
        )}

        <section className="relatorio-bloco rounded-lg border border-slate-200 p-3">
          {titulo('Entenda o cálculo')}
          <p>
            Quando a empresa compra mercadoria de outro Estado, o fornecedor destaca o ICMS pela <b>alíquota interestadual</b> (4%, 7% ou 12%). O Estado de destino
            cobra a <b>diferença até a sua alíquota interna</b>: essa diferença é a antecipação do ICMS, paga em guia própria
            {apuracao ? ', além dos impostos normais do mês' : ', e deve entrar no custo da mercadoria na hora de comparar cotações'}.
          </p>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
            <li>
              <b>Sem substituição tributária:</b> antecipação = valor da mercadoria × (alíquota interna − alíquota interestadual).
            </li>
            {temSt && (
              <li>
                <b>Com substituição tributária (ST):</b> o Estado presume a margem de revenda (MVA). A MVA é ajustada para a alíquota interestadual —{' '}
                MVA ajustada = [(1 + MVA original) × (1 − alíq. interestadual) ÷ (1 − alíq. interna)] − 1 — e a antecipação = valor × (1 + MVA ajustada) × alíquota interna − valor × alíquota interestadual.
              </li>
            )}
            <li>
              <b>% de antecipação:</b> quanto se paga de ICMS a cada R$ 100,00 comprados (antecipação unitária ÷ valor unitário).
            </li>
          </ul>
          {exemplo && (
            <p className="mt-1.5 text-slate-700">
              <b>Exemplo{exemplo.item.produto ? ` (${exemplo.item.produto.slice(0, 60)})` : ''}:</b> {exemplo.completo ? (
                <>
                  {memoria(exemplo, true)} por unidade
                  {exemplo.item.quantidade && exemplo.item.quantidade !== 1 ? ` × ${qtd(exemplo.item.quantidade)} unidades = ${moeda(exemplo.antecipacaoTotal)}` : ''}.
                </>
              ) : (
                memoria(exemplo)
              )}
            </p>
          )}
          {exemploSemSt && (
            <p className="text-slate-700">
              <b>Exemplo sem ST:</b> {exemploSemSt.completo ? `${memoria(exemploSemSt, true)} por unidade.` : memoria(exemploSemSt)}
            </p>
          )}
        </section>

        {!apuracao && calc.some((c) => c.temPercentual) && (
          <section className="relatorio-bloco rounded-lg border border-slate-200 p-3">
            {titulo('Para considerar na compra')}
            <ul className="list-disc space-y-0.5 pl-5">
              {calc
                .filter((c) => c.temPercentual)
                .map((c) => (
                  <li key={c.item.id}>{frasePara(c)}</li>
                ))}
            </ul>
          </section>
        )}

        {apuracao ? (
          <section>
            {titulo('Cálculo por nota fiscal')}
            <TabelaItens notas={notas} apuracao />
          </section>
        ) : (
          <section>
            {titulo('Produtos cotados')}
            <TabelaItens notas={[{ nf: '', itens: calc, totais: t }]} apuracao={false} />
          </section>
        )}

        {verMemoria && (
          <section>
            {titulo('Como foi calculado — item a item')}
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  {apuracao && <th className={thL}>NF</th>}
                  <th className={thL}>Produto</th>
                  <th className={thL}>Conta (valor total do item)</th>
                </tr>
              </thead>
              <tbody>
                {calc.map((c) => (
                  <tr key={c.item.id} className="break-inside-avoid">
                    {apuracao && <td className={tdL}>{c.item.nf}</td>}
                    <td className={tdL}>{c.item.produto || fmtNcm(c.item.ncm) || '—'}</td>
                    <td className={tdL}>{memoria(c)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {!apuracao && (
          <p className="relatorio-bloco rounded-lg bg-slate-50 p-3 text-slate-600">
            Esta é uma simulação para apoiar a decisão de compra, com as alíquotas informadas. O valor definitivo é apurado com as notas fiscais de compra; confira com o fornecedor
            se o produto é importado (alíquota de 4%) e se está sujeito à substituição tributária.
          </p>
        )}

        {verLegal && (
          <section className="relatorio-bloco">
            {titulo('Base legal')}
            <table className="w-full border-collapse">
              <tbody>
                {BASE_LEGAL.map((b) => (
                  <tr key={b.sigla} className="break-inside-avoid">
                    <td className={`${tdL} w-[30%] font-semibold`}>{b.sigla}</td>
                    <td className={tdL}>
                      {b.texto} <span className="text-slate-400">{b.url}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        <footer className="border-t border-slate-200 pt-2 text-center text-[0.65rem] text-slate-500">ASAP Assessoria Contábil · {new Date().toLocaleString('pt-BR')}</footer>
      </article>
    </div>
  )
}

function TabelaItens({ notas, apuracao }: { notas: { nf: string; itens: ItemCalculado[]; totais: ReturnType<typeof totalizar> }[]; apuracao: boolean }) {
  const temSt = notas.some((g) => g.itens.some((c) => c.item.st))
  const geral = totalizar(notas.flatMap((g) => g.itens))
  const colsAntes = (apuracao ? 1 : 0) + 4
  return (
    <table className="w-full border-collapse">
      <thead>
        <tr>
          {apuracao && <th className={thL}>NF</th>}
          <th className={`${thL} whitespace-nowrap`}>Origem → destino</th>
          <th className={thL}>NCM</th>
          <th className={thL}>Produto</th>
          <th className={th}>Qtd.</th>
          <th className={th}>Valor unit.</th>
          <th className={th}>Valor total</th>
          {temSt && <th className={th}>ST · MVA orig. → ajust.</th>}
          <th className={th}>Alíq. inter.</th>
          {apuracao && <th className={th}>ICMS inter.</th>}
          <th className={th}>Alíq. interna</th>
          {apuracao && <th className={th}>ICMS interno</th>}
          <th className={th}>% antecip.</th>
          <th className={th}>Antecip. unit.</th>
          <th className={th}>Antecip. total</th>
          {!apuracao && <th className={th}>Custo unit. c/ antecip.</th>}
        </tr>
      </thead>
      <tbody>
        {notas.map((g) => (
          <Fragment key={g.nf}>
            {g.itens.map((c) => (
              <tr key={c.item.id} className={`break-inside-avoid ${c.completo || (!apuracao && c.temPercentual) ? '' : 'text-slate-400'}`}>
                {apuracao && <td className={tdL}>{c.item.nf}</td>}
                <td className={`${tdL} whitespace-nowrap`}>
                  {c.item.ufOrigem} → {c.item.ufDestino}
                </td>
                <td className={`${tdL} whitespace-nowrap`}>{fmtNcm(c.item.ncm)}</td>
                <td className={`${tdL} min-w-[12rem]`}>{c.item.produto}</td>
                <td className={td}>{qtd(c.item.quantidade)}</td>
                <td className={td}>{c.item.valorUnit === null ? '—' : moeda(c.item.valorUnit)}</td>
                <td className={td}>{c.item.valorUnit !== null && c.item.quantidade !== null ? moeda(c.valorTotal) : '—'}</td>
                {temSt && <td className={td}>{c.item.st ? `${pct(c.item.mva)} → ${pct(c.mvaAjustada)}` : 'Não'}</td>}
                <td className={td}>{pct(c.item.aliqInter, 0)}</td>
                {apuracao && <td className={td}>{moeda(c.icmsInterTotal)}</td>}
                <td className={td}>{pct(c.item.aliqInterna)}</td>
                {apuracao && <td className={td}>{moeda(c.icmsInternoTotal)}</td>}
                <td className={`${td} font-semibold`}>{c.temPercentual ? pct(c.percentual) : '—'}</td>
                <td className={td}>{c.temUnitario ? moeda(c.antecipacaoUnit) : '—'}</td>
                <td className={`${td} font-semibold`}>{c.completo ? moeda(c.antecipacaoTotal) : c.temPercentual ? '—' : `falta ${c.pendencias.join(', ')}`}</td>
                {!apuracao && <td className={td}>{c.temUnitario ? moeda((c.item.valorUnit ?? 0) + c.antecipacaoUnit) : '—'}</td>}
              </tr>
            ))}
            {apuracao && notas.length > 1 && (
              <tr className="bg-slate-50 font-semibold">
                <td className={tdL} colSpan={colsAntes + 1}>
                  Subtotal NF {g.nf}
                </td>
                <td className={td}>{moeda(g.totais.valorTotal)}</td>
                {temSt && <td className={td} />}
                <td className={td} />
                <td className={td}>{moeda(g.totais.icmsInter)}</td>
                <td className={td} />
                <td className={td}>{moeda(g.totais.icmsInterno)}</td>
                <td className={td} colSpan={2} />
                <td className={td}>{moeda(g.totais.antecipacao)}</td>
              </tr>
            )}
          </Fragment>
        ))}
        <tr className="font-bold">
          <td className={tdL} colSpan={colsAntes + 1}>
            Total
          </td>
          <td className={td}>{moeda(geral.valorTotal)}</td>
          {temSt && <td className={td} />}
          <td className={td} />
          {apuracao && <td className={td}>{moeda(geral.icmsInter)}</td>}
          <td className={td} />
          {apuracao && <td className={td}>{moeda(geral.icmsInterno)}</td>}
          <td className={td}>{geral.completos && geral.completos === notas.reduce((n, g) => n + g.itens.filter((c) => c.temPercentual).length, 0) ? pct(geral.percentualMedio) : ''}</td>
          <td className={td} />
          <td className={td}>{moeda(geral.antecipacao)}</td>
          {!apuracao && <td className={td} />}
        </tr>
      </tbody>
    </table>
  )
}
