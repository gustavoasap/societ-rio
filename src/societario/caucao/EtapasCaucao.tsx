import { useState } from 'react'
import { ArrowRightLeft, Check, Pencil, RotateCcw } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { formatarData, formatarMoeda, lerNumeroBR, moedaDigitada } from '../../lib/format'
import { Select } from '../../components/ui'
import { CampoData } from '../../components/CampoData'
import { ETAPAS, estadoEtapas, faseAtual, prontoParaTransferir, type EstadoEtapa, type IdEtapa } from './etapas'
import { resultado, type Caucao, type Junta } from './tipos'

const hojeISO = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const brl = (v: number | null | undefined) => (v === null || v === undefined ? '' : moedaDigitada(String(v).replace('.', ',')))

const COR_CIRCULO: Record<EstadoEtapa, string> = { ok: 'bg-emerald-500', parcial: 'bg-sky-500', pendente: 'bg-amber-400' }
const COR_CAMPO: Record<EstadoEtapa, string> = {
  ok: 'border-emerald-200 bg-emerald-50/60',
  parcial: 'border-sky-200 bg-sky-50/60',
  pendente: 'border-amber-200 bg-amber-50/50',
}

/** Campos de valor/data de cada etapa no caução. */
const CAMPOS: Record<Exclude<IdEtapa, 'transferencia'>, { valor: keyof Caucao; data: keyof Caucao }> = {
  caucao: { valor: 'valor_caucao', data: 'data_recebimento' },
  taxa: { valor: 'taxa_junta', data: 'data_pagamento_taxa' },
  certificado: { valor: 'valor_certificado', data: 'data_pagamento_certificado' },
}

/**
 * Cards de etapas do cliente (igual aos cards de Processos Societários): preencha valor e data
 * direto na linha, sem abrir o cadastro. A 4ª etapa transfere o lucro/prejuízo para o resultado.
 */
export function EtapasCaucao({
  caucao: c,
  juntas,
  valorCertificadoSugerido,
  onSalvo,
  onEditar,
}: {
  caucao: Caucao
  juntas: Junta[]
  valorCertificadoSugerido: number | null
  onSalvo: (msg?: string) => void
  onEditar: () => void
}) {
  const estados = estadoEtapas(c)
  const atual = faseAtual(c)
  const [form, setForm] = useState(() => ({
    caucao: { valor: brl(c.valor_caucao), data: c.data_recebimento ?? '' },
    taxa: { valor: brl(c.taxa_junta), data: c.data_pagamento_taxa ?? '', uf: c.junta_uf ?? '' },
    certificado: { valor: brl(c.valor_certificado ?? valorCertificadoSugerido), data: c.data_pagamento_certificado ?? '' },
    transferencia: { data: c.data_apropriacao ?? hojeISO() },
  }))
  const [salvando, setSalvando] = useState<IdEtapa | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  async function gravar(id: IdEtapa, alt: Record<string, string | number | null>, msg?: string) {
    setSalvando(id)
    setErro(null)
    const { error } = await supabase.from('soc_caucoes').update(alt).eq('id', c.id)
    setSalvando(null)
    if (error) return setErro(error.message)
    onSalvo(msg)
  }

  function salvarEtapa(id: Exclude<IdEtapa, 'transferencia'>) {
    const f = form[id]
    const valor = f.valor.trim() ? lerNumeroBR(f.valor) : null
    if (f.valor.trim() && valor === null) return setErro('Valor não reconhecido.')
    if (f.data && f.data > hojeISO()) return setErro('A data não pode estar no futuro.')
    const alt: Record<string, string | number | null> = { [CAMPOS[id].valor]: valor, [CAMPOS[id].data]: f.data || null }
    if (id === 'taxa') alt.junta_uf = form.taxa.uf || null
    gravar(id, alt)
  }

  const set = <K extends keyof typeof form>(id: K, campo: string, v: string) => setForm((x) => ({ ...x, [id]: { ...x[id], [campo]: v } }))
  const mudou = (id: Exclude<IdEtapa, 'transferencia'>) => {
    const f = form[id]
    const valorAtual = c[CAMPOS[id].valor] as number | null
    const v = f.valor.trim() ? lerNumeroBR(f.valor) : null
    return v !== valorAtual || (f.data || null) !== c[CAMPOS[id].data] || (id === 'taxa' && (form.taxa.uf || null) !== c.junta_uf)
  }

  const res = resultado(c)
  const pronto = prontoParaTransferir(c)

  return (
    <div className="space-y-3">
      {erro && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-600">{erro}</p>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {ETAPAS.map((e, i) => {
          const est = estados[e.id]
          const ehAtual = atual === e.id
          return (
            <div
              key={e.id}
              className={`relative flex flex-col rounded-xl border p-3 ${ehAtual ? 'border-brand-300 bg-brand-50/60 ring-2 ring-brand-200' : 'border-slate-100 bg-slate-50/60'}`}
            >
              {ehAtual && (
                <span className="absolute -top-2 right-3 rounded-full bg-brand-600 px-2 py-0.5 text-[0.625rem] font-bold text-white uppercase">Fase atual</span>
              )}
              <div className="mb-2 flex items-center gap-2">
                <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[0.625rem] font-bold text-white ${COR_CIRCULO[est]}`}>
                  {est === 'ok' ? '✓' : i + 1}
                </span>
                <span className="text-xs font-semibold text-slate-600">{e.label}</span>
              </div>

              {e.id !== 'transferencia' ? (
                <div className="flex flex-1 flex-col gap-2">
                  {e.id === 'taxa' && (
                    <Select
                      value={form.taxa.uf}
                      onChange={(uf) => {
                        const j = juntas.find((x) => x.uf === uf)
                        setForm((x) => ({ ...x, taxa: { ...x.taxa, uf, valor: j ? brl(j.taxa) : x.taxa.valor } }))
                      }}
                      opcoes={juntas.map((j) => ({ value: j.uf, label: `${j.uf} · ${j.nome} (${formatarMoeda(j.taxa)})` }))}
                      vazio="Junta..."
                      className={`w-full rounded-lg border px-2.5 py-1.5 text-sm outline-none ${COR_CAMPO[est]}`}
                    />
                  )}
                  <input
                    className={`w-full rounded-lg border px-2.5 py-1.5 text-sm font-medium tabular-nums outline-none ${COR_CAMPO[est]}`}
                    placeholder="Valor R$ 0,00"
                    value={form[e.id].valor}
                    onChange={(ev) => set(e.id as 'caucao', 'valor', ev.target.value)}
                    onBlur={(ev) => set(e.id as 'caucao', 'valor', moedaDigitada(ev.target.value))}
                  />
                  <div className="flex gap-1">
                    <CampoData
                      className={`w-full rounded-lg border px-2.5 py-1.5 text-sm outline-none ${COR_CAMPO[est]}`}
                      value={form[e.id].data}
                      onChange={(v) => set(e.id as 'caucao', 'data', v)}
                      placeholder={e.id === 'caucao' ? 'Recebido em' : 'Pago em'}
                    />
                    <button type="button" className="btn-secondary btn-sm px-2 text-xs" onClick={() => set(e.id as 'caucao', 'data', hojeISO())} title="Hoje">
                      Hoje
                    </button>
                  </div>
                  {(e.id === 'taxa' || e.id === 'certificado') && (
                    <button
                      type="button"
                      className="text-left text-[0.6875rem] text-slate-500 underline-offset-2 hover:underline"
                      onClick={() => setForm((x) => ({ ...x, [e.id]: { ...x[e.id as 'certificado'], valor: 'R$ 0,00', data: '' } }))}
                      title="Valor 0: a etapa fica concluída sem data"
                    >
                      Não se aplica (R$ 0,00)
                    </button>
                  )}
                  {mudou(e.id) && (
                    <button type="button" className="btn-primary btn-sm mt-auto" disabled={salvando === e.id} onClick={() => salvarEtapa(e.id as 'caucao')}>
                      <Check className="h-3.5 w-3.5" />
                      {salvando === e.id ? 'Salvando...' : 'Salvar'}
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex flex-1 flex-col gap-2">
                  <div className={`rounded-lg px-2.5 py-1.5 text-sm font-bold tabular-nums ${res > 0 ? 'bg-emerald-50 text-emerald-700' : res < 0 ? 'bg-rose-50 text-rose-600' : 'bg-white text-slate-500'}`}>
                    {res < 0 ? 'Prejuízo' : 'Lucro'} {formatarMoeda(res)}
                  </div>
                  {c.data_apropriacao ? (
                    <>
                      <p className="text-xs text-emerald-700">
                        Transferido em <b>{formatarData(c.data_apropriacao)}</b>. Cliente finalizado.
                      </p>
                      <button
                        type="button"
                        className="btn-secondary btn-sm mt-auto"
                        disabled={salvando === 'transferencia'}
                        onClick={() => confirm('Desfazer a transferência? O cliente volta para a lista de ativos.') && gravar('transferencia', { data_apropriacao: null }, `${c.cliente} voltou para os ativos.`)}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Desfazer
                      </button>
                    </>
                  ) : (
                    <>
                      <CampoData
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm outline-none"
                        value={form.transferencia.data}
                        onChange={(v) => set('transferencia', 'data', v)}
                        placeholder="Data da transferência"
                      />
                      {!pronto && <p className="text-[0.6875rem] text-amber-700">Ainda há etapa pendente: o saldo pode mudar.</p>}
                      <button
                        type="button"
                        className="btn-primary btn-sm mt-auto"
                        disabled={salvando === 'transferencia' || !form.transferencia.data}
                        onClick={() => {
                          if (!pronto && !confirm('Caução, taxa ou certificado ainda pendente. Transferir mesmo assim?')) return
                          gravar(
                            'transferencia',
                            { data_apropriacao: form.transferencia.data },
                            `${c.cliente}: ${res < 0 ? 'prejuízo' : 'lucro'} de ${formatarMoeda(Math.abs(res))} transferido para o resultado em ${formatarData(form.transferencia.data)}. Cliente movido para Finalizados.`,
                          )
                        }}
                      >
                        <ArrowRightLeft className="h-3.5 w-3.5" />
                        Transferir para resultado
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
      <div className="flex justify-end">
        <button type="button" className="btn-ghost btn-sm" onClick={onEditar}>
          <Pencil className="h-3.5 w-3.5" />
          Abrir cadastro completo
        </button>
      </div>
    </div>
  )
}
