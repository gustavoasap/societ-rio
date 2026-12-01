// Trazer nota de compra de outra empresa (intercompany): a nota foi faturada para uma empresa e a mercadoria vendida por outra.
// A nota sai do CMV da empresa de origem e entra no da empresa que vendeu — uma única vez.
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Modal } from '../../components/ui'
import { BuscaCliente } from '../../components/BuscaCliente'
import { CampoMes } from '../../components/CampoData'
import { normalizarConfig, resumoNotas, type ConfigCmv, type MovCmv, type ResumoNota } from './calculo'
import { fmtCnpj, fmtMoeda, fmtQtd, mesCurto } from './util'

export interface EmpresaOrigem {
  id: string
  codigo: number
  razao_social: string
  cnpj: string | null
  regime_tributario: string | null
}

export interface OrigemCarregada {
  id: string // id da apuração
  status: 'aberta' | 'fechada'
  movimento: MovCmv[]
  config: ConfigCmv
}

export function TrazerNotaModal({
  empresas,
  mesDestino,
  nomeDestino,
  onClose,
  onTrazer,
}: {
  empresas: EmpresaOrigem[]
  mesDestino: string
  nomeDestino: string
  onClose: () => void
  onTrazer: (empresa: EmpresaOrigem, comp: string, origem: OrigemCarregada, notas: ResumoNota[]) => void
}) {
  const [empresaId, setEmpresaId] = useState('')
  const [comp, setComp] = useState(mesDestino)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [origem, setOrigem] = useState<OrigemCarregada | null>(null)
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set())
  const empresa = empresas.find((e) => e.id === empresaId) ?? null

  useEffect(() => {
    if (!empresaId || !comp) return
    let vivo = true
    ;(async () => {
      setCarregando(true)
      setErro(null)
      setOrigem(null)
      setMarcadas(new Set())
      const { data, error } = await supabase
        .from('cmv_apuracoes')
        .select('id, status, movimento, config')
        .eq('cliente_id', empresaId)
        .eq('competencia', `${comp}-01`)
        .maybeSingle()
      if (!vivo) return
      setCarregando(false)
      if (error) return setErro(error.message)
      if (!data) return setErro(`A empresa escolhida não tem apuração de CMV em ${mesCurto(comp)}. Importe o registro de entradas dela nesse mês primeiro.`)
      const reg = empresas.find((e) => e.id === empresaId)?.regime_tributario ?? null
      const r = data as { id: string; status: 'aberta' | 'fechada'; movimento: MovCmv[]; config: Partial<ConfigCmv> }
      setOrigem({ id: r.id, status: r.status, movimento: r.movimento ?? [], config: normalizarConfig(r.config, reg) })
    })()
    return () => {
      vivo = false
    }
  }, [empresaId, comp, empresas])

  const notas = useMemo(() => (origem ? resumoNotas(origem.movimento, origem.config).filter((n) => n.tratamento === 'compra' && !n.veioDeEmpresa) : []), [origem])
  const disponivel = (n: ResumoNota) => !n.excluida && !n.movidaPara && !n.foraPorCfop && !n.cedidaPara
  const escolhidas = notas.filter((n) => marcadas.has(n.chave))

  return (
    <Modal
      title="Trazer nota de compra de outra empresa"
      subtitulo={`Nota faturada para outra empresa e vendida por ${nomeDestino} · entra em ${mesCurto(mesDestino)}`}
      largura="max-w-5xl"
      onClose={onClose}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn-primary"
            disabled={!empresa || !origem || !escolhidas.length || origem.status === 'fechada'}
            onClick={() => empresa && origem && onTrazer(empresa, comp, origem, escolhidas)}
          >
            Trazer {escolhidas.length || ''} nota(s)
          </button>
        </>
      }
    >
      <p className="rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-800">
        A nota <b>sai do CMV da empresa de origem</b> (fica como “cedida”) e <b>entra no CMV desta empresa</b>, contada uma única vez. Entra sem crédito de ICMS/PIS/COFINS
        (a NF não está no nome desta empresa), com todos os tributos no custo. As duas empresas são recalculadas em sequência. Dá para desfazer pela aba Notas de qualquer
        uma das duas. <b>Fiscal:</b> a mercadoria só pode estar nesta empresa com uma NF de venda entre as empresas (CFOP 5102/6102) — emita-a para regularizar.
      </p>
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
        <div>
          <span className="mb-1.5 block text-xs font-semibold text-slate-600">Empresa que comprou (origem da nota)</span>
          <BuscaCliente itens={empresas} value={empresaId} onChange={setEmpresaId} />
        </div>
        <div>
          <span className="mb-1.5 block text-xs font-semibold text-slate-600">Competência da nota na origem</span>
          <CampoMes value={comp} onChange={setComp} />
        </div>
      </div>
      {empresa && (
        <p className="text-xs text-slate-500">
          CNPJ {fmtCnpj(empresa.cnpj)} — não é filial desta empresa (filiais já são consolidadas na matriz automaticamente).
        </p>
      )}
      {carregando && <p className="text-sm text-slate-400">Carregando as notas de compra...</p>}
      {erro && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{erro}</p>}
      {origem?.status === 'fechada' && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">O mês {mesCurto(comp)} da empresa de origem está fechado. Reabra-o para ceder notas dele.</p>
      )}
      {origem && (
        <div className="max-h-96 overflow-auto rounded-xl bg-white ring-1 ring-slate-200">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-50 text-[0.6875rem] text-slate-500 uppercase">
              <tr>
                <th className="px-2 py-2 text-left" />
                <th className="px-2 py-2 text-left">Data</th>
                <th className="px-2 py-2 text-left">Nota</th>
                <th className="px-2 py-2 text-left">Fornecedor</th>
                <th className="px-2 py-2 text-right">Qtd</th>
                <th className="px-2 py-2 text-right">Custo</th>
                <th className="px-2 py-2 text-left">Situação na origem</th>
              </tr>
            </thead>
            <tbody>
              {notas.map((n) => {
                const ok = disponivel(n)
                return (
                  <tr key={n.chave} className={`border-t border-slate-100 ${ok ? '' : 'text-slate-400'}`}>
                    <td className="px-2 py-1.5">
                      <input
                        type="checkbox"
                        className="h-4 w-4 cursor-pointer"
                        disabled={!ok || origem.status === 'fechada'}
                        checked={marcadas.has(n.chave)}
                        onChange={(e) =>
                          setMarcadas((x) => {
                            const s = new Set(x)
                            if (e.target.checked) s.add(n.chave)
                            else s.delete(n.chave)
                            return s
                          })
                        }
                      />
                    </td>
                    <td className="px-2 py-1.5 whitespace-nowrap">{n.data ? n.data.split('-').reverse().join('/') : '—'}</td>
                    <td className="px-2 py-1.5 font-mono text-xs">{n.nota}</td>
                    <td className="px-2 py-1.5">
                      <div className="max-w-80 truncate">{n.nome}</div>
                      <div className="text-xs text-slate-400">{fmtCnpj(n.doc)}</div>
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{fmtQtd(n.qtd)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{fmtMoeda(n.custo)}</td>
                    <td className="px-2 py-1.5 text-xs">
                      {n.cedidaPara
                        ? `já cedida à empresa ${String(n.cedidaPara.codigo).padStart(3, '0')} (${mesCurto(n.cedidaPara.comp)})`
                        : n.excluida
                          ? 'desconsiderada'
                          : n.movidaPara
                            ? `levada para ${mesCurto(n.movidaPara)}`
                            : n.foraPorCfop
                              ? `fora pelo CFOP ${n.foraPorCfop}`
                              : 'disponível'}
                    </td>
                  </tr>
                )
              })}
              {!notas.length && (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-slate-400">
                    Nenhuma nota de compra nesse mês da empresa de origem.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {escolhidas.length > 0 && (
        <p className="text-sm text-slate-700">
          {escolhidas.length} nota(s) · {fmtMoeda(escolhidas.reduce((s, n) => s + n.custo, 0))} (valor na origem; aqui entra com os tributos no custo).
        </p>
      )}
    </Modal>
  )
}
