import type { Pasta, Projeto } from './tipos'

/** Pastas do topo até a pasta informada (inclusive). */
export function caminhoPasta(id: string | null | undefined, pastas: Pasta[]): Pasta[] {
  const mapa = new Map(pastas.map((p) => [p.id, p]))
  const out: Pasta[] = []
  const vistos = new Set<string>()
  let atual = id ? mapa.get(id) : undefined
  while (atual && !vistos.has(atual.id)) {
    vistos.add(atual.id)
    out.unshift(atual)
    atual = atual.pai_id ? mapa.get(atual.pai_id) : undefined
  }
  return out
}

/** A pasta e todas as que estão dentro dela (em qualquer nível). */
export function comDescendentes(id: string, pastas: Pasta[]): Set<string> {
  const out = new Set([id])
  let mudou = true
  while (mudou) {
    mudou = false
    for (const p of pastas)
      if (p.pai_id && out.has(p.pai_id) && !out.has(p.id)) {
        out.add(p.id)
        mudou = true
      }
  }
  return out
}

const ordenar = (a: Pasta, b: Pasta) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base', numeric: true })

/** Pastas filhas, em ordem alfabética. */
export const filhas = (paiId: string | null, pastas: Pasta[]) => pastas.filter((p) => (p.pai_id ?? null) === paiId).sort(ordenar)

/** Opções para um select, em árvore e com recuo (sem as pastas em `excluir`). */
export function opcoesPastas(pastas: Pasta[], excluir: Set<string> = new Set()) {
  const out: { value: string; label: string }[] = []
  const descer = (pai: string | null, nivel: number) => {
    for (const p of filhas(pai, pastas)) {
      if (excluir.has(p.id)) continue
      out.push({ value: p.id, label: `${'\u00a0\u00a0\u00a0'.repeat(nivel)}${nivel ? '└ ' : ''}${p.nome}` })
      descer(p.id, nivel + 1)
    }
  }
  descer(null, 0)
  return out
}

/** Quantos projetos (ativos) há na pasta, contando as subpastas. */
export function projetosNaPasta(id: string, pastas: Pasta[], projetos: Pick<Projeto, 'pasta_id' | 'ativo'>[]) {
  const ids = comDescendentes(id, pastas)
  return projetos.filter((p) => p.ativo && p.pasta_id && ids.has(p.pasta_id)).length
}

/** "Católicos › Santos" */
export const nomeCaminho = (id: string | null | undefined, pastas: Pasta[]) =>
  caminhoPasta(id, pastas)
    .map((p) => p.nome)
    .join(' › ')
