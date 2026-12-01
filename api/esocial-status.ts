// GET /api/esocial-status: ambiente e certificado do escritório em uso (sem expor a chave).
import { ambiente, clienteDoUsuario, erroResposta, json, prepararCertificado } from './_lib/esocial.js'
import { credenciaisIntegra } from './_lib/integra.js'

export async function GET(req: Request) {
  try {
    const db = await clienteDoUsuario(req)
    const { data: admin } = await db.rpc('portal_is_admin')
    let cert: { cnpj: string | null; titular: string | null; validade: string } | null = null
    let problema: string | null = null
    try {
      const c = await prepararCertificado(db)
      cert = { cnpj: c.cnpj, titular: c.titular, validade: c.validade.toISOString().slice(0, 10) }
      if (c.validade.getTime() < Date.now()) problema = 'O certificado do escritório está vencido: envie o novo.'
    } catch (e) {
      problema = e instanceof Error ? e.message : String(e)
    }
    let integra = false
    try {
      integra = !!(await credenciaisIntegra(db))
    } catch {
      integra = false
    }
    return json({ integra, ambiente: ambiente(), certificado: cert, problema, cron: process.env.ESOCIAL_CRON_ATIVO === '1', admin: admin === true, chave: !!process.env.ESOCIAL_CHAVE_CERT })
  } catch (e) {
    return erroResposta(e)
  }
}
