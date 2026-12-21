import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Loader2, Search, Square } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { formatarData } from '../lib/format'
import { Modal } from '../components/ui'
import { formatarCnpj, type Cliente } from './tipos'
import { formatarIe, iePrincipal, type CadastroSefaz } from './sefazCadastro'
import { consultarIeSefaz, propor, ufDoEndereco, type Proposta } from './consultaIeSefaz'

const cod = (n: number) => String(n).padStart(3, '0')

interface Linha {
  c: Cliente
  status: 'fila' | 'consultando' | 'ok' | 'erro' | 'aplicado'
  cad: CadastroSefaz | null
  aviso: string | null
  proposta: Proposta | null
  marcado: boolean
}

/** Consulta a inscrição estadual na SEFAZ-SP (certificado da ASAP) e preenche a Base. */
export function ConsultaIe({
  clientes,
  onClose,
  onFeito,
  iniciar = false,
}: {
  clientes: Cliente[]
  onClose: () => void
  onFeito: () => void
  iniciar?: boolean
}) {
  const elegiveis = clientes.filter((c) => c.cnpj && (ufDoEndereco(c.endereco) ?? 'SP') === 'SP')
  const foraSp = clientes.filter((c) => c.cnpj && ufDoEndereco(c.endereco) && ufDoEndereco(c.endereco) !== 'SP').length
  const [linhas, setLinhas] = useState<Linha[]>(() => elegiveis.map((c) => ({ c, status: 'fila', cad: null, aviso: null, proposta: null, marcado: false })))
  const [rodando, setRodando] = useState(false)
  const [aplicando, setAplicando] = useState(false)
  const [erroGeral, setErroGeral] = useState<string | null>(null)
  const parar = useRef(false)
  const iniciou = useRef(false)

  const alterar = (id: string, p: Partial<Linha>) => setLinhas((l) => l.map((x) => (x.c.id === id ? { ...x, ...p } : x)))

  async function consultar() {
    setRodando(true)
    setErroGeral(null)
    parar.current = false
    const fila = linhas.filter((l) => l.status === 'fila' || l.status === 'erro')
    for (let i = 0; i < fila.length; i++) {
      if (parar.current) break
      const { c } = fila[i]
      alterar(c.id, { status: 'consultando' })
      try {
        const r = await consultarIeSefaz(c.cnpj!)
        const cad = iePrincipal(r.cadastros)
        const proposta = cad ? propor(c, cad) : null
        alterar(c.id, {
          status: 'ok',
          cad,
          aviso: r.aviso ?? (cad && !cad.habilitada ? 'IE não habilitada na SEFAZ' : null),
          proposta,
          marcado: !!proposta?.marcar,
        })
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        alterar(c.id, { status: 'erro', aviso: msg })
        // Problema do serviço (certificado, SEFAZ fora): não adianta seguir
        if (/certificado|SEFAZ não respondeu|recusou|HTTP 5|servidor respondeu/i.test(msg) && i === 0) {
          setErroGeral(msg)
          break
        }
      }
      // Intervalo entre consultas (a SEFAZ bloqueia consumo excessivo)
      if (i < fila.length - 1) await new Promise((r) => setTimeout(r, 1200))
    }
    setRodando(false)
  }

  useEffect(() => {
    if (iniciar && !iniciou.current && elegiveis.length) {
      iniciou.current = true
      consultar()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function aplicar() {
    setAplicando(true)
    for (const l of linhas.filter((x) => x.marcado && x.proposta)) {
      const { error } = await supabase.from('adm_clientes').update({ inscricao: l.proposta!.inscricao, tipo_inscricao: l.proposta!.tipo }).eq('id', l.c.id)
      alterar(l.c.id, error ? { aviso: `Não gravou: ${error.message}` } : { status: 'aplicado', marcado: false })
    }
    setAplicando(false)
    onFeito()
  }

  const feitas = linhas.filter((l) => l.status !== 'fila' && l.status !== 'consultando').length
  const marcados = linhas.filter((l) => l.marcado).length
  const pendentes = linhas.filter((l) => l.status === 'fila' || l.status === 'erro').length

  return (
    <Modal
      title="Consultar inscrição estadual na SEFAZ-SP"
      subtitulo="Consulta Cadastro da NF-e, com o certificado digital da ASAP"
      onClose={() => !rodando && !aplicando && onClose()}
      largura="max-w-[min(96vw,1200px)]"
      footer={
        <>
          <span className="mr-auto text-sm text-slate-500">
            {feitas} de {linhas.length} consultada(s)
          </span>
          {rodando ? (
            <button className="btn-secondary" onClick={() => (parar.current = true)}>
              <Square className="h-4 w-4" />
              Parar
            </button>
          ) : (
            pendentes > 0 && (
              <button className="btn-secondary" onClick={consultar} disabled={aplicando}>
                <Search className="h-4 w-4" />
                Consultar {pendentes} empresa(s)
              </button>
            )
          )}
          <button className="btn-primary" onClick={aplicar} disabled={rodando || aplicando || !marcados}>
            {aplicando ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            Gravar {marcados} na Base
          </button>
        </>
      }
    >
      <p className="text-sm text-slate-600">
        Para cada empresa, a SEFAZ-SP informa a IE e se está habilitada. Marque o que quer gravar na Base (número da IE e tipo de inscrição); nada é gravado sem
        você confirmar. Há um pequeno intervalo entre as consultas para a SEFAZ não bloquear por excesso.
        {foraSp > 0 && <> {foraSp} empresa(s) com endereço fora de SP ficaram de fora.</>}
      </p>
      {erroGeral && <p className="rounded-xl bg-rose-50 px-4 py-2 text-sm text-rose-600">{erroGeral}</p>}
      {!linhas.length && <p className="py-6 text-center text-sm text-slate-400">Nenhuma empresa de SP com CNPJ nesta lista.</p>}
      {linhas.length > 0 && (
        <div className="max-h-[55vh] overflow-auto rounded-2xl bg-white ring-1 ring-slate-200/70">
          <table className="w-full table-fixed text-sm">
            <thead className="sticky top-0 bg-white text-left text-[0.6875rem] font-bold tracking-wide text-slate-400 uppercase">
              <tr className="border-b border-slate-100">
                <th className="w-10 py-2.5 pl-4" />
                <th className="w-[30%] px-2 py-2.5">Empresa</th>
                <th className="w-[16%] px-2 py-2.5">No cadastro</th>
                <th className="w-[24%] px-2 py-2.5">SEFAZ-SP</th>
                <th className="py-2.5 pr-4 pl-2">O que fazer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 align-top">
              {linhas.map((l) => (
                <tr key={l.c.id}>
                  <td className="py-2.5 pl-4">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-brand-600"
                      disabled={!l.proposta || l.status === 'aplicado'}
                      checked={l.marcado}
                      onChange={(e) => alterar(l.c.id, { marcado: e.target.checked })}
                      aria-label={`Gravar IE de ${l.c.razao_social}`}
                    />
                  </td>
                  <td className="px-2 py-2.5">
                    <span className="font-mono text-xs text-slate-400">{cod(l.c.codigo)}</span>{' '}
                    <span className="font-semibold text-slate-800">{l.c.razao_social}</span>
                    <div className="font-mono text-xs text-slate-400">{formatarCnpj(l.c.cnpj)}</div>
                  </td>
                  <td className="px-2 py-2.5 text-xs text-slate-600">
                    {l.c.inscricao ? <span className="font-mono">{l.c.inscricao}</span> : <span className="text-slate-400">sem número</span>}
                    <div className="text-slate-400">
                      {l.c.tipo_inscricao
                        ? { estadual: 'Estadual', municipal: 'Municipal', ambas: 'Estadual e municipal' }[l.c.tipo_inscricao]
                        : 'tipo não informado'}
                    </div>
                  </td>
                  <td className="px-2 py-2.5 text-xs">
                    {l.status === 'fila' && <span className="text-slate-400">Na fila</span>}
                    {l.status === 'consultando' && (
                      <span className="flex items-center gap-1 text-slate-500">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Consultando...
                      </span>
                    )}
                    {l.cad && (
                      <>
                        <span className="font-mono font-semibold text-slate-800">{formatarIe(l.cad.ie)}</span>{' '}
                        <span
                          className={`rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold ${l.cad.habilitada ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}
                        >
                          {l.cad.habilitada ? 'Habilitada' : 'Não habilitada'}
                        </span>
                        <div className="text-slate-500">
                          {[l.cad.regime, l.cad.inicioAtividade && `início ${formatarData(l.cad.inicioAtividade)}`, l.cad.municipio]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </>
                    )}
                    {l.aviso && <div className={l.status === 'erro' ? 'font-medium text-rose-600' : 'text-amber-700'}>{l.aviso}</div>}
                  </td>
                  <td className="py-2.5 pr-4 pl-2 text-xs">
                    {l.status === 'aplicado' ? (
                      <span className="font-semibold text-emerald-700">Gravado na Base</span>
                    ) : l.proposta ? (
                      <span className={l.proposta.marcar ? 'text-slate-700' : 'text-amber-700'}>{l.proposta.texto}</span>
                    ) : l.status === 'ok' ? (
                      <span className="text-slate-400">{l.cad?.habilitada ? 'Cadastro já confere' : 'Nada a gravar'}</span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  )
}
