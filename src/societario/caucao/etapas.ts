// Etapas de cada caução, no mesmo estilo dos cards de Processos Societários:
// 1. Caução recebido → 2. Taxa da junta → 3. Certificado digital → 4. Transferência para resultado.
// A etapa vale como concluída quando tem valor e data (valor 0 = "não se aplica", dispensa a data).
import type { Caucao } from './tipos'

export type IdEtapa = 'caucao' | 'taxa' | 'certificado' | 'transferencia'
export type EstadoEtapa = 'ok' | 'parcial' | 'pendente'

export const ETAPAS: { id: IdEtapa; label: string }[] = [
  { id: 'caucao', label: 'Caução recebido' },
  { id: 'taxa', label: 'Taxa da junta' },
  { id: 'certificado', label: 'Certificado digital' },
  { id: 'transferencia', label: 'Transferência para resultado' },
]

function estadoPar(valor: number | null, data: string | null, zeroDispensa: boolean): EstadoEtapa {
  if (zeroDispensa && valor === 0) return 'ok'
  if (valor !== null && data) return 'ok'
  if (valor !== null || data) return 'parcial'
  return 'pendente'
}

export function estadoEtapas(c: Caucao): Record<IdEtapa, EstadoEtapa> {
  return {
    caucao: estadoPar(c.valor_caucao, c.data_recebimento, false),
    taxa: estadoPar(c.taxa_junta, c.data_pagamento_taxa, true),
    certificado: estadoPar(c.valor_certificado, c.data_pagamento_certificado, true),
    transferencia: c.data_apropriacao ? 'ok' : 'pendente',
  }
}

/** Primeira etapa que ainda não foi concluída (null = tudo concluído). */
export function faseAtual(c: Caucao): IdEtapa | null {
  const e = estadoEtapas(c)
  return ETAPAS.find((x) => e[x.id] !== 'ok')?.id ?? null
}

/** Quantas etapas estão concluídas. */
export const etapasFeitas = (c: Caucao) => Object.values(estadoEtapas(c)).filter((x) => x === 'ok').length

/** Lucro/prejuízo já transferido para o resultado: o cliente vai para a aba Finalizados. */
export const finalizado = (c: Pick<Caucao, 'data_apropriacao'>) => !!c.data_apropriacao

/** Caução, taxa e certificado resolvidos: pronto para transferir o saldo ao resultado. */
export function prontoParaTransferir(c: Caucao) {
  const e = estadoEtapas(c)
  return e.caucao === 'ok' && e.taxa === 'ok' && e.certificado === 'ok'
}
