// Textos de situação das notas, usados na tela e nos relatórios.
import { SALDO_ANTERIOR, TIPOS_AJUSTE, type SituacaoTitulo } from './conciliacao'
import { fmtMoeda } from '../cmv/util'

const br = (iso: string) => (iso ? iso.split('-').reverse().join('/') : '')

export const refNota = (s: SituacaoTitulo) => (s.t.id === SALDO_ANTERIOR ? 'Saldo anterior (não detalhado)' : `${s.t.forn || 'Sem fornecedor'}${s.t.nf ? ` · NF ${s.t.nf}` : ''}`)

/** Como a nota foi conciliada (à vista, parcelas, ajuste...). */
export function comoFoi(s: SituacaoTitulo) {
  const rateio = s.pagamentos.some((p) => p.parteDe) ? ' (pagamento rateado)' : ''
  const aj = s.t.ajustes.map((a) => TIPOS_AJUSTE[a.tipo].nome)
  const pg = s.pagamentos.length
  const partes: string[] = []
  if (pg === 1) partes.push(`Pago à vista em ${br(s.pagamentos[0].data)}${rateio}`)
  else if (pg > 1) partes.push(`${pg} parcelas, última em ${br(s.pagamentos[pg - 1].data)}${rateio}`)
  if (aj.length) partes.push(aj.join(', '))
  return partes.join(' + ') || 'Sem movimento'
}

/** Por que a nota não está conciliada. */
export function motivo(s: SituacaoTitulo) {
  if (s.t.id === SALDO_ANTERIOR) return s.pago ? `Saldo anterior: pagos ${fmtMoeda(s.pago)}` : 'Saldo anterior a detalhar'
  if (s.status === 'pago_maior') return `Pago ${fmtMoeda(-s.aberto)} a mais que a nota`
  if (s.status === 'parcial') return `Pago ${fmtMoeda(s.pago)} de ${fmtMoeda(s.valor)}${s.t.qtdParcelas ? ` (${s.pagamentos.length}/${s.t.qtdParcelas} parcelas)` : ''}`
  return 'Nenhum pagamento vinculado'
}

