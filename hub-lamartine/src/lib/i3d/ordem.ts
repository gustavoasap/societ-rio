import type { Impressao } from './tipos'

type Ordenavel = Pick<Impressao, 'id' | 'data' | 'sequencia' | 'criado_em'>

/** Ordem cronológica real: data, depois a ordem manual do dia, depois a ordem de registro. */
export function compararImpressoes(a: Ordenavel, b: Ordenavel) {
  const sa = a.sequencia ?? Number.POSITIVE_INFINITY
  const sb = b.sequencia ?? Number.POSITIVE_INFINITY
  return a.data.localeCompare(b.data) || (sa === sb ? 0 : sa < sb ? -1 : 1) || (a.criado_em ?? '').localeCompare(b.criado_em ?? '')
}

/**
 * Move uma impressão uma posição na lista exibida (mais recente primeiro).
 * `direcao` -1 = para cima (mais recente), +1 = para baixo (mais antiga).
 * Se o vizinho é de outro dia, a impressão passa para esse dia (na ponta mais próxima).
 * Devolve as alterações a gravar (só o que mudou), ou null se não há para onde mover.
 */
export function moverImpressao<T extends Ordenavel>(todas: T[], id: string, direcao: -1 | 1) {
  const lista = [...todas].sort((a, b) => compararImpressoes(b, a))
  const i = lista.findIndex((x) => x.id === id)
  const j = i + direcao
  if (i < 0 || j < 0 || j >= lista.length) return null
  const item = lista[i]
  const vizinho = lista[j]
  const novaData = vizinho.data
  const ordem = [...lista]
  // mesmo dia: troca de lugar com a vizinha; outro dia: fica no lugar e só muda de dia (entra na ponta dele)
  if (novaData === item.data) {
    ordem.splice(i, 1)
    ordem.splice(j, 0, item)
  }
  // renumera os dias afetados na nova ordem (cronológica = de baixo para cima)
  const dias = new Set([item.data, novaData])
  const mudancas: { id: string; data?: string; sequencia: number }[] = []
  for (const dia of dias) {
    const doDia = ordem.filter((x) => (x.id === item.id ? novaData : x.data) === dia).reverse()
    doDia.forEach((x, k) => {
      const seq = k + 1
      const mudouData = x.id === item.id && novaData !== item.data
      if (x.sequencia !== seq || mudouData) mudancas.push({ id: x.id, sequencia: seq, ...(mudouData ? { data: novaData } : {}) })
    })
  }
  return { mudancas, mudaData: novaData !== item.data ? novaData : null }
}
