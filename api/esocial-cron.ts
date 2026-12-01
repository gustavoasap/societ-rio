// Envio automático (Vercel Cron, todo dia): para cada empresa ativa, consulta o que está em processamento e envia
// o que falta — na prática, o S-1299 sem movimento do mês que acabou de encerrar. Só roda com ESOCIAL_CRON_ATIVO=1.
import { clienteServico, erroResposta, json, processarEmpresa, type Resultado } from './_lib/esocial.js'

export const maxDuration = 60

export async function GET(req: Request) {
  try {
    if (!process.env.CRON_SECRET || req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) return json({ erro: 'Não autorizado.' }, 401)
    if (process.env.ESOCIAL_CRON_ATIVO !== '1') return json({ ativo: false })
    const db = clienteServico()
    const { data: todas, error } = await db
      .from('esoc_empresas')
      .select('cliente_id, desenquadramento_mei, cliente:adm_clientes(regime_tributario)')
      .eq('ativo', true)
      .eq('com_movimento', false)
      .order('atualizado_em')
    if (error) throw error
    // MEI fica fora do envio automático (dispensado de informar a ausência de movimento, salvo se já enviou com movimento)
    // (ex-MEI com desenquadramento informado entra normalmente)
    const data = (todas ?? []).filter((e) => !!e.desenquadramento_mei || (e.cliente as unknown as { regime_tributario: string | null } | null)?.regime_tributario !== 'mei')
    const resultados: Resultado[] = []
    const inicio = Date.now()
    for (const { cliente_id } of data ?? []) {
      if (Date.now() - inicio > 45_000) break // o restante vai no próximo dia (o envio é idempotente)
      try {
        resultados.push(await processarEmpresa(db, cliente_id as string))
      } catch (e) {
        resultados.push({ cliente_id: cliente_id as string, acao: 'falha', mensagem: e instanceof Error ? e.message : String(e), ok: false })
      }
    }
    await db.from('esoc_execucoes').insert({ origem: 'cron', resultados })
    return json({ resultados })
  } catch (e) {
    return erroResposta(e)
  }
}
