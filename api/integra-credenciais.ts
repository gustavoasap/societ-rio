// POST /api/integra-credenciais { consumerKey, consumerSecret }: cadastra as credenciais do Integra Contador
// (Serpro), guardadas criptografadas. DELETE: remove. Só administradores.
import { cifrarJson, clienteDoUsuario, erroResposta, json, ErroHttp } from './_lib/esocial.js'

async function exigirAdmin(req: Request) {
  const db = await clienteDoUsuario(req)
  const { data: admin } = await db.rpc('portal_is_admin')
  if (admin !== true) throw new ErroHttp(403, 'Só administradores podem cadastrar as credenciais do Integra Contador.')
  return db
}

export async function POST(req: Request) {
  try {
    const db = await exigirAdmin(req)
    const { consumerKey, consumerSecret } = (await req.json().catch(() => ({}))) as { consumerKey?: string; consumerSecret?: string }
    if (!consumerKey?.trim() || !consumerSecret?.trim()) return json({ erro: 'Informe a Consumer Key e o Consumer Secret.' }, 400)
    const { iv, cifrado } = cifrarJson({ consumerKey: consumerKey.trim(), consumerSecret: consumerSecret.trim() })
    const { error } = await db.from('esoc_integra').upsert({ id: 1, iv, cifrado, atualizado_em: new Date().toISOString() })
    if (error) throw error
    return json({ ok: true })
  } catch (e) {
    return erroResposta(e)
  }
}

export async function DELETE(req: Request) {
  try {
    const db = await exigirAdmin(req)
    const { error } = await db.from('esoc_integra').delete().eq('id', 1)
    if (error) throw error
    return json({ ok: true })
  } catch (e) {
    return erroResposta(e)
  }
}
