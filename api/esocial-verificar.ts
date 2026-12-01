// POST /api/esocial-verificar { clienteId, ambiente, esocial?, dctfweb? }: verifica no eSocial (S-1000, S-1005 e
// S-1299) e na DCTFWeb (Integra Contador) o que a empresa já tem, enviado por qualquer sistema, e registra.
import { ambienteEscolhido, clienteDoUsuario, erroResposta, json } from './_lib/esocial.js'
import { verificarEmpresa } from './_lib/verificacao.js'

export const maxDuration = 60

export async function POST(req: Request) {
  try {
    const db = await clienteDoUsuario(req)
    const corpo = (await req.json().catch(() => ({}))) as { clienteId?: string; ambiente?: 1 | 2; esocial?: boolean; dctfweb?: boolean }
    if (!corpo.clienteId) return json({ erro: 'Informe a empresa.' }, 400)
    const v = await verificarEmpresa(db, corpo.clienteId, ambienteEscolhido(corpo.ambiente), { esocial: corpo.esocial !== false, dctfweb: corpo.dctfweb !== false })
    return json({ verificacao: v })
  } catch (e) {
    return erroResposta(e)
  }
}
