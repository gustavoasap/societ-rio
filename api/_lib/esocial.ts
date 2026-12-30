// Servidor do eSocial (Vercel Functions, Node): assina com o certificado A1 da ASAP (procuradora das empresas),
// fala com o webservice por TLS mútuo e grava cada evento em esoc_eventos.
//
// Certificado da ASAP: cadastrado pelo portal (tela "Certificado do escritório", só administradores) e guardado
// criptografado (AES-256-GCM) em esoc_certificado, com a chave ESOCIAL_CHAVE_CERT, que só existe no servidor.
// Alternativa: ESOCIAL_CERT_PFX_BASE64 + ESOCIAL_CERT_SENHA nas variáveis (usadas se não houver no portal).
//
// Variáveis de ambiente (Vercel → Settings → Environment Variables):
//   ESOCIAL_CHAVE_CERT       chave para criptografar o certificado guardado pelo portal — obrigatória
//   ESOCIAL_AMBIENTE         "producao" ou "restrita" (padrão: restrita)   — só troque após testar
//   ESOCIAL_CA_PEM           cadeia ICP-Brasil em PEM, se o Node não reconhecer o servidor do eSocial (opcional)
//   VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY (as mesmas do portal)
//   SUPABASE_SERVICE_ROLE_KEY e CRON_SECRET: só para o envio automático mensal (cron)
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { request } from 'node:https'
import { rootCertificates } from 'node:tls'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { abrirPfx, assinarEvento, type Certificado } from '../../src/pessoal/esocial/assinatura.js'
import { deSerpro } from '../../src/lib/cnpj.js'
import {
  GRUPO,
  MENSAGEM_PROCURACAO,
  ehMatriz,
  empresaEfetiva,
  erroDeProcuracao,
  inicioObrigatoriedade,
  jaExisteNoEsocial,
  idEvento,
  montarLote,
  montarS1000,
  montarS1005,
  montarS1299,
  proximoPasso,
  type Ambiente,
  type ClienteBase,
  type ConfigEsocial,
  type EmpresaEsocial,
  type EventoMontado,
  type EventoRegistrado,
} from '../../src/pessoal/esocial/eventos.js'

const ENDERECOS = {
  1: {
    envio: 'https://webservices.envio.esocial.gov.br/servicos/empregador/enviarloteeventos/WsEnviarLoteEventos.svc',
    consulta: 'https://webservices.consulta.esocial.gov.br/servicos/empregador/consultarloteeventos/WsConsultarLoteEventos.svc',
  },
  2: {
    envio: 'https://webservices.producaorestrita.esocial.gov.br/servicos/empregador/enviarloteeventos/WsEnviarLoteEventos.svc',
    consulta: 'https://webservices.producaorestrita.esocial.gov.br/servicos/empregador/consultarloteeventos/WsConsultarLoteEventos.svc',
  },
} as const
const WS_ENVIO = 'http://www.esocial.gov.br/servicos/empregador/lote/eventos/envio/v1_1_0'
const WS_CONSULTA = 'http://www.esocial.gov.br/servicos/empregador/lote/eventos/envio/consulta/retornoProcessamento/v1_1_0'
const NS_CONSULTA = 'http://www.esocial.gov.br/schema/lote/eventos/envio/consulta/retornoProcessamento/v1_0_0'

export class ErroHttp extends Error {
  status: number
  constructor(status: number, msg: string) {
    super(msg)
    this.status = status
  }
}

// -----------------------------------------------------------------------------------------------
// Configuração

export const ambiente = (): Ambiente => (process.env.ESOCIAL_AMBIENTE === 'producao' ? 1 : 2)

// Certificado em uso nesta execução (carregado por prepararCertificado antes de enviar/consultar)
let certCache: { cert: Certificado; versao: string } | null = null

export function certificado(): Certificado {
  if (!certCache) throw new ErroHttp(503, 'Certificado do escritório não cadastrado: um administrador precisa enviá-lo em "Certificado do escritório".')
  return certCache.cert
}

function chaveCripto() {
  const k = process.env.ESOCIAL_CHAVE_CERT
  if (!k) throw new ErroHttp(503, 'ESOCIAL_CHAVE_CERT não configurada no servidor.')
  return createHash('sha256').update(k).digest()
}

/** Criptografa um objeto para guardar no banco (AES-256-GCM; a chave só existe no servidor). */
export function cifrarJson(obj: unknown) {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', chaveCripto(), iv)
  const dados = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final(), c.getAuthTag()])
  return { iv: iv.toString('base64'), cifrado: dados.toString('base64') }
}

export function decifrarJson<T>(iv: string, cifrado: string): T {
  const buf = Buffer.from(cifrado, 'base64')
  const d = createDecipheriv('aes-256-gcm', chaveCripto(), Buffer.from(iv, 'base64'))
  d.setAuthTag(buf.subarray(buf.length - 16))
  return JSON.parse(Buffer.concat([d.update(buf.subarray(0, buf.length - 16)), d.final()]).toString('utf8'))
}

/** Criptografa {pfx, senha} do certificado para guardar no banco. */
export const cifrarCertificado = (pfxBase64: string, senha: string) => cifrarJson({ pfx: pfxBase64, senha })

const decifrarCertificado = (iv: string, cifrado: string) => decifrarJson<{ pfx: string; senha: string }>(iv, cifrado)

/** Carrega o certificado do escritório: o cadastrado pelo portal ou, se não houver, o das variáveis de ambiente. */
export async function prepararCertificado(db: SupabaseClient) {
  const { data, error } = await db.from('esoc_certificado').select('iv, cifrado, atualizado_em').eq('id', 1).maybeSingle()
  if (error) throw error
  if (data) {
    const versao = `db:${data.atualizado_em}`
    if (certCache?.versao === versao) return certCache.cert
    let aberto: { pfx: string; senha: string }
    try {
      aberto = decifrarCertificado(data.iv as string, data.cifrado as string)
    } catch {
      throw new ErroHttp(503, 'Não consegui abrir o certificado guardado (a chave ESOCIAL_CHAVE_CERT mudou?). Envie o certificado de novo.')
    }
    certCache = { cert: abrirPfx(aberto.pfx, aberto.senha), versao }
    return certCache.cert
  }
  const pfx = process.env.ESOCIAL_CERT_PFX_BASE64
  const senha = process.env.ESOCIAL_CERT_SENHA
  if (!pfx || !senha) {
    certCache = null
    return certificado()
  }
  if (certCache?.versao !== 'env') {
    try {
      certCache = { cert: abrirPfx(pfx.replace(/\s/g, ''), senha), versao: 'env' }
    } catch (e) {
      throw new ErroHttp(503, `Não consegui abrir o certificado da ASAP: ${e instanceof Error ? e.message : e}`)
    }
  }
  return certCache!.cert
}

const supabaseUrl = () => process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? ''
const anonKey = () => process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY ?? ''

/** Cliente do Supabase com o login do usuário (as regras de acesso do banco valem normalmente). */
export async function clienteDoUsuario(req: Request) {
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!jwt) throw new ErroHttp(401, 'Faça login no portal.')
  const db = createClient(supabaseUrl(), anonKey(), {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: u } = await db.auth.getUser(jwt)
  if (!u?.user) throw new ErroHttp(401, 'Sessão expirada. Entre de novo no portal.')
  const { data: ok } = await db.rpc('portal_tem_acesso_slug', { dep_slug: 'pessoal' })
  if (!ok) throw new ErroHttp(403, 'Sem acesso ao Departamento Pessoal.')
  return db
}

/** Cliente com a chave de serviço (só para o envio automático). */
export function clienteServico() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) throw new ErroHttp(503, 'SUPABASE_SERVICE_ROLE_KEY não configurada.')
  return createClient(supabaseUrl(), key, { auth: { persistSession: false, autoRefreshToken: false } })
}

export function json(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } })
}

export function erroResposta(e: unknown) {
  if (e instanceof ErroHttp) return json({ erro: e.message }, e.status)
  console.error(e)
  return json({ erro: e instanceof Error ? e.message : String(e) }, 500)
}

// -----------------------------------------------------------------------------------------------
// Webservice (SOAP 1.1 com TLS mútuo)

/** Envelope só com namespace padrão: nenhum prefixo entra na canonicalização dos eventos assinados. */
export const envelope = (operacao: string, ns: string, parametro: string, conteudo: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><Envelope xmlns="http://schemas.xmlsoap.org/soap/envelope/"><Body><${operacao} xmlns="${ns}"><${parametro}>${conteudo}</${parametro}></${operacao}></Body></Envelope>`

export function postar(url: string, acao: string, corpo: string): Promise<string> {
  const cert = certificado()
  const bytes = Buffer.from(corpo, 'utf8')
  if (bytes.length > 750 * 1024) return Promise.reject(new Error('Lote maior que 750 kB (limite do eSocial).'))
  const extra = process.env.ESOCIAL_CA_PEM
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: 'POST',
        // Chave e certificado em PEM (o Node 18+ recusa os .pfx com criptografia antiga; o forge abre e converte)
        key: cert.chavePem,
        cert: [cert.certPem, ...cert.cadeiaPem].join('\n'),
        ca: extra ? [...rootCertificates, extra] : undefined,
        minVersion: 'TLSv1.2',
        timeout: 50_000,
        headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: `"${acao}"`, 'Content-Length': bytes.length },
      },
      (res) => {
        const partes: Buffer[] = []
        res.on('data', (p) => partes.push(p))
        res.on('end', () => {
          const resposta = Buffer.concat(partes).toString('utf8')
          const falha = /<(?:\w+:)?faultstring[^>]*>([\s\S]*?)<\/(?:\w+:)?faultstring>/.exec(resposta)?.[1]
          if (falha) return reject(new Error(`eSocial recusou a mensagem: ${falha.trim()}`))
          if ((res.statusCode ?? 0) >= 400) return reject(new Error(`eSocial respondeu HTTP ${res.statusCode}.`))
          resolve(resposta)
        })
      },
    )
    req.on('timeout', () => req.destroy(new Error('eSocial não respondeu a tempo. Tente de novo em alguns minutos.')))
    req.on('error', (e: NodeJS.ErrnoException) =>
      reject(
        e.code === 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' || e.code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' || e.code === 'SELF_SIGNED_CERT_IN_CHAIN'
          ? new Error('O servidor não reconheceu o certificado do eSocial: cadastre a cadeia ICP-Brasil em ESOCIAL_CA_PEM.')
          : e,
      ),
    )
    req.end(bytes)
  })
}

// Leitura das respostas (XML simples, sem parser: só as tags que usamos)
const tagRe = (nome: string) => new RegExp(`<(?:\\w+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${nome}>`)
export const texto = (xml: string, nome: string) => {
  const v = tagRe(nome).exec(xml)?.[1]
  return v === undefined ? null : v.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim()
}
export const todos = (xml: string, nome: string) => [...xml.matchAll(new RegExp(tagRe(nome).source, 'g'))].map((m) => m[0])

export interface Ocorrencia {
  codigo: string
  descricao: string
  tipo: string
  localizacao: string
}
const ocorrencias = (xml: string): Ocorrencia[] =>
  todos(xml, 'ocorrencia').map((o) => ({
    codigo: texto(o, 'codigo') ?? '',
    descricao: texto(o, 'descricao') ?? '',
    tipo: texto(o, 'tipo') ?? '',
    localizacao: texto(o, 'localizacao') ?? '',
  }))

export async function enviarLote(amb: Ambiente, lote: string) {
  const resp = await postar(ENDERECOS[amb].envio, `${WS_ENVIO}/ServicoEnviarLoteEventos/EnviarLoteEventos`, envelope('EnviarLoteEventos', WS_ENVIO, 'loteEventos', lote))
  return {
    cdResposta: Number(texto(resp, 'cdResposta')),
    descResposta: texto(resp, 'descResposta') ?? '',
    protocolo: texto(resp, 'protocoloEnvio'),
    ocorrencias: ocorrencias(resp),
  }
}

export interface RetornoEvento {
  id: string
  cdResposta: number
  descResposta: string
  recibo: string | null
  ocorrencias: Ocorrencia[]
}

export async function consultarLote(amb: Ambiente, protocolo: string) {
  const consulta = `<eSocial xmlns="${NS_CONSULTA}"><consultaLoteEventos><protocoloEnvio>${protocolo}</protocoloEnvio></consultaLoteEventos></eSocial>`
  const resp = await postar(ENDERECOS[amb].consulta, `${WS_CONSULTA}/ServicoConsultarLoteEventos/ConsultarLoteEventos`, envelope('ConsultarLoteEventos', WS_CONSULTA, 'consulta', consulta))
  const status = tagRe('status').exec(resp)?.[0] ?? ''
  const eventos: RetornoEvento[] = [...resp.matchAll(/<(?:\w+:)?evento\s[^>]*Id="([^"]+)"[^>]*>([\s\S]*?)<\/(?:\w+:)?evento>/g)].map(([, id, corpo]) => {
    const proc = tagRe('processamento').exec(corpo)?.[0] ?? ''
    return {
      id,
      cdResposta: Number(texto(proc, 'cdResposta')),
      descResposta: texto(proc, 'descResposta') ?? '',
      recibo: texto(corpo, 'nrRecibo'),
      ocorrencias: ocorrencias(proc),
    }
  })
  return {
    cdResposta: Number(texto(status, 'cdResposta')),
    descResposta: texto(status, 'descResposta') ?? '',
    ocorrencias: ocorrencias(status),
    eventos,
  }
}

// -----------------------------------------------------------------------------------------------
// Orquestração por empresa

interface LinhaEmpresa extends ConfigEsocial {
  cliente_id: string
  ativo: boolean
  com_movimento?: boolean
  transmitir_dctfweb: boolean
  cliente: ClienteBase | null
}

type EmpresaPronta = EmpresaEsocial & { cliente_id: string }

interface LinhaEvento extends EventoRegistrado {
  id: string
  id_evento: string
  protocolo: string | null
  ambiente: number
}

export interface Resultado {
  cliente_id: string
  acao: string
  mensagem: string
  ok: boolean
}

/** Consulta os lotes em processamento da empresa e grava o retorno de cada evento. */
async function atualizarPendentes(db: SupabaseClient, clienteId: string, amb: Ambiente) {
  const { data, error } = await db.from('esoc_eventos').select('id, id_evento, protocolo').eq('cliente_id', clienteId).eq('ambiente', amb).eq('status', 'enviado')
  if (error) throw error
  const protocolos = [...new Set((data ?? []).map((e) => e.protocolo).filter(Boolean) as string[])]
  let aguardando = false
  let faltaProcuracao = false
  let ajusteInicio: string | null = null
  for (const p of protocolos) {
    const r = await consultarLote(amb, p)
    if (r.cdResposta === 101) {
      aguardando = true // lote ainda em processamento
      continue
    }
    const doLote = (data ?? []).filter((e) => e.protocolo === p)
    for (const ev of doLote) {
      const ret = r.eventos.find((x) => x.id === ev.id_evento)
      // 201 = sucesso; 202 = sucesso com advertência
      const desc = ret?.descResposta ?? r.descResposta
      const ocorr = ret?.ocorrencias ?? r.ocorrencias
      // Recusado porque já existe no eSocial (enviado por outro sistema): o passo está cumprido, segue para o próximo
      const existente = !!ret && ret.cdResposta !== 201 && ret.cdResposta !== 202 && jaExisteNoEsocial(desc, ocorr)
      const ok = !!ret && (ret.cdResposta === 201 || ret.cdResposta === 202 || existente)
      const procuracao = !ok && erroDeProcuracao(desc, ocorr)
      if (procuracao) faltaProcuracao = true
      // 174: início antes da obrigatoriedade → ajusta o mês de início e libera o reenvio automaticamente
      const obrig = !ok ? inicioObrigatoriedade(ocorr) : null
      if (obrig) {
        await db.from('esoc_empresas').update({ competencia_inicio: obrig }).eq('cliente_id', clienteId)
        ajusteInicio = obrig
      }
      const { error: e2 } = await db
        .from('esoc_eventos')
        .update({
          status: ok ? 'processado' : 'erro',
          ...(existente ? { origem: 'existente' } : {}),
          recibo: ret?.recibo ?? null,
          cd_resposta: ret?.cdResposta ?? r.cdResposta,
          desc_resposta: desc,
          ocorrencias: ocorr,
          falta_procuracao: procuracao,
          ...(obrig ? { resolvido: true } : {}),
          processado_em: new Date().toISOString(),
        })
        .eq('id', ev.id)
      if (e2) throw e2
    }
  }
  return { aguardando, faltaProcuracao, ajusteInicio }
}

/** Monta, assina, envia e registra um lote com os eventos dados. */
async function enviar(db: SupabaseClient, emp: EmpresaPronta, amb: Ambiente, eventos: EventoMontado[]) {
  const cert = certificado()
  if (!cert.cnpj) throw new ErroHttp(503, 'Não achei o CNPJ no certificado da ASAP.')
  if (cert.validade.getTime() < Date.now()) throw new ErroHttp(503, 'O certificado da ASAP está vencido.')
  const assinados = eventos.map((e) => ({ ...e, xml: assinarEvento(e.xml, cert) }))
  const lote = montarLote(emp.cnpj, cert.cnpj, GRUPO[eventos[0].tipo], assinados)
  const r = await enviarLote(amb, lote)
  // 201 = lote recebido com sucesso (o processamento é assíncrono: consulte pelo protocolo)
  const recebido = r.cdResposta === 201 && !!r.protocolo
  const procuracao = !recebido && erroDeProcuracao(r.descResposta, r.ocorrencias)
  const { error } = await db.from('esoc_eventos').insert(
    assinados.map((e) => ({
      cliente_id: emp.cliente_id,
      tipo: e.tipo,
      competencia: `${e.competencia}-01`,
      ambiente: amb,
      id_evento: e.id,
      xml: e.xml,
      status: recebido ? 'enviado' : 'erro',
      protocolo: r.protocolo,
      cd_resposta: r.cdResposta,
      desc_resposta: r.descResposta,
      ocorrencias: r.ocorrencias,
      falta_procuracao: procuracao,
    })),
  )
  if (error) throw error
  return { recebido, procuracao, r }
}

const sete = (v: unknown) => {
  const c = String(v ?? '').split(' - ')[0].replace(/\D/g, '').padStart(7, '0').slice(0, 7)
  return /^\d{7}$/.test(c) && c !== '0000000' ? c : null
}

async function json200(url: string): Promise<Record<string, unknown> | null> {
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) })
    return r.ok ? ((await r.json()) as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/**
 * CNAE principal (7 dígitos) da Receita, tentando em ordem: Serpro (pela função do portal, dados atualizados —
 * pega empresas abertas há pouco), Minha Receita, BrasilAPI e CNPJ.ws (bases abertas, atualização mensal).
 */
async function cnaeDaReceita(db: SupabaseClient, cnpj: string): Promise<string | null> {
  try {
    const { data } = await db.functions.invoke('cnpj-serpro', { body: { cnpj } })
    if (data?.configurado && data?.dados) {
      const c = sete(deSerpro(data.dados).atividadePrincipal)
      if (c) return c
    }
  } catch {
    // Serpro indisponível ou não contratado: segue para as bases abertas
  }
  const minha = await json200(`https://minhareceita.org/${cnpj}`)
  if (sete(minha?.cnae_fiscal)) return sete(minha?.cnae_fiscal)
  const brasil = await json200(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`)
  if (sete(brasil?.cnae_fiscal)) return sete(brasil?.cnae_fiscal)
  const ws = await json200(`https://publica.cnpj.ws/cnpj/${cnpj}`)
  const est = (ws?.estabelecimento ?? {}) as { atividade_principal?: { id?: string; subclasse?: string } }
  return sete(est.atividade_principal?.subclasse ?? est.atividade_principal?.id)
}

/** Faz o próximo passo da empresa: consulta o que está em processamento ou envia o que falta. */
/** Ambiente escolhido na tela (1 = produção, 2 = produção restrita); sem escolha, o padrão do servidor. */
export const ambienteEscolhido = (v: unknown): Ambiente => (v === 1 || v === '1' ? 1 : v === 2 || v === '2' ? 2 : ambiente())

export async function processarEmpresa(db: SupabaseClient, clienteId: string, hoje = new Date(), amb: Ambiente = ambiente()): Promise<Resultado> {
  await prepararCertificado(db)
  // Dados da empresa sempre lidos da Base de Clientes (CNPJ, abertura, regime) + configuração do eSocial
  const { data: cfg, error } = await db
    .from('esoc_empresas')
    .select('*, cliente:adm_clientes(cnpj, razao_social, data_abertura, regime_tributario, procuracao, status, data_encerramento)')
    .eq('cliente_id', clienteId)
    .maybeSingle<LinhaEmpresa>()
  if (error) throw error
  if (!cfg) throw new ErroHttp(404, 'Empresa não cadastrada no eSocial sem movimento.')
  if (!cfg.ativo) return { cliente_id: clienteId, acao: 'inativa', mensagem: 'Envio automático desligado para esta empresa.', ok: true }
  if (cfg.com_movimento) return { cliente_id: clienteId, acao: 'inativa', mensagem: 'Empresa marcada como "com movimento": não entra no envio sem movimento.', ok: true }
  if (!ehMatriz(cfg.cliente?.cnpj)) return { cliente_id: clienteId, acao: 'inativa', mensagem: 'Filial: por enquanto só as matrizes entram no envio.', ok: true }
  const encerrada = cfg.cliente?.status === 'encerrado'
  if (encerrada && !cfg.cliente?.data_encerramento)
    return { cliente_id: clienteId, acao: 'inativa', mensagem: 'Cliente inativo sem data de encerramento na Base de Clientes: nada é enviado.', ok: true }
  const { empresa, problemas } = empresaEfetiva(cfg, cfg.cliente)
  if (problemas.length) return { cliente_id: clienteId, acao: 'cadastro', mensagem: problemas.join(' '), ok: false }
  const emp: EmpresaPronta = { ...empresa, cliente_id: clienteId }

  const pend = await atualizarPendentes(db, clienteId, amb)
  if (pend.faltaProcuracao) return { cliente_id: clienteId, acao: 'procuracao', mensagem: MENSAGEM_PROCURACAO, ok: false }
  if (pend.ajusteInicio)
    return {
      cliente_id: clienteId,
      acao: 'aguardar',
      mensagem: `Início no eSocial ajustado para ${pend.ajusteInicio.slice(5, 7)}/${pend.ajusteInicio.slice(0, 4)} (início da obrigatoriedade informado pelo eSocial). Reenviando.`,
      ok: true,
    }
  if (pend.aguardando)
    return { cliente_id: clienteId, acao: 'aguardar', mensagem: 'Lote ainda em processamento no eSocial. Consulte de novo em instantes.', ok: true }

  const { data: evs, error: e2 } = await db.from('esoc_eventos').select('id, id_evento, tipo, competencia, status, resolvido, falta_procuracao, protocolo, ambiente, desc_resposta, ocorrencias, enviado_em').eq('cliente_id', clienteId).eq('ambiente', amb)
  if (e2) throw e2
  const passo = proximoPasso(emp.competencia_inicio, (evs ?? []) as (LinhaEvento & { falta_procuracao: boolean })[], hoje, {
    tabelasJaEnviadas: !!cfg.tabelas_enviadas,
    s1299EnviadosAte: cfg.s1299_enviados_ate ?? null,
    encerradaEm: encerrada ? cfg.cliente?.data_encerramento : null,
  })
  if (passo.acao === 'em_dia') return { cliente_id: clienteId, acao: 'em_dia', mensagem: encerrada ? 'Tudo enviado até o mês da baixa.' : 'Tudo enviado até o último mês encerrado.', ok: true }
  if (passo.acao === 'aguardar') return { cliente_id: clienteId, acao: 'aguardar', mensagem: passo.motivo, ok: true }
  if (passo.acao === 'corrigir') {
    const procuracao = (evs ?? []).some((e) => e.status === 'erro' && !e.resolvido && e.falta_procuracao)
    if (procuracao) return { cliente_id: clienteId, acao: 'procuracao', mensagem: MENSAGEM_PROCURACAO, ok: false }
    // Mostra a ocorrência do eSocial (código e texto) da recusa que está travando, e quando foi
    const recusa = (evs ?? [])
      .filter((e) => e.status === 'erro' && !e.resolvido && (!cfg.tabelas_enviadas || e.tipo === 'S-1299'))
      .sort((a, b) => String(b.enviado_em).localeCompare(String(a.enviado_em)))[0]
    const ocs = ((recusa?.ocorrencias ?? []) as Ocorrencia[]).filter((o) => o.tipo !== '2')
    const detalhe = ocs.length ? ocs.map((o) => `${o.codigo} - ${o.descricao}`).join(' | ') : (recusa?.desc_resposta ?? '')
    const quando = recusa?.enviado_em ? new Date(recusa.enviado_em as string).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }) : ''
    return {
      cliente_id: clienteId,
      acao: 'corrigir',
      mensagem: `${recusa?.tipo ?? 'Evento'} recusado pelo eSocial${quando ? ` em ${quando}` : ''}: ${detalhe || 'veja o Histórico'}. Corrija se preciso e toque em Reenviar.`,
      ok: false,
    }
  }

  const agora = new Date()
  let eventos: EventoMontado[]
  if (passo.tipo === 'S-1299') eventos = passo.competencias.map((c, i) => montarS1299(emp.cnpj, c, amb, idEvento(emp.cnpj, agora, i + 1), cfg.transmitir_dctfweb))
  else if (passo.tipo === 'S-1000') eventos = [montarS1000(emp, amb, idEvento(emp.cnpj, agora, 1))]
  else {
    // S-1005 precisa do CNAE preponderante: sem ele no cadastro, busca o CNAE principal na Receita (BrasilAPI)
    if (!emp.cnae_prep) {
      const cnae = await cnaeDaReceita(db, emp.cnpj)
      if (!cnae) return { cliente_id: clienteId, acao: 'cadastro', mensagem: 'Não achei o CNAE na Receita (Serpro e bases abertas). Informe o CNAE preponderante no cadastro da empresa (lápis) e reenvie.', ok: false }
      emp.cnae_prep = cnae
      await db.from('esoc_empresas').update({ cnae_prep: cnae }).eq('cliente_id', clienteId)
    }
    eventos = [montarS1005(emp, amb, idEvento(emp.cnpj, agora, 1))]
  }

  const { recebido, procuracao, r } = await enviar(db, emp, amb, eventos)
  const quais = passo.tipo === 'S-1299' ? `S-1299 de ${passo.competencias.map((c) => c.split('-').reverse().join('/')).join(', ')}` : passo.tipo
  return recebido
    ? { cliente_id: clienteId, acao: 'enviado', mensagem: `${quais} enviado (protocolo ${r.protocolo}). Aguardando processamento.`, ok: true }
    : procuracao
      ? { cliente_id: clienteId, acao: 'procuracao', mensagem: MENSAGEM_PROCURACAO, ok: false }
      : { cliente_id: clienteId, acao: 'erro', mensagem: `${quais} recusado: ${r.cdResposta} - ${r.descResposta}`, ok: false }
}
