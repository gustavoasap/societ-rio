// Importação do extrato: lê o arquivo, identifica banco/agência/conta, mostra a prévia (com a natureza
// editável) e grava os movimentos novos já classificados pelos lançamentos padrão.
import { useMemo, useRef, useState } from 'react'
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, CheckCircle2, FileUp, Loader2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Modal } from '../../components/ui'
import { fmtMoeda } from '../cmv/util'
import type { Catalogo } from './catalogo'
import { CampoCodigo } from './CampoCodigo'
import { FormContaBancaria, nomeContaBancaria } from './Cadastros'
import { chavesExistentes, diaAnterior, inserirEmLotes, salvarSaldo } from './dados'
import { lerArquivoExtrato } from './extrato'
import { classificar, dataBr } from './lancamentos'
import { sugerirContaDoBanco } from './plano'
import type { ContaBancaria, ExtratoLido, MovimentoLido, Regra } from './tipos'

const dig = (s: string) => s.replace(/\D/g, '').replace(/^0+/, '')

function contaCombina(c: ContaBancaria, lido: ExtratoLido) {
  if (lido.banco && c.banco_codigo && c.banco_codigo !== lido.banco.codigo) return false
  const a = dig(c.conta)
  const b = dig(lido.conta)
  if (!a || !b) return false
  // com ou sem dígito verificador
  return a === b || a.startsWith(b) || b.startsWith(a) || a.slice(0, -1) === b || b.slice(0, -1) === a
}

export function ModalImportar({
  clienteId,
  catalogo,
  contas,
  regras,
  onClose,
  onImportado,
}: {
  clienteId: string
  catalogo: Catalogo
  contas: ContaBancaria[]
  regras: Regra[]
  onClose: () => void
  onImportado: (r: { ultimaData: string; mensagem: string }) => void
}) {
  const [lendo, setLendo] = useState(false)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [arquivo, setArquivo] = useState('')
  const [lido, setLido] = useState<(ExtratoLido & { revisar?: Set<string> }) | null>(null)
  const [movs, setMovs] = useState<MovimentoLido[]>([])
  const [contaSel, setContaSel] = useState<string>('nova')
  const [nova, setNova] = useState<Partial<ContaBancaria>>({})
  const [contaContabilExistente, setContaContabilExistente] = useState('')
  const ref = useRef<HTMLInputElement>(null)

  async function abrir(f: File | undefined) {
    if (!f) return
    setErro(null)
    setLendo(true)
    try {
      const r = await lerArquivoExtrato(f)
      if (!r.movimentos.length) throw new Error(r.avisos.join(' ') || 'Nenhum movimento encontrado no arquivo.')
      setArquivo(f.name)
      setLido(r)
      setMovs(r.movimentos)
      const combina = contas.filter((c) => contaCombina(c, r))
      const doBanco = contas.filter((c) => r.banco && c.banco_codigo === r.banco.codigo)
      const escolhida = combina[0] ?? (!r.conta && doBanco.length === 1 ? doBanco[0] : null) ?? (!r.banco && !r.conta && contas.length === 1 ? contas[0] : null)
      setContaSel(escolhida?.id ?? 'nova')
      setContaContabilExistente(escolhida?.conta_contabil ?? '')
      setNova({
        banco_codigo: r.banco?.codigo ?? '',
        banco_nome: r.banco?.nome ?? '',
        agencia: r.agencia,
        conta: r.conta,
        conta_contabil: r.banco ? (sugerirContaDoBanco(catalogo.plano, r.banco.nome)?.reduzido ?? '') : '',
      })
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
      setLido(null)
    }
    setLendo(false)
  }

  const resumo = useMemo(() => {
    const ent = movs.filter((m) => m.natureza === 'C')
    const sai = movs.filter((m) => m.natureza === 'D')
    const datas = movs.map((m) => m.data).sort()
    const soma = (l: MovimentoLido[]) => Math.round(l.reduce((s, m) => s + m.valor, 0) * 100) / 100
    return { ent: soma(ent), sai: soma(sai), nEnt: ent.length, nSai: sai.length, ini: datas[0], fim: datas[datas.length - 1] }
  }, [movs])

  const saldoConfere = lido && lido.saldoInicial !== null && lido.saldoFinal !== null ? Math.abs(lido.saldoInicial + resumo.ent - resumo.sai - lido.saldoFinal) < 0.011 : null
  const existente = contas.find((c) => c.id === contaSel)
  const contaContabil = existente ? contaContabilExistente : (nova.conta_contabil ?? '')

  async function importar() {
    if (!lido) return
    setErro(null)
    if (!contaContabil) return setErro('Informe a conta contábil do banco (código reduzido do plano de contas).')
    setGravando(true)
    try {
      let conta: ContaBancaria
      if (existente) {
        conta = existente
        if (existente.conta_contabil !== contaContabilExistente) {
          const { error } = await supabase.from('cb_contas_bancarias').update({ conta_contabil: contaContabilExistente }).eq('id', existente.id)
          if (error) throw new Error(error.message)
          conta = { ...existente, conta_contabil: contaContabilExistente }
        }
      } else {
        const { data, error } = await supabase
          .from('cb_contas_bancarias')
          .insert({
            cliente_id: clienteId,
            banco_codigo: nova.banco_codigo ?? '',
            banco_nome: nova.banco_nome ?? '',
            agencia: (nova.agencia ?? '').trim(),
            conta: (nova.conta ?? '').trim(),
            conta_contabil: nova.conta_contabil ?? '',
            historico_credito: nova.historico_credito ?? '',
            historico_debito: nova.historico_debito ?? '',
            apelido: (nova.apelido ?? '').trim(),
          })
          .select()
        if (error) throw new Error(error.message.includes('duplicate') ? 'Essa conta bancária já existe para a empresa: escolha-a na lista.' : error.message)
        conta = (data as ContaBancaria[])[0]
      }
      const ja = await chavesExistentes(conta.id, resumo.ini, resumo.fim)
      const novos = movs.filter((m) => !ja.has(m.chave))
      const linhas = novos.map((m) => ({
        cliente_id: clienteId,
        conta_bancaria_id: conta.id,
        data: m.data,
        descricao: m.descricao,
        documento: m.documento,
        valor: m.valor,
        natureza: m.natureza,
        chave: m.chave,
        arquivo,
        ...classificar(m, regras, conta, clienteId),
      }))
      await inserirEmLotes('cb_movimentos', linhas)
      const auto = linhas.filter((l) => l.contrapartida).length
      // saldos do extrato (só quando inicial + entradas − saídas = final): base do saldo do período
      let msgSaldo = ''
      if (saldoConfere) {
        const base = { cliente_id: clienteId, conta_bancaria_id: conta.id, origem: 'extrato' as const, arquivo }
        await salvarSaldo({ ...base, data: diaAnterior(resumo.ini), saldo: lido.saldoInicial! })
        await salvarSaldo({ ...base, data: resumo.fim, saldo: lido.saldoFinal! })
        msgSaldo = ` Saldo do extrato gravado: ${fmtMoeda(lido.saldoInicial!)} em ${dataBr(diaAnterior(resumo.ini))} e ${fmtMoeda(lido.saldoFinal!)} em ${dataBr(resumo.fim)}.`
      } else if (lido.saldoInicial === null || lido.saldoFinal === null) msgSaldo = ' O arquivo não traz o saldo: informe o saldo inicial em "Saldo final" para fechar com o razão.'
      onImportado({
        ultimaData: resumo.fim,
        mensagem:
          `${arquivo}: ${linhas.length} movimento(s) novo(s) em ${nomeContaBancaria(conta)}` +
          (movs.length - linhas.length ? `, ${movs.length - linhas.length} já importado(s) antes (ignorados)` : '') +
          (linhas.length ? `; ${auto} classificado(s) automaticamente pelos lançamentos padrão.` : '.') +
          msgSaldo,
      })
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
    setGravando(false)
  }

  return (
    <Modal
      title="Importar extrato bancário"
      subtitulo="OFX, CSV, Excel (.xlsx) ou PDF. Importar o mesmo período de novo não duplica os movimentos."
      onClose={onClose}
      largura="max-w-5xl"
      footer={
        lido && (
          <>
            <button className="btn-secondary btn-sm" onClick={onClose}>
              Cancelar
            </button>
            <button className="btn-primary btn-sm" onClick={importar} disabled={gravando}>
              {gravando ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />} Importar {movs.length} movimento(s)
            </button>
          </>
        )
      }
    >
      <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        <input ref={ref} type="file" accept=".ofx,.csv,.txt,.xlsx,.xls,.pdf,.html" className="hidden" onChange={(e) => abrir(e.target.files?.[0]).finally(() => (e.target.value = ''))} />
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn-primary btn-sm" onClick={() => ref.current?.click()} disabled={lendo}>
            {lendo ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />} {lido ? 'Escolher outro arquivo' : 'Escolher arquivo do extrato'}
          </button>
          {arquivo && <span className="text-sm text-slate-600">{arquivo}</span>}
        </div>
        {!lido && !lendo && <p className="mt-3 text-xs text-slate-500">Prefira OFX quando o banco oferecer: traz banco, agência, conta e a identificação de cada movimento. PDF é lido pelo texto (não funciona com extrato escaneado).</p>}
      </div>

      {erro && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600">{erro}</p>}

      {lido && (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <Cartao rotulo="Banco identificado" valor={lido.banco ? `${lido.banco.codigo} - ${lido.banco.nome}` : 'Não identificado'} sub={[lido.agencia && `Ag. ${lido.agencia}`, lido.conta && `Conta ${lido.conta}`].filter(Boolean).join(' · ') || 'Agência/conta não informadas no arquivo'} />
            <Cartao rotulo="Período" valor={`${dataBr(resumo.ini)} a ${dataBr(resumo.fim)}`} sub={`${movs.length} movimento(s)`} />
            <Cartao rotulo="Entradas (crédito no extrato)" valor={fmtMoeda(resumo.ent)} sub={`${resumo.nEnt} movimento(s) · vão a débito do banco`} cor="text-emerald-700" />
            <Cartao rotulo="Saídas (débito no extrato)" valor={fmtMoeda(resumo.sai)} sub={`${resumo.nSai} movimento(s) · vão a crédito do banco`} cor="text-rose-700" />
          </div>
          {saldoConfere !== null && (
            <p className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm ${saldoConfere ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
              {saldoConfere ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
              Saldo inicial {fmtMoeda(lido.saldoInicial!)} + entradas − saídas = {fmtMoeda(Math.round((lido.saldoInicial! + resumo.ent - resumo.sai) * 100) / 100)} · saldo final do extrato {fmtMoeda(lido.saldoFinal!)}
              {saldoConfere ? ' — confere.' : ' — não confere: revise a coluna E/S abaixo.'}
            </p>
          )}
          {lido.avisos
            .filter((a) => !a.startsWith('Saldo não confere'))
            .map((a) => (
              <p key={a} className="rounded-xl bg-amber-50 px-4 py-2 text-sm text-amber-800">
                {a}
              </p>
            ))}

          <div className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">Conta bancária da empresa</span>
              <select
                className="input cursor-pointer"
                value={contaSel}
                onChange={(e) => {
                  setContaSel(e.target.value)
                  setContaContabilExistente(contas.find((c) => c.id === e.target.value)?.conta_contabil ?? '')
                }}
              >
                {contas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {nomeContaBancaria(c)}
                    {c.conta_contabil ? ` → conta ${c.conta_contabil}` : ' (sem conta contábil)'}
                  </option>
                ))}
                <option value="nova">+ Nova conta bancária{lido.banco ? `: ${lido.banco.nome}` : ''}</option>
              </select>
            </label>
            {existente ? (
              !existente.conta_contabil && (
                <div className="max-w-md">
                  <FormContaContabil catalogo={catalogo} valor={contaContabilExistente} onChange={setContaContabilExistente} />
                </div>
              )
            ) : (
              <FormContaBancaria valor={nova} onChange={setNova} catalogo={catalogo} />
            )}
          </div>

          <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
            <div className="max-h-96 overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Data</th>
                    <th className="px-3 py-2">Descrição</th>
                    <th className="px-3 py-2">Doc.</th>
                    <th className="px-3 py-2 text-center" title="Clique para inverter entrada/saída">
                      E/S
                    </th>
                    <th className="px-3 py-2 text-right">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {movs.map((m, i) => {
                    const revisar = lido.revisar?.has(m.chave)
                    return (
                      <tr key={m.chave} className={`border-t border-slate-100 ${revisar ? 'bg-amber-50' : ''}`}>
                        <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{dataBr(m.data)}</td>
                        <td className="px-3 py-1.5 text-slate-700">{m.descricao}</td>
                        <td className="px-3 py-1.5 text-xs text-slate-500">{m.documento}</td>
                        <td className="px-3 py-1.5 text-center">
                          <button
                            className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${m.natureza === 'C' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}
                            title="Inverter entrada/saída"
                            onClick={() => setMovs(movs.map((x, j) => (j === i ? { ...x, natureza: x.natureza === 'C' ? 'D' : 'C' } : x)))}
                          >
                            {m.natureza === 'C' ? <ArrowDownLeft className="h-3 w-3" /> : <ArrowUpRight className="h-3 w-3" />}
                            {m.natureza === 'C' ? 'Entrada' : 'Saída'}
                          </button>
                        </td>
                        <td className={`px-3 py-1.5 text-right font-semibold whitespace-nowrap tabular-nums ${m.natureza === 'C' ? 'text-emerald-700' : 'text-rose-700'}`}>{fmtMoeda(m.valor)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </Modal>
  )
}

function FormContaContabil({ catalogo, valor, onChange }: { catalogo: Catalogo; valor: string; onChange: (v: string) => void }) {
  return (
    <div>
      <span className="mb-1 block text-xs font-semibold text-rose-600">Esta conta bancária ainda não tem conta contábil: informe o código reduzido</span>
      <CampoCodigo valor={valor} onChange={onChange} buscar={catalogo.buscarConta} resolver={catalogo.resolverConta} className="input" placeholder="Reduzido, classificação ou nome" />
      <span className="mt-1 block text-xs text-slate-500">{catalogo.conta(valor)?.descricao ?? ' '}</span>
    </div>
  )
}

function Cartao({ rotulo, valor, sub, cor = 'text-slate-800' }: { rotulo: string; valor: string; sub?: string; cor?: string }) {
  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
      <div className="text-xs font-semibold text-slate-500">{rotulo}</div>
      <div className={`mt-1 text-lg font-bold ${cor}`}>{valor}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-400">{sub}</div>}
    </div>
  )
}
