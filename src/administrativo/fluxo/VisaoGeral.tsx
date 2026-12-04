import { useState } from 'react'
import { AlertOctagon, AlertTriangle, BookOpen, CheckCircle2, Info, Landmark, PiggyBank, ShieldCheck, TrendingUp, UserPlus, Wallet } from 'lucide-react'
import { BarrasAgrupadas, Legenda } from '../../tributario/components/graficos'
import { BASE_LEGAL, rotuloMes, type Analise, type DadosFluxo } from './calculo'
import { COR_NIVEL, Kpi, Painel, PontoConta, Semaforo, Valor, dataBR, moeda, moedaCurta } from './componentes'
import type { SaldoConferido } from './dados'

const SERIES = [
  { id: 'entradas', label: 'Entradas', cor: '#10b981' },
  { id: 'saidas', label: 'Saídas', cor: '#f43f5e' },
  { id: 'livre', label: 'Caixa livre no fim do mês', cor: '#3a66ff' },
]

export function VisaoGeral({
  dados,
  analise,
  saldosConferidos,
  onVerConta,
  onConferir,
  onContas,
}: {
  dados: DadosFluxo
  analise: Analise
  saldosConferidos: SaldoConferido[]
  onVerConta: (id: string) => void
  onConferir: (id: string) => void
  onContas: () => void
}) {
  const [verLeis, setVerLeis] = useState(false)
  const a = analise
  const cor = COR_NIVEL[a.nivel]
  const semSaldo = !dados.contas.some((c) => c.data_saldo_inicial)
  const resumo =
    a.nivel === 'ok'
      ? 'O caixa cobre as contas com folga e o resultado projetado é positivo.'
      : a.nivel === 'atencao'
        ? 'A empresa paga as contas, mas com pouca folga em algum ponto. Veja os pontos de atenção antes de assumir novos compromissos.'
        : 'Há risco de faltar caixa ou o resultado está negativo. Resolva os pontos críticos antes de contratar, investir ou distribuir lucros.'

  return (
    <div className="space-y-5">
      {semSaldo && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
          <span>
            <b>Primeiro passo:</b> informe o saldo de cada conta numa data (o saldo do extrato). A partir daí, tudo que entra e sai é somado.
          </span>
          <button className="btn-primary btn-sm" onClick={onContas}>
            Informar saldos
          </button>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,320px)_1fr]">
        <div className={`rounded-2xl p-5 ring-1 ${cor.pill}`}>
          <div className="flex items-center gap-2 text-sm font-bold">
            <ShieldCheck className="h-5 w-5" />
            Saúde financeira
          </div>
          <div className="mt-3 flex items-end gap-2">
            <span className="text-5xl font-extrabold tabular-nums">{a.nota}</span>
            <span className="pb-1.5 text-sm font-semibold">/ 100 · {cor.rotulo}</span>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/70">
            <div className={`h-full rounded-full ${cor.ponto}`} style={{ width: `${a.nota}%` }} />
          </div>
          <p className="mt-3 text-sm">{resumo}</p>
        </div>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Kpi icone={Landmark} rotulo="Saldo nas contas" valor={moeda(a.saldoTotal)} detalhe={`${dados.contas.filter((c) => c.ativo).length} contas ativas`} />
          <Kpi icone={Wallet} rotulo="Cauções de clientes" valor={moeda(a.comprometido)} cor="text-slate-600" detalhe="Aguardando taxa/certificado: não é da ASAP" />
          <Kpi icone={PiggyBank} rotulo="Caixa livre" valor={moeda(a.caixaLivre)} cor={a.caixaLivre < 0 ? 'text-rose-600' : 'text-brand-700'} detalhe={`Reserva mínima: ${moeda(a.reservaMinima)}`} />
          <Kpi
            icone={ShieldCheck}
            rotulo="Meses de fôlego"
            valor={a.mesesFolego === null ? '—' : a.mesesFolego.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}
            cor={COR_NIVEL[a.indicadores.find((i) => i.id === 'folego')?.nivel ?? 'ok'].texto}
            detalhe={`Meta: ${dados.config.reserva_meses} meses de custo`}
          />
          <Kpi icone={TrendingUp} rotulo="Receita mensal média" valor={moeda(a.receitaMensal)} detalhe="Próximos 6 meses (operacional)" />
          <Kpi rotulo="Custo mensal médio" valor={moeda(a.custoMensal)} detalhe={`Fixo: ${moeda(a.custoFixoMensal)}`} />
          <Kpi rotulo="Resultado mensal médio" valor={<Valor v={a.resultadoMensal} />} detalhe={a.margem === null ? undefined : `Margem de ${(a.margem * 100).toFixed(1)}%`} />
          <Kpi
            icone={UserPlus}
            rotulo="Cabe contratar (CLT)"
            valor={a.salarioMaximoClt > 0 ? `até ${moedaCurta(a.salarioMaximoClt)}` : 'Não'}
            cor={a.salarioMaximoClt > 0 ? 'text-emerald-700' : 'text-rose-600'}
            detalhe={a.salarioMaximoClt > 0 ? `de salário · mantendo a reserva: ${a.salarioMaximoCltReserva > 0 ? `até ${moedaCurta(a.salarioMaximoCltReserva)}` : 'não'}` : 'O caixa livre não comporta um novo salário'}
          />
        </div>
      </div>

      <Painel titulo="Contas">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {dados.contas
            .filter((c) => c.ativo)
            .map((c) => {
              const s = a.saldoPorConta.get(c.id) ?? 0
              const conf = [...saldosConferidos].reverse().find((x) => x.conta_id === c.id)
              return (
                <div key={c.id} className="rounded-2xl bg-slate-50/70 p-4 ring-1 ring-slate-200">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
                    <PontoConta conta={c} />
                    {c.nome}
                    <span className="ml-auto rounded-md bg-white px-1.5 py-0.5 text-[0.6875rem] font-semibold text-slate-500 ring-1 ring-slate-200">
                      {c.finalidade === 'administrativa' ? 'Administrativa' : 'Operacional'}
                    </span>
                  </div>
                  <div className="mt-2 text-xl font-extrabold tabular-nums">
                    <Valor v={s} className="text-slate-900" />
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    {c.data_saldo_inicial ? `Saldo inicial em ${dataBR(c.data_saldo_inicial)}` : 'Sem saldo inicial'}
                    {conf ? ` · conferido em ${dataBR(conf.data)}` : ''}
                  </div>
                  {c.id === dados.config.conta_caucao_id && a.comprometido > 0 && (
                    <div className="mt-1 text-xs text-slate-500">
                      {moeda(a.comprometido)} são de clientes · livre: {moeda(s - a.comprometido)}
                    </div>
                  )}
                  <div className="mt-3 flex gap-2">
                    <button className="btn-secondary btn-sm" onClick={() => onVerConta(c.id)}>
                      Ver fluxo
                    </button>
                    <button className="btn-ghost btn-sm" onClick={() => onConferir(c.id)}>
                      Conferir com extrato
                    </button>
                  </div>
                </div>
              )
            })}
        </div>
      </Painel>

      <div className="grid gap-4 xl:grid-cols-[1fr_minmax(0,420px)]">
        <Painel titulo="Próximos meses (cenário escolhido)" acoes={<Legenda series={SERIES} />}>
          <BarrasAgrupadas
            grupos={a.projecao.map((l) => ({
              rotulo: rotuloMes(l.periodo),
              valores: { entradas: l.entradas, saidas: l.saidas, livre: Math.max(0, l.saldoFinal - a.comprometido) },
              extra: { livre: l.saldoFinal - a.comprometido < 0 ? `Negativo: ${moeda(l.saldoFinal - a.comprometido)}` : '' },
            }))}
            series={SERIES}
            formatar={moeda}
            destaque={(g, s) => s === 'livre' && a.projecao[g].saldoFinal - a.comprometido < a.reservaMinima}
          />
          <p className="mt-2 text-xs text-slate-500">O ponto preto marca os meses em que o caixa livre fica abaixo da reserva mínima.</p>
        </Painel>
        <Painel titulo={`Pontos de atenção (${a.alertas.length})`}>
          {a.alertas.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              Nenhum ponto de atenção.
            </p>
          ) : (
            <ul className="space-y-2">
              {a.alertas.map((al, i) => {
                const I = al.nivel === 'critico' ? AlertOctagon : al.nivel === 'atencao' ? AlertTriangle : Info
                const c = al.nivel === 'critico' ? 'text-rose-600' : al.nivel === 'atencao' ? 'text-amber-600' : 'text-sky-600'
                return (
                  <li key={i} className="flex gap-2 text-sm text-slate-700">
                    <I className={`mt-0.5 h-4 w-4 shrink-0 ${c}`} />
                    {al.texto}
                  </li>
                )
              })}
            </ul>
          )}
        </Painel>
      </div>

      <Painel titulo="Indicadores">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {a.indicadores.map((i) => (
            <div key={i.id} className="rounded-xl p-3 ring-1 ring-slate-200">
              <div className="flex items-start justify-between gap-2">
                <span className="text-sm font-semibold text-slate-600">{i.nome}</span>
                <Semaforo nivel={i.nivel} />
              </div>
              <div className="mt-1 text-lg font-extrabold tabular-nums text-slate-900">{i.valor}</div>
              <p className="mt-1 text-xs text-slate-500">{i.explicacao}</p>
            </div>
          ))}
        </div>
      </Painel>

      <Painel
        titulo={
          <span className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-brand-600" />
            Legislação usada nos cálculos
          </span>
        }
        acoes={
          <button className="btn-ghost btn-sm" onClick={() => setVerLeis((x) => !x)}>
            {verLeis ? 'Ocultar' : 'Mostrar'}
          </button>
        }
      >
        {verLeis ? (
          <ul className="space-y-2 text-sm">
            {BASE_LEGAL.map((l) => (
              <li key={l.sigla}>
                <a href={l.url} target="_blank" rel="noreferrer" className="font-semibold text-brand-700 hover:underline">
                  {l.sigla}
                </a>
                <span className="text-slate-600"> — {l.texto}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-slate-500">DAS (Simples Nacional, Anexo III), ISS fixo, encargos da contratação CLT e retenção de IR sobre lucros distribuídos.</p>
        )}
      </Painel>
    </div>
  )
}
