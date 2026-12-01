// Assinatura digital dos eventos do eSocial (XMLDSig enveloped, RSA-SHA256, C14N 1.0), padrão ICP-Brasil.
// MOS S-1.3, item "Assinatura digital": a assinatura é sobre todo o documento XML do evento (Reference com
// URI vazio — o eSocial recusa URI="#Id" com a ocorrência 142), com as transformações enveloped-signature e
// C14N, e o certificado vai em KeyInfo/X509Data.
//
// Os eventos são montados por nós (eventos.ts) já na forma canônica: sem declaração XML, sem espaços entre tags,
// sem tags auto-fechadas e só com namespace padrão. Por isso a forma canônica do documento (sem a assinatura, pela
// transformação enveloped) é o próprio texto do <eSocial>, sem precisar de um parser de XML.
import forge from 'node-forge'

const DSIG = 'http://www.w3.org/2000/09/xmldsig#'
const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315'
const ENVELOPED = 'http://www.w3.org/2000/09/xmldsig#enveloped-signature'
const RSA_SHA256 = 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256'
const SHA256 = 'http://www.w3.org/2001/04/xmlenc#sha256'

export interface Certificado {
  chave: forge.pki.rsa.PrivateKey
  cert: forge.pki.Certificate
  /** Certificado em DER (base64), como vai no X509Certificate */
  certB64: string
  /** Chave e certificado em PEM (para o TLS mútuo com o webservice) */
  chavePem: string
  certPem: string
  /** Cadeia (intermediárias) em PEM, se vier no .pfx */
  cadeiaPem: string[]
  cnpj: string | null
  titular: string | null
  validade: Date
}

/** Abre o .pfx/.p12 (aceita os algoritmos antigos que muitos A1 ICP-Brasil ainda usam, como RC2/3DES). */
export function abrirPfx(pfx: Uint8Array | string, senha: string): Certificado {
  const bin = typeof pfx === 'string' ? forge.util.decode64(pfx) : forge.util.binary.raw.encode(pfx)
  const p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(bin), senha)
  const chaves = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] ?? []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ?? []),
  ]
  const chave = chaves.find((b) => b.key)?.key as forge.pki.rsa.PrivateKey | undefined
  if (!chave) throw new Error('O certificado não tem chave privada (precisa ser A1 .pfx com a chave).')
  const certs = (p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? []).map((b) => b.cert).filter(Boolean) as forge.pki.Certificate[]
  // O certificado do titular é o que tem a mesma chave pública da chave privada
  const cert = certs.find((c) => (c.publicKey as forge.pki.rsa.PublicKey).n.equals(chave.n))
  if (!cert) throw new Error('Não achei, no .pfx, o certificado da chave privada.')
  const der = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes()
  const cn = (cert.subject.getField('CN')?.value as string | undefined) ?? null
  // e-CNPJ: o CNPJ vem no nome (RAZAO SOCIAL:12345678000190) ou na extensão ICP-Brasil 2.16.76.1.3.3
  let cnpj = cn?.match(/(\d{14})/)?.[1] ?? null
  if (!cnpj) {
    const i = der.indexOf(forge.asn1.oidToDer('2.16.76.1.3.3').getBytes())
    if (i >= 0) cnpj = der.slice(i, i + 60).match(/(\d{14})/)?.[1] ?? null
  }
  return {
    chave,
    cert,
    certB64: forge.util.encode64(der),
    chavePem: forge.pki.privateKeyToPem(chave),
    certPem: forge.pki.certificateToPem(cert),
    cadeiaPem: certs.filter((c) => c !== cert).map((c) => forge.pki.certificateToPem(c)),
    cnpj,
    titular: cn,
    validade: cert.validity.notAfter,
  }
}

const sha256B64 = (texto: string) => {
  const md = forge.md.sha256.create()
  md.update(texto, 'utf8')
  return forge.util.encode64(md.digest().getBytes())
}

/** Forma canônica (C14N) do documento do evento, sem a assinatura: o próprio <eSocial>…</eSocial> que montamos. */
export function canonicoDoEvento(xml: string) {
  const m = /^<eSocial xmlns="[^"]+"><(evt\w+) Id="(ID[A-Z0-9]{34})">[\s\S]*<\/\1><\/eSocial>$/.exec(xml)
  if (!m) throw new Error('XML do evento fora do formato esperado.')
  return { id: m[2], nome: m[1], canonico: xml }
}

function signedInfo(digest: string, comNamespace: boolean) {
  return (
    `<SignedInfo${comNamespace ? ` xmlns="${DSIG}"` : ''}>` +
    `<CanonicalizationMethod Algorithm="${C14N}"></CanonicalizationMethod>` +
    `<SignatureMethod Algorithm="${RSA_SHA256}"></SignatureMethod>` +
    `<Reference URI=""><Transforms><Transform Algorithm="${ENVELOPED}"></Transform><Transform Algorithm="${C14N}"></Transform></Transforms>` +
    `<DigestMethod Algorithm="${SHA256}"></DigestMethod><DigestValue>${digest}</DigestValue></Reference>` +
    `</SignedInfo>`
  )
}

/** Assina o evento (<eSocial>…</eSocial> sem assinatura) e devolve o XML com a <Signature> no fim do <eSocial>. */
export function assinarEvento(xml: string, cert: Pick<Certificado, 'chave' | 'certB64'>) {
  canonicoDoEvento(xml)
  return assinarDocumento(xml, cert)
}

/**
 * Assina um documento <eSocial>…</eSocial> inteiro (Reference URI vazio), como os eventos e as consultas ao
 * eSocial (ex.: Consulta aos Identificadores dos Eventos). O XML precisa estar na forma canônica (montado por nós).
 */
export function assinarDocumento(xml: string, cert: Pick<Certificado, 'chave' | 'certB64'>) {
  if (!/^<eSocial xmlns="[^"]+">[\s\S]*<\/eSocial>$/.test(xml)) throw new Error('XML fora do formato esperado.')
  const canonico = xml
  const digest = sha256B64(canonico)
  // A SignedInfo é assinada na forma canônica, que traz o namespace do <Signature> escrito nela
  const md = forge.md.sha256.create()
  md.update(signedInfo(digest, true), 'utf8')
  const valor = forge.util.encode64(cert.chave.sign(md))
  const assinatura =
    `<Signature xmlns="${DSIG}">${signedInfo(digest, false)}<SignatureValue>${valor}</SignatureValue>` +
    `<KeyInfo><X509Data><X509Certificate>${cert.certB64}</X509Certificate></X509Data></KeyInfo></Signature>`
  return xml.replace(/<\/eSocial>$/, `${assinatura}</eSocial>`)
}
