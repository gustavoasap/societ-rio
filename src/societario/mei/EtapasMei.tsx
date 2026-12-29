import { useState } from 'react'
import { REGEX_VIABILIDADE } from '../../lib/format'
import { Select } from '../../components/ui'
import { ETAPAS_MEI, faseAtual, type AlteracaoMei, type CampoEtapaMei, type CampoNumeroMei, type EtapaMei } from './tipos'

type Valores = Pick<AlteracaoMei, CampoEtapaMei | CampoNumeroMei>

const CORES: Record<string, string> = {
  ok: 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:border-emerald-300',
  pendente: 'border-amber-200 bg-amber-50 text-amber-700 hover:border-amber-300',
  indeferido: 'border-rose-200 bg-rose-50 text-rose-700 hover:border-rose-300',
  andamento: 'border-sky-200 bg-sky-50 text-sky-700 hover:border-sky-300',
  neutro: 'border-slate-200 bg-slate-50 text-slate-500 hover:border-slate-300',
}

export function corEtapaMei(e: EtapaMei, valor: string) {
  if (valor === 'nao_se_aplica') return 'neutro'
  if (e.concluido.includes(valor)) return 'ok'
  if (valor === 'indeferido' || valor === 'exigencia') return 'indeferido'
  if (valor === e.opcoes[0].value) return 'pendente'
  return 'andamento'
}

/** Campo do número de protocolo: grava ao sair do campo (ou Enter). */
function CampoNumero({
  etapa,
  valor: inicial,
  onSalvar,
}: {
  etapa: NonNullable<EtapaMei['numero']>
  valor: string | null
  onSalvar: (v: string | null) => void
}) {
  const [valor, setValor] = useState(inicial ?? '')
  const [ultimo, setUltimo] = useState(inicial ?? '')
  // Valor mudou por fora (recarga): atualiza o campo
  if ((inicial ?? '') !== ultimo) {
    setUltimo(inicial ?? '')
    setValor(inicial ?? '')
  }
  const foraDoPadrao = etapa.campo === 'numero_viabilidade' && valor !== '' && !REGEX_VIABILIDADE.test(valor)

  function salvar() {
    const v = valor.trim()
    if (v === (inicial ?? '')) return
    onSalvar(v || null)
  }

  return (
    <label className="mt-2 block">
      <span className="mb-1 block text-[0.6875rem] font-semibold text-slate-500">{etapa.label}</span>
      <input
        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-sm tracking-wider outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
        value={valor}
        placeholder={etapa.exemplo}
        onChange={(e) => setValor(e.target.value.toUpperCase().replace(/\s+/g, ''))}
        onBlur={salvar}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      {foraDoPadrao && <span className="mt-1 block text-[0.6875rem] text-amber-600">Padrão usual: 3 letras + 10 números</span>}
    </label>
  )
}

/** Cards das etapas (status + nº de protocolo), com destaque na fase atual. */
export function EtapasMei({
  valores,
  onEtapa,
  onNumero,
  compacto = false,
}: {
  /** Em espaço estreito (janela do formulário): 3 colunas em vez de 5 */
  compacto?: boolean
  valores: Valores
  onEtapa: (campo: CampoEtapaMei, valor: string) => void
  onNumero: (campo: CampoNumeroMei, valor: string | null) => void
}) {
  const fase = faseAtual(valores)
  return (
    <div className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${compacto ? 'lg:grid-cols-3' : 'lg:grid-cols-5'}`}>
      {ETAPAS_MEI.map((e, i) => {
        const cor = corEtapaMei(e, valores[e.campo])
        const atual = fase?.campo === e.campo
        return (
          <div
            key={e.campo}
            className={`relative rounded-xl border p-3 ${atual ? 'border-brand-300 bg-brand-50/60 ring-2 ring-brand-200' : 'border-slate-100 bg-slate-50/60'}`}
          >
            {atual && <span className="absolute -top-2 right-3 rounded-full bg-brand-600 px-2 py-0.5 text-[0.625rem] font-bold text-white uppercase">Fase atual</span>}
            <div className="mb-2 flex items-center gap-2">
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full text-[0.625rem] font-bold text-white ${cor === 'ok' ? 'bg-emerald-500' : cor === 'pendente' ? 'bg-amber-400' : cor === 'indeferido' ? 'bg-rose-500' : cor === 'neutro' ? 'bg-slate-400' : 'bg-sky-500'}`}
              >
                {cor === 'ok' ? '✓' : i + 1}
              </span>
              <span className="text-xs font-semibold text-slate-700">{e.label}</span>
            </div>
            <Select
              value={valores[e.campo]}
              onChange={(v) => onEtapa(e.campo, v)}
              opcoes={e.opcoes}
              className={`w-full rounded-lg border px-2.5 py-1.5 text-sm font-medium outline-none transition ${CORES[cor]}`}
            />
            {e.numero && <CampoNumero etapa={e.numero} valor={valores[e.numero.campo]} onSalvar={(v) => onNumero(e.numero!.campo, v)} />}
          </div>
        )
      })}
    </div>
  )
}
