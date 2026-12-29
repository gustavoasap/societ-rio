// Leitura de arquivos .3mf (Bambu Studio, OrcaSlicer, PrusaSlicer).
// O 3MF é um ZIP. Quando exportado já FATIADO ("Exportar arquivo de placa fatiada" / .gcode.3mf),
// traz em Metadata/slice_info.config o tempo previsto e os gramas de cada filamento.
// Sem fatiar, dá para aproveitar as cores/tipos do projeto e a miniatura.
import { unzip } from 'fflate'

export interface Filamento3MF {
  tipo: string | null
  cor: string | null
  gramas: number | null
}

export interface Info3MF {
  fatiado: boolean
  /** tempo total previsto (min), somando as placas */
  minutos: number | null
  gramas: number | null
  placas: number
  filamentos: Filamento3MF[]
  miniatura: Blob | null
}

const QUERO = /^(Metadata\/(slice_info\.config|project_settings\.config|plate_\d+\.png|thumbnail\.png|top_\d+\.png|Slic3r_PE\.config)|Thumbnails?\/.+\.png)$/i

function abrir(buf: Uint8Array) {
  return new Promise<Record<string, Uint8Array>>((res, rej) =>
    unzip(buf, { filter: (f) => QUERO.test(f.name) }, (e, d) => (e ? rej(e) : res(d))),
  )
}

const texto = (b?: Uint8Array) => (b ? new TextDecoder().decode(b) : '')

export function lerSliceInfo(xml: string): Pick<Info3MF, 'minutos' | 'gramas' | 'placas' | 'filamentos'> | null {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const placas = [...doc.getElementsByTagName('plate')]
  if (!placas.length) return null
  let seg = 0
  let peso = 0
  const porFil = new Map<string, Filamento3MF>()
  for (const p of placas) {
    for (const m of p.getElementsByTagName('metadata')) {
      const k = m.getAttribute('key')
      const v = Number(m.getAttribute('value'))
      if (k === 'prediction' && Number.isFinite(v)) seg += v
      if (k === 'weight' && Number.isFinite(v)) peso += v
    }
    for (const f of p.getElementsByTagName('filament')) {
      const tipo = f.getAttribute('type')
      const cor = (f.getAttribute('color') ?? '').slice(0, 7).toLowerCase() || null
      const g = Number(f.getAttribute('used_g'))
      const chave = `${tipo}|${cor}`
      const a = porFil.get(chave) ?? { tipo, cor, gramas: 0 }
      a.gramas = (a.gramas ?? 0) + (Number.isFinite(g) ? g : 0)
      porFil.set(chave, a)
    }
  }
  const filamentos = [...porFil.values()].filter((f) => (f.gramas ?? 0) > 0).map((f) => ({ ...f, gramas: Math.round((f.gramas ?? 0) * 100) / 100 }))
  return {
    minutos: seg > 0 ? Math.round(seg / 60) : null,
    gramas: peso > 0 ? Math.round(peso * 100) / 100 : filamentos.reduce((s, f) => s + (f.gramas ?? 0), 0) || null,
    placas: placas.length,
    filamentos,
  }
}

/** Cores e tipos declarados no projeto (sem gramas). */
function lerProjeto(json: string): Filamento3MF[] {
  try {
    const c = JSON.parse(json) as { filament_colour?: string[]; filament_type?: string[] }
    const cores = c.filament_colour ?? []
    return cores.map((cor, i) => ({ cor: cor.slice(0, 7).toLowerCase(), tipo: c.filament_type?.[i] ?? null, gramas: null }))
  } catch {
    return []
  }
}

export async function ler3MF(arquivo: Blob): Promise<Info3MF | null> {
  try {
    const arqs = await abrir(new Uint8Array(await arquivo.arrayBuffer()))
    const slice = arqs['Metadata/slice_info.config'] ? lerSliceInfo(texto(arqs['Metadata/slice_info.config'])) : null
    const nomeMini = Object.keys(arqs).find((n) => /plate_1\.png$/i.test(n)) ?? Object.keys(arqs).find((n) => /\.png$/i.test(n))
    const miniatura = nomeMini ? new Blob([arqs[nomeMini].slice()], { type: 'image/png' }) : null
    if (slice && slice.filamentos.length) return { fatiado: true, ...slice, miniatura }
    const filamentos = arqs['Metadata/project_settings.config'] ? lerProjeto(texto(arqs['Metadata/project_settings.config'])) : []
    return { fatiado: false, minutos: slice?.minutos ?? null, gramas: null, placas: slice?.placas ?? 1, filamentos, miniatura }
  } catch {
    return null
  }
}

/** Distância simples entre duas cores #rrggbb (0 = iguais). */
export function distanciaCor(a: string | null, b: string | null) {
  if (!a || !b || !/^#[0-9a-f]{6}$/i.test(a) || !/^#[0-9a-f]{6}$/i.test(b)) return Infinity
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const [x, y] = [p(a), p(b)]
  return Math.sqrt(x.reduce((s, v, i) => s + (v - y[i]) ** 2, 0))
}
