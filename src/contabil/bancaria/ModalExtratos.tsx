// Extratos importados da empresa (por conta bancária, arquivo e dia da importação), com exclusão do extrato inteiro.
import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react'
import { Modal } from '../../components/ui'
import { fmtMoeda } from '../cmv/util'
import { nomeContaBancaria } from './Cadastros'
import { carregarExtratos, chaveExtrato, excluirExtrato, extratosRepetidos, type Extrato } from './dados'
import { dataBr } from './lancamentos'
import type { ContaBancaria } from './tipos'

const CAIXA = 'h-5 w-5 shrink-0 cursor-pointer accent-brand-600'

export function ModalExtratos({
  clienteId,
  empresaNome,
  contas,
  onClose,
  onExcluido,
}: {
  clienteId: string
  empresaNome: string
  contas: ContaBancaria[]
  onClose: () => void
  /** Recarrega a tela principal depois de uma exclusão. */
  onExcluido: (mensagem: string) => Promise<void>
}) {
  const [lista, setLista] = useState<Extrato[] | null>(null)
  const [erro, setErro] = useState('')
  const [aberto, setAberto] = useState<string | null>(null)
  const [comExportados, setComExportados] = useState(false)
  const [excluindo, setExcluindo] = useState(false)

  const contasMap = useMemo(() => new Map(contas.map((c) => [c.id, c])), [contas])
  const repetidos = useMemo(() => extratosRepetidos(lista ?? []), [lista])
  const nomeConta = (id: string) => {
    const c = contasMap.get(id)
    return c ? nomeContaBancaria(c) : 'Conta excluída'
  }

  const carregar = useCallback(async () => {
    try {
      setLista(await carregarExtratos(clienteId))
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
  }, [clienteId])
  useEffect(() => {
    carregar()
  }, [carregar])

  const abrir = (k: string | null) => {
    setAberto(k)
    setComExportados(false)
    setErro('')
  }

  const excluir = async (e: Extrato) => {
    setExcluindo(true)
    setErro('')
    try {
      const n = await excluirExtrato(clienteId, e, comExportados)
      const ficaram = e.movimentos - n
      abrir(null)
      await carregar()
      await onExcluido(
        `Extrato "${e.arquivo || 'sem nome'}" (${nomeConta(e.conta_bancaria_id)}): ${n} movimento(s) excluído(s)` +
          (ficaram > 0 ? `; ${ficaram} já exportado(s) mantido(s).` : '.') +
          (e.baixas ? ' As baixas de notas foram desfeitas.' : ''),
      )
    } catch (x) {
      setErro(x instanceof Error ? x.message : String(x))
    } finally {
      setExcluindo(false)
    }
  }

  return (
    <Modal title="Extratos importados" subtitulo={empresaNome} onClose={onClose} largura="max-w-6xl">
      <p className="mb-3 text-sm text-slate-600">
        Cada linha é um arquivo importado numa conta bancária. Excluir apaga os movimentos daquele arquivo; se importar o extrato de novo, eles voltam.
      </p>
      {erro && <div className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</div>}
      {!lista ? (
        <div className="flex items-center gap-2 py-10 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando extratos…
        </div>
      ) : !lista.length ? (
        <div className="py-10 text-center text-sm text-slate-500">Nenhum extrato importado para esta empresa.</div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-3 py-2">Importado em</th>
                <th className="px-3 py-2">Conta bancária</th>
                <th className="px-3 py-2">Arquivo</th>
                <th className="px-3 py-2">Período</th>
                <th className="px-3 py-2 text-right">Movimentos</th>
                <th className="px-3 py-2 text-right">Entradas</th>
                <th className="px-3 py-2 text-right">Saídas</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {lista.map((e) => {
                const k = chaveExtrato(e)
                const rep = repetidos.get(k)
                const n = comExportados ? e.movimentos : e.movimentos - e.exportados
                return (
                  <Fragment key={k}>
                    <tr className={`border-t border-slate-100 ${aberto === k ? 'bg-red-50/60' : ''}`}>
                      <td className="px-3 py-2 whitespace-nowrap">{dataBr(e.importado)}</td>
                      <td className="px-3 py-2">{nomeConta(e.conta_bancaria_id)}</td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-slate-800">{e.arquivo || <i className="text-slate-400">sem nome</i>}</div>
                        <div className="mt-0.5 flex flex-wrap gap-1 text-[0.6875rem]">
                          <Selo cor="slate">{e.classificados} classificado(s)</Selo>
                          {e.baixas > 0 && <Selo cor="brand">{e.baixas} baixa(s) de nota</Selo>}
                          {e.exportados > 0 && <Selo cor="amber">{e.exportados} exportado(s)</Selo>}
                          {rep && (
                            <span
                              className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 font-semibold text-red-700"
                              title={rep.map((x) => `${x.arquivo} · ${nomeConta(x.conta_bancaria_id)} · importado em ${dataBr(x.importado)}`).join('\n')}
                            >
                              <AlertTriangle className="h-3 w-3" />
                              Parece repetido{rep.some((x) => x.conta_bancaria_id !== e.conta_bancaria_id) ? ' (em outra conta)' : ''}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {dataBr(e.ini)} a {dataBr(e.fim)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{e.movimentos}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-emerald-700">{fmtMoeda(e.entradas)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-red-700">{fmtMoeda(e.saidas)}</td>
                      <td className="px-3 py-2 text-right">
                        <button className="btn-secondary btn-sm text-red-700 hover:bg-red-50" onClick={() => abrir(aberto === k ? null : k)} disabled={excluindo}>
                          <Trash2 className="h-4 w-4" /> Excluir
                        </button>
                      </td>
                    </tr>
                    {aberto === k && (
                      <tr className="bg-red-50/60">
                        <td colSpan={8} className="px-3 pt-1 pb-3">
                          <div className="rounded-xl border border-red-200 bg-white p-3 text-sm">
                            <div className="font-semibold text-red-800">
                              Excluir o extrato "{e.arquivo || 'sem nome'}" de {nomeConta(e.conta_bancaria_id)}?
                            </div>
                            <ul className="mt-1 list-disc pl-5 text-slate-600">
                              {e.baixas > 0 && <li>As {e.baixas} baixa(s) de notas feitas por esses movimentos serão desfeitas; as notas voltam a ficar em aberto.</li>}
                              {e.exportados > 0 && !comExportados && <li>Os {e.exportados} movimento(s) já exportado(s) serão mantidos.</li>}
                            </ul>
                            {e.exportados > 0 && (
                              <label className="mt-2 flex cursor-pointer items-start gap-2 text-slate-700">
                                <input type="checkbox" className={CAIXA} checked={comExportados} onChange={(x) => setComExportados(x.target.checked)} />
                                <span>
                                  Excluir também os {e.exportados} já exportado(s).{' '}
                                  <span className="text-slate-500">Os lançamentos já levados para o sistema contábil não são desfeitos lá.</span>
                                </span>
                              </label>
                            )}
                            <div className="mt-3 flex gap-2">
                              <button className="btn-danger btn-sm" onClick={() => excluir(e)} disabled={excluindo || n === 0}>
                                {excluindo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Excluir {n} movimento(s)
                              </button>
                              <button className="btn-secondary btn-sm" onClick={() => abrir(null)} disabled={excluindo}>
                                Cancelar
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  )
}

function Selo({ cor, children }: { cor: 'slate' | 'brand' | 'amber'; children: ReactNode }) {
  const c = { slate: 'bg-slate-100 text-slate-600', brand: 'bg-brand-50 text-brand-700', amber: 'bg-amber-100 text-amber-800' }[cor]
  return <span className={`rounded-full px-2 py-0.5 font-semibold ${c}`}>{children}</span>
}
