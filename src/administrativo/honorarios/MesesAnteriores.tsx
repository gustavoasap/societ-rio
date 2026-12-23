import { useCallback, useMemo, useState } from 'react'
import { BookOpen, Check, FileCode2, FileUp, Keyboard, Search } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { formatarData } from '../../lib/format'
import { Modal, Select } from '../../components/ui'
import { CampoData, CampoMes } from '../../components/CampoData'
import { lerArquivoRazao, lerRazao } from '../../contabil/fornecedores/razao'
import { lerXml, type ItemXml } from '../../fiscal/mei/xml'
import { expandirZips } from '../arquivosZip'
import { competenciaDe, mesDe, mesHoje, vencimentoDe, type ClienteHon, type ConfigHon } from './calculo'
import {
  lerNfseHonorarios,
  lerRazaoHonorarios,
  novoInicio,
  planejar,
  type EstadoDoMes,
  type Ignorado,
  type ItemPlano,
  type LidoFontes,
  type MesDaNota,
  type TipoConta,
} from './anteriores'
import { mesCurto, nomeMes, valorTexto } from './util'

type Aba = 'razao' | 'nfse' | 'manual'

/** Linha a gravar em adm_hon_mensal (só com as colunas que mudam: o upsert não apaga as outras). */
type Registro = { cliente_id: string; competencia: string } & Record<string, unknown>

const ABAS: { id: Aba; label: string; icone: typeof BookOpen }[] = [
  { id: 'razao', label: 'Razão contábil', icone: BookOpen },
  { id: 'nfse', label: 'XML das NFS-e', icone: FileCode2 },
  { id: 'manual', label: 'Manual (mês a mês)', icone: Keyboard },
]

/** Grava em grupos com as mesmas colunas (o upsert em lote preencheria com nulo as que faltam). */
async function gravar(registros: Registro[]) {
  const grupos = new Map<string, Registro[]>()
  for (const r of registros) {
    const k = Object.keys(r).sort().join(',')
    grupos.set(k, [...(grupos.get(k) ?? []), r])
  }
  const agora = new Date().toISOString()
  for (const g of grupos.values())
    for (let i = 0; i < g.length; i += 200) {
      const { error } = await supabase
        .from('adm_hon_mensal')
        .upsert(
          g.slice(i, i + 200).map((r) => ({ ...r, atualizado_em: agora })),
          { onConflict: 'cliente_id,competencia' },
        )
      if (error) return error.message
    }
  return null
}

/**
 * Informar meses anteriores (e qualquer mês até o atual) no Controle de Honorários: faturado e recebido
 * pelo Razão contábil, pelos XMLs das NFS-e emitidas ou à mão. Só entra o devido pelo cliente no mês.
 */
export function MesesAnteriores({
  clientes,
  estado,
  cfg,
  hoje,
  onClose,
  onSalvo,
}: {
  clientes: ClienteHon[]
  estado: EstadoDoMes
  cfg: ConfigHon
  hoje: string
  onClose: () => void
  onSalvo: () => void
}) {
  const [aba, setAba] = useState<Aba>('razao')
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [feito, setFeito] = useState<string | null>(null)
  const nomes = useMemo(() => new Map(clientes.map((c) => [c.id, c])), [clientes])
  const nomeCliente = useCallback((id: string) => nomes.get(id)?.razao_social ?? id, [nomes])
  const refs = useMemo(() => clientes.map((c) => ({ ...c, status: c.status as string })), [clientes])

  // Razão e NFS-e: o que foi lido e o plano
  const [arquivo, setArquivo] = useState<string | null>(null)
  const [tipoConta, setTipoConta] = useState<TipoConta>('clientes')
  const [mesDaNota, setMesDaNota] = useState<MesDaNota>('mesmo')
  const [recebidaNaEmissao, setRecebidaNaEmissao] = useState(false)
  const [lido, setLido] = useState<LidoFontes | null>(null)
  const [itensXml, setItensXml] = useState<ItemXml[] | null>(null)
  const [lendo, setLendo] = useState(false)
  const [verIgnorados, setVerIgnorados] = useState(false)

  // Leitura das NFS-e depende das opções (mês da nota, recebida na emissão)
  const lidoAtual = useMemo(
    () => (aba === 'nfse' ? (itensXml ? lerNfseHonorarios(itensXml, refs, { mesDaNota, recebidaNaEmissao }) : null) : aba === 'razao' ? lido : null),
    [aba, itensXml, refs, mesDaNota, recebidaNaEmissao, lido],
  )
  const plano = useMemo(() => {
    if (!lidoAtual || !lidoAtual.meses.length) return null
    const p = planejar({
      faturados: lidoAtual.faturados,
      recebidos: lidoAtual.recebidos,
      estado,
      deMes: lidoAtual.meses[0],
      ateMes: mesHoje(),
      nomeCliente,
      tolerancia: Math.max(0.01, Number(cfg.tarifa_boleto ?? 0)),
    })
    return { itens: p.itens, ignorados: [...lidoAtual.ignorados, ...p.ignorados] }
  }, [lidoAtual, estado, cfg.tarifa_boleto, nomeCliente])

  function trocarAba(a: Aba) {
    setAba(a)
    setErro(null)
    setAviso(null)
    setFeito(null)
    setArquivo(null)
    setLido(null)
    setItensXml(null)
    setVerIgnorados(false)
  }

  async function lerRazaoArquivo(f: File) {
    setErro(null)
    setFeito(null)
    setLendo(true)
    try {
      const r = lerRazao(await lerArquivoRazao(f))
      const l = lerRazaoHonorarios(r, tipoConta, refs)
      if (!l.meses.length) throw new Error('Não encontrei lançamentos no razão.')
      setArquivo(f.name)
      setLido(l)
      setAviso(r.avisos.join(' ') || null)
    } catch (e) {
      setErro(`Não foi possível ler o razão: ${e instanceof Error ? e.message.replace('da conta de fornecedores', 'da conta de clientes/honorários') : e}`)
    } finally {
      setLendo(false)
    }
  }

  async function lerNotas(files: File[]) {
    if (!files.length) return
    setErro(null)
    setFeito(null)
    setLendo(true)
    try {
      const { r, erros } = await expandirZips(files, (n) => /\.xml$/i.test(n))
      const parser = new DOMParser()
      const todos: ItemXml[] = erros.map((m) => ({ k: 'ign', arquivo: m.split(':')[0], motivo: m }))
      for (const { arquivo: a } of r) {
        try {
          todos.push(...lerXml(parser.parseFromString(await a.text(), 'application/xml'), a.name))
        } catch {
          todos.push({ k: 'ign', arquivo: a.name, motivo: 'Não consegui ler o arquivo' })
        }
      }
      setArquivo(`${r.length} XML(s)`)
      setItensXml(todos)
    } finally {
      setLendo(false)
    }
  }

  /** Grava o plano do razão/NFS-e e ajusta o início do controle, se preciso. */
  async function gravarPlano(itens: ItemPlano[], fonte: string) {
    const meses = [...new Set(itens.map((i) => i.mes))]
    const ini = novoInicio(meses, cfg.inicio, cfg.inadimplencia_desde)
    if (ini && !confirmarInicio(ini)) return
    setSalvando(true)
    setErro(null)
    const registros: Registro[] = itens.map((i) => {
      const r: Registro = { cliente_id: i.clienteId, competencia: competenciaDe(i.mes) }
      if (i.valorAjustado !== undefined) {
        r.valor_ajustado = i.valorAjustado
        r.motivo_ajuste = i.valorAjustado === null ? null : `${fonte}: ${i.refs.join(', ')}`.slice(0, 300)
      }
      if (i.valorRecebido !== null) {
        r.recebido_em = i.recebidoEm
        r.valor_recebido = i.valorRecebido
        r.origem = 'manual'
        r.observacao = `Informado pelo ${fonte}: ${i.refs.join(', ')}`.slice(0, 500)
      }
      return r
    })
    const msg = (await gravar(registros)) ?? (ini ? await atualizarInicio(ini) : null)
    setSalvando(false)
    if (msg) return setErro(msg)
    setFeito(`${itens.length} mês(es) de cliente gravado(s)${ini?.inicio ? `. O controle agora começa em ${nomeMes(mesDe(ini.inicio))}` : ''}.`)
    onSalvo()
  }

  function confirmarInicio(ini: { inicio?: string; inadimplencia_desde?: string }) {
    const partes: string[] = []
    if (ini.inicio) partes.push(`O Controle de Honorários passa a começar em ${nomeMes(mesDe(ini.inicio))}: todos os clientes com honorário na Base entram nesses meses.`)
    if (ini.inadimplencia_desde)
      partes.push(
        `Os meses em aberto desde ${nomeMes(mesDe(ini.inadimplencia_desde))} entram na lista de Inadimplentes, e a planilha importada do sistema deixa de valer para esses meses.`,
      )
    return confirm(`Há meses anteriores ao controle.\n\n${partes.join('\n\n')}\n\nContinuar?`)
  }

  async function atualizarInicio(ini: { inicio?: string; inadimplencia_desde?: string }) {
    const { error } = await supabase
      .from('adm_hon_config')
      .update({ ...ini, updated_at: new Date().toISOString() })
      .eq('id', 1)
    return error?.message ?? null
  }

  // ---------------------------------------------------------------------------
  // Manual
  // ---------------------------------------------------------------------------
  const [mesManual, setMesManual] = useState(() => {
    const ini = mesDe(cfg.inicio)
    const m = Number(ini.slice(5, 7)) === 1 ? `${Number(ini.slice(0, 4)) - 1}-12` : `${ini.slice(0, 4)}-${String(Number(ini.slice(5, 7)) - 1).padStart(2, '0')}`
    return m
  })
  const [buscaManual, setBuscaManual] = useState('')
  const [verForaManual, setVerForaManual] = useState(false)
  const [edicao, setEdicao] = useState<Record<string, { valor: string; recebido: boolean; data: string; valorRecebido: string }>>({})

  const linhasManual = useMemo(() => {
    const q = buscaManual.trim().toLowerCase()
    return clientes
      .filter((c) => !q || `${c.codigo} ${c.razao_social} ${c.nome_fantasia ?? ''} ${c.cnpj ?? ''}`.toLowerCase().includes(q))
      .map((c) => ({ c, e: estado(c.id, mesManual) }))
      .sort((a, b) => a.c.codigo - b.c.codigo)
  }, [clientes, estado, mesManual, buscaManual])
  const devidosManual = linhasManual.filter((l) => !l.e.motivo)
  const foraManual = linhasManual.filter((l) => l.e.motivo)

  const num = (s: string) => {
    if (!s.trim()) return null
    const v = Number(s.replace(/\./g, '').replace(',', '.'))
    return Number.isFinite(v) ? Math.round(v * 100) / 100 : null
  }
  const txt = (v: number) => v.toFixed(2).replace('.', ',')
  const atual = (id: string) => {
    const e = estado(id, mesManual)
    return (
      edicao[`${id}|${mesManual}`] ?? {
        valor: e.valor || e.base ? txt(e.valor || e.base || 0) : '',
        recebido: e.recebido > 0,
        data: e.recebidoEm ?? vencimentoDe(mesManual, cfg.dia_vencimento, cfg.vence_mes_seguinte),
        valorRecebido: e.recebido > 0 ? txt(e.recebido) : '',
      }
    )
  }
  const editar = (id: string, campos: Partial<{ valor: string; recebido: boolean; data: string; valorRecebido: string }>) =>
    setEdicao((x) => ({ ...x, [`${id}|${mesManual}`]: { ...atual(id), ...campos } }))
  const alterados = Object.keys(edicao)

  async function gravarManual() {
    const registros: Registro[] = []
    for (const k of alterados) {
      const [id, mes] = k.split('|')
      const ed = edicao[k]
      const e = estado(id, mes)
      if (e.motivo) continue
      const valor = num(ed.valor)
      if (valor === null) return setErro(`${nomeCliente(id)} (${mesCurto(mes)}): valor do mês inválido.`)
      const r: Registro = {
        cliente_id: id,
        competencia: competenciaDe(mes),
        valor_ajustado: e.base !== null && Math.abs(e.base - valor) < 0.01 ? null : valor,
        motivo_ajuste: e.base !== null && Math.abs(e.base - valor) < 0.01 ? null : 'Informado manualmente (meses anteriores)',
      }
      if (ed.recebido) {
        const vr = ed.valorRecebido ? num(ed.valorRecebido) : valor
        if (vr === null || !ed.data) return setErro(`${nomeCliente(id)} (${mesCurto(mes)}): informe a data e o valor recebido.`)
        Object.assign(r, { recebido_em: ed.data, valor_recebido: vr, origem: 'manual' })
      } else Object.assign(r, { recebido_em: null, valor_recebido: null, origem: null })
      registros.push(r)
    }
    if (!registros.length) return
    const ini = novoInicio([...new Set(registros.map((r) => mesDe(r.competencia)))], cfg.inicio, cfg.inadimplencia_desde)
    if (ini && !confirmarInicio(ini)) return
    setSalvando(true)
    setErro(null)
    const msg = (await gravar(registros)) ?? (ini ? await atualizarInicio(ini) : null)
    setSalvando(false)
    if (msg) return setErro(msg)
    setEdicao({})
    setFeito(`${registros.length} cliente(s)/mês gravado(s)${ini?.inicio ? `. O controle agora começa em ${nomeMes(mesDe(ini.inicio))}` : ''}.`)
    onSalvo()
  }

  const ignorados: Ignorado[] = plano?.ignorados ?? []
  const totalFat = plano?.itens.reduce((s, i) => s + (i.faturado ?? 0), 0) ?? 0
  const totalRec = plano?.itens.reduce((s, i) => s + i.recebido, 0) ?? 0

  return (
    <Modal
      title="Informar meses anteriores"
      subtitulo="Faturado e recebido de cada cliente, pelo Razão contábil, pelos XMLs das NFS-e ou à mão. Só entra o que o cliente devia no mês."
      onClose={onClose}
      largura="max-w-6xl"
      footer={
        <>
          {aba !== 'manual' && plano && plano.ignorados.length > 0 && (
            <button className="btn-secondary mr-auto" onClick={() => setVerIgnorados((v) => !v)}>
              {verIgnorados ? 'Ver o que entra' : `Ver ${plano.ignorados.length} fora da regra`}
            </button>
          )}
          <button className="btn-secondary" onClick={onClose}>
            Fechar
          </button>
          {aba !== 'manual' && plano && !feito && (
            <button className="btn-primary" disabled={salvando || !plano.itens.length} onClick={() => gravarPlano(plano.itens, aba === 'razao' ? 'Razão contábil' : 'XML das NFS-e')}>
              <Check className="h-4 w-4" />
              {salvando ? 'Gravando...' : `Gravar ${plano.itens.length} mês(es) de cliente`}
            </button>
          )}
          {aba === 'manual' && (
            <button className="btn-primary" disabled={salvando || !alterados.length} onClick={gravarManual}>
              <Check className="h-4 w-4" />
              {salvando ? 'Gravando...' : `Gravar ${alterados.length} alteração(ões)`}
            </button>
          )}
        </>
      }
    >
      <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
        {ABAS.map((a) => (
          <button
            key={a.id}
            onClick={() => trocarAba(a.id)}
            className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold ${aba === a.id ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
          >
            <a.icone className="h-4 w-4" />
            {a.label}
          </button>
        ))}
      </div>

      <p className="rounded-xl bg-sky-50 px-4 py-2.5 text-xs text-sky-800">
        Regras aplicadas: mês pago pelo <b>parceiro</b> (ex.: Way Group) não é do cliente; empresa aberta do <b>dia 20</b> em diante só paga a partir do mês
        seguinte; mês <b>suspenso</b>, futuro ou sem mensalidade fica de fora. Meses anteriores ao início do controle ({nomeMes(mesDe(cfg.inicio))}) passam a
        fazer parte dele, e os que ficarem em aberto entram nos Inadimplentes.
      </p>

      {erro && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600">{erro}</p>}
      {aviso && <p className="rounded-xl bg-amber-50 px-4 py-3 text-xs text-amber-800">{aviso}</p>}
      {feito && <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">{feito}</p>}

      {aba === 'razao' && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-500">Conta do razão</span>
            <Select
              value={tipoConta}
              onChange={(v) => {
                setTipoConta(v as TipoConta)
                setLido(null)
                setArquivo(null)
              }}
              opcoes={[
                { value: 'clientes', label: 'Clientes / Honorários a receber (D = faturado, C = recebido)' },
                { value: 'receita', label: 'Receita de honorários (C = faturado)' },
              ]}
              className="input w-[26rem]"
            />
          </label>
          <label className="flex flex-1 cursor-pointer flex-col items-center gap-1 rounded-2xl border-2 border-dashed border-slate-300 bg-white p-4 text-center hover:border-brand-400">
            <FileUp className="h-6 w-6 text-brand-500" />
            <span className="text-sm font-semibold text-slate-700">{lendo ? 'Lendo...' : arquivo ? `Arquivo: ${arquivo} (clique para trocar)` : 'Escolher o razão (.xlsx, .csv ou .xls/HTML)'}</span>
            <span className="text-xs text-slate-500">Razão analítico com uma subconta por cliente, ou o cliente no histórico.</span>
            <input
              type="file"
              accept=".xlsx,.csv,.txt,.xls,.htm,.html"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) lerRazaoArquivo(f)
                e.target.value = ''
              }}
            />
          </label>
        </div>
      )}

      {aba === 'nfse' && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-500">A nota se refere ao</span>
              <Select
                value={mesDaNota}
                onChange={(v) => setMesDaNota(v as MesDaNota)}
                opcoes={[
                  { value: 'mesmo', label: 'Mês da competência/emissão da nota' },
                  { value: 'anterior', label: 'Mês anterior ao da nota' },
                ]}
                className="input w-72"
              />
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={recebidaNaEmissao} onChange={(e) => setRecebidaNaEmissao(e.target.checked)} />
              A nota é emitida no recebimento (marcar como recebido na data da nota)
            </label>
          </div>
          <label className="flex flex-1 cursor-pointer flex-col items-center gap-1 rounded-2xl border-2 border-dashed border-slate-300 bg-white p-4 text-center hover:border-brand-400">
            <FileUp className="h-6 w-6 text-brand-500" />
            <span className="text-sm font-semibold text-slate-700">{lendo ? 'Lendo...' : arquivo ? `${arquivo} (clique para trocar)` : 'Escolher os XMLs das NFS-e emitidas (vários ou .zip)'}</span>
            <span className="text-xs text-slate-500">NFS-e padrão nacional ou municipal (ABRASF). O tomador é ligado ao cliente pelo CNPJ/CPF.</span>
            <input
              type="file"
              accept=".xml,.zip"
              multiple
              className="hidden"
              onChange={(e) => {
                lerNotas([...(e.target.files ?? [])])
                e.target.value = ''
              }}
            />
          </label>
        </div>
      )}

      {aba !== 'manual' && plano && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Cartao rotulo="Meses lidos" valor={`${mesCurto(lidoAtual!.meses[0])} a ${mesCurto(lidoAtual!.meses[lidoAtual!.meses.length - 1])}`} />
            <Cartao rotulo="Faturado (devido)" valor={valorTexto(totalFat)} />
            <Cartao rotulo="Recebido" valor={valorTexto(totalRec)} cor="text-emerald-700" />
            <Cartao rotulo="Fora da regra" valor={String(plano.ignorados.length)} cor="text-slate-500" />
          </div>
          <div className="max-h-[45vh] overflow-auto rounded-2xl bg-white ring-1 ring-slate-200/70">
            {!verIgnorados ? (
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-white text-left text-[0.6875rem] font-bold tracking-wide text-slate-400 uppercase">
                  <tr className="border-b border-slate-100">
                    <th className="px-3 py-2">Mês</th>
                    <th className="px-2 py-2">Cliente</th>
                    <th className="px-2 py-2 text-right">Base</th>
                    <th className="px-2 py-2 text-right">Faturado</th>
                    <th className="px-2 py-2 text-right">Recebido</th>
                    <th className="px-2 py-2">Em</th>
                    <th className="px-2 py-2">Origem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {plano.itens.map((i) => (
                    <tr key={`${i.clienteId}|${i.mes}`}>
                      <td className="px-3 py-1.5 whitespace-nowrap">{mesCurto(i.mes)}</td>
                      <td className="px-2 py-1.5">
                        <span className="font-mono text-xs text-slate-400">{String(nomes.get(i.clienteId)?.codigo ?? '').padStart(3, '0')}</span>{' '}
                        <span className="font-semibold text-slate-800">{nomeCliente(i.clienteId)}</span>
                      </td>
                      <td className="px-2 py-1.5 text-right text-slate-500 tabular-nums">{i.base !== null ? valorTexto(i.base) : '—'}</td>
                      <td className={`px-2 py-1.5 text-right tabular-nums ${i.valorAjustado ? 'font-semibold text-amber-700' : ''}`}>
                        {i.faturado !== null ? valorTexto(i.faturado) : '—'}
                      </td>
                      <td className="px-2 py-1.5 text-right text-emerald-700 tabular-nums">{i.recebido ? valorTexto(i.recebido) : '—'}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap text-slate-600">{i.recebidoEm ? formatarData(i.recebidoEm) : ''}</td>
                      <td className="max-w-72 truncate px-2 py-1.5 text-xs text-slate-500" title={i.refs.join('\n')}>
                        {i.refs.join(', ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-white text-left text-[0.6875rem] font-bold tracking-wide text-slate-400 uppercase">
                  <tr className="border-b border-slate-100">
                    <th className="px-3 py-2">Mês</th>
                    <th className="px-2 py-2">Cliente / tomador</th>
                    <th className="px-2 py-2 text-right">Valor</th>
                    <th className="px-2 py-2">Motivo</th>
                    <th className="px-2 py-2">Origem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ignorados.map((i, k) => (
                    <tr key={k}>
                      <td className="px-3 py-1.5 whitespace-nowrap">{i.mes ? mesCurto(i.mes) : '—'}</td>
                      <td className="px-2 py-1.5 font-medium text-slate-700">{i.nome}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{i.valor ? valorTexto(i.valor) : '—'}</td>
                      <td className="px-2 py-1.5 text-xs text-slate-600">{i.motivo}</td>
                      <td className="max-w-72 truncate px-2 py-1.5 text-xs text-slate-500" title={i.ref}>
                        {i.ref}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {!verIgnorados && !plano.itens.length && <p className="p-8 text-center text-sm text-slate-400">Nada devido pelos clientes nesses lançamentos.</p>}
          </div>
          <p className="text-xs text-slate-500">
            Faturado diferente da Base vira valor ajustado do mês (em laranja). Cada recebimento paga o mês indicado ou o mais antigo em aberto até o mês do
            recebimento; diferença até a tarifa do boleto ({valorTexto(Number(cfg.tarifa_boleto ?? 0))}) conta como recebido integral.
          </p>
        </>
      )}

      {aba === 'manual' && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <CampoMes value={mesManual} onChange={(m) => setMesManual(m > mesDe(hoje) ? mesDe(hoje) : m)} />
            <div className="relative min-w-56 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input pl-10" placeholder="Buscar cliente, código ou CNPJ" value={buscaManual} onChange={(e) => setBuscaManual(e.target.value)} />
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={verForaManual} onChange={(e) => setVerForaManual(e.target.checked)} />
              Ver os fora da regra ({foraManual.length})
            </label>
          </div>
          <div className="max-h-[50vh] overflow-auto rounded-2xl bg-white ring-1 ring-slate-200/70">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-white text-left text-[0.6875rem] font-bold tracking-wide text-slate-400 uppercase">
                <tr className="border-b border-slate-100">
                  <th className="px-3 py-2">Cliente</th>
                  <th className="px-2 py-2 text-right">Base</th>
                  <th className="px-2 py-2">Valor do mês</th>
                  <th className="px-2 py-2">Recebido</th>
                  <th className="px-2 py-2">Data</th>
                  <th className="px-2 py-2">Valor recebido</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {devidosManual.map(({ c, e }) => {
                  const a = atual(c.id)
                  const mudou = !!edicao[`${c.id}|${mesManual}`]
                  return (
                    <tr key={c.id} className={mudou ? 'bg-amber-50/50' : ''}>
                      <td className="px-3 py-1.5">
                        <span className="font-mono text-xs text-slate-400">{String(c.codigo).padStart(3, '0')}</span>{' '}
                        <span className="font-semibold text-slate-800">{c.razao_social}</span>
                      </td>
                      <td className="px-2 py-1.5 text-right text-slate-500 tabular-nums">{e.base !== null ? valorTexto(e.base) : '—'}</td>
                      <td className="px-2 py-1.5">
                        <input className="input w-28 py-1 text-right text-sm" value={a.valor} onChange={(ev) => editar(c.id, { valor: ev.target.value })} placeholder="0,00" />
                      </td>
                      <td className="px-2 py-1.5">
                        <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={a.recebido} onChange={(ev) => editar(c.id, { recebido: ev.target.checked })} />
                      </td>
                      <td className="px-2 py-1.5">
                        {a.recebido && <CampoData className="input w-36 py-1 text-sm" value={a.data} onChange={(v) => editar(c.id, { data: v })} />}
                      </td>
                      <td className="px-2 py-1.5">
                        {a.recebido && (
                          <input
                            className="input w-28 py-1 text-right text-sm"
                            value={a.valorRecebido}
                            onChange={(ev) => editar(c.id, { valorRecebido: ev.target.value })}
                            placeholder={a.valor || '0,00'}
                          />
                        )}
                      </td>
                    </tr>
                  )
                })}
                {verForaManual &&
                  foraManual.map(({ c, e }) => (
                    <tr key={c.id} className="bg-slate-50/70 text-slate-400">
                      <td className="px-3 py-1.5">
                        <span className="font-mono text-xs">{String(c.codigo).padStart(3, '0')}</span> {c.razao_social}
                      </td>
                      <td className="px-2 py-1.5 text-xs" colSpan={5}>
                        {e.motivo}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
            {!devidosManual.length && <p className="p-8 text-center text-sm text-slate-400">Nenhum cliente devia mensalidade em {nomeMes(mesManual)}.</p>}
          </div>
          <p className="text-xs text-slate-500">
            {devidosManual.length} cliente(s) devendo em {nomeMes(mesManual)}. Altere o valor (fica como valor ajustado se for diferente da Base) e marque o que
            foi recebido. As alterações de vários meses são gravadas juntas.
          </p>
        </>
      )}
    </Modal>
  )
}

function Cartao({ rotulo, valor, cor = 'text-slate-800' }: { rotulo: string; valor: string; cor?: string }) {
  return (
    <div className="rounded-2xl bg-white p-3 ring-1 ring-slate-200/70">
      <div className="text-xs font-semibold text-slate-500">{rotulo}</div>
      <div className={`mt-1 truncate text-lg font-extrabold tabular-nums ${cor}`}>{valor}</div>
    </div>
  )
}
