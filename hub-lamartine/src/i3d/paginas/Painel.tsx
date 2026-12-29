import { useMemo } from 'react'
import { AlertTriangle, Check, ChevronRight, CircleDashed } from 'lucide-react'
import { Cabecalho, Progresso } from '../../components/ui'
import { hoje, mesAtual, ultimoDia } from '../../lib/datas'
import { dataBR, moeda, percentual } from '../../lib/formato'
import { calcularDre, calcularRetorno, quantidadeTexto, resultadoVendas, tipoImpressao } from '../../lib/i3d/calculos'
import { Link } from '../../lib/rotas'
import { Cor, Foto, Kpi, corTipo } from '../comum'
import { nomeItem, porId, useI3D } from '../contexto'

export function Painel() {
  const { b, estoque, produtos, abrir } = useI3D()
  const ret = useMemo(() => calcularRetorno(b, estoque, produtos, hoje()), [b, estoque, produtos])
  const mes = mesAtual()
  const dm = useMemo(() => calcularDre(b, estoque, produtos, { inicio: `${mes}-01`, fim: ultimoDia(mes) }), [b, estoque, produtos, mes])
  const projetos = porId(b.projetos)

  const passos = [
    { feito: b.equipamentos.some((e) => e.tipo === 'impressora'), label: 'Cadastre a impressora (valor e data da compra)', agir: () => abrir({ tipo: 'equipamento' }) },
    { feito: b.compras.length > 0, label: 'Lance a compra dos filamentos (com fornecedor)', agir: () => abrir({ tipo: 'compra' }) },
    { feito: b.projetos.length > 0, label: 'Crie um projeto com a foto, STL/3MF e o filamento por cor', agir: () => abrir({ tipo: 'projeto' }) },
    { feito: b.impressoes.length > 0, label: 'Registre uma impressão (baixa o estoque)', agir: () => abrir({ tipo: 'impressao' }) },
    { feito: b.vendas.length > 0, label: 'Registre a primeira venda', agir: () => abrir({ tipo: 'venda' }) },
  ]
  const comecando = passos.some((p) => !p.feito)

  const baixos = b.materiais.filter((m) => {
    const p = estoque.materiais.get(m.id)
    return m.ativo && m.estoque_minimo !== null && (p?.saldo ?? 0) < m.estoque_minimo
  })
  const negativos = b.materiais.filter((m) => estoque.materiais.get(m.id)?.negativo)
  const licenca = b.projetos.filter((p) => p.licenca === 'Somente uso pessoal' && b.vendaItens.some((i) => i.projeto_id === p.id || (i.kit_id && b.kitItens.some((k) => k.kit_id === i.kit_id && k.projeto_id === p.id))))

  const ultimasVendas = resultadoVendas(b, produtos)
    .sort((a, c) => c.venda.data.localeCompare(a.venda.data))
    .slice(0, 5)
  const ultimasImpressoes = [...b.impressoes].sort((a, c) => c.data.localeCompare(a.data) || (c.criado_em ?? '').localeCompare(a.criado_em ?? '')).slice(0, 5)

  return (
    <div className="space-y-6">
      <Cabecalho titulo="Impressão 3D" descricao="Quanto você investiu, quanto já voltou e como está o mês." />

      {/* ------------------------------------------- primeiros passos */}
      {comecando && (
        <section className="cartao space-y-1">
          <h2 className="mb-2 text-base font-semibold text-slate-900">Primeiros passos</h2>
          {passos.map((p, i) => (
            <button key={i} className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-1 py-2 text-left text-sm hover:bg-slate-50" onClick={p.agir} disabled={p.feito}>
              {p.feito ? <Check className="h-5 w-5 shrink-0 text-emerald-600" /> : <CircleDashed className="h-5 w-5 shrink-0 text-slate-400" />}
              <span className={p.feito ? 'text-slate-400 line-through' : 'text-slate-800'}>{p.label}</span>
              {!p.feito && <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-slate-400" />}
            </button>
          ))}
        </section>
      )}

      {/* ------------------------------------------- retorno do investimento */}
      <section className="destaque space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <div className="text-sm text-white/75">Já voltou do que você investiu</div>
            <div className="text-3xl font-semibold tracking-tight tabular-nums">{percentual(Math.min(1, ret.fracaoRecuperada), 0)}</div>
          </div>
          <div className="text-right text-sm text-white/80">
            {moeda(ret.recebido)} de {moeda(ret.totalInvestido)}
          </div>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-white/20">
          <div className="h-full rounded-full bg-white" style={{ width: `${Math.min(100, ret.fracaoRecuperada * 100)}%` }} />
        </div>
        <p className="text-sm text-white/85">
          {ret.totalInvestido === 0
            ? 'Lance a compra da impressora e dos filamentos para acompanhar o retorno.'
            : ret.faltaRecuperar <= 0
              ? 'A operação já se pagou: daqui em diante, o que sobra é lucro.'
              : ret.mesesParaRetorno
                ? `Faltam ${moeda(ret.faltaRecuperar)}. No ritmo dos últimos meses (lucro de ${moeda(ret.lucroMensalMedio)} por mês), o investimento se paga em cerca de ${ret.mesesParaRetorno} ${ret.mesesParaRetorno === 1 ? 'mês' : 'meses'}.`
                : `Faltam ${moeda(ret.faltaRecuperar)} para a operação se pagar.`}
        </p>
        <Link para="/relatorios" className="inline-flex items-center gap-1 text-sm font-medium text-white hover:underline">
          Ver o retorno em detalhes <ChevronRight className="h-4 w-4" />
        </Link>
      </section>

      {/* ------------------------------------------- mês */}
      <section>
        <h2 className="mb-2 text-sm font-medium text-slate-500 first-letter:uppercase">Este mês</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi rotulo="Vendas" valor={moeda(dm.receitaBruta)} detalhe={`${dm.pecasVendidas} ${dm.pecasVendidas === 1 ? 'peça' : 'peças'} em ${dm.vendas} ${dm.vendas === 1 ? 'venda' : 'vendas'}`} />
          <Kpi rotulo="Lucro" valor={moeda(dm.resultado)} tom={dm.resultado > 0 ? 'positivo' : dm.resultado < 0 ? 'negativo' : 'neutro'} detalhe={dm.receitaBruta > 0 ? `Margem ${percentual(dm.resultado / dm.receitaBruta)}` : 'Vendas − custos − despesas'} />
          <Kpi rotulo="Peças impressas" valor={dm.pecasImpressas} detalhe={dm.totalSemVenda > 0 ? `Sem venda (falhas, testes…): ${moeda(dm.totalSemVenda)}` : `Custo do material: ${moeda(dm.cmi)}`} />
          <Kpi rotulo="Estoque a custo médio" valor={moeda(ret.estoqueMateriais + ret.estoqueProdutos)} detalhe={`Materiais ${moeda(ret.estoqueMateriais)} · peças prontas ${moeda(ret.estoqueProdutos)}`} />
        </div>
      </section>

      {/* ------------------------------------------- alertas */}
      {(baixos.length > 0 || negativos.length > 0 || licenca.length > 0) && (
        <section className="space-y-2">
          {baixos.map((m) => (
            <Link key={m.id} para="/estoque" className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <Cor hex={m.cor_hex} />
              <span className="min-w-0 flex-1">
                <b className="font-medium">{m.nome}</b> está acabando: {quantidadeTexto(estoque.materiais.get(m.id)?.saldo ?? 0, m.unidade)} (mínimo {quantidadeTexto(m.estoque_minimo ?? 0, m.unidade)})
              </span>
              <ChevronRight className="h-4 w-4 shrink-0" />
            </Link>
          ))}
          {negativos.map((m) => (
            <div key={m.id} className="flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                <b className="font-medium">{m.nome}</b>: as impressões gastaram mais do que as compras registradas. Lance a compra que falta para o custo ficar certo.
              </span>
            </div>
          ))}
          {licenca.map((p) => (
            <Link key={p.id} para={`/projetos/${p.id}`} className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1">
                <b className="font-medium">{p.nome}</b> tem vendas, mas a licença do modelo está como “somente uso pessoal”.
              </span>
              <ChevronRight className="h-4 w-4 shrink-0" />
            </Link>
          ))}
        </section>
      )}

      {/* ------------------------------------------- últimos movimentos */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="cartao">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Últimas vendas</h2>
            <Link para="/vendas" className="text-sm text-azul-700 hover:underline">
              Ver todas
            </Link>
          </div>
          {ultimasVendas.length === 0 && <p className="py-4 text-sm text-slate-500">Nenhuma venda ainda.</p>}
          <div className="divide-y divide-slate-100">
            {ultimasVendas.map((r) => {
              const its = b.vendaItens.filter((i) => i.venda_id === r.venda.id)
              return (
                <button key={r.venda.id} className="flex w-full cursor-pointer items-center gap-3 py-2.5 text-left" onClick={() => abrir({ tipo: 'venda', venda: r.venda })}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900">{its.map((i) => `${i.quantidade}× ${nomeItem(i, b)}`).join(', ')}</span>
                    <span className="block text-xs text-slate-500">
                      {dataBR(r.venda.data)}
                      {r.venda.cliente ? ` · ${r.venda.cliente}` : ''}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block text-sm font-medium text-slate-900 tabular-nums">{moeda(r.receitaBruta)}</span>
                    <span className={`block text-xs tabular-nums ${r.lucro >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>lucro {moeda(r.lucro)}</span>
                  </span>
                </button>
              )
            })}
          </div>
        </div>
        <div className="cartao">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Últimas impressões</h2>
            <Link para="/impressoes" className="text-sm text-azul-700 hover:underline">
              Ver todas
            </Link>
          </div>
          {ultimasImpressoes.length === 0 && <p className="py-4 text-sm text-slate-500">Nenhuma impressão registrada.</p>}
          <div className="divide-y divide-slate-100">
            {ultimasImpressoes.map((i) => {
              const p = i.projeto_id ? projetos.get(i.projeto_id) : undefined
              return (
                <button key={i.id} className="flex w-full cursor-pointer items-center gap-3 py-2.5 text-left" onClick={() => abrir({ tipo: 'impressao', impressao: i })}>
                  <Foto caminho={p?.foto} className="h-10 w-10" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900">{p?.nome ?? i.observacao ?? '—'}</span>
                    <span className="block text-xs text-slate-500">
                      {dataBR(i.data)} · {(() => {
                        const t = tipoImpressao(i, b.tiposImpressao)
                        return t.vende ? `${i.quantidade} ${i.quantidade === 1 ? 'peça' : 'peças'}` : <span className={corTipo(t)}>{t.nome.toLowerCase()}</span>
                      })()}
                    </span>
                  </span>
                  <span className="text-sm text-slate-700 tabular-nums">{moeda(estoque.custoImpressao.get(i.id) ?? 0)}</span>
                </button>
              )
            })}
          </div>
        </div>
      </section>

      {ret.totalInvestido > 0 && (
        <section className="cartao">
          <h2 className="mb-3 text-base font-semibold text-slate-900">Para onde foi o dinheiro</h2>
          {[
            ['Equipamentos', ret.equipamentos],
            ['Materiais (filamentos e insumos)', ret.materiais],
            ['Despesas gerais e fretes', ret.despesas],
          ].map(([r, v]) => (
            <div key={r as string} className="mb-2.5">
              <div className="mb-1 flex justify-between text-sm">
                <span className="text-slate-600">{r}</span>
                <span className="font-medium text-slate-900 tabular-nums">{moeda(v as number)}</span>
              </div>
              <Progresso fracao={(v as number) / ret.totalInvestido} />
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
