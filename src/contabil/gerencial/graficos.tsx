// Gráficos do Relatório Gerencial em SVG puro (escalam com a largura e saem nítidos no PDF).
import { COR } from './cores'

const compacto = (v: number) => {
  const a = Math.abs(v)
  const s = v < 0 ? '−' : ''
  if (a >= 1e6) return `${s}${(a / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`
  if (a >= 1e3) return `${s}${(a / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`
  return `${s}${a.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`
}

function escala(min: number, max: number) {
  const amp = Math.max(max - Math.min(0, min), 1)
  const bruto = amp / 4
  const mag = Math.pow(10, Math.floor(Math.log10(bruto)))
  const passo = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((p) => p >= bruto) ?? bruto
  const topo = Math.ceil(Math.max(max, 0) / passo) * passo || passo
  const base = Math.floor(Math.min(min, 0) / passo) * passo
  const marcas: number[] = []
  for (let v = base; v <= topo + passo / 2; v += passo) marcas.push(Math.round(v * 100) / 100)
  return { topo, base, marcas }
}

/** Barra com pontas arredondadas do lado do dado e base reta na linha zero. */
function barra(x: number, y0: number, w: number, y1: number) {
  const cima = y1 < y0
  const h = Math.abs(y1 - y0)
  const r = Math.min(4, w / 2, h)
  if (h < 0.5) return ''
  return cima
    ? `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 + r} V${y0} Z`
    : `M${x},${y0} V${y1 - r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 - r} V${y0} Z`
}

export function Legenda({ itens }: { itens: { nome: string; cor: string; valor?: string }[] }) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[0.7rem] text-slate-600">
      {itens.map((i) => (
        <span key={i.nome} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: i.cor }} />
          {i.nome}
          {i.valor && <b className="text-slate-800">{i.valor}</b>}
        </span>
      ))}
    </div>
  )
}

/** Colunas agrupadas por categoria (ex.: meses), com valores negativos abaixo da linha zero. */
export function Colunas({ categorias, series, altura = 220 }: { categorias: string[]; series: { nome: string; cor: string; valores: (number | null)[] }[]; altura?: number }) {
  const W = 1000
  const H = altura
  const m = { t: 14, r: 10, b: 26, l: 64 }
  const vals = series.flatMap((s) => s.valores.filter((v): v is number => v !== null))
  if (!vals.length) return null
  const { topo, base, marcas } = escala(Math.min(...vals), Math.max(...vals))
  const y = (v: number) => m.t + ((topo - v) / (topo - base)) * (H - m.t - m.b)
  const larg = (W - m.l - m.r) / categorias.length
  const gap = 2
  const bw = Math.min(46, (larg * 0.72 - gap * (series.length - 1)) / series.length)
  const grupoW = bw * series.length + gap * (series.length - 1)
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Gráfico de ${series.map((s) => s.nome).join(', ')} por período`}>
        {marcas.map((v) => (
          <g key={v}>
            <line x1={m.l} x2={W - m.r} y1={y(v)} y2={y(v)} stroke={v === 0 ? COR.eixo : COR.grade} strokeWidth={1} />
            <text x={m.l - 8} y={y(v) + 4} textAnchor="end" fontSize={13} fill={COR.textoSec}>
              {compacto(v)}
            </text>
          </g>
        ))}
        {categorias.map((c, i) => {
          const x0 = m.l + i * larg + (larg - grupoW) / 2
          return (
            <g key={c}>
              {series.map((s, k) => {
                const v = s.valores[i]
                if (v === null || v === undefined) return null
                return <path key={s.nome} d={barra(x0 + k * (bw + gap), y(0), bw, y(v))} fill={s.cor} />
              })}
              <text x={m.l + i * larg + larg / 2} y={H - 8} textAnchor="middle" fontSize={13} fill={COR.texto}>
                {c}
              </text>
            </g>
          )
        })}
      </svg>
      {series.length > 1 && <Legenda itens={series.map((s) => ({ nome: s.nome, cor: s.cor }))} />}
    </figure>
  )
}

/** Barra segmentada (um todo dividido em partes), com a participação escrita dentro de cada parte. */
export function BarraSegmentada({ partes, total }: { partes: { nome: string; valor: number; cor: string; valorTexto?: string }[]; total?: number }) {
  const pos = partes.filter((p) => p.valor > 0)
  const soma = total ?? pos.reduce((s, p) => s + p.valor, 0)
  if (soma <= 0) return null
  return (
    <figure>
      <div className="flex h-7 w-full gap-[2px] overflow-hidden" role="img" aria-label={pos.map((p) => `${p.nome}: ${Math.round((p.valor / soma) * 100)}%`).join('; ')}>
        {pos.map((p) => {
          const pct = (p.valor / soma) * 100
          return (
            <div key={p.nome} className="flex h-full items-center rounded px-1.5 text-[0.65rem] font-semibold whitespace-nowrap text-white" style={{ width: `${pct}%`, background: p.cor }}>
              {pct >= 7 ? `${Math.round(pct)}%` : ''}
            </div>
          )
        })}
      </div>
      <Legenda itens={pos.map((p) => ({ nome: p.nome, cor: p.cor, valor: p.valorTexto ?? `${Math.round((p.valor / soma) * 100)}%` }))} />
    </figure>
  )
}

/** Barras horizontais com o valor escrito ao lado (ranking). */
export function BarrasHorizontais({ itens, cor = COR.gasto, formatar }: { itens: { nome: string; valor: number }[]; cor?: string; formatar: (v: number) => string }) {
  const max = Math.max(...itens.map((i) => i.valor), 1)
  return (
    <div className="space-y-1">
      {itens.map((i) => (
        <div key={i.nome} className="grid grid-cols-[minmax(0,14rem)_minmax(0,1fr)_7rem] items-center gap-2 text-[0.7rem]">
          <span className="truncate text-slate-700" title={i.nome}>
            {i.nome}
          </span>
          <div className="h-3 rounded-r" style={{ width: `${Math.max(1, (i.valor / max) * 100)}%`, background: cor }} />
          <span className="text-right font-semibold text-slate-800 tabular-nums">{formatar(i.valor)}</span>
        </div>
      ))}
    </div>
  )
}

/** Semáforo com ícone e rótulo (a cor nunca carrega o sentido sozinha). */
export function Semaforo({ situacao }: { situacao: 'bom' | 'atencao' | 'ruim' | 'neutro' }) {
  const s = {
    bom: { cor: '#0aac23', icone: '✓', rotulo: 'Bom' },
    atencao: { cor: '#f2a600', icone: '!', rotulo: 'Atenção' },
    ruim: { cor: '#dc3c3d', icone: '✕', rotulo: 'Preocupante' },
    neutro: { cor: '#94a3b8', icone: '–', rotulo: 'Informativo' },
  }[situacao]
  return (
    <span className="inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[0.62rem] font-semibold whitespace-nowrap text-slate-700" style={{ borderColor: s.cor }}>
      <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full text-[0.55rem] text-white" style={{ background: s.cor }}>
        {s.icone}
      </span>
      {s.rotulo}
    </span>
  )
}
