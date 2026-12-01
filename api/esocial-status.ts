// GET /api/esocial-status: ambiente e certificado da ASAP configurados no servidor (sem expor a chave).
import { ambiente, certificado, clienteDoUsuario, erroResposta, json } from './_lib/esocial.js'

export async function GET(req: Request) {
  try {
    await clienteDoUsuario(req)
    let cert: { cnpj: string | null; titular: string | null; validade: string } | null = null
    let problema: string | null = null
    try {
      const c = certificado()
      cert = { cnpj: c.cnpj, titular: c.titular, validade: c.validade.toISOString().slice(0, 10) }
    } catch (e) {
      problema = e instanceof Error ? e.message : String(e)
    }
    return json({ ambiente: ambiente(), certificado: cert, problema, cron: process.env.ESOCIAL_CRON_ATIVO === '1' })
  } catch (e) {
    return erroResposta(e)
  }
}
