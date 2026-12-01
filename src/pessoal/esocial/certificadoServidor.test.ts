import { describe, expect, it } from 'vitest'
import forge from 'node-forge'
import type { SupabaseClient } from '@supabase/supabase-js'
import { cifrarCertificado, prepararCertificado } from '../../../api/_lib/esocial'

function pfxDeTeste(senha: string) {
  const chaves = forge.pki.rsa.generateKeyPair(1024)
  const cert = forge.pki.createCertificate()
  cert.publicKey = chaves.publicKey
  cert.serialNumber = '02'
  cert.validity.notBefore = new Date('2026-01-01')
  cert.validity.notAfter = new Date('2027-06-01')
  const nome = [{ name: 'commonName', value: 'ASAP ASSESSORIA CONTABIL LTDA:11222333000181' }]
  cert.setSubject(nome)
  cert.setIssuer(nome)
  cert.sign(chaves.privateKey, forge.md.sha256.create())
  return forge.util.encode64(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(chaves.privateKey, [cert], senha, { algorithm: '3des' })).getBytes())
}

// Banco falso: devolve a linha de esoc_certificado
const dbCom = (linha: unknown) =>
  ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: linha, error: null }) }) }) }) }) as unknown as SupabaseClient

describe('certificado do escritório guardado pelo portal', () => {
  it('cifra, guarda e abre de novo no servidor (sem a senha em texto aberto)', async () => {
    process.env.ESOCIAL_CHAVE_CERT = 'chave-de-teste'
    const pfx = pfxDeTeste('minha-senha')
    const { iv, cifrado } = cifrarCertificado(pfx, 'minha-senha')
    expect(Buffer.from(cifrado, 'base64').toString('latin1')).not.toContain('minha-senha')
    const cert = await prepararCertificado(dbCom({ iv, cifrado, atualizado_em: '2026-12-01T10:00:00Z' }))
    expect(cert.cnpj).toBe('11222333000181')
  })

  it('com outra chave não abre (mensagem clara)', async () => {
    process.env.ESOCIAL_CHAVE_CERT = 'chave-de-teste'
    const { iv, cifrado } = cifrarCertificado(pfxDeTeste('x'), 'x')
    process.env.ESOCIAL_CHAVE_CERT = 'outra-chave'
    await expect(prepararCertificado(dbCom({ iv, cifrado, atualizado_em: '2026-12-02T10:00:00Z' }))).rejects.toThrow('Envie o certificado de novo')
  })

  it('sem certificado no portal nem nas variáveis: avisa para cadastrar', async () => {
    delete process.env.ESOCIAL_CERT_PFX_BASE64
    await expect(prepararCertificado(dbCom(null))).rejects.toThrow('Certificado do escritório não cadastrado')
  })
})
