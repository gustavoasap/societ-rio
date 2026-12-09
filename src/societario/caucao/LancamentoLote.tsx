import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, CircleAlert, ClipboardPaste, FileText, Landmark, ListPlus, Plus, Trash2, Users, Wallet, Wand2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { formatarMoeda, moedaDigitada } from '../../lib/format'
import { Modal, Select } from '../../components/ui'
import { CampoData } from '../../components/CampoData'
import type { Parceiro } from '../../types'
import { COBERTURAS, type Caucao, type Junta } from './tipos'
import {
  TIPOS_LOTE,
  alteracaoDaLinha,
  comErro,
  linhaVazia,
  novoClienteDaLinha,
  pendentesDoTipo,
  validarGrade,
  type LinhaGrade,
  type TipoLote,
} from './loteGrade'

const hojeISO = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
let seq = 0
const novoId = () => `l${++seq}`
const brl = (v: number | null | undefined) => (v === null || v === undefined ? '' : moedaDigitada(String(v).replace('.', ',')))

const ICONES: Record<TipoLote, typeof Wallet> = { clientes: Users, recebimentos: Wallet, taxas: Landmark, certificados: FileText }

export function LancamentoLote({
  inicial = 'recebimentos',
  caucoes,
  parceiros,
  juntas,
  sugestoes,
  valorCertificadoSugerido,
  onClose,
  onFeito,
  onColarLista,
}: {
  inicial?: TipoLote
  caucoes: Caucao[]
  parceiros: Parceiro[]
  juntas: Junta[]
  sugestoes: string[]
  valorCertificadoSugerido: number | null
  onClose: () => void
  onFeito: (msg: string) => void
  /** Abre o recebimento por lista colada (Excel/WhatsApp). */
  onColarLista: () => void
}) {
  const [tipo, setTipo] = useState<TipoLote>(inicial)
  const [grades, setGrades] = useState<Record<TipoLote, LinhaGrade[]>>(() => ({
    clientes: [linhaVazia(novoId()), linhaVazia(novoId()), linhaVazia(novoId())],
    recebimentos: [linhaVazia(novoId()), linhaVazia(novoId()), linhaVazia(novoId())],
    taxas: [linhaVazia(novoId()), linhaVazia(novoId()), linhaVazia(novoId())],
    certificados: [linhaVazia(novoId()), linhaVazia(novoId()), linhaVazia(novoId())],
  }))
  const [dataPadrao, setDataPadrao] = useState(hojeISO)
  const [valorPadrao, setValorPadrao] = useState(() => brl(valorCertificadoSugerido))
  const [colando, setColando] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [gravando, setGravando] = useState(false)

  const linhas = grades[tipo]
  const setLinhas = (f: (l: LinhaGrade[]) => LinhaGrade[]) => setGrades((g) => ({ ...g, [tipo]: f(g[tipo]) }))
  const ativos = useMemo(() => caucoes.filter((c) => !c.data_apropriacao).sort((a, b) => a.cliente.localeCompare(b.cliente, 'pt-BR')), [caucoes])
  const porId = useMemo(() => new Map(caucoes.map((c) => [c.id, c])), [caucoes])
  const taxaJunta = (uf: string) => juntas.find((j) => j.uf === uf)?.taxa ?? null

  const validadas = useMemo(() => validarGrade(tipo, linhas, caucoes, hojeISO()), [tipo, linhas, caucoes])
  const preenchidas = validadas.filter((v) => !v.vazia)
  const prontas = preenchidas.filter((v) => !comErro(v))
  const qtdErro = preenchidas.length - prontas.length
  const total = prontas.reduce((s, v) => s + (v.valor ?? 0), 0)
  const info = TIPOS_LOTE.find((t) => t.id === tipo)!

  /** Valor sugerido quando o cliente é escolhido. */
  function sugerirValor(t: TipoLote, c: Caucao, uf: string) {
    if (t === 'recebimentos') return brl(c.valor_caucao)
    if (t === 'taxas') return brl(c.taxa_junta ?? taxaJunta(uf))
    if (t === 'certificados') return c.valor_certificado !== null ? brl(c.valor_certificado) : valorPadrao
    return ''
  }

  function alterar(id: string, campo: keyof LinhaGrade, valor: string) {
    setLinhas((ls) =>
      ls.map((l) => {
        if (l.id !== id) return l
        const n = { ...l, [campo]: valor }
        if (campo === 'caucaoId') {
          const c = porId.get(valor)
          if (c) {
            if (tipo === 'taxas') n.juntaUf = c.junta_uf ?? n.juntaUf
            n.valor = sugerirValor(tipo, c, n.juntaUf) || n.valor
            if (!n.data) n.data = dataPadrao
          }
        }
        if (campo === 'juntaUf' && tipo === 'taxas') {
          const t = taxaJunta(valor)
          if (t !== null) n.valor = brl(t)
        }
        if (campo === 'parceiroId' && tipo === 'clientes' && l.responsavel === (l.parceiroId || 'cliente') && valor) n.responsavel = valor
        return n
      }),
    )
  }

  function adicionarLinhas(novas: LinhaGrade[]) {
    setLinhas((ls) => [...ls.filter((l) => validarGrade(tipo, [l], caucoes, hojeISO())[0].vazia === false), ...novas])
  }

  function puxarPendentes() {
    if (tipo === 'clientes') return
    const ja = new Set(linhas.map((l) => l.caucaoId))
    const novas = pendentesDoTipo(tipo, caucoes)
      .filter((c) => !ja.has(c.id))
      .sort((a, b) => a.cliente.localeCompare(b.cliente, 'pt-BR'))
      .map((c) => {
        const uf = c.junta_uf ?? ''
        return linhaVazia(novoId(), { caucaoId: c.id, juntaUf: uf, data: dataPadrao, valor: sugerirValor(tipo, c, uf) })
      })
    adicionarLinhas(novas)
  }

  function aplicarPadrao() {
    setLinhas((ls) =>
      ls.map((l) => {
        const vazia = tipo === 'clientes' ? !l.nome.trim() : !l.caucaoId
        if (vazia) return l
        return {
          ...l,
          data: tipo === 'clientes' ? l.data : dataPadrao || l.data,
          valor: valorPadrao && (tipo === 'certificados' || tipo === 'clientes' || !l.valor) ? valorPadrao : l.valor,
        }
      }),
    )
  }

  function colarNomes() {
    const nomes = (colando ?? '')
      .split(/\r?\n/)
      .map((s) => s.split('\t')[0].trim())
      .filter(Boolean)
    adicionarLinhas(nomes.map((nome) => linhaVazia(novoId(), { nome: nome.toUpperCase(), valor: valorPadrao })))
    setColando(null)
  }

  async function gravar() {
    if (!prontas.length) return
    setGravando(true)
    setErro(null)
    let falhas: string[] = []
    if (tipo === 'clientes') {
      const { error } = await supabase.from('soc_caucoes').insert(prontas.map(novoClienteDaLinha))
      if (error) falhas = [error.message]
    } else {
      const t = tipo
      const res = await Promise.all(prontas.map((v) => supabase.from('soc_caucoes').update(alteracaoDaLinha(t, v)).eq('id', v.caucao!.id)))
      falhas = res.map((r, i) => (r.error ? `${prontas[i].caucao?.cliente}: ${r.error.message}` : null)).filter((x): x is string => !!x)
    }
    setGravando(false)
    if (falhas.length) return setErro(`Não foi possível gravar tudo. ${falhas.join('; ')}`)
    onFeito(`${prontas.length} ${info.acao}${tipo === 'clientes' ? '' : `, total ${formatarMoeda(total)}`}.`)
  }

  const opcoesClientes = ativos.map((c) => ({ value: c.id, label: c.cliente }))
  const opcoesParceiros = parceiros.map((p) => ({ value: p.id, label: p.nome }))
  const opcoesJuntas = juntas.map((j) => ({ value: j.uf, label: `${j.uf} · ${formatarMoeda(j.taxa)}` }))
  const qtdPendentes = tipo === 'clientes' ? 0 : pendentesDoTipo(tipo, caucoes).filter((c) => !linhas.some((l) => l.caucaoId === c.id)).length
  const celula = 'input py-1.5 text-xs'

  return (
    <Modal
      title="Lançamento em lote"
      subtitulo="Preencha várias linhas e grave tudo de uma vez. As linhas em branco são ignoradas."
      onClose={onClose}
      largura="max-w-6xl"
      footer={
        <>
          <div className="mr-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="font-semibold text-emerald-700">
              {prontas.length} pronta(s){tipo !== 'clientes' && ` · ${formatarMoeda(total)}`}
            </span>
            {qtdErro > 0 && <span className="font-semibold text-rose-600">{qtdErro} com erro (não serão gravadas)</span>}
          </div>
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" onClick={gravar} disabled={gravando || !prontas.length}>
            <CheckCircle2 className="h-4 w-4" />
            {gravando ? 'Gravando...' : `Gravar ${prontas.length} ${tipo === 'clientes' ? 'cliente(s)' : 'lançamento(s)'}`}
          </button>
        </>
      }
    >
      {erro && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600">{erro}</p>}

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {TIPOS_LOTE.map((t) => {
          const I = ICONES[t.id]
          const n = validarGrade(t.id, grades[t.id], caucoes, hojeISO()).filter((v) => !v.vazia).length
          return (
            <button
              key={t.id}
              onClick={() => {
                setTipo(t.id)
                if (t.id === 'certificados' && !valorPadrao) setValorPadrao(brl(valorCertificadoSugerido))
              }}
              className={`flex cursor-pointer items-center gap-2.5 rounded-2xl bg-white p-3 text-left text-sm font-semibold shadow-sm ring-1 transition hover:-translate-y-0.5 ${tipo === t.id ? 'text-slate-900 ring-2 ring-brand-500' : 'text-slate-600 ring-slate-200/70'}`}
            >
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tipo === t.id ? 'bg-brand-100 text-brand-600' : 'bg-slate-100 text-slate-500'}`}>
                <I className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1 leading-tight">{t.label}</span>
              {n > 0 && <span className="rounded-full bg-brand-600 px-2 py-0.5 text-[0.6875rem] text-white">{n}</span>}
            </button>
          )
        })}
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200/70">
        {tipo !== 'clientes' && (
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">Data padrão</span>
            <CampoData className="input w-40" value={dataPadrao} onChange={setDataPadrao} />
          </label>
        )}
        {tipo !== 'recebimentos' && tipo !== 'taxas' && (
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">{tipo === 'clientes' ? 'Valor padrão do caução' : 'Valor padrão do certificado'}</span>
            <input
              className="input w-40 tabular-nums"
              placeholder="R$ 0,00"
              value={valorPadrao}
              onChange={(e) => setValorPadrao(e.target.value)}
              onBlur={(e) => setValorPadrao(moedaDigitada(e.target.value))}
            />
          </label>
        )}
        <button type="button" className="btn-secondary" onClick={aplicarPadrao} title="Coloca a data e o valor padrão em todas as linhas preenchidas">
          <Wand2 className="h-4 w-4" />
          Aplicar a todas as linhas
        </button>
        <div className="ml-auto flex flex-wrap gap-2">
          {tipo === 'clientes' ? (
            <button type="button" className="btn-secondary" onClick={() => setColando('')}>
              <ClipboardPaste className="h-4 w-4" />
              Colar lista de nomes
            </button>
          ) : (
            <button type="button" className="btn-secondary" onClick={puxarPendentes} disabled={!qtdPendentes} title="Coloca na grade todos que ainda não têm esse lançamento">
              <ListPlus className="h-4 w-4" />
              Puxar os {qtdPendentes} pendente(s)
            </button>
          )}
          {tipo === 'recebimentos' && (
            <button type="button" className="btn-secondary" onClick={onColarLista} title="Colar do Excel, extrato ou WhatsApp">
              <ClipboardPaste className="h-4 w-4" />
              Colar lista
            </button>
          )}
        </div>
      </div>

      {colando !== null && (
        <div className="space-y-2 rounded-2xl bg-brand-50/60 p-4 ring-1 ring-brand-100">
          <span className="text-sm font-bold text-slate-800">Um nome por linha (pode colar a coluna do Excel)</span>
          <textarea className="input min-h-28 font-mono text-xs" autoFocus value={colando} onChange={(e) => setColando(e.target.value)} />
          <div className="flex justify-end gap-2">
            <button className="btn-secondary btn-sm" onClick={() => setColando(null)}>
              Cancelar
            </button>
            <button className="btn-primary btn-sm" onClick={colarNomes}>
              <Plus className="h-4 w-4" />
              Adicionar à grade
            </button>
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200/70">
        <div className="overflow-x-auto">
          <table className="w-full text-[0.8125rem]">
            <thead className="border-b border-slate-100 text-left text-[0.6875rem] font-bold tracking-wide text-slate-400 uppercase">
              <tr>
                <th className="w-8 py-2.5 pl-4">#</th>
                <th className="px-2 py-2.5">Cliente</th>
                {tipo === 'clientes' && (
                  <>
                    <th className="px-2 py-2.5">Parceiro que indicou</th>
                    <th className="px-2 py-2.5">Quem paga o caução</th>
                    <th className="px-2 py-2.5">Cobertura</th>
                    <th className="px-2 py-2.5">Junta</th>
                  </>
                )}
                {tipo === 'taxas' && <th className="px-2 py-2.5">Junta</th>}
                <th className="px-2 py-2.5">{tipo === 'clientes' ? 'Valor do caução' : 'Valor'}</th>
                <th className="px-2 py-2.5">{tipo === 'clientes' ? 'Recebido em (opcional)' : 'Data'}</th>
                <th className="px-2 py-2.5">Apontamentos</th>
                <th className="w-10 py-2.5 pr-4" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {validadas.map((v, i) => {
                const l = v.linha
                const erroL = comErro(v)
                return (
                  <tr key={l.id} className={v.vazia ? '' : erroL ? 'bg-rose-50/50' : v.problemas.length ? 'bg-amber-50/40' : 'bg-emerald-50/30'}>
                    <td className="py-1.5 pl-4 text-slate-400 tabular-nums">{i + 1}</td>
                    <td className="min-w-60 px-2 py-1.5">
                      {tipo === 'clientes' ? (
                        <input
                          className={`${celula} uppercase`}
                          list="lote-sugestoes"
                          placeholder="Nome do cliente"
                          value={l.nome}
                          onChange={(e) => alterar(l.id, 'nome', e.target.value.toUpperCase())}
                        />
                      ) : (
                        <Select value={l.caucaoId} onChange={(x) => alterar(l.id, 'caucaoId', x)} opcoes={opcoesClientes} vazio="Selecione o cliente..." className={celula} />
                      )}
                    </td>
                    {tipo === 'clientes' && (
                      <>
                        <td className="min-w-40 px-2 py-1.5">
                          <Select value={l.parceiroId} onChange={(x) => alterar(l.id, 'parceiroId', x)} opcoes={opcoesParceiros} vazio="Sem parceiro" className={celula} />
                        </td>
                        <td className="min-w-40 px-2 py-1.5">
                          <Select
                            value={l.responsavel}
                            onChange={(x) => alterar(l.id, 'responsavel', x)}
                            opcoes={[{ value: 'cliente', label: 'Próprio cliente' }, ...opcoesParceiros.map((p) => ({ ...p, label: `Parceiro: ${p.label}` }))]}
                            className={celula}
                          />
                        </td>
                        <td className="min-w-32 px-2 py-1.5">
                          <Select value={l.cobertura} onChange={(x) => alterar(l.id, 'cobertura', x)} opcoes={COBERTURAS} className={celula} />
                        </td>
                      </>
                    )}
                    {(tipo === 'taxas' || tipo === 'clientes') && (
                      <td className="min-w-32 px-2 py-1.5">
                        <Select value={l.juntaUf} onChange={(x) => alterar(l.id, 'juntaUf', x)} opcoes={opcoesJuntas} vazio="—" className={celula} />
                      </td>
                    )}
                    <td className="min-w-32 px-2 py-1.5">
                      <input
                        className={`${celula} tabular-nums`}
                        placeholder="R$ 0,00"
                        value={l.valor}
                        onChange={(e) => alterar(l.id, 'valor', e.target.value)}
                        onBlur={(e) => alterar(l.id, 'valor', moedaDigitada(e.target.value))}
                      />
                    </td>
                    <td className="min-w-36 px-2 py-1.5">
                      <CampoData className={celula} value={l.data} onChange={(x) => alterar(l.id, 'data', x)} />
                    </td>
                    <td className="min-w-56 px-2 py-1.5">
                      {v.vazia ? null : v.problemas.length === 0 ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" /> OK
                        </span>
                      ) : (
                        <ul className="space-y-0.5">
                          {v.problemas.map((p, k) => (
                            <li key={k} className={`flex items-start gap-1 text-xs ${p.gravidade === 'erro' ? 'font-semibold text-rose-600' : 'text-amber-700'}`}>
                              {p.gravidade === 'erro' ? <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                              {p.texto}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="py-1.5 pr-4">
                      <button
                        type="button"
                        className="icon-btn hover:bg-rose-50 hover:text-rose-600"
                        title="Remover linha"
                        onClick={() => setLinhas((ls) => (ls.length > 1 ? ls.filter((x) => x.id !== l.id) : [linhaVazia(novoId())]))}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="flex gap-2 border-t border-slate-100 px-4 py-2.5">
          <button type="button" className="btn-ghost btn-sm" onClick={() => setLinhas((ls) => [...ls, linhaVazia(novoId())])}>
            <Plus className="h-4 w-4" />
            Adicionar linha
          </button>
          <button type="button" className="btn-ghost btn-sm" onClick={() => setLinhas((ls) => [...ls, ...Array.from({ length: 5 }, () => linhaVazia(novoId()))])}>
            + 5 linhas
          </button>
        </div>
      </div>
      <datalist id="lote-sugestoes">
        {sugestoes.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </Modal>
  )
}
