// Integra Contador (Serpro): consulta do recibo de entrega da DCTFWeb (CONSRECIBO32), onde aparece a notificação
// da MAED quando a declaração foi entregue em atraso. Os serviços próprios da MAED (GERARGUIAMAED36 e
// CONSNOTIFMAED37) estão no catálogo do Serpro sem data de implantação; quando entrarem em produção, entram aqui.
//
// Autenticação: o contratante (ASAP) se autentica com Consumer Key/Secret e o e-CNPJ (TLS mútuo) e recebe
// access_token + jwt_token. Credenciais cadastradas no portal (esoc_integra, criptografadas) ou nas variáveis
// SERPRO_INTEGRA_CONSUMER_KEY / SERPRO_INTEGRA_CONSUMER_SECRET.
import { request } from 'node:https'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ErroHttp, decifrarJson, prepararCertificado } from './esocial.js'

const AUTENTICAR = 'https://autenticacao.sapi.serpro.gov.br/authenticate'
const GATEWAY = 'https://gateway.apiserpro.serpro.gov.br/integra-contador/v1'

interface Credenciais {
  consumerKey: string
  consumerSecret: string
}

export async function credenciaisIntegra(db: SupabaseClient): Promise<Credenciais | null> {
  const { data, error } = await db.from('esoc_integra').select('iv, cifrado').eq('id', 1).maybeSingle()
  if (error) throw error
  if (data) {
    try {
      return decifrarJson<Credenciais>(data.iv as string, data.cifrado as string)
    } catch {
      throw new ErroHttp(503, 'Não consegui abrir as credenciais do Integra Contador guardadas. Cadastre de novo.')
    }
  }
  const k = process.env.SERPRO_INTEGRA_CONSUMER_KEY
  const s = process.env.SERPRO_INTEGRA_CONSUMER_SECRET
  return k && s ? { consumerKey: k, consumerSecret: s } : null
}

let tokenCache: { chave: string; access: string; jwt: string; expira: number } | null = null

/** Token do Integra Contador (TLS mútuo com o e-CNPJ da ASAP). */
async function token(db: SupabaseClient) {
  const cred = await credenciaisIntegra(db)
  if (!cred) throw new ErroHttp(503, 'Integra Contador não configurado: cadastre a Consumer Key e o Consumer Secret em "Certificado do escritório".')
  const cert = await prepararCertificado(db)
  const chave = `${cred.consumerKey}|${cert.cnpj}`
  if (tokenCache?.chave === chave && tokenCache.expira > Date.now() + 60_000) return { ...tokenCache, cnpj: cert.cnpj! }
  const corpo = 'grant_type=client_credentials'
  const resposta = await new Promise<{ status: number; texto: string }>((ok, falha) => {
    const req = request(
      AUTENTICAR,
      {
        method: 'POST',
        key: cert.chavePem,
        cert: [cert.certPem, ...cert.cadeiaPem].join('\n'),
        timeout: 30_000,
        headers: {
          Authorization: `Basic ${Buffer.from(`${cred.consumerKey}:${cred.consumerSecret}`).toString('base64')}`,
          'Role-Type': 'TERCEIROS',
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(corpo),
        },
      },
      (res) => {
        const partes: Buffer[] = []
        res.on('data', (p) => partes.push(p))
        res.on('end', () => ok({ status: res.statusCode ?? 0, texto: Buffer.concat(partes).toString('utf8') }))
      },
    )
    req.on('timeout', () => req.destroy(new Error('O Serpro não respondeu a tempo na autenticação.')))
    req.on('error', falha)
    req.end(corpo)
  })
  if (resposta.status >= 400) throw new ErroHttp(502, `O Serpro recusou a autenticação do Integra Contador (${resposta.status}). Confira a Consumer Key/Secret e o certificado da ASAP.`)
  const d = JSON.parse(resposta.texto) as { access_token: string; jwt_token: string; expires_in?: number }
  tokenCache = { chave, access: d.access_token, jwt: d.jwt_token, expira: Date.now() + Number(d.expires_in ?? 2000) * 1000 }
  return { ...tokenCache, cnpj: cert.cnpj! }
}

export interface MensagemIntegra {
  codigo: string
  texto: string
}

/** Recibo de entrega da DCTFWeb (PDF em base64) de uma competência mensal do contribuinte. */
export async function consultarReciboDctfweb(db: SupabaseClient, cnpjContribuinte: string, competencia: string) {
  const t = await token(db)
  const [ano, mes] = competencia.slice(0, 7).split('-')
  const corpo = {
    contratante: { numero: t.cnpj, tipo: 2 },
    autorPedidoDados: { numero: t.cnpj, tipo: 2 },
    contribuinte: { numero: cnpjContribuinte, tipo: 2 },
    pedidoDados: { idSistema: 'DCTFWEB', idServico: 'CONSRECIBO32', versaoSistema: '1.0', dados: JSON.stringify({ categoria: 'GERAL_MENSAL', anoPA: ano, mesPA: mes }) },
  }
  const r = await fetch(`${GATEWAY}/Consultar`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${t.access}`, jwt_token: t.jwt, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  })
  const texto = await r.text()
  let d: { status?: number; dados?: string; mensagens?: MensagemIntegra[] } = {}
  try {
    d = JSON.parse(texto)
  } catch {
    throw new ErroHttp(502, `Resposta inesperada do Integra Contador (${r.status}).`)
  }
  const mensagens = d.mensagens ?? []
  let pdf: string | null = null
  if (d.dados) {
    try {
      pdf = (JSON.parse(d.dados) as { PDFByteArrayBase64?: string }).PDFByteArrayBase64 ?? null
    } catch {
      pdf = null
    }
  }
  return { ok: r.ok && !!pdf, status: r.status, pdf, mensagens }
}
