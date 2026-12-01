// Verificação antes do envio: o que a empresa já tem no eSocial e na DCTFWeb, enviado por qualquer sistema.
// - eSocial, Consulta aos Identificadores dos Eventos (Manual do Desenvolvedor, seção 7.7): S-1000 e S-1005
//   (eventos de tabela) e S-1299 por competência. Restrições: não funciona do dia 1 ao 7 de cada mês, até 10
//   consultas por dia por empregador (somadas com o download), uma por vez; exige procuração (código 407).
// - DCTFWeb pelo Integra Contador (só produção oficial, pago, opcional): recibo do mês = competência fechada.
// O que for encontrado é registrado em esoc_eventos como 'processado' com origem 'existente' (com o recibo), e o
// envio segue só com o que falta: S-1000/S-1005 se não existirem e S-1299 dos meses em aberto.
import type { SupabaseClient } from '@supabase/supabase-js'
import { assinarDocumento } from '../../src/pessoal/esocial/assinatura.js'
import {
  consultaEsocialBloqueada,
  ehMatriz,
  empresaEfetiva,
  mes,
  buscaDecrescente,
  mesesEntre,
  montarConsultaEmpregador,
  montarConsultaTabela,
  ultimaCompetenciaFechavel,
  type Ambiente,
  type ClienteBase,
  type ConfigEsocial,
  type RespostaMes,
  type Verificacao,
} from '../../src/pessoal/esocial/eventos.js'
import { ErroHttp, envelope, postar, prepararCertificado, texto, todos } from './esocial.js'
import { consultarReciboDctfweb, credenciaisIntegra } from './integra.js'

const URL_CONSULTA = {
  1: 'https://webservices.download.esocial.gov.br/servicos/empregador/dwlcirurgico/WsConsultarIdentificadoresEventos.svc',
  2: 'https://webservices.producaorestrita.esocial.gov.br/servicos/empregador/dwlcirurgico/WsConsultarIdentificadoresEventos.svc',
} as const
const WS = 'http://www.esocial.gov.br/servicos/empregador/consulta/identificadores-eventos/v1_0_0'
const LIMITE_DIA = 10

interface RetornoConsulta {
  cd: number
  desc: string
  ids: { id: string; nrRec: string }[]
}

async function consultarIdentificadores(db: SupabaseClient, amb: Ambiente, tipo: 'Tabela' | 'Empregador', xml: string): Promise<RetornoConsulta> {
  const cert = await prepararCertificado(db)
  const assinado = assinarDocumento(xml, cert)
  const param = tipo === 'Tabela' ? 'consultaEventosTabela' : 'consultaEventosEmpregador'
  const resp = await postar(URL_CONSULTA[amb], `${WS}/ServicoConsultarIdentificadoresEventos/ConsultarIdentificadoresEventos${tipo}`, envelope(`ConsultarIdentificadoresEventos${tipo}`, WS, param, assinado))
  const status = /<(?:\w+:)?status(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?status>/.exec(resp)?.[1] ?? ''
  return {
    cd: Number(texto(status, 'cdResposta')),
    desc: texto(status, 'descResposta') ?? '',
    ids: todos(resp, 'identificadorEvt').map((x) => ({ id: texto(x, 'id') ?? '', nrRec: texto(x, 'nrRec') ?? '' })),
  }
}

/** Data de hoje em Brasília (AAAA-MM-DD) — o limite de 10 consultas é por dia. */
const hojeBR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())

async function consultasHoje(db: SupabaseClient, clienteId: string, amb: Ambiente) {
  const { count, error } = await db
    .from('esoc_consultas')
    .select('id', { count: 'exact', head: true })
    .eq('cliente_id', clienteId)
    .eq('ambiente', amb)
    .eq('dia', hojeBR())
  if (error) throw error
  return count ?? 0
}

async function registrarConsulta(db: SupabaseClient, clienteId: string, amb: Ambiente, servico: string, r: { cd: number; desc: string }) {
  await db.from('esoc_consultas').insert({ cliente_id: clienteId, ambiente: amb, dia: hojeBR(), servico, cd_resposta: r.cd, desc_resposta: r.desc.slice(0, 500) })
}

interface Opcoes {
  esocial?: boolean
  /** DCTFWeb pelo Integra Contador (pago): só para o que o eSocial não responder */
  dctfweb?: boolean
}

interface LinhaEmpresa extends ConfigEsocial {
  cliente_id: string
  cliente: ClienteBase | null
  verificado_em: string | null
  verificacao: (Verificacao & { ambiente?: number }) | null
}

/**
 * Verifica a empresa gastando o mínimo: eSocial primeiro (gratuito, até 10 consultas/dia por empresa) e, só se
 * ele não responder (dias 1 a 7, limite do dia), a DCTFWeb pelo Integra Contador (pago, se permitido).
 * 1) S-1000: se não existe, a empresa nunca enviou nada → todos os meses em aberto (não gasta mais consultas).
 * 2) S-1005.
 * 3) S-1299 do mês mais recente para trás, até achar o último fechado (os anteriores contam como fechados).
 * O que existe é registrado como "já existente" e o envio manda só o que falta.
 */
export async function verificarEmpresa(db: SupabaseClient, clienteId: string, amb: Ambiente, { esocial = true, dctfweb = false }: Opcoes = {}, hoje = new Date()): Promise<Verificacao> {
  const { data: cfg, error } = await db
    .from('esoc_empresas')
    .select('*, cliente:adm_clientes(cnpj, razao_social, data_abertura, regime_tributario, procuracao)')
    .eq('cliente_id', clienteId)
    .maybeSingle<LinhaEmpresa>()
  if (error) throw error
  if (!cfg) throw new ErroHttp(404, 'Empresa não cadastrada no eSocial sem movimento.')
  if (!ehMatriz(cfg.cliente?.cnpj)) throw new ErroHttp(400, 'Filial: por enquanto só as matrizes são verificadas.')
  const { empresa, problemas } = empresaEfetiva(cfg, cfg.cliente)
  const v: Verificacao = { s1000: null, s1005: null, fechados: [], abertos: [], naoVerificados: [], avisos: [], fonte: {} }
  if (problemas.length) {
    v.avisos.push(problemas.join(' '))
    return v
  }
  const inicio = Date.now()
  const tempoOk = () => Date.now() - inicio < 45_000

  // O que o portal já sabe (enviado ou verificado antes)
  const { data: evs, error: e2 } = await db.from('esoc_eventos').select('tipo, competencia, status').eq('cliente_id', clienteId).eq('ambiente', amb).eq('status', 'processado')
  if (e2) throw e2
  const tem = (t: string) => cfg.tabelas_enviadas || (evs ?? []).some((e) => e.tipo === t)
  const mesesPortal = new Set((evs ?? []).filter((e) => e.tipo === 'S-1299' && e.competencia).map((e) => mes(e.competencia as string)))
  if (tem('S-1000')) v.s1000 = true
  if (tem('S-1005')) v.s1005 = true
  const ultima = ultimaCompetenciaFechavel(hoje)
  const meses = mes(empresa.competencia_inicio) > ultima ? [] : mesesEntre(empresa.competencia_inicio, ultima)
  for (const m of meses)
    if (mesesPortal.has(m) || (cfg.s1299_enviados_ate && m <= mes(cfg.s1299_enviados_ate))) {
      v.fechados.push(m)
      v.fonte[m] = 'portal'
    }
  const pendentes = meses.filter((m) => !v.fechados.includes(m))

  // Meses confirmados em aberto numa verificação dos últimos 5 dias (no mesmo ambiente) não gastam consulta
  const recente = cfg.verificacao && cfg.verificacao.ambiente === amb && cfg.verificado_em && Date.now() - Date.parse(cfg.verificado_em) < 5 * 86_400_000
  const abertosConhecidos = new Set(recente ? cfg.verificacao!.abertos : [])

  const novos: { tipo: string; competencia: string; recibo: string | null; desc: string }[] = []

  // Saldo de consultas gratuitas ao eSocial
  const bloqueado = consultaEsocialBloqueada(hoje)
  let saldo = 0
  if (esocial) {
    if (bloqueado) v.avisos.push('Consulta ao eSocial indisponível do dia 1 ao 7 de cada mês (regra do eSocial).')
    else {
      saldo = Math.max(0, LIMITE_DIA - (await consultasHoje(db, clienteId, amb)))
      if (!saldo) v.avisos.push('Limite de 10 consultas por dia ao eSocial já usado para esta empresa. Tente amanhã.')
    }
  }
  const integraOk = dctfweb && amb === 1 && !!(await credenciaisIntegra(db))
  if (dctfweb && amb !== 1) v.avisos.push('A DCTFWeb só existe na produção oficial.')
  else if (dctfweb && !integraOk) v.avisos.push('Integra Contador não configurado: a DCTFWeb não foi usada.')

  const tabela = async (tp: 'S-1000' | 'S-1005'): Promise<boolean | null> => {
    if (!esocial || bloqueado || saldo <= 0 || !tempoOk()) return null
    saldo--
    const r = await consultarIdentificadores(db, amb, 'Tabela', montarConsultaTabela(empresa.cnpj, tp))
    await registrarConsulta(db, clienteId, amb, `tabela ${tp}`, r)
    if ((r.cd === 201 || r.cd === 203) && r.ids.length) {
      novos.push({ tipo: tp, competencia: `${mes(empresa.competencia_inicio)}-01`, recibo: r.ids[r.ids.length - 1].nrRec || null, desc: 'Já existia no eSocial (consulta aos identificadores).' })
      return true
    }
    if (r.cd === 406 || r.cd === 201 || r.cd === 203) return false
    v.avisos.push(`Consulta ${tp} ao eSocial: ${r.cd} - ${r.desc}`)
    if (r.cd === 403 || r.cd === 405 || r.cd === 407) saldo = 0
    return null
  }

  // 1) S-1000: se não existe, a empresa nunca enviou nada → tudo em aberto
  if (v.s1000 === null) v.s1000 = await tabela('S-1000')
  if (v.s1000 === false) {
    v.s1005 = false
    v.abertos = pendentes
  } else {
    // 2) S-1005
    if (v.s1005 === null && v.s1000 === true) v.s1005 = await tabela('S-1005')

    // 3) S-1299 do mais recente para trás: eSocial (grátis) e, se ele não responder, DCTFWeb (se permitido)
    const consultarMes = async (m: string): Promise<{ resposta: RespostaMes; fonte?: string }> => {
      if (!tempoOk()) return { resposta: null }
      if (esocial && !bloqueado && saldo > 0) {
        saldo--
        const r = await consultarIdentificadores(db, amb, 'Empregador', montarConsultaEmpregador(empresa.cnpj, 'S-1299', m))
        await registrarConsulta(db, clienteId, amb, `S-1299 ${m}`, r)
        if ((r.cd === 201 || r.cd === 203) && r.ids.length) {
          novos.push({ tipo: 'S-1299', competencia: `${m}-01`, recibo: r.ids[r.ids.length - 1].nrRec || null, desc: 'Já existia no eSocial (consulta aos identificadores).' })
          return { resposta: 'fechado', fonte: 'esocial' }
        }
        if (r.cd === 406 || r.cd === 201 || r.cd === 203) return { resposta: 'aberto', fonte: 'esocial' }
        v.avisos.push(`Consulta S-1299 ${m.split('-').reverse().join('/')} ao eSocial: ${r.cd} - ${r.desc}`)
        if (r.cd === 403 || r.cd === 405 || r.cd === 407) saldo = 0
        if (!integraOk) return { resposta: null }
      }
      if (integraOk) {
        try {
          const r = await consultarReciboDctfweb(db, empresa.cnpj, `${m}-01`)
          if (r.ok) {
            novos.push({ tipo: 'S-1299', competencia: `${m}-01`, recibo: null, desc: 'DCTFWeb já transmitida (Integra Contador): competência fechada.' })
            return { resposta: 'fechado', fonte: 'dctfweb' }
          }
          if (r.mensagens.some((x) => /MG08|RELAT00/.test(x.codigo) || /n[aã]o foi encontrada declara/i.test(x.texto))) return { resposta: 'aberto', fonte: 'dctfweb' }
          v.avisos.push(`DCTFWeb ${m.split('-').reverse().join('/')}: ${r.mensagens.map((x) => `${x.codigo} ${x.texto}`).join(' | ') || `resposta ${r.status}`}`)
        } catch (e) {
          v.avisos.push(`DCTFWeb: ${e instanceof Error ? e.message : e}`)
        }
      }
      return { resposta: null }
    }
    const busca = await buscaDecrescente(pendentes, consultarMes, abertosConhecidos)
    v.abertos = busca.abertos
    v.naoVerificados = busca.naoVerificados
    if (busca.ultimoFechado) v.fechados.push(busca.ultimoFechado)
    for (const m of busca.presumidos) {
      v.fechados.push(m)
      novos.push({ tipo: 'S-1299', competencia: `${m}-01`, recibo: null, desc: 'Considerado fechado: anterior ao último período fechado encontrado no eSocial/DCTFWeb.' })
    }
    Object.assign(v.fonte, busca.fonte)
  }

  // Registra o que já existe: o envio pula esses passos
  for (const n of novos) {
    const { data: ja } = await db
      .from('esoc_eventos')
      .select('id')
      .eq('cliente_id', clienteId)
      .eq('ambiente', amb)
      .eq('tipo', n.tipo)
      .eq('status', 'processado')
      .eq('competencia', n.competencia)
      .maybeSingle()
    if (ja) continue
    const { error: e3 } = await db.from('esoc_eventos').insert({
      cliente_id: clienteId,
      tipo: n.tipo,
      competencia: n.competencia,
      ambiente: amb,
      status: 'processado',
      origem: 'existente',
      recibo: n.recibo,
      desc_resposta: n.desc,
      processado_em: new Date().toISOString(),
    })
    if (e3) throw e3
  }
  v.fechados.sort()
  v.abertos.sort()
  await db.from('esoc_empresas').update({ verificado_em: new Date().toISOString(), verificacao: { ...v, ambiente: amb } }).eq('cliente_id', clienteId)
  return v
}
