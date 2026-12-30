import { supabase } from '../lib/supabase'
import type { Cliente, MotivoEncerramento } from './tipos'

/** Muda o dia de vencimento do honorário vigente (e dos reajustes já agendados) do cliente. */
export async function alterarDiaVencimento(clienteId: string, dia: number) {
  const hoje = new Date()
  const inicioMes = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-01`
  const { error } = await supabase
    .from('adm_honorarios')
    .update({ dia_vencimento: dia })
    .eq('cliente_id', clienteId)
    .or(`vigencia_fim.is.null,vigencia_fim.gte.${inicioMes}`)
  return error?.message ?? null
}

/** Confirma (ou desfaz) que o cliente não terá honorário. */
export async function marcarSemHonorario(clienteId: string, sem: boolean, motivo: string | null = null) {
  const { error } = await supabase
    .from('adm_clientes')
    .update({ sem_honorario: sem, sem_honorario_motivo: sem ? motivo?.trim() || null : null })
    .eq('id', clienteId)
  return error?.message ?? null
}

/** Fecha o honorário vigente na data de encerramento (usado também pela lista). */
export async function encerrarCliente(cliente: Pick<Cliente, 'id'>, data: string, motivo: MotivoEncerramento) {
  if (!data) return 'Informe a data do encerramento.'
  const r1 = await supabase.from('adm_clientes').update({ status: 'encerrado', data_encerramento: data, motivo_encerramento: motivo }).eq('id', cliente.id)
  if (r1.error) return r1.error.message
  const { data: vig } = await supabase.from('adm_honorarios').select('id, vigencia_inicio').eq('cliente_id', cliente.id).is('vigencia_fim', null).maybeSingle()
  if (vig) {
    const fim = vig.vigencia_inicio > data ? vig.vigencia_inicio : data
    const r2 = await supabase.from('adm_honorarios').update({ vigencia_fim: fim }).eq('id', vig.id)
    if (r2.error) return r2.error.message
  }
  return null
}

/**
 * Baixa encontrada na Receita: o cliente vai para Inativos com a data da baixa (quem já está inativo sem data só
 * recebe a data). Devolve `desfazer`, que deixa o cadastro e o honorário como estavam.
 */
export async function inativarPorBaixa(cliente: Cliente, data: string): Promise<{ erro: string | null; desfazer: () => Promise<string | null> }> {
  const { data: vig, error } = await supabase.from('adm_honorarios').select('id').eq('cliente_id', cliente.id).is('vigencia_fim', null).maybeSingle()
  const desfazer = async () => {
    const r = await supabase
      .from('adm_clientes')
      .update({
        status: cliente.status,
        data_encerramento: cliente.data_encerramento,
        motivo_encerramento: cliente.motivo_encerramento,
      })
      .eq('id', cliente.id)
    if (r.error) return r.error.message
    if (!vig) return null
    const h = await supabase.from('adm_honorarios').update({ vigencia_fim: null }).eq('id', vig.id)
    return h.error?.message ?? null
  }
  if (error) return { erro: error.message, desfazer }
  const erro = await encerrarCliente(cliente, data, 'baixa')
  if (erro) return { erro, desfazer }
  const r = await supabase
    .from('adm_clientes')
    .update({ situacao_cadastral: 'BAIXADA', receita_atualizada_em: new Date().toISOString() })
    .eq('id', cliente.id)
  return { erro: r.error?.message ?? null, desfazer }
}
