import { useCallback, useMemo, useState } from 'react'
import { BookOpen, Check, FileCode2, FileSpreadsheet, FileUp, Link2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { formatarData } from '../../lib/format'
import { Modal, Select } from '../../components/ui'
import { lerArquivoRazao, lerRazao } from '../../contabil/fornecedores/razao'
import { lerXml, type ItemXml } from '../../fiscal/mei/xml'
import { expandirZips } from '../arquivosZip'
import { competenciaDe, mesDe, mesHoje, type ClienteHon, type ConfigHon } from './calculo'
import {
  lerLinhasRelatorio,
  lerNfseHonorarios,
  lerRelatorioSistema,
  nomeComparavel,
  lerRazaoHonorarios,
  novoInicio,
  planejar,
  type EstadoDoMes,
  type Ignorado,
  type ItemPlano,
  type LidoFontes,
  type LinhaRelatorio,
  type MesDaNota,
  type TipoConta,
} from './anteriores'
import { conciliarContaAzul, ehContaAzul, lerLinhasContaAzul, type LinhaContaAzul } from './contaAzul'
import { mesCurto, nomeMes, valorTexto } from './util'

type Aba = 'razao' | 'nfse' | 'sistema'

/** Linha a gravar em adm_hon_mensal (só com as colunas que mudam: o upsert não apaga as outras). */
type Registro = { cliente_id: string; competencia: string } & Record<string, unknown>

const ABAS: { id: Aba; label: string; icone: typeof BookOpen }[] = [
  { id: 'sistema', label: 'Relatório do sistema (Conta Azul)', icone: FileSpreadsheet },
  { id: 'razao', label: 'Razão contábil', icone: BookOpen },
  { id: 'nfse', label: 'XML das NFS-e', icone: FileCode2 },
]

const NOMES_FONTE: Record<Aba, string> = { razao: 'Razão contábil', nfse: 'XML das NFS-e', sistema: 'relatório do sistema' }

/** Vínculos nome do relatório → cliente, guardados para os próximos relatórios. */
const CHAVE_VINCULOS = 'hon.vinculosRelatorio'
function lerVinculos(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_VINCULOS) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}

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
 * Faturado e recebido de vários meses de uma vez (inclusive anteriores ao controle), pelo Razão contábil
 * ou pelos XMLs das NFS-e emitidas. Só entra o devido pelo cliente no mês. Para um mês só, a tela
 * Honorários do mês aceita meses anteriores ao início do controle.
 */
export function MesesAnteriores({
  clientes,
  estado,
  cfg,
  onClose,
  onSalvo,
}: {
  clientes: ClienteHon[]
  estado: EstadoDoMes
  cfg: ConfigHon
  onClose: () => void
  onSalvo: () => void
}) {
  const [aba, setAba] = useState<Aba>('sistema')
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
  // No escritório a NFS-e só é emitida quando o honorário é recebido: a nota já dá a baixa
  const [recebidaNaEmissao, setRecebidaNaEmissao] = useState(true)
  const [lido, setLido] = useState<LidoFontes | null>(null)
  const [itensXml, setItensXml] = useState<ItemXml[] | null>(null)
  const [linhasRel, setLinhasRel] = useState<LinhaRelatorio[] | null>(null)
  const [linhasCA, setLinhasCA] = useState<LinhaContaAzul[] | null>(null)
  const [corrigirCA, setCorrigirCA] = useState(false)
  const [usarValorRel, setUsarValorRel] = useState(false)
  const [vinculos, setVinculos] = useState<Record<string, string>>(lerVinculos)
  const [lendo, setLendo] = useState(false)
  const [verIgnorados, setVerIgnorados] = useState(false)

  // Leitura das NFS-e depende das opções (mês da nota, recebida na emissão)
  const lidoRel = useMemo(
    () => (aba === 'sistema' && linhasRel ? lerRelatorioSistema(linhasRel, refs, { usarValor: usarValorRel, vinculos }) : null),
    [aba, linhasRel, refs, usarValorRel, vinculos],
  )
  const lidoAtual = useMemo(
    () => (aba === 'nfse' ? (itensXml ? lerNfseHonorarios(itensXml, refs, { mesDaNota, recebidaNaEmissao }) : null) : aba === 'razao' ? lido : lidoRel),
    [aba, itensXml, refs, mesDaNota, recebidaNaEmissao, lido, lidoRel],
  )
  const planoCA = useMemo(
    () => (aba === 'sistema' && linhasCA ? conciliarContaAzul(linhasCA, refs, estado, { corrigir: corrigirCA, vinculos }) : null),
    [aba, linhasCA, refs, estado, corrigirCA, vinculos],
  )
  const semVinculo = planoCA?.semVinculo ?? lidoRel?.semVinculo ?? []
  const clientesOrdenados = useMemo(() => [...refs].sort((a, b) => a.razao_social.localeCompare(b.razao_social)), [refs])

  function vincular(nome: string, clienteId: string) {
    setVinculos((v) => {
      const n = { ...v }
      if (clienteId) n[nomeComparavel(nome)] = clienteId
      else delete n[nomeComparavel(nome)]
      localStorage.setItem(CHAVE_VINCULOS, JSON.stringify(n))
      return n
    })
  }
  const plano = useMemo(() => {
    if (planoCA) return planoCA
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
  }, [planoCA, lidoAtual, estado, cfg.tarifa_boleto, nomeCliente])
  const mesesLidos = planoCA?.meses ?? lidoAtual?.meses ?? []

  function trocarAba(a: Aba) {
    setAba(a)
    setErro(null)
    setAviso(null)
    setFeito(null)
    setArquivo(null)
    setLido(null)
    setItensXml(null)
    setLinhasRel(null)
    setLinhasCA(null)
    setVerIgnorados(false)
  }

  async function lerRelatorioArquivo(f: File) {
    setErro(null)
    setFeito(null)
    setLendo(true)
    try {
      const celulas = await lerArquivoRazao(f)
      const contaAzul = ehContaAzul(celulas) ? lerLinhasContaAzul(celulas) : null
      const ls = contaAzul ? null : lerLinhasRelatorio(celulas)
      if (!(contaAzul ?? ls)?.length) throw new Error('Não encontrei honorários no relatório.')
      setArquivo(f.name)
      setCorrigirCA(false)
      setLinhasCA(contaAzul)
      setLinhasRel(ls)
    } catch (e) {
      setErro(`Não foi possível ler o relatório: ${e instanceof Error ? e.message : e}`)
    } finally {
      setLendo(false)
    }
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

  const ignorados: Ignorado[] = plano?.ignorados ?? []
  const totalFat = plano?.itens.reduce((s, i) => s + (i.faturado ?? 0), 0) ?? 0
  const totalRec = plano?.itens.reduce((s, i) => s + i.recebido, 0) ?? 0

  return (
    <Modal
      title="Importar relatório do sistema / Razão / NFS-e"
      subtitulo="Faturado e recebido de cada cliente em vários meses de uma vez. Só entra o que o cliente devia no mês. Para um mês só, escolha o mês em Honorários do mês."
      onClose={onClose}
      largura="max-w-6xl"
      footer={
        <>
          {plano && plano.ignorados.length > 0 && (
            <button className="btn-secondary mr-auto" onClick={() => setVerIgnorados((v) => !v)}>
              {verIgnorados ? 'Ver o que entra' : `Ver ${plano.ignorados.length} fora da regra`}
            </button>
          )}
          <button className="btn-secondary" onClick={onClose}>
            Fechar
          </button>
          {plano && !feito && (
            <button className="btn-primary" disabled={salvando || !plano.itens.length} onClick={() => gravarPlano(plano.itens, NOMES_FONTE[aba])}>
              <Check className="h-4 w-4" />
              {salvando ? 'Gravando...' : `Gravar ${plano.itens.length} mês(es) de cliente`}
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
              Nota = honorário recebido (dá baixa na data da nota)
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

      {aba === 'sistema' && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="max-w-sm space-y-2 text-sm text-slate-600">
            <p className="text-xs">
              No Conta Azul, exporte a <b>Visão Contas a Receber</b> e escolha o arquivo aqui, sem alterar nada. O cliente é ligado pelo CNPJ e cada parcela
              recebida dá baixa no mês da competência, com a <b>data do último pagamento</b> e o valor pago (sem descontar a tarifa do boleto). O que está em
              aberto não muda, e mês já recebido não duplica. A Relação Analítica (Razão Social, Data Pagto) também é aceita.
            </p>
            {planoCA && (planoCA.divergencias > 0 || corrigirCA) && (
              <label className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={corrigirCA} onChange={(e) => setCorrigirCA(e.target.checked)} />
                Corrigir também {planoCA.divergencias} já recebido(s) no portal com data ou valor diferente
              </label>
            )}
            {linhasRel && (
              <label className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={usarValorRel} onChange={(e) => setUsarValorRel(e.target.checked)} />
                Usar o valor do relatório como honorário do mês (ajusta quando diferente da Base)
              </label>
            )}
          </div>
          <label className="flex flex-1 cursor-pointer flex-col items-center gap-1 rounded-2xl border-2 border-dashed border-slate-300 bg-white p-4 text-center hover:border-brand-400">
            <FileUp className="h-6 w-6 text-brand-500" />
            <span className="text-sm font-semibold text-slate-700">{lendo ? 'Lendo...' : arquivo ? `Arquivo: ${arquivo} (clique para trocar)` : 'Escolher o relatório (.xls ou .xlsx)'}</span>
            <span className="text-xs text-slate-500">Visão Contas a Receber do Conta Azul ou Relação Analítica do sistema de cobrança.</span>
            <input
              type="file"
              accept=".xlsx,.csv,.xls,.htm,.html"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) lerRelatorioArquivo(f)
                e.target.value = ''
              }}
            />
          </label>
        </div>
      )}

      {semVinculo.length > 0 && (
        <div className="rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200">
          <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-amber-800">
            <Link2 className="h-4 w-4" />
            {semVinculo.filter((x) => !x.vinculado).length} nome(s) do relatório sem cliente certo na Base: escolha o cliente (fica guardado para os
            próximos relatórios)
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {semVinculo.map((s) => (
              <label key={s.nome} className="block">
                <span className="mb-0.5 block truncate text-xs font-semibold text-slate-600" title={s.nome}>
                  {s.nome}
                  {s.opcoes.length > 1 && <span className="font-normal text-amber-700"> · {s.opcoes.length} clientes com esse nome</span>}
                </span>
                <Select
                  value={vinculos[nomeComparavel(s.nome)] ?? ''}
                  onChange={(v) => vincular(s.nome, v)}
                  opcoes={[
                    { value: '', label: 'Não vincular (fica de fora)' },
                    ...(s.opcoes.length ? s.opcoes : clientesOrdenados).map((c) => ({
                      value: c.id,
                      label: `${String(c.codigo).padStart(3, '0')} ${c.razao_social}${c.cnpj ? ` · ${c.cnpj}` : ''}${c.status === 'encerrado' ? ' (inativo)' : ''}`,
                    })),
                  ]}
                  className="input w-full"
                />
              </label>
            ))}
          </div>
        </div>
      )}

      {plano && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Cartao rotulo="Meses lidos" valor={mesesLidos.length > 1 ? `${mesCurto(mesesLidos[0])} a ${mesCurto(mesesLidos[mesesLidos.length - 1])}` : mesCurto(mesesLidos[0])} />
            <Cartao rotulo="Faturado (devido)" valor={valorTexto(totalFat)} />
            <Cartao rotulo="Recebido" valor={valorTexto(totalRec)} cor="text-emerald-700" />
            <Cartao rotulo="Fora da regra" valor={String(plano.ignorados.length)} cor="text-slate-500" />
          </div>
          {planoCA && (
            <p className="rounded-xl bg-slate-50 px-4 py-2.5 text-sm text-slate-600 ring-1 ring-slate-200">
              <b>{planoCA.itens.length}</b> para gravar · <b>{planoCA.conferidos}</b> já recebido(s) no portal com a mesma data e valor ·{' '}
              <b>{planoCA.divergencias}</b> já recebido(s) com data ou valor diferente · <b>{planoCA.emAberto}</b> em aberto no sistema
            </p>
          )}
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
            {!verIgnorados && !plano.itens.length && <p className="p-8 text-center text-sm text-slate-400">{planoCA ? 'Nenhuma baixa nova neste relatório.' : 'Nada devido pelos clientes nesses lançamentos.'}</p>}
          </div>
          <p className="text-xs text-slate-500">
            Faturado diferente da Base vira valor ajustado do mês (em laranja).
            {!planoCA && (
              <>
                {' '}
                Cada recebimento paga o mês indicado ou o mais antigo em aberto até o mês do recebimento; diferença até a tarifa do boleto (
                {valorTexto(Number(cfg.tarifa_boleto ?? 0))}) conta como recebido integral.
              </>
            )}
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
