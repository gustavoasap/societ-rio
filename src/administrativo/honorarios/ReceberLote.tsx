import { useMemo, useState } from 'react'
import { Check, Search } from 'lucide-react'
import { lerNumeroBR, moedaDigitada } from '../../lib/format'
import { CampoData, CampoMes } from '../../components/CampoData'
import { Field, Modal } from '../../components/ui'
import { hojeIso, type Linha } from './calculo'
import { nomeMes, salvarMensal, valorTexto } from './util'

const so = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/**
 * Recebimento em lote: uma data e um valor para várias empresas de uma competência.
 * Lista só os honorários em aberto do mês escolhido; valor em branco = valor do mês de cada empresa.
 */
export function ReceberLote({
  linhas,
  mesInicial,
  onClose,
  onSalvo,
}: {
  /** Todas as linhas do controle (todas as competências) */
  linhas: Linha[]
  mesInicial: string
  onClose: () => void
  onSalvo: () => void
}) {
  const [data, setData] = useState(hojeIso())
  const [valor, setValor] = useState('')
  const [mes, setMes] = useState(mesInicial)
  const [obs, setObs] = useState('')
  const [busca, setBusca] = useState('')
  const [marcados, setMarcados] = useState<Set<string>>(new Set())
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  const emAberto = useMemo(
    () =>
      linhas
        .filter((l) => l.competencia === mes && l.aberto > 0 && !l.mensal?.recebido_em)
        .sort((a, b) => a.cliente.codigo - b.cliente.codigo),
    [linhas, mes],
  )
  const visiveis = useMemo(() => {
    const t = so(busca.trim())
    const dig = busca.replace(/\D/g, '')
    if (!t) return emAberto
    return emAberto.filter(
      (l) =>
        so(l.cliente.razao_social).includes(t) ||
        so(l.cliente.nome_fantasia ?? '').includes(t) ||
        String(l.cliente.codigo).padStart(3, '0').includes(t) ||
        (dig.length >= 3 && (l.cliente.cnpj ?? '').replace(/\D/g, '').includes(dig)),
    )
  }, [emAberto, busca])
  const escolhidas = emAberto.filter((l) => marcados.has(l.cliente.id))
  const v = valor.trim() ? lerNumeroBR(valor) : null
  const total = escolhidas.reduce((s, l) => s + (v ?? l.valor), 0)
  const todosVisiveis = visiveis.length > 0 && visiveis.every((l) => marcados.has(l.cliente.id))

  function trocarMes(m: string) {
    setMes(m)
    setMarcados(new Set())
  }

  function alternar(id: string) {
    setMarcados((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }

  async function salvar() {
    if (!data) return setErro('Informe a data do recebimento.')
    if (valor.trim() && (v === null || v <= 0)) return setErro('Valor recebido inválido.')
    if (!escolhidas.length) return setErro('Selecione as empresas que pagaram nessa data.')
    setErro(null)
    setSalvando(true)
    const r = await Promise.all(
      escolhidas.map((l) =>
        salvarMensal(l.cliente.id, l.competencia, {
          recebido_em: data,
          valor_recebido: v ?? l.valor,
          origem: 'manual',
          ...(obs.trim() ? { observacao: obs.trim() } : {}),
        }).then((x) => ({ l, error: x.error })),
      ),
    )
    setSalvando(false)
    const falhas = r.filter((x) => x.error)
    if (falhas.length)
      return setErro(
        `Não foi possível gravar ${falhas.length} de ${r.length}: ` +
          falhas.map((x) => `${x.l.cliente.razao_social} (${x.error!.message})`).join('; '),
      )
    onSalvo()
  }

  return (
    <Modal
      title="Receber em lote"
      subtitulo="Mesma data e mesmo valor para as empresas selecionadas"
      onClose={onClose}
      largura="max-w-3xl"
      footer={
        <>
          <span className="mr-auto text-sm text-slate-500">
            {escolhidas.length} empresa(s) · {valorTexto(total)}
          </span>
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary from-emerald-500 to-emerald-600" onClick={salvar} disabled={salvando || !escolhidas.length}>
            <Check className="h-4 w-4" />
            {salvando ? 'Salvando...' : `Marcar ${escolhidas.length || ''} como recebido(s)`}
          </button>
        </>
      }
    >
      {erro && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600">{erro}</p>}
      <div className="grid gap-4 rounded-2xl bg-white p-4 ring-1 ring-slate-200/70 sm:grid-cols-3">
        <Field label="Data do recebimento *">
          <CampoData id="lote-data" className="input" value={data} onChange={setData} />
        </Field>
        <Field label="Valor recebido (cada empresa)">
          <input
            id="lote-valor"
            className="input"
            inputMode="decimal"
            placeholder="Em branco = valor do mês"
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            onBlur={() => valor.trim() && setValor(moedaDigitada(valor))}
          />
        </Field>
        <Field label="Competência">
          <CampoMes value={mes} onChange={trocarMes} />
        </Field>
        <Field label="Observação" className="sm:col-span-3">
          <input className="input" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: PIX, boleto, pago em dinheiro" />
        </Field>
      </div>

      <div className="rounded-2xl bg-white ring-1 ring-slate-200/70">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-600">
            <input
              type="checkbox"
              className="h-4 w-4 accent-emerald-600"
              checked={todosVisiveis}
              disabled={!visiveis.length}
              onChange={() =>
                setMarcados((s) => {
                  const n = new Set(s)
                  for (const l of visiveis) {
                    if (todosVisiveis) n.delete(l.cliente.id)
                    else n.add(l.cliente.id)
                  }
                  return n
                })
              }
            />
            {busca.trim() ? 'Marcar os encontrados' : 'Marcar todos'}
          </label>
          <div className="relative ml-auto min-w-56 flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              className="input py-2 pl-9"
              placeholder="Buscar empresa, código ou CNPJ"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              autoFocus
            />
          </div>
        </div>
        {!emAberto.length ? (
          <p className="px-4 py-6 text-center text-sm text-slate-500">Nenhum honorário em aberto em {nomeMes(mes)}.</p>
        ) : !visiveis.length ? (
          <p className="px-4 py-6 text-center text-sm text-slate-500">Nenhuma empresa encontrada para “{busca}”.</p>
        ) : (
          <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto text-sm">
            {visiveis.map((l) => {
              const sel = marcados.has(l.cliente.id)
              const difere = sel && v !== null && Math.abs(v - l.valor) > 0.009
              return (
                <li key={l.cliente.id}>
                  <label className={`flex cursor-pointer items-center gap-3 px-4 py-2 hover:bg-slate-50 ${sel ? 'bg-emerald-50/60' : ''}`}>
                    <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={sel} onChange={() => alternar(l.cliente.id)} />
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-mono text-xs text-slate-400">{String(l.cliente.codigo).padStart(3, '0')}</span>{' '}
                      <span className="font-semibold text-slate-800">{l.cliente.razao_social}</span>
                      {l.parceiro && <span className="text-xs text-violet-600"> · parceiro {l.parceiro.nome}</span>}
                    </span>
                    <span className="text-right whitespace-nowrap tabular-nums">
                      <span className="font-semibold">{valorTexto(l.aberto)}</span>
                      {difere && (
                        <span className={`block text-[0.6875rem] ${v! < l.aberto ? 'text-amber-600' : 'text-slate-500'}`}>
                          {v! < l.aberto ? `fica parcial: falta ${valorTexto(l.aberto - v!)}` : `recebe ${valorTexto(v!)}`}
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </Modal>
  )
}
