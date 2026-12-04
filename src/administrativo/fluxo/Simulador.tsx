import { useMemo, useState } from 'react'
import { Pencil, Plus } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { lerNumeroBR } from '../../lib/format'
import { BarrasAgrupadas, Legenda } from '../../tributario/components/graficos'
import { TIPOS_SIMULACAO, custoClt, mesDe, projetar, r2, rotuloMes, somarMes, type Analise, type Cenario, type DadosFluxo, type Simulacao } from './calculo'
import { Painel, Valor, moeda, moedaCurta } from './componentes'
import { CampoValor } from './Modais'

const SERIES = [
  { id: 'sem', label: 'Caixa livre sem as simulações', cor: '#94a3b8' },
  { id: 'com', label: 'Com as simulações marcadas', cor: '#3a66ff' },
]

export function Simulador({
  dados,
  analise,
  cenario,
  onEditar,
  onChanged,
}: {
  dados: DadosFluxo
  analise: Analise
  cenario: Cenario
  onEditar: (s: Partial<Simulacao>) => void
  onChanged: () => void
}) {
  const [salario, setSalario] = useState('')
  const [beneficios, setBeneficios] = useState('')
  const atual = mesDe(dados.hoje)
  const ate = somarMes(atual, Math.max(3, dados.config.horizonte_meses) - 1)
  const ativas = dados.simulacoes.filter((s) => s.ativa)
  const comp = analise.comprometido

  const [sem, com] = useMemo(
    () => [projetar(dados, { de: atual, ate, cenario }), projetar(dados, { de: atual, ate, cenario, simulacoes: ativas })],
    [dados, atual, ate, cenario, ativas],
  )
  const piorSem = Math.min(...sem.map((l) => l.saldoFinal - comp))
  const piorCom = Math.min(...com.map((l) => l.saldoFinal - comp))
  const negativoCom = com.find((l) => l.saldoFinal - comp < 0)
  const abaixoReserva = com.find((l) => l.saldoFinal - comp < analise.reservaMinima)
  const clt = custoClt(lerNumeroBR(salario) ?? 0, lerNumeroBR(beneficios) ?? 0, dados.config.anexo)

  async function alternar(s: Simulacao) {
    await supabase.from('fc_simulacoes').update({ ativa: !s.ativa }).eq('id', s.id)
    onChanged()
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,420px)_1fr]">
        <Painel
          titulo="Simulações"
          acoes={
            <button className="btn-primary btn-sm" onClick={() => onEditar({})}>
              <Plus className="h-3.5 w-3.5" />
              Nova
            </button>
          }
        >
          {dados.simulacoes.length === 0 ? (
            <p className="text-sm text-slate-500">
              Crie uma simulação para ver o efeito no caixa antes de decidir: <b>contratar</b> alguém, uma <b>nova despesa</b>, um <b>aporte</b>, uma <b>retirada</b> ou um{' '}
              <b>pagamento</b> grande.
            </p>
          ) : (
            <ul className="space-y-2">
              {dados.simulacoes.map((s) => (
                <li key={s.id} className="flex items-start gap-3 rounded-xl p-3 ring-1 ring-slate-200">
                  <input type="checkbox" className="mt-1" checked={s.ativa} onChange={() => alternar(s)} title="Incluir na projeção" />
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-800">{s.nome}</div>
                    <ul className="mt-1 text-xs text-slate-500">
                      {s.itens.map((i) => {
                        const t = TIPOS_SIMULACAO.find((x) => x.value === i.tipo)
                        const v = i.tipo === 'contratacao_clt' ? custoClt(i.valor, i.beneficios ?? 0, dados.config.anexo).total : i.valor
                        return (
                          <li key={i.id}>
                            {t?.label}: {i.descricao ? `${i.descricao} · ` : ''}
                            {moeda(v)}
                            {t?.recorrente ? '/mês' : ''} a partir de {rotuloMes(i.inicio)}
                            {t?.recorrente && i.meses ? ` por ${i.meses} meses` : ''}
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                  <button className="icon-btn" onClick={() => onEditar(s)} aria-label="Editar simulação" title="Editar">
                    <Pencil className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Painel>

        <Painel titulo="Efeito no caixa livre" acoes={<Legenda series={SERIES} />}>
          <BarrasAgrupadas
            grupos={sem.map((l, i) => ({
              rotulo: rotuloMes(l.periodo),
              valores: { sem: Math.max(0, l.saldoFinal - comp), com: Math.max(0, com[i].saldoFinal - comp) },
              extra: { com: com[i].saldoFinal - comp < 0 ? `Negativo: ${moeda(com[i].saldoFinal - comp)}` : '' },
            }))}
            series={SERIES}
            formatar={moeda}
            destaque={(g, s) => s === 'com' && com[g].saldoFinal - comp < analise.reservaMinima}
          />
          <div className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
            <div className="rounded-xl bg-slate-50 p-3">
              <div className="text-xs text-slate-500">Pior mês sem simulações</div>
              <Valor v={r2(piorSem)} className="font-bold" />
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <div className="text-xs text-slate-500">Pior mês com as marcadas ({ativas.length})</div>
              <Valor v={r2(piorCom)} className="font-bold" />
            </div>
            <div className={`rounded-xl p-3 ${negativoCom ? 'bg-rose-50 text-rose-800' : abaixoReserva ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-800'}`}>
              <div className="text-xs">Veredito</div>
              <b>
                {!ativas.length
                  ? 'Marque uma simulação'
                  : negativoCom
                    ? `Não cabe: falta caixa em ${rotuloMes(negativoCom.periodo)}`
                    : abaixoReserva
                      ? `Cabe, mas fura a reserva em ${rotuloMes(abaixoReserva.periodo)}`
                      : 'Cabe, mantendo a reserva'}
              </b>
            </div>
          </div>
        </Painel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Painel titulo="Quanto custa contratar (CLT, Simples Anexo III)">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Salário</span>
              <CampoValor value={salario} onChange={setSalario} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Benefícios/mês (VT, VR, plano)</span>
              <CampoValor value={beneficios} onChange={setBeneficios} />
            </label>
          </div>
          <dl className="mt-3 divide-y divide-slate-100 text-sm">
            {[
              ['Salário', clt.salario],
              ['FGTS 8% (Lei 8.036/1990, art. 15)', clt.fgts],
              ['13º salário — 1/12 (Lei 4.090/1962)', clt.decimoTerceiro],
              ['Férias + 1/3 — 1/12 (CF, art. 7º, XVII)', clt.ferias],
              ['FGTS sobre 13º e férias', clt.fgtsProvisoes],
              [clt.inssPatronal ? 'INSS patronal 20% (Anexo IV)' : 'INSS patronal (dentro do DAS no Anexo III — LC 123, art. 13, VI)', clt.inssPatronal],
              ['Benefícios', clt.beneficios],
            ].map(([r, v]) => (
              <div key={r as string} className="flex justify-between gap-3 py-1.5">
                <dt className="text-slate-600">{r}</dt>
                <dd className="tabular-nums">{moeda(v as number)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-3 py-2 font-bold">
              <dt>Custo mensal</dt>
              <dd className="tabular-nums">{moeda(clt.total)}</dd>
            </div>
          </dl>
          <p className="text-xs text-slate-500">
            Cada R$ 1,00 de salário custa cerca de {moeda(custoClt(1, 0, dados.config.anexo).total)} sem benefícios. Não inclui vale-transporte descontado do empregado, exames e
            rescisão.
          </p>
        </Painel>
        <Painel titulo="Capacidade de contratação hoje">
          <div className="space-y-3 text-sm">
            <p>
              Maior custo mensal novo que o caixa aguenta em todos os meses da projeção, sem ficar negativo: <b className="tabular-nums">{moeda(analise.custoMaximo)}</b> — salário
              CLT de até <b className="tabular-nums text-emerald-700">{moedaCurta(analise.salarioMaximoClt)}</b>.
            </p>
            <p>
              Mantendo a reserva mínima de {dados.config.reserva_meses} meses ({moeda(analise.reservaMinima)}): <b className="tabular-nums">{moeda(analise.custoMaximoReserva)}</b> —
              salário de até <b className="tabular-nums text-emerald-700">{moedaCurta(analise.salarioMaximoCltReserva)}</b>.
            </p>
            <p className="text-xs text-slate-500">
              Considera o cenário escolhido, o caixa livre (sem as cauções dos clientes), as despesas cadastradas, o DAS e os honorários a receber. Não considera o aumento de
              receita que a contratação pode trazer: para isso, crie uma simulação com a contratação e a nova receita.
            </p>
          </div>
        </Painel>
      </div>
    </div>
  )
}
