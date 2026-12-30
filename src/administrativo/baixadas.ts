import type { DadosCnpj } from '../lib/cnpj'
import type { Cliente } from './tipos'

/** Quem entra na busca: todos os que não estão inativos e os inativos sem data (menos distrato, cuja data não é a da baixa). */
export const entraNaBusca = (c: Pick<Cliente, 'cnpj' | 'status' | 'data_encerramento' | 'motivo_encerramento'>) =>
  (c.cnpj ?? '').length === 14 && (c.status !== 'encerrado' || (!c.data_encerramento && c.motivo_encerramento !== 'distrato'))

export type Avaliacao = { tipo: 'baixada'; data: string } | { tipo: 'sem_data' } | { tipo: 'nao_baixada'; situacao: string | null }

/** Só "BAIXADA" conta: suspensa, inapta e nula continuam com obrigações a regularizar. */
export function avaliarBaixa(d: Pick<DadosCnpj, 'situacao' | 'dataSituacao'>): Avaliacao {
  if (!/^baixad[ao]$/i.test(d.situacao?.trim() ?? '')) return { tipo: 'nao_baixada', situacao: d.situacao?.trim().toUpperCase() || null }
  return d.dataSituacao ? { tipo: 'baixada', data: d.dataSituacao } : { tipo: 'sem_data' }
}
