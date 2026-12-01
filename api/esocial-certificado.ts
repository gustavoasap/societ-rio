// POST /api/esocial-certificado { pfxBase64, senha }: cadastra (ou troca) o certificado A1 do escritório.
// DELETE: remove. Só administradores. O servidor confere se o .pfx abre com a senha e se está válido, e guarda
// criptografado (a senha nunca fica em texto aberto no banco nem volta para o navegador).
import { abrirPfx } from '../src/pessoal/esocial/assinatura.js'
import { cifrarCertificado, clienteDoUsuario, erroResposta, json, ErroHttp } from './_lib/esocial.js'

async function exigirAdmin(req: Request) {
  const db = await clienteDoUsuario(req)
  const { data: admin } = await db.rpc('portal_is_admin')
  if (admin !== true) throw new ErroHttp(403, 'Só administradores podem cadastrar o certificado do escritório.')
  return db
}

export async function POST(req: Request) {
  try {
    const db = await exigirAdmin(req)
    const { pfxBase64, senha } = (await req.json().catch(() => ({}))) as { pfxBase64?: string; senha?: string }
    if (!pfxBase64 || !senha) return json({ erro: 'Envie o arquivo .pfx e a senha.' }, 400)
    const pfx = pfxBase64.replace(/^data:[^,]*,/, '').replace(/\s/g, '')
    let cert
    try {
      cert = abrirPfx(pfx, senha)
    } catch {
      return json({ erro: 'Não consegui abrir o certificado: confira a senha e se o arquivo é o .pfx (A1) com a chave.' }, 400)
    }
    if (cert.validade.getTime() < Date.now()) return json({ erro: `Este certificado venceu em ${cert.validade.toLocaleDateString('pt-BR')}.` }, 400)
    if (!cert.cnpj) return json({ erro: 'Não achei um CNPJ neste certificado: use o e-CNPJ do escritório.' }, 400)
    const { iv, cifrado } = cifrarCertificado(pfx, senha)
    const meta = { cnpj: cert.cnpj, titular: cert.titular, validade: cert.validade.toISOString().slice(0, 10) }
    const { error } = await db.from('esoc_certificado').upsert({ id: 1, iv, cifrado, ...meta, atualizado_em: new Date().toISOString() })
    if (error) throw error
    return json({ ok: true, certificado: meta })
  } catch (e) {
    return erroResposta(e)
  }
}

export async function DELETE(req: Request) {
  try {
    const db = await exigirAdmin(req)
    const { error } = await db.from('esoc_certificado').delete().eq('id', 1)
    if (error) throw error
    return json({ ok: true })
  } catch (e) {
    return erroResposta(e)
  }
}
