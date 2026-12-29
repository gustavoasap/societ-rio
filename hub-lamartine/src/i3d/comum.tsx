import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, ImageOff, Plus, Trash2 } from 'lucide-react'
import { Segmentado, Selecao } from '../components/ui'
import { mesAtual, somarMesesAoMes, ultimoDia } from '../lib/datas'
import { lerValor, mesPorExtenso } from '../lib/formato'
import type { Periodo } from '../lib/i3d/calculos'
import { quantidadeTexto, rotuloDreTipo } from '../lib/i3d/calculos'
import { urlAssinada } from '../lib/i3d/dados'
import type { Material, TipoImpressao, TipoMaterial } from '../lib/i3d/tipos'

// ------------------------------------------------------------------ números

/** Campo numérico (aceita vírgula), com unidade à direita. */
export function CampoNumero({
  valor,
  onChange,
  sufixo,
  placeholder = '0',
  inteiro = false,
  autoFocus,
}: {
  valor: number | null
  onChange: (v: number | null) => void
  sufixo?: string
  placeholder?: string
  inteiro?: boolean
  autoFocus?: boolean
}) {
  const fmt = (v: number | null) => (v === null || v === undefined ? '' : v.toLocaleString('pt-BR', { maximumFractionDigits: inteiro ? 0 : 3, useGrouping: false }))
  const [texto, setTexto] = useState(fmt(valor))
  const [focado, setFocado] = useState(false)
  useEffect(() => {
    if (!focado) setTexto(fmt(valor))
  }, [valor, focado]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="relative">
      <input
        className={`input tabular-nums ${sufixo ? 'pr-12' : ''}`}
        inputMode={inteiro ? 'numeric' : 'decimal'}
        placeholder={placeholder}
        autoFocus={autoFocus}
        value={texto}
        onFocus={() => setFocado(true)}
        onBlur={() => setFocado(false)}
        onChange={(e) => {
          setTexto(e.target.value)
          const v = lerValor(e.target.value)
          onChange(v === null ? null : inteiro ? Math.round(v) : v)
        }}
      />
      {sufixo && <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-slate-400">{sufixo}</span>}
    </div>
  )
}

/** Indicador do painel e dos relatórios. */
export function Kpi({ rotulo, valor, detalhe, tom = 'neutro' }: { rotulo: string; valor: ReactNode; detalhe?: ReactNode; tom?: 'neutro' | 'positivo' | 'negativo' }) {
  const cor = tom === 'positivo' ? 'text-emerald-700' : tom === 'negativo' ? 'text-rose-700' : 'text-slate-900'
  return (
    <div className="cartao min-w-0">
      <div className="text-sm leading-snug text-slate-500">{rotulo}</div>
      <div className={`mt-1 text-xl font-semibold tracking-tight tabular-nums sm:text-2xl ${cor}`}>{valor}</div>
      {detalhe && <div className="mt-0.5 text-xs leading-snug text-slate-500">{detalhe}</div>}
    </div>
  )
}

// ------------------------------------------------------------------ materiais

export function Cor({ hex, className = 'h-3.5 w-3.5' }: { hex: string | null | undefined; className?: string }) {
  if (!hex) return <span className={`inline-block shrink-0 rounded-full border border-dashed border-slate-300 ${className}`} />
  return <span className={`inline-block shrink-0 rounded-full ring-1 ring-black/10 ring-inset ${className}`} style={{ background: hex }} />
}

export function rotuloMaterial(m: Material | undefined, tipos: TipoMaterial[]) {
  if (!m) return 'Material excluído'
  const tipo = tipos.find((t) => t.id === m.tipo_id)?.nome
  return [m.nome, tipo && !m.nome.toLowerCase().includes(tipo.toLowerCase()) ? tipo : null].filter(Boolean).join(' · ')
}

export interface LinhaMaterial {
  material_id: string
  quantidade: number | null
}

/** Lista editável de materiais com quantidade (cores do projeto, consumo da impressão). */
export function EditorMateriais({
  linhas,
  onChange,
  materiais,
  tipos,
  extra,
  cores,
}: {
  linhas: LinhaMaterial[]
  onChange: (l: LinhaMaterial[]) => void
  materiais: Material[]
  tipos: TipoMaterial[]
  /** conteúdo extra por linha (ex.: custo) */
  extra?: (l: LinhaMaterial) => ReactNode
  /** "projeto": pergunta quantas cores e deixa o filamento para a impressão; "impressao": pede o filamento de cada cor */
  cores?: 'projeto' | 'impressao'
}) {
  const ativos = materiais.filter((m) => m.ativo || linhas.some((l) => l.material_id === m.id))
  const opcoes = [
    ...ativos.filter((m) => m.categoria === 'filamento').map((m) => ({ value: m.id, label: rotuloMaterial(m, tipos) })),
    ...ativos.filter((m) => m.categoria === 'insumo').map((m) => ({ value: m.id, label: `${m.nome} (${m.unidade})` })),
  ]
  const mapa = new Map(materiais.map((m) => [m.id, m]))
  // linha de cor = filamento ou ainda sem material escolhido
  const ehCor = (l: LinhaMaterial) => !l.material_id || mapa.get(l.material_id)?.categoria === 'filamento'
  const gramas = linhas.reduce((s, l) => s + (ehCor(l) ? (l.quantidade ?? 0) : 0), 0)
  const nCores = linhas.filter(ehCor).length
  const mudar = (i: number, p: Partial<LinhaMaterial>) => onChange(linhas.map((l, j) => (j === i ? { ...l, ...p } : l)))
  function definirCores(n: number | null) {
    const alvo = Math.max(0, Math.min(16, Math.round(n ?? 0)))
    if (alvo > nCores) onChange([...linhas, ...Array.from({ length: alvo - nCores }, () => ({ material_id: '', quantidade: null }))])
    else if (alvo < nCores) {
      // remove as últimas cores (primeiro as que estão sem gramas)
      let sobra = nCores - alvo
      const fora = new Set<number>()
      for (const vazias of [true, false])
        for (let i = linhas.length - 1; i >= 0 && sobra > 0; i--)
          if (!fora.has(i) && ehCor(linhas[i]) && (!vazias || !linhas[i].quantidade)) {
            fora.add(i)
            sobra--
          }
      onChange(linhas.filter((_, i) => !fora.has(i)))
    }
  }
  let cor = 0
  return (
    <div className="space-y-2">
      {cores === 'projeto' && (
        <div>
          <div className="flex items-center gap-3">
            <span className="shrink-0 text-sm text-slate-700">Quantas cores?</span>
            <div className="w-24">
              <CampoNumero valor={nCores || null} onChange={definirCores} inteiro />
            </div>
          </div>
          <p className="mt-1 text-xs text-slate-500">Informe os gramas de cada cor. O filamento você escolhe ao registrar a impressão (ou já deixa sugerido aqui).</p>
        </div>
      )}
      {linhas.map((l, i) => {
        const m = l.material_id ? mapa.get(l.material_id) : undefined
        const numero = ehCor(l) ? ++cor : 0
        return (
          <div key={i} className="flex items-start gap-2">
            <span className="mt-3">
              {m?.cor_hex || !cores || !numero ? <Cor hex={m?.cor_hex} /> : <span className="flex h-4 w-4 items-center justify-center rounded-full bg-slate-200 text-[10px] font-semibold text-slate-600">{numero}</span>}
            </span>
            <div className="min-w-0 flex-1">
              {cores && numero > 0 && <div className="mb-0.5 text-xs font-medium text-slate-500">Cor {numero}</div>}
              <Selecao
                value={l.material_id}
                onChange={(v) => mudar(i, { material_id: v })}
                opcoes={opcoes}
                vazio={cores === 'projeto' ? 'Escolher na impressão' : cores === 'impressao' ? 'Escolha o filamento usado…' : 'Escolha o material…'}
              />
              {extra && <div className="mt-0.5 text-xs text-slate-500">{extra(l)}</div>}
            </div>
            <div className={`w-28 shrink-0 ${cores && numero > 0 ? 'mt-5' : ''}`}>
              <CampoNumero valor={l.quantidade} onChange={(v) => mudar(i, { quantidade: v })} sufixo={m?.unidade ?? 'g'} />
            </div>
            <button type="button" className={`icon-btn mt-1 ${cores && numero > 0 ? 'mt-6' : ''}`} onClick={() => onChange(linhas.filter((_, j) => j !== i))} aria-label="Remover">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        )
      })}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="btn-secondary btn-sm" onClick={() => onChange([...linhas, { material_id: '', quantidade: null }])}>
          <Plus className="h-3.5 w-3.5" /> {cores === 'projeto' ? 'Adicionar cor ou outro material' : 'Adicionar cor ou material'}
        </button>
        {gramas > 0 && (
          <span className="text-sm text-slate-600">
            Filamento total: <b className="font-semibold text-slate-900 tabular-nums">{quantidadeTexto(gramas, 'g')}</b>
          </span>
        )}
      </div>
      {!opcoes.length && cores !== 'projeto' && <p className="text-xs text-slate-500">Cadastre seus filamentos em Cadastros → Materiais (ou já na primeira compra).</p>}
    </div>
  )
}

// ------------------------------------------------------------------ foto

export function useUrl(caminho: string | null | undefined) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let ativo = true
    setUrl(null)
    if (caminho) urlAssinada(caminho).then((u) => ativo && setUrl(u), () => {})
    return () => {
      ativo = false
    }
  }, [caminho])
  return url
}

export function Foto({ caminho, className = 'h-14 w-14', local }: { caminho: string | null | undefined; className?: string; local?: string | null }) {
  const url = useUrl(local ? null : caminho)
  const src = local ?? url
  return (
    <span className={`flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 ${className}`}>
      {src ? <img src={src} alt="" className="h-full w-full object-cover" loading="lazy" /> : <ImageOff className="h-1/3 w-1/3 text-slate-300" />}
    </span>
  )
}

// ------------------------------------------------------------------ período

export type ModoPeriodo = 'mes' | 'ano' | 'tudo'

export function usePeriodo(inicial: ModoPeriodo = 'mes') {
  const [modo, setModo] = useState<ModoPeriodo>(inicial)
  const [mes, setMes] = useState(mesAtual())
  const [ano, setAno] = useState(Number(mesAtual().slice(0, 4)))
  const periodo: Periodo = useMemo(
    () => (modo === 'mes' ? { inicio: `${mes}-01`, fim: ultimoDia(mes) } : modo === 'ano' ? { inicio: `${ano}-01-01`, fim: `${ano}-12-31` } : null),
    [modo, mes, ano],
  )
  const rotulo = modo === 'mes' ? mesPorExtenso(mes) : modo === 'ano' ? String(ano) : 'desde o início'
  const seletor = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="w-56">
        <Segmentado
          valor={modo}
          onChange={setModo}
          opcoes={[
            { value: 'mes', label: 'Mês' },
            { value: 'ano', label: 'Ano' },
            { value: 'tudo', label: 'Tudo' },
          ]}
        />
      </div>
      {modo !== 'tudo' && (
        <div className="flex items-center gap-0.5 rounded-lg border border-slate-200 bg-superficie p-0.5">
          <button className="icon-btn" onClick={() => (modo === 'mes' ? setMes(somarMesesAoMes(mes, -1)) : setAno(ano - 1))} aria-label="Anterior">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-32 px-2 text-center text-sm font-medium text-slate-900 first-letter:uppercase">{rotulo}</span>
          <button className="icon-btn" onClick={() => (modo === 'mes' ? setMes(somarMesesAoMes(mes, 1)) : setAno(ano + 1))} aria-label="Próximo">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  )
  return { periodo, rotulo, seletor, modo }
}

export const dentroDe = (data: string, p: Periodo) => !p || (data >= p.inicio && data <= p.fim)

// ------------------------------------------------------------------ tabela simples

export function Tabela({ cabecalho, children, rodape }: { cabecalho: ReactNode; children: ReactNode; rodape?: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-superficie">
      <table className="w-full text-sm">
        <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">{cabecalho}</thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
        {rodape && <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold">{rodape}</tfoot>}
      </table>
    </div>
  )
}

/** Cor do tipo de impressão nas listas. */
export const corTipo = (t: TipoImpressao) => (t.vende ? 'text-emerald-700' : t.chave === 'falha' ? 'text-rose-700' : t.conta_custo ? 'text-amber-700' : 'text-slate-500')

/** O que acontece com o filamento de cada tipo. */
export const efeitoTipo = (t: TipoImpressao) =>
  t.vende
    ? 'As peças entram no estoque de peças prontas para vender.'
    : t.conta_custo
      ? `Não vai para venda: o filamento entra como custo na DRE, na linha “${rotuloDreTipo(t)}”.`
      : 'Não vai para venda e fica fora do resultado: o filamento só sai do estoque (aparece como informação na DRE).'
