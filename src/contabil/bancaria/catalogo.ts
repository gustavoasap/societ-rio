import { useMemo } from 'react'
import { buscarContas, buscarHistoricos, codigoTexto, resolverConta } from './plano'
import type { ContaPlano, Historico } from './tipos'
import type { OpcaoCodigo } from './CampoCodigo'

export interface Catalogo {
  plano: ContaPlano[]
  historicos: Historico[]
  conta: (reduzido: string) => ContaPlano | undefined
  historico: (codigo: string) => Historico | undefined
  buscarConta: (t: string) => OpcaoCodigo[]
  resolverConta: (t: string) => OpcaoCodigo | null
  buscarHistorico: (t: string) => OpcaoCodigo[]
  resolverHistorico: (t: string) => OpcaoCodigo | null
}

const opConta = (c: ContaPlano): OpcaoCodigo => ({ codigo: c.reduzido, titulo: c.descricao, detalhe: c.classificacao, bloqueada: c.tipo === 'S' })
const opHist = (h: Historico): OpcaoCodigo => ({ codigo: h.codigo, titulo: h.descricao })

export function useCatalogo(plano: ContaPlano[], historicos: Historico[]): Catalogo {
  return useMemo(() => {
    const porRed = new Map(plano.map((c) => [c.reduzido, c]))
    const porCod = new Map(historicos.map((h) => [h.codigo, h]))
    return {
      plano,
      historicos,
      conta: (r) => porRed.get(r),
      historico: (c) => porCod.get(c),
      buscarConta: (t) => buscarContas(plano, t, 40).map(opConta),
      resolverConta: (t) => {
        const c = resolverConta(plano, t)
        return c ? opConta(c) : null
      },
      buscarHistorico: (t) => buscarHistoricos(historicos, t, 40).map(opHist),
      resolverHistorico: (t) => {
        const h = porCod.get(codigoTexto(t).trim())
        return h ? opHist(h) : null
      },
    }
  }, [plano, historicos])
}
