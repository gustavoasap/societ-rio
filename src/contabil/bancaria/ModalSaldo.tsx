// Saldo de cada conta bancária no período, para fechar com o razão: saldo inicial (do extrato ou informado)
// + entradas − saídas = saldo final, com a conferência contra o saldo do extrato dentro do período.
import { useState } from 'react'
import { AlertTriangle, CheckCircle2, Loader2, Trash2 } from 'lucide-react'
import { Modal } from '../../components/ui'
import { fmtMoeda } from '../cmv/util'
import { nomeContaBancaria } from './Cadastros'
import { diaAnterior, excluirSaldoManual, fecharSaldo, salvarSaldo, type SaldoConta } from './dados'
import { numeroBR } from './extrato'
import { dataBr, type Periodo } from './lancamentos'
import type { ContaBancaria, Movimento } from './tipos'

export function ModalSaldo({
  clienteId,
  empresaNome,
  contas,
  saldos,
  movs,
  per,
  onClose,
  onMudou,
}: {
  clienteId: string
  empresaNome: string
  contas: ContaBancaria[]
  saldos: SaldoConta[]
  movs: Movimento[]
  per: Periodo
  onClose: () => void
  onMudou: () => Promise<void>
}) {
  const [contaId, setContaId] = useState(contas[0]?.id ?? '')
  const [data, setData] = useState(diaAnterior(per.ini))
  const [valor, setValor] = useState('')
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState('')

  const linhas = contas.map((c) => {
    const s = saldos.find((x) => x.conta_bancaria_id === c.id)
    return { c, s, ...fecharSaldo(s, movs.filter((m) => m.conta_bancaria_id === c.id)) }
  })

  async function gravar() {
    const v = numeroBR(valor.trim())
    if (!contaId || !data || v === null) return setErro('Escolha a conta, a data e informe o saldo (ex.: 1.234,56 ou -50,00).')
    setGravando(true)
    setErro('')
    try {
      await salvarSaldo({ cliente_id: clienteId, conta_bancaria_id: contaId, data, saldo: v, origem: 'manual' })
      setValor('')
      await onMudou()
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
    setGravando(false)
  }

  async function tirarManual(s: SaldoConta) {
    if (!s.base_data || !confirm(`Excluir o saldo informado em ${dataBr(s.base_data)}?`)) return
    try {
      await excluirSaldoManual(s.conta_bancaria_id, s.base_data)
      await onMudou()
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
  }

  const fonte = (s: SaldoConta | undefined) =>
    !s?.base_data ? null : s.base_origem === 'manual' ? `informado em ${dataBr(s.base_data)}` : `extrato ${s.base_arquivo || ''} (saldo de ${dataBr(s.base_data)})`

  return (
    <Modal title="Saldo das contas bancárias" subtitulo={`${empresaNome} · ${dataBr(per.ini)} a ${dataBr(per.fim)}`} onClose={onClose} largura="max-w-6xl">
      <p className="mb-3 text-sm text-slate-600">
        Saldo final = saldo inicial + entradas − saídas do período. Com todos os movimentos classificados e exportados, ele é o saldo da conta contábil do banco no razão em{' '}
        <b>{dataBr(per.fim)}</b>. O saldo inicial vem do extrato importado (gravado quando o extrato confere: inicial + entradas − saídas = final) ou do saldo que você informar abaixo.
      </p>
      {erro && <div className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</div>}
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
            <tr>
              <th className="px-3 py-2">Conta bancária</th>
              <th className="px-3 py-2 text-right">Saldo inicial ({dataBr(diaAnterior(per.ini))})</th>
              <th className="px-3 py-2 text-right">Entradas</th>
              <th className="px-3 py-2 text-right">Saídas</th>
              <th className="px-3 py-2 text-right">Saldo final ({dataBr(per.fim)})</th>
              <th className="px-3 py-2">Conferência com o extrato</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map(({ c, s, inicial, ent, sai, final, calcExt, diferenca }) => (
              <tr key={c.id} className="border-t border-slate-100 align-top">
                <td className="px-3 py-2">
                  <div className="font-medium text-slate-800">{nomeContaBancaria(c)}</div>
                  <div className="text-xs text-slate-400">conta contábil {c.conta_contabil || '—'}</div>
                </td>
                <td className="px-3 py-2 text-right">
                  {inicial === null ? (
                    <span className="text-amber-700">sem saldo — informe abaixo</span>
                  ) : (
                    <>
                      <div className="font-semibold tabular-nums">{fmtMoeda(inicial)}</div>
                      <div className="text-xs text-slate-400">
                        {fonte(s)}
                        {s?.base_origem === 'manual' && (
                          <button className="ml-1 cursor-pointer text-red-600 hover:underline" onClick={() => tirarManual(s)} title="Excluir o saldo informado">
                            <Trash2 className="inline h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-emerald-700">{fmtMoeda(ent)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-red-700">{fmtMoeda(sai)}</td>
                <td className="px-3 py-2 text-right text-base font-bold tabular-nums">{final === null ? '—' : fmtMoeda(final)}</td>
                <td className="px-3 py-2 text-xs">
                  {s?.ext_data && s.ext_saldo !== null && calcExt !== null ? (
                    diferenca === 0 ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" /> confere: {s.ext_origem === 'manual' ? 'informado' : 'extrato'} {fmtMoeda(s.ext_saldo)} em {dataBr(s.ext_data)}
                      </span>
                    ) : (
                      <span className="inline-flex items-start gap-1 text-amber-800">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          {s.ext_origem === 'manual' ? 'informado' : 'extrato'} {fmtMoeda(s.ext_saldo)} em {dataBr(s.ext_data)} × calculado {fmtMoeda(calcExt)}: diferença <b>{fmtMoeda(diferenca ?? 0)}</b> (falta
                          movimento, movimento repetido ou entrada/saída trocada)
                        </span>
                      </span>
                    )
                  ) : (
                    <span className="text-slate-400">sem saldo do extrato neste período</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
        <div className="mb-2 text-sm font-semibold text-slate-700">Informar saldo (ex.: saldo do razão ou do extrato no fim de um dia)</div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs font-semibold text-slate-600">
            Conta bancária
            <select className="input mt-1 cursor-pointer py-1.5" value={contaId} onChange={(e) => setContaId(e.target.value)}>
              {contas.map((c) => (
                <option key={c.id} value={c.id}>
                  {nomeContaBancaria(c)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-600">
            Saldo no fim do dia
            <input type="date" className="input mt-1 py-1.5" value={data} onChange={(e) => setData(e.target.value)} />
          </label>
          <label className="text-xs font-semibold text-slate-600">
            Saldo (R$)
            <input className="input mt-1 w-40 py-1.5 text-right" placeholder="0,00" value={valor} onChange={(e) => setValor(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && gravar()} />
          </label>
          <button className="btn-primary btn-sm h-[2.3rem]" onClick={gravar} disabled={gravando}>
            {gravando && <Loader2 className="h-4 w-4 animate-spin" />} Gravar saldo
          </button>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Saldo informado vale mais que o do extrato no mesmo dia. Para usar como saldo inicial de {dataBr(per.ini)}, informe o saldo de {dataBr(diaAnterior(per.ini))}.
        </p>
      </div>
    </Modal>
  )
}
