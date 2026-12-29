import { createContext, useContext } from 'react'
import type { Estoque, Produtos } from '../lib/i3d/calculos'
import type { Pasta, BaseI3D, Compra, Despesa, Equipamento, Impressao, Kit, Projeto, Venda, VendaItem } from '../lib/i3d/tipos'

/** Formulários que podem ser abertos de qualquer tela do módulo. */
export type FormI3D =
  | { tipo: 'compra'; compra?: Compra }
  | { tipo: 'equipamento'; equipamento?: Equipamento }
  | { tipo: 'projeto'; projeto?: Projeto; pastaId?: string | null }
  | { tipo: 'pasta'; pasta?: Pasta; paiId?: string | null }
  | { tipo: 'impressao'; impressao?: Impressao; projetoId?: string }
  | { tipo: 'venda'; venda?: Venda; projetoId?: string; kitId?: string }
  | { tipo: 'kit'; kit?: Kit }
  | { tipo: 'despesa'; despesa?: Despesa }

export interface ContextoI3D {
  b: BaseI3D
  estoque: Estoque
  produtos: Produtos
  abrir: (f: FormI3D) => void
}

export const I3D = createContext<ContextoI3D | null>(null)

export function useI3D() {
  const c = useContext(I3D)
  if (!c) throw new Error('Fora do módulo Impressão 3D')
  return c
}

export const porId = <T extends { id: string }>(lista: T[]) => new Map(lista.map((x) => [x.id, x]))

/** Nome do que foi vendido: o projeto ou "Kit …". */
export function nomeItem(i: Pick<VendaItem, 'projeto_id' | 'kit_id'>, b: Pick<BaseI3D, 'projetos' | 'kits'>) {
  if (i.kit_id) return `Kit ${b.kits.find((k) => k.id === i.kit_id)?.nome ?? '—'}`
  return b.projetos.find((p) => p.id === i.projeto_id)?.nome ?? '—'
}
