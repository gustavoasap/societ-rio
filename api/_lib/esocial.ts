// Servidor do eSocial (Vercel Functions, Node): assina com o certificado A1 da ASAP (procuradora das empresas),
// fala com o webservice por TLS mútuo e grava cada evento em esoc_eventos.
//
// Variáveis de ambiente (Vercel → Settings → Environment Variables):
//   ESOCIAL_CERT_PFX_BASE64  .pfx da ASAP em base64 (e-CNPJ A1)           — obrigatória
//   ESOCIAL_CERT_SENHA       senha do .pfx                                 — obrigatória
//   ESOCIAL_AMBIENTE         "producao" ou "restrita" (padrão: restrita)   — só troque após testar
//   ESOCIAL_CA_PEM           cadeia ICP-Brasil em PEM, se o Node não reconhecer o servidor do eSocial (opcional)
//   VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY (as mesmas do portal)
//   SUPABASE_SERVICE_ROLE_KEY e CRON_SECRET: só para o envio automático mensal (cron)
import { request } from 'node:https'
import { rootCertificates } from 'node:tls'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { abrirPfx, assinarEvento, type Certificado } from '../../src/pessoal/esocial/assinatura.js'
import {
  GRUPO,
  MENSAGEM_PROCURACAO,
  empresaEfetiva,
  erroDeProcuracao,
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

let certCache: Certificado | null = null
export function certificado(): Certificado {
  if (certCache) return certCache
  const pfx = process.env.ESOCIAL_CERT_PFX_BASE64
  const senha = process.env.ESOCIAL_CERT_SENHA
  if (!pfx || !senha) throw new ErroHttp(503, 'Certificado da ASAP não configurado no servidor (ESOCIAL_CERT_PFX_BASE64 e ESOCIAL_CERT_SENHA).')
  try {
    certCache = abrirPfx(pfx.replace(/\s/g, ''), senha)
  } catch (e) {
    throw new ErroHttp(503, `Não consegui abrir o certificado da ASAP: ${e instanceof Error ? e.message : e}`)
  }
  return certCache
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
const envelope = (operacao: string, ns: string, parametro: string, conteudo: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><Envelope xmlns="http://schemas.xmlsoap.org/soap/envelope/"><Body><${operacao} xmlns="${ns}"><${parametro}>${conteudo}</${parametro}></${operacao}></Body></Envelope>`

function postar(url: string, acao: string, corpo: string): Promise<string> {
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
const texto = (xml: string, nome: string) => {
  const v = tagRe(nome).exec(xml)?.[1]
  return v === undefined ? null : v.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim()
}
const todos = (xml: string, nome: string) => [...xml.matchAll(new RegExp(tagRe(nome).source, 'g'))].map((m) => m[0])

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
      const ok = !!ret && (ret.cdResposta === 201 || ret.cdResposta === 202)
      const desc = ret?.descResposta ?? r.descResposta
      const ocorr = ret?.ocorrencias ?? r.ocorrencias
      const procuracao = !ok && erroDeProcuracao(desc, ocorr)
      if (procuracao) faltaProcuracao = true
      const { error: e2 } = await db
        .from('esoc_eventos')
        .update({
          status: ok ? 'processado' : 'erro',
          recibo: ret?.recibo ?? null,
          cd_resposta: ret?.cdResposta ?? r.cdResposta,
          desc_resposta: desc,
          ocorrencias: ocorr,
          falta_procuracao: procuracao,
          processado_em: new Date().toISOString(),
        })
        .eq('id', ev.id)
      if (e2) throw e2
    }
  }
  return { aguardando, faltaProcuracao }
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

/** Faz o próximo passo da empresa: consulta o que está em processamento ou envia o que falta. */
export async function processarEmpresa(db: SupabaseClient, clienteId: string, hoje = new Date()): Promise<Resultado> {
  const amb = ambiente()
  // Dados da empresa sempre lidos da Base de Clientes (CNPJ, abertura, regime) + configuração do eSocial
  const { data: cfg, error } = await db
    .from('esoc_empresas')
    .select('*, cliente:adm_clientes(cnpj, razao_social, data_abertura, regime_tributario, procuracao)')
    .eq('cliente_id', clienteId)
    .maybeSingle<LinhaEmpresa>()
  if (error) throw error
  if (!cfg) throw new ErroHttp(404, 'Empresa não cadastrada no eSocial sem movimento.')
  if (!cfg.ativo) return { cliente_id: clienteId, acao: 'inativa', mensagem: 'Envio automático desligado para esta empresa.', ok: true }
  const { empresa, problemas } = empresaEfetiva(cfg, cfg.cliente)
  if (problemas.length) return { cliente_id: clienteId, acao: 'cadastro', mensagem: problemas.join(' '), ok: false }
  const emp: EmpresaPronta = { ...empresa, cliente_id: clienteId }

  const pend = await atualizarPendentes(db, clienteId, amb)
  if (pend.faltaProcuracao) return { cliente_id: clienteId, acao: 'procuracao', mensagem: MENSAGEM_PROCURACAO, ok: false }
  if (pend.aguardando)
    return { cliente_id: clienteId, acao: 'aguardar', mensagem: 'Lote ainda em processamento no eSocial. Consulte de novo em instantes.', ok: true }

  const { data: evs, error: e2 } = await db.from('esoc_eventos').select('id, id_evento, tipo, competencia, status, resolvido, falta_procuracao, protocolo, ambiente').eq('cliente_id', clienteId).eq('ambiente', amb)
  if (e2) throw e2
  const passo = proximoPasso(emp.competencia_inicio, (evs ?? []) as (LinhaEvento & { falta_procuracao: boolean })[], hoje)
  if (passo.acao === 'em_dia') return { cliente_id: clienteId, acao: 'em_dia', mensagem: 'Tudo enviado até o último mês encerrado.', ok: true }
  if (passo.acao === 'aguardar') return { cliente_id: clienteId, acao: 'aguardar', mensagem: passo.motivo, ok: true }
  if (passo.acao === 'corrigir') {
    const procuracao = (evs ?? []).some((e) => e.status === 'erro' && !e.resolvido && e.falta_procuracao)
    return { cliente_id: clienteId, acao: procuracao ? 'procuracao' : 'corrigir', mensagem: procuracao ? MENSAGEM_PROCURACAO : passo.motivo, ok: false }
  }

  const agora = new Date()
  let eventos: EventoMontado[]
  if (passo.tipo === 'S-1299') eventos = passo.competencias.map((c, i) => montarS1299(emp.cnpj, c, amb, idEvento(emp.cnpj, agora, i + 1), cfg.transmitir_dctfweb))
  else if (passo.tipo === 'S-1000') eventos = [montarS1000(emp, amb, idEvento(emp.cnpj, agora, 1))]
  else eventos = [montarS1005(emp, amb, idEvento(emp.cnpj, agora, 1))]

  const { recebido, procuracao, r } = await enviar(db, emp, amb, eventos)
  const quais = passo.tipo === 'S-1299' ? `S-1299 de ${passo.competencias.map((c) => c.split('-').reverse().join('/')).join(', ')}` : passo.tipo
  return recebido
    ? { cliente_id: clienteId, acao: 'enviado', mensagem: `${quais} enviado (protocolo ${r.protocolo}). Aguardando processamento.`, ok: true }
    : procuracao
      ? { cliente_id: clienteId, acao: 'procuracao', mensagem: MENSAGEM_PROCURACAO, ok: false }
      : { cliente_id: clienteId, acao: 'erro', mensagem: `${quais} recusado: ${r.cdResposta} - ${r.descResposta}`, ok: false }
}
