import { useMemo, useState, type ReactNode } from 'react'
import { FileUp, Plus, Trash2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { lerNumeroBR, moedaDigitada } from '../../lib/format'
import { lerPlanilhaArquivo } from '../../lib/planilhaSimples'
import { Field, Modal, Select } from '../../components/ui'
import { CampoData, CampoMes } from '../../components/CampoData'
import {
  PERIODICIDADES,
  TIPOS_SIMULACAO,
  custoClt,
  mesDe,
  ocorrencias,
  r2,
  rotuloMes,
  saldosEm,
  somarMes,
  valorMensalEquivalente,
  type Categoria,
  type ConfigFluxo,
  type Conta,
  type DadosFluxo,
  type ItemSimulacao,
  type Lancamento,
  type Periodicidade,
  type Recorrencia,
  type Simulacao,
} from './calculo'
import { Erro, OpcoesCategoria, Valor, dataBR, moeda } from './componentes'
import { lerRelatorioNfse, type NotaImportada } from './nfse'
import type { ClienteBasico } from './dados'

const textoValor = (v: number | null | undefined) => (v === null || v === undefined || v === 0 ? '' : moeda(v))

export function CampoValor({ value, onChange, placeholder = 'R$ 0,00', id }: { value: string; onChange: (v: string) => void; placeholder?: string; id?: string }) {
  return <input id={id} className="input tabular-nums" inputMode="decimal" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} onBlur={() => onChange(moedaDigitada(value))} />
}

function Rodape({ salvando, onClose, onSalvar, rotulo = 'Salvar', extra }: { salvando: boolean; onClose: () => void; onSalvar: () => void; rotulo?: string; extra?: ReactNode }) {
  return (
    <>
      {extra}
      <button className="btn-secondary" onClick={onClose}>
        Cancelar
      </button>
      <button className="btn-primary" onClick={onSalvar} disabled={salvando}>
        {salvando ? 'Salvando...' : rotulo}
      </button>
    </>
  )
}

// ---------------------------------------------------------------------------
// Lançamento (entrada, saída, transferência) — também usado para dar baixa num previsto
// ---------------------------------------------------------------------------

export type LancamentoInicial = Partial<Lancamento> & { id?: string }

export function LancamentoForm({ inicial, dados, onClose, onSaved }: { inicial: LancamentoInicial; dados: DadosFluxo; onClose: () => void; onSaved: () => void }) {
  const contas = dados.contas.filter((c) => c.ativo || c.id === inicial.conta_id)
  const [tipo, setTipo] = useState<Lancamento['tipo']>(inicial.tipo ?? 'saida')
  const [conta, setConta] = useState(inicial.conta_id ?? contas[0]?.id ?? '')
  const [destino, setDestino] = useState(inicial.conta_destino_id ?? '')
  const [data, setData] = useState(inicial.data ?? dados.hoje)
  const [valor, setValor] = useState(textoValor(inicial.valor))
  const [descricao, setDescricao] = useState(inicial.descricao ?? '')
  const [categoria, setCategoria] = useState(inicial.categoria_id ?? '')
  const [competencia, setCompetencia] = useState(inicial.competencia ? mesDe(inicial.competencia) : '')
  const [obs, setObs] = useState(inicial.observacao ?? '')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const baixa = !!inicial.recorrencia_id || (!inicial.id && !!inicial.competencia)

  async function salvar() {
    const v = lerNumeroBR(valor)
    if (!v || v <= 0) return setErro('Informe o valor.')
    if (!conta) return setErro('Escolha a conta.')
    if (!data) return setErro('Informe a data.')
    if (tipo === 'transferencia' && (!destino || destino === conta)) return setErro('Escolha a conta de destino (diferente da de origem).')
    if (!descricao.trim()) return setErro('Informe a descrição.')
    const reg = {
      tipo,
      conta_id: conta,
      conta_destino_id: tipo === 'transferencia' ? destino : null,
      data,
      valor: r2(v),
      descricao: descricao.trim(),
      categoria_id: tipo === 'transferencia' ? null : categoria || null,
      recorrencia_id: inicial.recorrencia_id ?? null,
      ocorrencia: inicial.ocorrencia ?? null,
      competencia: competencia ? `${competencia}-01` : null,
      origem: inicial.origem ?? (inicial.recorrencia_id ? 'recorrencia' : 'manual'),
      observacao: obs.trim() || null,
    }
    setSalvando(true)
    const { error } = inicial.id ? await supabase.from('fc_lancamentos').update(reg).eq('id', inicial.id) : await supabase.from('fc_lancamentos').insert(reg)
    setSalvando(false)
    if (error) return setErro(error.message)
    onSaved()
  }

  async function excluir() {
    if (!inicial.id || !confirm('Excluir este lançamento?')) return
    const { error } = await supabase.from('fc_lancamentos').delete().eq('id', inicial.id)
    if (error) return setErro(error.message)
    onSaved()
  }

  return (
    <Modal
      title={inicial.id ? 'Editar lançamento' : baixa ? 'Dar baixa (pagar/receber)' : 'Novo lançamento'}
      subtitulo={baixa && inicial.ocorrencia ? `Vencimento previsto em ${dataBR(inicial.ocorrencia)}` : undefined}
      onClose={onClose}
      largura="max-w-2xl"
      footer={
        <Rodape
          salvando={salvando}
          onClose={onClose}
          onSalvar={salvar}
          extra={
            inicial.id ? (
              <button className="btn-danger mr-auto" onClick={excluir}>
                <Trash2 className="h-4 w-4" />
                Excluir
              </button>
            ) : null
          }
        />
      }
    >
      <Erro texto={erro} />
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['entrada', 'Entrada'],
            ['saida', 'Saída'],
            ['transferencia', 'Transferência entre contas'],
          ] as const
        ).map(([t, r]) => (
          <button
            key={t}
            disabled={baixa}
            onClick={() => setTipo(t)}
            className={`btn btn-sm ring-1 ${tipo === t ? (t === 'entrada' ? 'bg-emerald-600 text-white ring-emerald-600' : t === 'saida' ? 'bg-rose-600 text-white ring-rose-600' : 'bg-brand-600 text-white ring-brand-600') : 'bg-white text-slate-600 ring-slate-200'}`}
          >
            {r}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={tipo === 'transferencia' ? 'Sai da conta' : 'Conta'}>
          <Select value={conta} onChange={setConta} opcoes={contas.map((c) => ({ value: c.id, label: c.nome }))} />
        </Field>
        {tipo === 'transferencia' ? (
          <Field label="Entra na conta">
            <Select value={destino} onChange={setDestino} vazio="Escolha" opcoes={contas.filter((c) => c.id !== conta).map((c) => ({ value: c.id, label: c.nome }))} />
          </Field>
        ) : (
          <Field label="Categoria">
            <div className="relative">
              <select className="input cursor-pointer" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
                <option value="">Sem categoria</option>
                <OpcoesCategoria categorias={dados.categorias} tipo={tipo === 'entrada' ? 'receita' : 'despesa'} />
              </select>
            </div>
          </Field>
        )}
        <Field label="Data (do extrato)">
          <CampoData value={data} onChange={setData} />
        </Field>
        <Field label="Valor">
          <CampoValor value={valor} onChange={setValor} />
        </Field>
        <Field label="Descrição" className="sm:col-span-2">
          <input className="input" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: Aluguel dezembro, Comissão certificado digital" />
        </Field>
        {tipo !== 'transferencia' && (
          <Field label="Competência (opcional — ex.: DAS de 11/2026 pago em 12/2026)">
            <CampoMes value={competencia} onChange={setCompetencia} vazio />
          </Field>
        )}
        <Field label="Observação" className={tipo === 'transferencia' ? 'sm:col-span-2' : ''}>
          <input className="input" value={obs} onChange={(e) => setObs(e.target.value)} />
        </Field>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Despesa / receita recorrente
// ---------------------------------------------------------------------------

export function RecorrenciaForm({ inicial, dados, onClose, onSaved }: { inicial: Partial<Recorrencia>; dados: DadosFluxo; onClose: () => void; onSaved: () => void }) {
  const [tipo, setTipo] = useState<'receita' | 'despesa'>(inicial.tipo ?? 'despesa')
  const [descricao, setDescricao] = useState(inicial.descricao ?? '')
  const [fornecedor, setFornecedor] = useState(inicial.fornecedor ?? '')
  const [categoria, setCategoria] = useState(inicial.categoria_id ?? '')
  const [conta, setConta] = useState(inicial.conta_id ?? dados.contas.find((c) => c.ativo)?.id ?? '')
  const [valor, setValor] = useState(textoValor(inicial.valor))
  const [periodicidade, setPeriodicidade] = useState<Periodicidade>(inicial.periodicidade ?? 'mensal')
  const [parcelas, setParcelas] = useState(String(inicial.parcelas ?? 2))
  const [primeiro, setPrimeiro] = useState(inicial.primeiro_vencimento ?? '')
  const [fim, setFim] = useState(inicial.fim ?? '')
  const [reajuste, setReajuste] = useState(inicial.reajuste_pct ? String(inicial.reajuste_pct).replace('.', ',') : '')
  const [ativo, setAtivo] = useState(inicial.ativo ?? true)
  const [obs, setObs] = useState(inicial.observacao ?? '')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const previa = useMemo(() => {
    const v = lerNumeroBR(valor)
    if (!v || !primeiro) return []
    return ocorrencias(
      { valor: v, periodicidade, parcelas: Number(parcelas) || 1, primeiro_vencimento: primeiro, fim: fim || null, reajuste_pct: lerNumeroBR(reajuste) ?? 0 },
      `${somarMes(mesDe(primeiro), 36)}-28`,
    ).slice(0, 6)
  }, [valor, periodicidade, parcelas, primeiro, fim, reajuste])

  async function salvar() {
    const v = lerNumeroBR(valor)
    if (!descricao.trim()) return setErro('Informe a descrição.')
    if (!v || v <= 0) return setErro('Informe o valor.')
    if (!primeiro) return setErro('Informe o (primeiro) vencimento.')
    if (fim && fim < primeiro) return setErro('O fim não pode ser antes do primeiro vencimento.')
    const reg = {
      tipo,
      descricao: descricao.trim(),
      fornecedor: fornecedor.trim() || null,
      categoria_id: categoria || null,
      conta_id: conta || null,
      valor: r2(v),
      periodicidade,
      parcelas: periodicidade === 'parcelada' ? Math.max(1, Number(parcelas) || 1) : null,
      primeiro_vencimento: primeiro,
      fim: periodicidade === 'unica' || periodicidade === 'parcelada' ? null : fim || null,
      reajuste_pct: lerNumeroBR(reajuste) ?? 0,
      ativo,
      observacao: obs.trim() || null,
      updated_at: new Date().toISOString(),
    }
    setSalvando(true)
    const { error } = inicial.id ? await supabase.from('fc_recorrencias').update(reg).eq('id', inicial.id) : await supabase.from('fc_recorrencias').insert(reg)
    setSalvando(false)
    if (error) return setErro(error.message)
    onSaved()
  }

  async function excluir() {
    if (!inicial.id) return
    const pagos = dados.lancamentos.filter((l) => l.recorrencia_id === inicial.id).length
    if (!confirm(pagos ? `Excluir? Os ${pagos} pagamento(s) já lançados continuam no caixa. Para só parar de prever, use "Encerrar em" ou desmarque Ativa.` : 'Excluir esta recorrência?')) return
    const { error } = await supabase.from('fc_recorrencias').delete().eq('id', inicial.id)
    if (error) return setErro(error.message)
    onSaved()
  }

  const unica = periodicidade === 'unica'
  return (
    <Modal
      title={inicial.id ? `Editar ${tipo}` : tipo === 'despesa' ? 'Nova despesa' : 'Nova receita'}
      subtitulo="Informe o valor e a periodicidade: os vencimentos entram sozinhos na projeção. Na data do pagamento, dê baixa em Movimentos."
      onClose={onClose}
      largura="max-w-3xl"
      footer={
        <Rodape
          salvando={salvando}
          onClose={onClose}
          onSalvar={salvar}
          extra={
            inicial.id ? (
              <button className="btn-danger mr-auto" onClick={excluir}>
                <Trash2 className="h-4 w-4" />
                Excluir
              </button>
            ) : null
          }
        />
      }
    >
      <Erro texto={erro} />
      <div className="flex gap-2">
        {(['despesa', 'receita'] as const).map((t) => (
          <button
            key={t}
            onClick={() => {
              setTipo(t)
              setCategoria('')
            }}
            className={`btn btn-sm ring-1 ${tipo === t ? (t === 'receita' ? 'bg-emerald-600 text-white ring-emerald-600' : 'bg-rose-600 text-white ring-rose-600') : 'bg-white text-slate-600 ring-slate-200'}`}
          >
            {t === 'despesa' ? 'Despesa' : 'Receita'}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Descrição">
          <input className="input" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder={tipo === 'despesa' ? 'Ex.: Aluguel da sala, Sistema Domínio' : 'Ex.: Comissão de certificados'} />
        </Field>
        <Field label={tipo === 'despesa' ? 'Fornecedor (opcional)' : 'Pagador (opcional)'}>
          <input className="input" value={fornecedor} onChange={(e) => setFornecedor(e.target.value)} />
        </Field>
        <Field label="Categoria">
          <select className="input cursor-pointer" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
            <option value="">Sem categoria</option>
            <OpcoesCategoria categorias={dados.categorias} tipo={tipo} />
          </select>
        </Field>
        <Field label={tipo === 'despesa' ? 'Conta que paga' : 'Conta que recebe'}>
          <Select value={conta} onChange={setConta} vazio="Não definida" opcoes={dados.contas.filter((c) => c.ativo).map((c) => ({ value: c.id, label: c.nome }))} />
        </Field>
        <Field label={periodicidade === 'parcelada' ? 'Valor de cada parcela' : 'Valor'}>
          <CampoValor value={valor} onChange={setValor} />
        </Field>
        <Field label="Periodicidade">
          <Select value={periodicidade} onChange={(v) => setPeriodicidade(v as Periodicidade)} opcoes={PERIODICIDADES.map((p) => ({ value: p.value, label: p.label }))} />
        </Field>
        <Field label={unica ? 'Vencimento' : 'Primeiro vencimento'}>
          <CampoData value={primeiro} onChange={setPrimeiro} />
        </Field>
        {periodicidade === 'parcelada' ? (
          <Field label="Número de parcelas">
            <input className="input" type="number" min={1} max={360} value={parcelas} onChange={(e) => setParcelas(e.target.value)} />
          </Field>
        ) : unica ? (
          <div />
        ) : (
          <Field label="Encerrar em (opcional — último vencimento)">
            <CampoData value={fim} onChange={setFim} />
          </Field>
        )}
        {!unica && (
          <Field label="Reajuste anual % (opcional — ex.: aluguel pelo IGP-M/IPCA)">
            <input className="input" inputMode="decimal" value={reajuste} onChange={(e) => setReajuste(e.target.value)} placeholder="0" />
          </Field>
        )}
        <Field label="Observação" className={unica ? 'sm:col-span-2' : ''}>
          <input className="input" value={obs} onChange={(e) => setObs(e.target.value)} />
        </Field>
      </div>
      <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
        <input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} />
        Ativa (entra na projeção)
      </label>
      {previa.length > 0 && (
        <div className="rounded-xl bg-white p-3 text-xs text-slate-600 ring-1 ring-slate-200">
          <b className="text-slate-800">Próximos vencimentos:</b> {previa.map((o) => `${dataBR(o.data)} (${moeda(o.valor)})`).join(' · ')}
          {!unica && periodicidade !== 'parcelada' && (
            <span className="ml-2 text-slate-500">· equivale a {moeda(valorMensalEquivalente({ valor: lerNumeroBR(valor) ?? 0, periodicidade }))}/mês</span>
          )}
        </div>
      )}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Contas e saldo inicial
// ---------------------------------------------------------------------------

type ContaEd = Omit<Conta, 'saldo_inicial'> & { saldoTxt: string; nova?: boolean }

export function ContasForm({ dados, onClose, onSaved }: { dados: DadosFluxo; onClose: () => void; onSaved: () => void }) {
  const [lista, setLista] = useState<ContaEd[]>(() => dados.contas.map((c) => ({ ...c, saldoTxt: moeda(c.saldo_inicial) })))
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const set = (i: number, campos: Partial<ContaEd>) => setLista((l) => l.map((c, k) => (k === i ? { ...c, ...campos } : c)))

  async function salvar() {
    if (lista.some((c) => !c.nome.trim())) return setErro('Toda conta precisa de nome.')
    setSalvando(true)
    for (const [i, c] of lista.entries()) {
      const reg = {
        nome: c.nome.trim(),
        banco: c.banco?.trim() || null,
        finalidade: c.finalidade,
        descricao: c.descricao?.trim() || null,
        saldo_inicial: lerNumeroBR(c.saldoTxt) ?? 0,
        data_saldo_inicial: c.data_saldo_inicial || null,
        cor: c.cor,
        ordem: i + 1,
        ativo: c.ativo,
      }
      const { error } = c.nova ? await supabase.from('fc_contas').insert(reg) : await supabase.from('fc_contas').update(reg).eq('id', c.id)
      if (error) {
        setSalvando(false)
        return setErro(`${c.nome}: ${error.message}`)
      }
    }
    setSalvando(false)
    onSaved()
  }

  return (
    <Modal
      title="Contas bancárias e saldo inicial"
      subtitulo="O saldo inicial é o saldo do extrato no fim do dia informado. Tudo depois dessa data entra pelo fluxo (lançamentos, honorários e cauções)."
      onClose={onClose}
      footer={<Rodape salvando={salvando} onClose={onClose} onSalvar={salvar} />}
    >
      <Erro texto={erro} />
      <div className="space-y-3">
        {lista.map((c, i) => (
          <div key={c.id} className="grid gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200 sm:grid-cols-12">
            <Field label="Nome" className="sm:col-span-3">
              <input className="input" value={c.nome} onChange={(e) => set(i, { nome: e.target.value })} />
            </Field>
            <Field label="Finalidade" className="sm:col-span-3">
              <Select
                value={c.finalidade}
                onChange={(v) => set(i, { finalidade: v as Conta['finalidade'] })}
                opcoes={[
                  { value: 'administrativa', label: 'Administrativa' },
                  { value: 'operacional', label: 'Operacional' },
                ]}
              />
            </Field>
            <Field label="Saldo inicial" className="sm:col-span-2">
              <CampoValor value={c.saldoTxt} onChange={(v) => set(i, { saldoTxt: v })} />
            </Field>
            <Field label="Saldo no fim do dia" className="sm:col-span-2">
              <CampoData value={c.data_saldo_inicial} onChange={(v) => set(i, { data_saldo_inicial: v })} />
            </Field>
            <Field label="Cor" className="sm:col-span-1">
              <input type="color" className="h-10 w-full cursor-pointer rounded-lg border border-slate-200" value={c.cor ?? '#64748b'} onChange={(e) => set(i, { cor: e.target.value })} />
            </Field>
            <label className="flex items-end gap-2 pb-2 text-sm font-medium text-slate-700 sm:col-span-1">
              <input type="checkbox" checked={c.ativo} onChange={(e) => set(i, { ativo: e.target.checked })} />
              Ativa
            </label>
            <Field label="Descrição" className="sm:col-span-12">
              <input className="input" value={c.descricao ?? ''} onChange={(e) => set(i, { descricao: e.target.value })} />
            </Field>
          </div>
        ))}
      </div>
      <button
        className="btn-secondary"
        onClick={() =>
          setLista((l) => [
            ...l,
            { id: crypto.randomUUID(), nome: '', banco: null, finalidade: 'administrativa', descricao: null, saldoTxt: '', data_saldo_inicial: dados.hoje, cor: '#64748b', ordem: l.length + 1, ativo: true, nova: true },
          ])
        }
      >
        <Plus className="h-4 w-4" />
        Nova conta
      </button>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Conferir saldo com o extrato
// ---------------------------------------------------------------------------

export function ConferirSaldo({ dados, contaInicial, onClose, onSaved }: { dados: DadosFluxo; contaInicial?: string; onClose: () => void; onSaved: () => void }) {
  const [conta, setConta] = useState(contaInicial ?? dados.contas.find((c) => c.ativo)?.id ?? '')
  const [data, setData] = useState(dados.hoje)
  const [saldo, setSaldo] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const calculado = useMemo(() => (conta && data ? (saldosEm(dados, data).get(conta) ?? 0) : 0), [dados, conta, data])
  const real = lerNumeroBR(saldo)
  const dif = real === null ? null : r2(real - calculado)
  const c = dados.contas.find((x) => x.id === conta)

  async function gravar(ajustar: boolean) {
    if (real === null) return setErro('Informe o saldo do extrato.')
    setSalvando(true)
    const { error } = await supabase.from('fc_saldos_conferidos').upsert({ conta_id: conta, data, saldo: real }, { onConflict: 'conta_id,data' })
    if (!error && ajustar && dif) {
      const r = await supabase.from('fc_lancamentos').insert({
        tipo: dif > 0 ? 'entrada' : 'saida',
        conta_id: conta,
        data,
        valor: Math.abs(dif),
        descricao: `Ajuste de saldo com o extrato (${dataBR(data)})`,
        origem: 'ajuste_saldo',
        observacao: 'Diferença entre o saldo calculado e o extrato. Se souber a origem, edite a categoria/descrição.',
      })
      if (r.error) {
        setSalvando(false)
        return setErro(r.error.message)
      }
    }
    setSalvando(false)
    if (error) return setErro(error.message)
    onSaved()
  }

  return (
    <Modal
      title="Conferir saldo com o extrato"
      subtitulo="Compare o saldo calculado com o do banco. Diferença = algo que entrou ou saiu e não foi lançado."
      onClose={onClose}
      largura="max-w-xl"
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-secondary" onClick={() => gravar(false)} disabled={salvando || real === null}>
            Só registrar
          </button>
          <button className="btn-primary" onClick={() => gravar(true)} disabled={salvando || !dif}>
            Registrar e lançar ajuste
          </button>
        </>
      }
    >
      <Erro texto={erro} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Conta">
          <Select value={conta} onChange={setConta} opcoes={dados.contas.map((x) => ({ value: x.id, label: x.nome }))} />
        </Field>
        <Field label="Data">
          <CampoData value={data} onChange={setData} />
        </Field>
        <Field label="Saldo no extrato">
          <CampoValor value={saldo} onChange={setSaldo} />
        </Field>
      </div>
      {c && !c.data_saldo_inicial && <p className="text-sm text-amber-700">Esta conta ainda não tem saldo inicial. Informe primeiro em Contas.</p>}
      <dl className="grid grid-cols-3 gap-3 rounded-2xl bg-white p-4 text-sm ring-1 ring-slate-200">
        <div>
          <dt className="text-slate-500">Calculado</dt>
          <dd className="font-bold tabular-nums">{moeda(calculado)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Extrato</dt>
          <dd className="font-bold tabular-nums">{real === null ? '—' : moeda(real)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Diferença</dt>
          <dd className="font-bold">{dif === null ? '—' : <Valor v={dif} sinal />}</dd>
        </div>
      </dl>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Configurações
// ---------------------------------------------------------------------------

export function ConfigForm({ dados, onClose, onSaved }: { dados: DadosFluxo; onClose: () => void; onSaved: () => void }) {
  const c = dados.config
  const pctTxt = (v: number | null) => (v === null ? '' : String(r2(v * 100)).replace('.', ','))
  const [f, setF] = useState({
    inicio: mesDe(c.inicio_atividade),
    anexo: c.anexo as string,
    iss_fixo: c.iss_fixo,
    iss_valor: textoValor(c.iss_fixo_valor),
    dia_das: String(c.dia_das),
    reserva: String(c.reserva_meses).replace('.', ','),
    conta_hon: c.conta_honorarios_id ?? '',
    conta_cau: c.conta_caucao_id ?? '',
    fator_rec: pctTxt(c.fator_recebimento),
    fator_fat: pctTxt(c.fator_faturamento),
    pess_rec: String(c.cen_pess_receita),
    pess_desp: String(c.cen_pess_despesa),
    otim: String(c.cen_otim_crescimento),
    horizonte: String(c.horizonte_meses),
  })
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }))
  const contas = dados.contas.map((x) => ({ value: x.id, label: x.nome }))

  async function salvar() {
    const fr = lerNumeroBR(f.fator_rec)
    const ff = lerNumeroBR(f.fator_fat)
    const reg: Partial<ConfigFluxo> & { id: number; updated_at: string } = {
      id: 1,
      inicio_atividade: `${f.inicio}-01`,
      anexo: f.anexo as ConfigFluxo['anexo'],
      iss_fixo: f.iss_fixo,
      iss_fixo_valor: lerNumeroBR(f.iss_valor) ?? 0,
      dia_das: Math.min(31, Math.max(1, Number(f.dia_das) || 20)),
      reserva_meses: lerNumeroBR(f.reserva) ?? 3,
      conta_honorarios_id: f.conta_hon || null,
      conta_caucao_id: f.conta_cau || null,
      fator_recebimento: fr === null ? null : fr / 100,
      fator_faturamento: ff === null ? null : ff / 100,
      cen_pess_receita: lerNumeroBR(f.pess_rec) ?? 10,
      cen_pess_despesa: lerNumeroBR(f.pess_desp) ?? 5,
      cen_otim_crescimento: lerNumeroBR(f.otim) ?? 2,
      horizonte_meses: Math.min(36, Math.max(3, Number(f.horizonte) || 12)),
      updated_at: new Date().toISOString(),
    }
    setSalvando(true)
    const { error } = await supabase.from('fc_config').upsert(reg)
    setSalvando(false)
    if (error) return setErro(error.message)
    onSaved()
  }

  return (
    <Modal title="Configurações do fluxo de caixa" onClose={onClose} largura="max-w-3xl" footer={<Rodape salvando={salvando} onClose={onClose} onSalvar={salvar} />}>
      <Erro texto={erro} />
      <h4 className="text-sm font-bold text-slate-800">Simples Nacional (provisão do DAS)</h4>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Início de atividade">
          <CampoMes value={f.inicio} onChange={(v) => set('inicio', v)} />
        </Field>
        <Field label="Anexo">
          <Select value={f.anexo} onChange={(v) => set('anexo', v)} opcoes={['III', 'V', 'IV', 'I', 'II'].map((a) => ({ value: a, label: `Anexo ${a}${a === 'III' ? ' (contabilidade)' : ''}` }))} />
        </Field>
        <Field label="Dia do vencimento do DAS">
          <input className="input" type="number" min={1} max={31} value={f.dia_das} onChange={(e) => set('dia_das', e.target.value)} />
        </Field>
        <Field label="ISS fixo mensal (se houver)">
          <CampoValor value={f.iss_valor} onChange={(v) => set('iss_valor', v)} />
        </Field>
      </div>
      <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-700">
        <input type="checkbox" className="mt-1" checked={f.iss_fixo} onChange={(e) => set('iss_fixo', e.target.checked)} />
        <span>
          <b>ISS em valor fixo pela lei do município</b> (LC 123/2006, art. 18, §22-A): tira a parcela do ISS do DAS e prevê o ISS fixo mensal à parte. Confirme na
          legislação do seu município se o escritório recolhe assim.
        </span>
      </label>

      <h4 className="pt-2 text-sm font-bold text-slate-800">Contas usadas pelos lançamentos automáticos</h4>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Honorários recebidos, DAS e simulações caem na conta">
          <Select value={f.conta_hon} onChange={(v) => set('conta_hon', v)} vazio="Nenhuma" opcoes={contas} />
        </Field>
        <Field label="Cauções, taxas da junta e certificados (Caução)">
          <Select value={f.conta_cau} onChange={(v) => set('conta_cau', v)} vazio="Nenhuma" opcoes={contas} />
        </Field>
      </div>

      <h4 className="pt-2 text-sm font-bold text-slate-800">Projeção dos honorários</h4>
      <p className="text-xs text-slate-500">
        Em branco = automático pelos últimos meses fechados (recebido ÷ cadastrado e faturado ÷ cadastrado). Preencha para fixar (ex.: 92).
      </p>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="% do cadastrado que é recebido">
          <input className="input" inputMode="decimal" value={f.fator_rec} onChange={(e) => set('fator_rec', e.target.value)} placeholder="automático" />
        </Field>
        <Field label="% do cadastrado que é faturado (NF)">
          <input className="input" inputMode="decimal" value={f.fator_fat} onChange={(e) => set('fator_fat', e.target.value)} placeholder="automático" />
        </Field>
        <Field label="Reserva mínima (meses de custo)">
          <input className="input" inputMode="decimal" value={f.reserva} onChange={(e) => set('reserva', e.target.value)} />
        </Field>
        <Field label="Horizonte da projeção (meses)">
          <input className="input" type="number" min={3} max={36} value={f.horizonte} onChange={(e) => set('horizonte', e.target.value)} />
        </Field>
      </div>

      <h4 className="pt-2 text-sm font-bold text-slate-800">Cenários</h4>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Pessimista: receita a menos (%)">
          <input className="input" inputMode="decimal" value={f.pess_rec} onChange={(e) => set('pess_rec', e.target.value)} />
        </Field>
        <Field label="Pessimista: despesa a mais (%)">
          <input className="input" inputMode="decimal" value={f.pess_desp} onChange={(e) => set('pess_desp', e.target.value)} />
        </Field>
        <Field label="Otimista: crescimento dos honorários (% ao mês)">
          <input className="input" inputMode="decimal" value={f.otim} onChange={(e) => set('otim', e.target.value)} />
        </Field>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Categorias e orçamento
// ---------------------------------------------------------------------------

type CatEd = Omit<Categoria, 'orcamento_mensal'> & { orcTxt: string; nova?: boolean }

export function CategoriasForm({ dados, onClose, onSaved }: { dados: DadosFluxo; onClose: () => void; onSaved: () => void }) {
  const [lista, setLista] = useState<CatEd[]>(() => dados.categorias.map((c) => ({ ...c, orcTxt: textoValor(c.orcamento_mensal) })))
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const set = (id: string, campos: Partial<CatEd>) => setLista((l) => l.map((c) => (c.id === id ? { ...c, ...campos } : c)))
  const grupos = [...new Set(lista.map((c) => c.grupo))]

  async function salvar() {
    if (lista.some((c) => !c.nome.trim() || !c.grupo.trim())) return setErro('Toda categoria precisa de nome e grupo.')
    setSalvando(true)
    const original = new Map(dados.categorias.map((c) => [c.id, c]))
    for (const c of lista) {
      const reg = { nome: c.nome.trim(), tipo: c.tipo, grupo: c.grupo.trim(), fixa: c.fixa, operacional: c.operacional, orcamento_mensal: lerNumeroBR(c.orcTxt), ordem: c.ordem, ativo: c.ativo }
      const o = original.get(c.id)
      if (o && o.nome === reg.nome && o.grupo === reg.grupo && o.fixa === reg.fixa && o.operacional === reg.operacional && (o.orcamento_mensal ?? null) === reg.orcamento_mensal && o.ativo === reg.ativo) continue
      const { error } = c.nova ? await supabase.from('fc_categorias').insert(reg) : await supabase.from('fc_categorias').update(reg).eq('id', c.id)
      if (error) {
        setSalvando(false)
        return setErro(`${c.nome}: ${error.message}`)
      }
    }
    setSalvando(false)
    onSaved()
  }

  const nova = (tipo: 'receita' | 'despesa') =>
    setLista((l) => [
      ...l,
      { id: crypto.randomUUID(), nome: '', tipo, grupo: tipo === 'receita' ? 'Receita operacional' : 'Outras', fixa: false, operacional: true, orcTxt: '', chave: null, ordem: 200 + l.length, ativo: true, nova: true },
    ])

  return (
    <Modal
      title="Categorias e orçamento mensal"
      subtitulo="Fixa = entra no ponto de equilíbrio. Não operacional = aporte, empréstimo, retirada e investimento (fora da margem). Orçamento mensal = meta de cada categoria."
      onClose={onClose}
      footer={<Rodape salvando={salvando} onClose={onClose} onSalvar={salvar} />}
    >
      <Erro texto={erro} />
      <datalist id="fc-grupos">
        {grupos.map((g) => (
          <option key={g} value={g} />
        ))}
      </datalist>
      {(['receita', 'despesa'] as const).map((t) => (
        <div key={t} className="overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-3 py-2">{t === 'receita' ? 'Receitas' : 'Despesas'}</th>
                <th className="px-3 py-2">Grupo</th>
                <th className="px-3 py-2 text-center">Fixa</th>
                <th className="px-3 py-2 text-center">Operacional</th>
                <th className="px-3 py-2">Orçamento/mês</th>
                <th className="px-3 py-2 text-center">Ativa</th>
              </tr>
            </thead>
            <tbody>
              {lista
                .filter((c) => c.tipo === t)
                .map((c) => (
                  <tr key={c.id} className="border-t border-slate-100">
                    <td className="px-2 py-1.5">
                      <input className="input py-1.5" value={c.nome} onChange={(e) => set(c.id, { nome: e.target.value })} disabled={!!c.chave} title={c.chave ? 'Usada pelos lançamentos automáticos' : undefined} />
                    </td>
                    <td className="px-2 py-1.5">
                      <input className="input py-1.5" list="fc-grupos" value={c.grupo} onChange={(e) => set(c.id, { grupo: e.target.value })} />
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <input type="checkbox" checked={c.fixa} onChange={(e) => set(c.id, { fixa: e.target.checked })} />
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <input type="checkbox" checked={c.operacional} onChange={(e) => set(c.id, { operacional: e.target.checked })} />
                    </td>
                    <td className="w-40 px-2 py-1.5">
                      <CampoValor value={c.orcTxt} onChange={(v) => set(c.id, { orcTxt: v })} placeholder="—" />
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <input type="checkbox" checked={c.ativo} onChange={(e) => set(c.id, { ativo: e.target.checked })} disabled={!!c.chave} />
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          <div className="border-t border-slate-100 p-2">
            <button className="btn-ghost btn-sm" onClick={() => nova(t)}>
              <Plus className="h-3.5 w-3.5" />
              Nova categoria de {t}
            </button>
          </div>
        </div>
      ))}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Importar relatório de NFS-e do Conta Azul
// ---------------------------------------------------------------------------

const soDig = (v: string | null) => (v ?? '').replace(/\D/g, '')

export function ImportarNfse({ clientes, onClose, onSaved }: { clientes: ClienteBasico[]; onClose: () => void; onSaved: () => void }) {
  const [notas, setNotas] = useState<NotaImportada[] | null>(null)
  const [arquivo, setArquivo] = useState('')
  const [avisos, setAvisos] = useState<string[]>([])
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const porCnpj = useMemo(() => new Map(clientes.filter((c) => c.cnpj).map((c) => [soDig(c.cnpj), c.id])), [clientes])

  async function ler(f: File | undefined) {
    if (!f) return
    setErro(null)
    try {
      const r = lerRelatorioNfse(await lerPlanilhaArquivo(f), f.name)
      setNotas(r.notas)
      setAvisos(r.ignoradas)
      setArquivo(f.name)
    } catch (e) {
      setNotas(null)
      setErro(e instanceof Error ? e.message : String(e))
    }
  }

  const resumo = useMemo(() => {
    const m = new Map<string, { qtd: number; valor: number; falhas: number }>()
    for (const n of notas ?? []) {
      const k = mesDe(n.data_emissao)
      const g = m.get(k) ?? { qtd: 0, valor: 0, falhas: 0 }
      if (/sucesso|emitida|autorizada/i.test(n.status) && !/falha|cancel/i.test(n.status)) {
        g.qtd++
        g.valor += n.valor_total
      } else g.falhas++
      m.set(k, g)
    }
    return [...m.entries()].sort()
  }, [notas])
  const semCliente = (notas ?? []).filter((n) => !porCnpj.has(soDig(n.cnpj))).length

  async function importar() {
    if (!notas?.length) return
    setSalvando(true)
    const regs = notas.map((n) => ({ ...n, cliente_id: porCnpj.get(soDig(n.cnpj)) ?? null, arquivo, importado_em: new Date().toISOString() }))
    for (let i = 0; i < regs.length; i += 500) {
      const { error } = await supabase.from('fc_nfse').upsert(regs.slice(i, i + 500), { onConflict: 'chave' })
      if (error) {
        setSalvando(false)
        return setErro(error.message)
      }
    }
    setSalvando(false)
    onSaved()
  }

  return (
    <Modal
      title="Importar faturamento (NFS-e do Conta Azul)"
      subtitulo="Conta Azul › Vendas › Notas fiscais de serviço › Exportar (CSV). Pode importar o período todo: nota repetida é atualizada, não duplica."
      onClose={onClose}
      largura="max-w-3xl"
      footer={<Rodape salvando={salvando} onClose={onClose} onSalvar={importar} rotulo={notas ? `Importar ${notas.length} nota(s)` : 'Importar'} />}
    >
      <Erro texto={erro} />
      <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 hover:border-brand-400">
        <FileUp className="h-8 w-8 text-brand-500" />
        {arquivo ? <b className="text-slate-800">{arquivo}</b> : 'Clique para escolher o relatório (.csv ou .xlsx)'}
        <input type="file" accept=".csv,.txt,.xlsx" className="hidden" onChange={(e) => ler(e.target.files?.[0])} />
      </label>
      {notas && (
        <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-3 py-2">Mês de emissão</th>
                <th className="px-3 py-2 text-right">Notas emitidas</th>
                <th className="px-3 py-2 text-right">Faturamento</th>
                <th className="px-3 py-2 text-right">Não emitidas (falha/pendente)</th>
              </tr>
            </thead>
            <tbody>
              {resumo.map(([m, g]) => (
                <tr key={m} className="border-t border-slate-100">
                  <td className="px-3 py-1.5 font-medium">{rotuloMes(m)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{g.qtd}</td>
                  <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{moeda(g.valor)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums text-slate-500">{g.falhas || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">
            {semCliente ? `${semCliente} nota(s) de CNPJ que não está na Base de Clientes (entram no faturamento mesmo assim).` : 'Todas as notas foram ligadas a um cliente da Base pelo CNPJ.'}
            {avisos.length ? ` ${avisos.length} linha(s) ignorada(s): ${avisos.slice(0, 3).join('; ')}` : ''}
          </p>
        </div>
      )}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Simulação
// ---------------------------------------------------------------------------

export function SimulacaoForm({ inicial, dados, onClose, onSaved }: { inicial: Partial<Simulacao>; dados: DadosFluxo; onClose: () => void; onSaved: () => void }) {
  const proximo = somarMes(mesDe(dados.hoje), 1)
  const [nome, setNome] = useState(inicial.nome ?? '')
  const [ativa, setAtiva] = useState(inicial.ativa ?? true)
  const [itens, setItens] = useState<(ItemSimulacao & { valorTxt: string; benTxt: string })[]>(() =>
    (inicial.itens?.length ? inicial.itens : [{ id: crypto.randomUUID(), tipo: 'contratacao_clt', descricao: '', valor: 0, inicio: proximo, meses: null } as ItemSimulacao]).map((i) => ({
      ...i,
      valorTxt: textoValor(i.valor),
      benTxt: textoValor(i.beneficios ?? 0),
    })),
  )
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const set = (id: string, campos: Partial<(typeof itens)[number]>) => setItens((l) => l.map((i) => (i.id === id ? { ...i, ...campos } : i)))

  async function salvar() {
    if (!nome.trim()) return setErro('Dê um nome à simulação (ex.: Contratar analista fiscal).')
    const lista: ItemSimulacao[] = itens
      .map((i) => ({ id: i.id, tipo: i.tipo, descricao: i.descricao.trim(), valor: lerNumeroBR(i.valorTxt) ?? 0, inicio: i.inicio, meses: i.meses, beneficios: lerNumeroBR(i.benTxt) ?? 0 }))
      .filter((i) => i.valor > 0)
    if (!lista.length) return setErro('Informe o valor de pelo menos um item.')
    setSalvando(true)
    const reg = { nome: nome.trim(), ativa, itens: lista, updated_at: new Date().toISOString() }
    const { error } = inicial.id ? await supabase.from('fc_simulacoes').update(reg).eq('id', inicial.id) : await supabase.from('fc_simulacoes').insert(reg)
    setSalvando(false)
    if (error) return setErro(error.message)
    onSaved()
  }

  async function excluir() {
    if (!inicial.id || !confirm('Excluir esta simulação?')) return
    const { error } = await supabase.from('fc_simulacoes').delete().eq('id', inicial.id)
    if (error) return setErro(error.message)
    onSaved()
  }

  return (
    <Modal
      title={inicial.id ? 'Editar simulação' : 'Nova simulação'}
      subtitulo="Simule antes de decidir: contratações, novas despesas, receitas, aportes, retiradas e pagamentos. Nada é lançado no caixa."
      onClose={onClose}
      largura="max-w-4xl"
      footer={
        <Rodape
          salvando={salvando}
          onClose={onClose}
          onSalvar={salvar}
          extra={
            inicial.id ? (
              <button className="btn-danger mr-auto" onClick={excluir}>
                <Trash2 className="h-4 w-4" />
                Excluir
              </button>
            ) : null
          }
        />
      }
    >
      <Erro texto={erro} />
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <Field label="Nome">
          <input className="input" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Contratar analista fiscal em fevereiro" />
        </Field>
        <label className="flex items-end gap-2 pb-2.5 text-sm font-medium text-slate-700">
          <input type="checkbox" checked={ativa} onChange={(e) => setAtiva(e.target.checked)} />
          Mostrar na projeção
        </label>
      </div>
      <div className="space-y-3">
        {itens.map((i) => {
          const t = TIPOS_SIMULACAO.find((x) => x.value === i.tipo)
          const clt = i.tipo === 'contratacao_clt' ? custoClt(lerNumeroBR(i.valorTxt) ?? 0, lerNumeroBR(i.benTxt) ?? 0, dados.config.anexo) : null
          return (
            <div key={i.id} className="grid gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200 sm:grid-cols-12">
              <Field label="O quê" className="sm:col-span-3">
                <Select value={i.tipo} onChange={(v) => set(i.id, { tipo: v as ItemSimulacao['tipo'] })} opcoes={TIPOS_SIMULACAO.map((x) => ({ value: x.value, label: x.label }))} />
              </Field>
              <Field label="Descrição" className="sm:col-span-3">
                <input className="input" value={i.descricao} onChange={(e) => set(i.id, { descricao: e.target.value })} />
              </Field>
              <Field label={i.tipo === 'contratacao_clt' ? 'Salário' : t?.recorrente ? 'Valor mensal' : 'Valor'} className="sm:col-span-2">
                <CampoValor value={i.valorTxt} onChange={(v) => set(i.id, { valorTxt: v })} />
              </Field>
              <Field label={t?.recorrente ? 'A partir de' : 'Mês'} className="sm:col-span-2">
                <CampoMes value={i.inicio} onChange={(v) => set(i.id, { inicio: v })} />
              </Field>
              {t?.recorrente ? (
                <Field label="Meses (vazio = sem fim)" className="sm:col-span-1">
                  <input className="input" type="number" min={1} value={i.meses ?? ''} onChange={(e) => set(i.id, { meses: e.target.value ? Number(e.target.value) : null })} />
                </Field>
              ) : (
                <div className="sm:col-span-1" />
              )}
              <div className="flex items-end justify-end sm:col-span-1">
                <button className="icon-btn" onClick={() => setItens((l) => l.filter((x) => x.id !== i.id))} aria-label="Remover item" title="Remover item">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              {clt && (
                <>
                  <Field label="Benefícios/mês (VT, VR, plano)" className="sm:col-span-3">
                    <CampoValor value={i.benTxt} onChange={(v) => set(i.id, { benTxt: v })} />
                  </Field>
                  <p className="self-end pb-2 text-xs text-slate-600 sm:col-span-9">
                    Custo mensal: <b className="text-slate-900">{moeda(clt.total)}</b> = salário {moeda(clt.salario)} + FGTS {moeda(clt.fgts)} + 13º {moeda(clt.decimoTerceiro)} + férias
                    + 1/3 {moeda(clt.ferias)} + FGTS s/ provisões {moeda(clt.fgtsProvisoes)}
                    {clt.inssPatronal ? ` + INSS patronal ${moeda(clt.inssPatronal)}` : ' (INSS patronal dentro do DAS no Anexo III)'}
                    {clt.beneficios ? ` + benefícios ${moeda(clt.beneficios)}` : ''}.
                  </p>
                </>
              )}
            </div>
          )
        })}
      </div>
      <button
        className="btn-secondary"
        onClick={() => setItens((l) => [...l, { id: crypto.randomUUID(), tipo: 'despesa', descricao: '', valor: 0, inicio: proximo, meses: null, valorTxt: '', benTxt: '' }])}
      >
        <Plus className="h-4 w-4" />
        Adicionar item
      </button>
    </Modal>
  )
}
