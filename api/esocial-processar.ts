// POST /api/esocial-processar { clienteId } ou { todas: true }: faz o próximo passo de cada empresa
// (consulta lote em processamento ou envia S-1000 → S-1005 → S-1299 dos meses que faltam).
import { ambienteEscolhido, clienteDoUsuario, erroResposta, json, processarEmpresa, type Resultado } from './_lib/esocial.js'

export const maxDuration = 60

export async function POST(req: Request) {
  try {
    const db = await clienteDoUsuario(req)
    const corpo = (await req.json().catch(() => ({}))) as { clienteId?: string; todas?: boolean; ambiente?: 1 | 2 }
    let ids: string[]
    if (corpo.todas) {
      const { data, error } = await db.from('esoc_empresas').select('cliente_id').eq('ativo', true).eq('com_movimento', false)
      if (error) throw error
      ids = (data ?? []).map((d) => d.cliente_id as string)
    } else if (corpo.clienteId) ids = [corpo.clienteId]
    else return json({ erro: 'Informe a empresa.' }, 400)

    const resultados: Resultado[] = []
    const inicio = Date.now()
    for (const id of ids) {
      // Deixa folga para responder antes do limite de tempo da função; o restante vai na próxima rodada
      if (Date.now() - inicio > 45_000) {
        resultados.push({ cliente_id: id, acao: 'adiado', mensagem: 'Ficou para a próxima rodada (tempo esgotado).', ok: true })
        continue
      }
      try {
        resultados.push(await processarEmpresa(db, id, new Date(), ambienteEscolhido(corpo.ambiente)))
      } catch (e) {
        resultados.push({ cliente_id: id, acao: 'falha', mensagem: e instanceof Error ? e.message : String(e), ok: false })
      }
    }
    return json({ resultados })
  } catch (e) {
    return erroResposta(e)
  }
}
