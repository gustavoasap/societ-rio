// POST /api/consulta-ie { cnpj, uf? }: consulta a inscrição estadual na SEFAZ (serviço Consulta Cadastro da NF-e),
// com TLS mútuo usando o certificado A1 da ASAP já cadastrado no portal (o mesmo do eSocial).
// Só quem tem acesso ao Administrativo. Devolve os cadastros encontrados; quem grava na Base é a tela.
import { request } from 'node:https'
import { rootCertificates } from 'node:tls'
import { X509Certificate } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { ErroHttp, erroResposta, json, prepararCertificado } from './_lib/esocial.js'
import { URL_CONSULTA_CADASTRO, explicarRetorno, lerRetorno, montarConsulta } from '../src/administrativo/sefazCadastro.js'

export const maxDuration = 60

const supabaseUrl = () => process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? ''
const anonKey = () => process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY ?? ''

async function clienteAdministrativo(req: Request) {
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!jwt) throw new ErroHttp(401, 'Faça login no portal.')
  const db = createClient(supabaseUrl(), anonKey(), {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: u } = await db.auth.getUser(jwt)
  if (!u?.user) throw new ErroHttp(401, 'Sessão expirada. Entre de novo no portal.')
  const { data: ok } = await db.rpc('portal_tem_acesso_slug', { dep_slug: 'administrativo' })
  if (!ok) throw new ErroHttp(403, 'Sem acesso ao Administrativo.')
  return db
}

// Raízes ICP-Brasil (públicas), baixadas só se o servidor da SEFAZ usar certificado ICP-Brasil
const RAIZES_ICP = ['v5', 'v10', 'v11', 'v12'].map((v) => `http://acraiz.icpbrasil.gov.br/credenciadas/RAIZ/ICP-Brasil${v}.crt`)
let icpCache: string[] | null = null
async function raizesIcp() {
  if (icpCache) return icpCache
  const pems: string[] = []
  for (const url of RAIZES_ICP) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(8000) })
      if (!r.ok) continue
      const buf = Buffer.from(await r.arrayBuffer())
      const txt = buf.toString('latin1')
      pems.push(txt.includes('BEGIN CERTIFICATE') ? txt : new X509Certificate(buf).toString())
    } catch {
      // segue com as outras
    }
  }
  icpCache = pems
  return pems
}

const ERROS_CADEIA = new Set(['UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'SELF_SIGNED_CERT_IN_CHAIN', 'CERT_UNTRUSTED'])

function postarSoap12(url: string, corpo: string, cert: { chavePem: string; certPem: string; cadeiaPem: string[] }, ca?: string[]): Promise<string> {
  const bytes = Buffer.from(corpo, 'utf8')
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: 'POST',
        key: cert.chavePem,
        cert: [cert.certPem, ...cert.cadeiaPem].join('\n'),
        ca,
        minVersion: 'TLSv1.2',
        timeout: 30_000,
        headers: {
          'Content-Type': 'application/soap+xml; charset=utf-8; action="http://www.portalfiscal.inf.br/nfe/wsdl/CadConsultaCadastro4/consultaCadastro"',
          'Content-Length': bytes.length,
        },
      },
      (res) => {
        const partes: Buffer[] = []
        res.on('data', (p) => partes.push(p))
        res.on('end', () => {
          const resposta = Buffer.concat(partes).toString('utf8')
          const falha = /<(?:\w+:)?(?:faultstring|Text)[^>]*>([\s\S]*?)<\/(?:\w+:)?(?:faultstring|Text)>/.exec(resposta)?.[1]
          if (falha && !/retConsCad/.test(resposta)) return reject(new Error(`A SEFAZ recusou a consulta: ${falha.trim()}`))
          if ((res.statusCode ?? 0) >= 400 && !/retConsCad/.test(resposta)) return reject(new Error(`A SEFAZ respondeu HTTP ${res.statusCode}.`))
          resolve(resposta)
        })
      },
    )
    req.on('timeout', () => req.destroy(new Error('A SEFAZ não respondeu a tempo. Tente de novo em alguns minutos.')))
    req.on('error', reject)
    req.end(bytes)
  })
}

export async function POST(req: Request) {
  try {
    const db = await clienteAdministrativo(req)
    const { cnpj, uf = 'SP' } = (await req.json().catch(() => ({}))) as { cnpj?: string; uf?: string }
    const url = URL_CONSULTA_CADASTRO[uf]
    if (!url) return json({ erro: `Consulta de IE ainda não disponível para ${uf}.` }, 400)
    if (!cnpj) return json({ erro: 'Informe o CNPJ.' }, 400)
    let corpo: string
    try {
      corpo = montarConsulta(cnpj, uf)
    } catch (e) {
      return json({ erro: e instanceof Error ? e.message : String(e) }, 400)
    }
    const cert = await prepararCertificado(db)
    if (cert.validade.getTime() < Date.now()) throw new ErroHttp(503, 'O certificado do escritório está vencido: envie o novo em "Certificado do escritório".')
    const extra = process.env.ESOCIAL_CA_PEM
    let xml: string
    try {
      xml = await postarSoap12(url, corpo, cert, extra ? [...rootCertificates, extra] : undefined)
    } catch (e) {
      // Servidor com certificado ICP-Brasil: confia nas raízes ICP-Brasil e tenta de novo
      if (!ERROS_CADEIA.has((e as NodeJS.ErrnoException).code ?? '')) throw e
      const icp = await raizesIcp()
      if (!icp.length) throw new ErroHttp(502, 'Não consegui validar o servidor da SEFAZ (cadeia ICP-Brasil indisponível). Tente de novo mais tarde.')
      xml = await postarSoap12(url, corpo, cert, [...rootCertificates, ...icp, ...(extra ? [extra] : [])])
    }
    const ret = lerRetorno(xml)
    if (!ret.cStat) throw new ErroHttp(502, 'Resposta da SEFAZ sem código de retorno.')
    return json({ ...ret, aviso: explicarRetorno(ret) })
  } catch (e) {
    return erroResposta(e)
  }
}
