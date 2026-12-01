// Resultado de uma rodada de envio (várias empresas de uma vez): o que cada empresa já tinha, o que foi
// enviado agora (S-1000/S-1005 e os meses de S-1299), quem parou por falta de procuração, o que foi em atraso
// e o que ainda precisa de atenção. Código puro, testado em relatorio.test.ts.
import { diasAtraso, type StatusEvento, type TipoEvento } from './eventos'

export interface EventoRodada {
  id: string
  tipo: TipoEvento
  competencia: string | null
  status: StatusEvento
  origem: 'api' | 'manual' | 'existente'
  resolvido?: boolean
  falta_procuracao: boolean
  enviado_em: string
}

export interface ResultadoProcessamento {
  cliente_id: string
  acao: string
  mensagem: string
  ok: boolean
}

export interface ItemRodada {
  clienteId: string
  /** Eventos que a empresa já tinha antes desta rodada (o que não estiver aqui foi gerado agora) */
  idsAntes: string[]
  /** S-1000 e S-1005 já estavam processados antes da rodada */
  tinhaTabelas: boolean
  estado: 'fila' | 'rodando' | 'pronto'
  resultado: ResultadoProcessamento | null
}

export interface MesEnviado {
  competencia: string
  /** Dias de atraso em relação ao prazo (dia 15 do mês seguinte); 0 = no prazo */
  dias: number
}

export type Situacao = 'fila' | 'rodando' | 'ok' | 'procuracao' | 'aguardando' | 'problema'

export interface LinhaRelatorio {
  clienteId: string
  situacao: Situacao
  tinhaTabelas: boolean
  /** S-1000/S-1005 enviados e processados nesta rodada */
  tabelasAgora: TipoEvento[]
  /** S-1299 enviados e processados nesta rodada, mês a mês */
  meses: MesEnviado[]
  mensagem: string | null
}

const PARA = ['enviado', 'aguardar']

export function linhaDaRodada(item: ItemRodada, eventos: EventoRodada[]): LinhaRelatorio {
  const antes = new Set(item.idsAntes)
  const novos = eventos.filter((e) => !antes.has(e.id))
  const processados = novos.filter((e) => e.status === 'processado' && e.origem === 'api')
  const tabelasAgora = [...new Set(processados.filter((e) => e.tipo !== 'S-1299').map((e) => e.tipo))].sort()
  const meses = processados
    .filter((e) => e.tipo === 'S-1299' && e.competencia)
    .map((e) => ({ competencia: e.competencia!.slice(0, 7), dias: diasAtraso(e.competencia!, e.enviado_em) }))
    .sort((a, b) => a.competencia.localeCompare(b.competencia))
  const r = item.resultado
  let situacao: Situacao
  if (item.estado !== 'pronto') situacao = item.estado
  else if (r?.acao === 'procuracao' || novos.some((e) => e.status === 'erro' && e.falta_procuracao && !e.resolvido)) situacao = 'procuracao'
  else if (r && PARA.includes(r.acao)) situacao = 'aguardando'
  else if (!r || !r.ok) situacao = 'problema'
  else situacao = 'ok'
  // O eSocial informou agora que S-1000/S-1005 já existiam lá (outro sistema): conta como "já tinham"
  const existentes = new Set(novos.filter((e) => e.status === 'processado' && e.origem === 'existente' && e.tipo !== 'S-1299').map((e) => e.tipo))
  const tinhaTabelas = item.tinhaTabelas || (existentes.has('S-1000') && existentes.has('S-1005'))
  return { clienteId: item.clienteId, situacao, tinhaTabelas, tabelasAgora, meses, mensagem: r?.mensagem ?? null }
}

/** Precisa de nova tentativa (falta de procuração, recusa, cadastro incompleto, falha ou lote ainda em processamento). */
export const precisaReenviar = (l: LinhaRelatorio) => l.situacao === 'procuracao' || l.situacao === 'problema' || l.situacao === 'aguardando'
