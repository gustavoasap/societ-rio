// eSocial para empresas sem movimento: monta os eventos S-1000 (empregador), S-1005 (estabelecimento)
// e S-1299 (fechamento dos periódicos, sem movimento, com transmissão da DCTFWeb).
// Leiaute S-1.3 (esquemas v_S_01_03_00). Código puro: roda no navegador (pré-visualização) e no servidor (envio).
//
// Base legal / técnica:
// - Decreto 8.373/2014 (institui o eSocial) e Resolução do Comitê Diretivo do eSocial nº 2/2016 (cronograma).
// - Manual de Orientação do eSocial (MOS) S-1.3: S-1000, S-1005 e S-1299 ("Empresa sem movimento").
// - IN RFB 2.005/2021 (DCTFWeb), com a redação da IN RFB 2.237/2024 (DCTFWeb sem movimento).

export const VERSAO_LEIAUTE = 'v_S_01_03_00'
export const VER_PROC = 'PortalASAP-1.0'

/** FAP enviado no S-1005 quando o cadastro não informa outro (empresas sem movimento: 1,0000) */
export const FAP_PADRAO = 1

const NS = (evt: string) => `http://www.esocial.gov.br/schema/evt/${evt}/${VERSAO_LEIAUTE}`

/** 1 = Produção; 2 = Produção restrita (testes, sem valor jurídico). */
export type Ambiente = 1 | 2

export type TipoEvento = 'S-1000' | 'S-1005' | 'S-1299'

/** Grupo do lote: 1 = tabelas (S-1000, S-1005); 3 = periódicos (S-1299). */
export const GRUPO: Record<TipoEvento, 1 | 3> = { 'S-1000': 1, 'S-1005': 1, 'S-1299': 3 }

export interface EmpresaEsocial {
  /** CNPJ completo, 14 caracteres (numérico ou alfanumérico) */
  cnpj: string
  /** Primeiro dia do mês de início no eSocial (mês de abertura): AAAA-MM-01 */
  competencia_inicio: string
  /** Classificação tributária (Tabela 08 do eSocial): 01 Simples (CPP substituída), 02, 03, 04 MEI, 99 demais */
  class_trib: string
  /** CNAE preponderante, 7 dígitos (só é exigido para o S-1005; vazio: o servidor busca na Receita) */
  cnae_prep: string | null
  /** Alíquota RAT 1, 2 ou 3 (Anexo V do Decreto 3.048/1999). Vazia: o grupo aliqGilrat não é enviado. */
  aliq_rat: number | null
  /** FAP (0,5000 a 2,0000). Vazio: 1,0000. Sempre enviado. */
  fap: number | null
  /** ME/EPP fora do Simples (classTrib 99): indPorte = S */
  ind_porte: boolean
}

// -----------------------------------------------------------------------------------------------
// Utilidades

export const soDigitosCnpj = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '')

/** Matriz: ordem do CNPJ (posições 9 a 12) igual a 0001. Por enquanto só as matrizes entram no eSocial sem movimento. */
export const ehMatriz = (cnpj: string | null | undefined) => !!cnpj && soDigitosCnpj(cnpj).slice(8, 12) === '0001'

/** Raiz do CNPJ (8 primeiros caracteres): é como o empregador PJ se identifica no eSocial. */
export const raizCnpj = (cnpj: string) => soDigitosCnpj(cnpj).slice(0, 8)

/** AAAA-MM a partir de AAAA-MM-DD (ou AAAA-MM). */
export const mes = (data: string) => data.slice(0, 7)

/** Próximo mês (AAAA-MM). */
export function proximoMes(m: string) {
  const [a, mm] = m.split('-').map(Number)
  return mm === 12 ? `${a + 1}-01` : `${a}-${String(mm + 1).padStart(2, '0')}`
}

/** Meses de `de` até `ate` (inclusive), AAAA-MM. */
export function mesesEntre(de: string, ate: string) {
  const out: string[] = []
  for (let m = mes(de); m <= mes(ate); m = proximoMes(m)) out.push(m)
  return out
}

/** Último mês já encerrado (o anterior ao da data informada): é a última competência que pode ser fechada. */
export function ultimaCompetenciaFechavel(hoje = new Date()) {
  // Sempre pelo horário de Brasília (o servidor roda em UTC): rodando em 01/12, vai até novembro
  const partes = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).formatToParts(hoje)
  const a = Number(partes.find((p) => p.type === 'year')!.value)
  const m = Number(partes.find((p) => p.type === 'month')!.value)
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Elemento simples; valores vazios/nulos não geram a tag. Sem tags auto-fechadas (forma canônica C14N). */
const tag = (nome: string, valor: string | number | null | undefined) =>
  valor === null || valor === undefined || valor === '' ? '' : `<${nome}>${esc(String(valor))}</${nome}>`

/**
 * Identificação do evento (36 caracteres): "ID" + tpInsc (1) + nrInsc com 14 posições (raiz completada com
 * zeros à direita) + AAAAMMDDHHMMSS + sequencial de 5 dígitos. MOS, item "Identificação do evento".
 */
export function idEvento(cnpj: string, quando: Date, sequencial: number) {
  const p = (n: number, t = 2) => String(n).padStart(t, '0')
  const dh = `${quando.getFullYear()}${p(quando.getMonth() + 1)}${p(quando.getDate())}${p(quando.getHours())}${p(quando.getMinutes())}${p(quando.getSeconds())}`
  return `ID1${raizCnpj(cnpj).padEnd(14, '0')}${dh}${p(sequencial % 100000, 5)}`
}

const ideEmpregador = (cnpj: string) => `<ideEmpregador><tpInsc>1</tpInsc><nrInsc>${raizCnpj(cnpj)}</nrInsc></ideEmpregador>`

/** Problemas no cadastro que impedem montar os eventos (vazio = tudo certo). */
export function validarEmpresa(e: EmpresaEsocial): string[] {
  const p: string[] = []
  if (!/^[A-Z0-9]{12}\d{2}$/.test(soDigitosCnpj(e.cnpj))) p.push('CNPJ inválido.')
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(e.competencia_inicio ?? '')) p.push('Informe o mês de início (abertura).')
  if (!/^\d{2}$/.test(e.class_trib ?? '')) p.push('Informe a classificação tributária.')
  // CNAE só é exigido no S-1005; vazio, o servidor busca na Receita na hora do envio
  if (e.cnae_prep && !/^\d{7}$/.test(e.cnae_prep.replace(/\D/g, ''))) p.push('CNAE preponderante precisa ter 7 dígitos.')
  if (e.aliq_rat !== null && ![1, 2, 3].includes(e.aliq_rat)) p.push('RAT precisa ser 1, 2 ou 3.')
  if (e.fap !== null && (e.fap < 0.5 || e.fap > 2)) p.push('FAP precisa estar entre 0,5000 e 2,0000.')
  return p
}

// -----------------------------------------------------------------------------------------------
// Eventos (sem a assinatura: ela é inserida no servidor, logo depois do elemento do evento)

export interface EventoMontado {
  tipo: TipoEvento
  id: string
  /** AAAA-MM: competência (S-1299) ou início de validade (S-1000/S-1005) */
  competencia: string
  /** <eSocial>…</eSocial> sem assinatura */
  xml: string
}

/** S-1000 – Informações do Empregador (inclusão, com validade a partir do mês de abertura). */
export function montarS1000(e: EmpresaEsocial, amb: Ambiente, id: string): EventoMontado {
  const ini = mes(e.competencia_inicio)
  const classTrib = e.class_trib
  const infoCadastro =
    '<infoCadastro>' +
    tag('classTrib', classTrib) +
    // Pessoa jurídica: cooperativa e construtora são obrigatórios (0 = não é)
    tag('indCoop', 0) +
    tag('indConstr', 0) +
    // Desoneração da folha: 0 = não aplicável (obrigatório 0 para o Simples Nacional)
    tag('indDesFolha', 0) +
    (classTrib === '99' && e.ind_porte ? tag('indPorte', 'S') : '') +
    // Registro eletrônico de empregados (indOptRegEletron): não é enviado. O XSD S-1.3 ainda o traz como
    // obrigatório, mas o eSocial recusa o S-1000 com ele preenchido, com 0 ou 1 (ocorrência 2, "O campo não
    // pode ser preenchido", testes reais de 01/12/2026 na produção restrita)
    '</infoCadastro>'
  const xml =
    `<eSocial xmlns="${NS('evtInfoEmpregador')}"><evtInfoEmpregador Id="${id}">` +
    `<ideEvento>${tag('tpAmb', amb)}${tag('procEmi', 1)}${tag('verProc', VER_PROC)}</ideEvento>` +
    ideEmpregador(e.cnpj) +
    `<infoEmpregador><inclusao><idePeriodo>${tag('iniValid', ini)}</idePeriodo>${infoCadastro}</inclusao></infoEmpregador>` +
    `</evtInfoEmpregador></eSocial>`
  return { tipo: 'S-1000', id, competencia: ini, xml }
}

/** S-1005 – Tabela de Estabelecimentos (a matriz, com validade a partir do mês de abertura). */
export function montarS1005(e: EmpresaEsocial, amb: Ambiente, id: string): EventoMontado {
  const ini = mes(e.competencia_inicio)
  // FAP sempre enviado (o eSocial recusa o S-1005 sem ele: ocorrência 1801 "O FAP do estabelecimento não foi
  // localizado na base", teste real de 01/12/2026). Padrão 1,0000; o RAT vai só se informado no cadastro.
  const fap = e.fap ?? FAP_PADRAO
  const rat = `<aliqGilrat>${e.aliq_rat !== null ? tag('aliqRat', e.aliq_rat) : ''}${tag('fap', fap.toFixed(4))}</aliqGilrat>`
  const xml =
    `<eSocial xmlns="${NS('evtTabEstab')}"><evtTabEstab Id="${id}">` +
    `<ideEvento>${tag('tpAmb', amb)}${tag('procEmi', 1)}${tag('verProc', VER_PROC)}</ideEvento>` +
    ideEmpregador(e.cnpj) +
    `<infoEstab><inclusao>` +
    `<ideEstab><tpInsc>1</tpInsc>${tag('nrInsc', soDigitosCnpj(e.cnpj))}${tag('iniValid', ini)}</ideEstab>` +
    `<dadosEstab>${tag('cnaePrep', (e.cnae_prep ?? '').replace(/\D/g, ''))}${rat}</dadosEstab>` +
    `</inclusao></infoEstab>` +
    `</evtTabEstab></eSocial>`
  return { tipo: 'S-1005', id, competencia: ini, xml }
}

/**
 * S-1299 – Fechamento dos Eventos Periódicos sem movimento: nenhum evento de remuneração, pagamento,
 * comercialização de produção, contratação de avulsos ou informações complementares na competência.
 * transDCTFWeb = S pede ao eSocial a transmissão imediata da DCTFWeb (sem movimento) gerada pelo fechamento.
 */
export function montarS1299(cnpj: string, competencia: string, amb: Ambiente, id: string, transmitirDctfweb = true): EventoMontado {
  const per = mes(competencia)
  const xml =
    `<eSocial xmlns="${NS('evtFechaEvPer')}"><evtFechaEvPer Id="${id}">` +
    `<ideEvento>${tag('indApuracao', 1)}${tag('perApur', per)}${tag('tpAmb', amb)}${tag('procEmi', 1)}${tag('verProc', VER_PROC)}</ideEvento>` +
    ideEmpregador(cnpj) +
    `<infoFech>${tag('evtRemun', 'N')}${tag('evtPgtos', 'N')}${tag('evtComProd', 'N')}${tag('evtContratAvNP', 'N')}${tag('evtInfoComplPer', 'N')}` +
    (transmitirDctfweb ? tag('transDCTFWeb', 'S') : '') +
    `</infoFech>` +
    `</evtFechaEvPer></eSocial>`
  return { tipo: 'S-1299', id, competencia: per, xml }
}

/** Lote de envio (EnvioLoteEventos v1_1_1). Os eventos já devem estar assinados. Até 50 eventos, mesmo grupo. */
export function montarLote(cnpjEmpregador: string, cnpjTransmissor: string, grupo: 1 | 2 | 3, eventos: { id: string; xml: string }[]) {
  if (!eventos.length || eventos.length > 50) throw new Error('O lote precisa ter de 1 a 50 eventos.')
  const transm = soDigitosCnpj(cnpjTransmissor)
  return (
    `<eSocial xmlns="http://www.esocial.gov.br/schema/lote/eventos/envio/v1_1_1"><envioLoteEventos grupo="${grupo}">` +
    ideEmpregador(cnpjEmpregador) +
    `<ideTransmissor><tpInsc>${transm.length === 11 ? 2 : 1}</tpInsc><nrInsc>${transm}</nrInsc></ideTransmissor>` +
    `<eventos>${eventos.map((e) => `<evento Id="${e.id}">${e.xml.replace(/^﻿?\s*<\?xml[^>]*\?>\s*/, '')}</evento>`).join('')}</eventos>` +
    `</envioLoteEventos></eSocial>`
  )
}

// -----------------------------------------------------------------------------------------------
// Plano: o que falta enviar para a empresa

export type StatusEvento = 'enviado' | 'processado' | 'erro'

export interface EventoRegistrado {
  tipo: TipoEvento
  /** AAAA-MM-01 */
  competencia: string | null
  status: StatusEvento
  /** Erro já lido e liberado para reenviar */
  resolvido?: boolean
}

export type Passo =
  | { acao: 'aguardar'; motivo: string }
  | { acao: 'corrigir'; motivo: string }
  | { acao: 'enviar'; tipo: 'S-1000' | 'S-1005' }
  | { acao: 'enviar'; tipo: 'S-1299'; competencias: string[] }
  | { acao: 'em_dia' }

/**
 * Próximo passo da empresa. Ordem obrigatória: S-1000 processado → S-1005 processado → S-1299 de cada mês,
 * do mês de abertura até o último mês encerrado. Enquanto houver lote em processamento, aguarda; com evento
 * recusado (e não liberado), para.
 */
export function proximoPasso(
  inicio: string,
  todos: EventoRegistrado[],
  hoje = new Date(),
  { tabelasJaEnviadas = false, s1299EnviadosAte = null as string | null, encerradaEm = null as string | null } = {},
): Passo {
  // Empresa baixada: nada a enviar depois do mês da baixa
  if (encerradaEm && mes(encerradaEm) < mes(inicio)) return { acao: 'em_dia' }
  // Empresa que já tem S-1000 e S-1005 no eSocial (outro sistema): esses eventos não são enviados nem bloqueiam
  const eventos = tabelasJaEnviadas ? todos.filter((e) => e.tipo === 'S-1299') : todos
  const processado = (t: TipoEvento) => tabelasJaEnviadas || eventos.some((e) => e.tipo === t && e.status === 'processado')
  if (eventos.some((e) => e.status === 'enviado')) return { acao: 'aguardar', motivo: 'Há lote em processamento no eSocial.' }
  // Evento recusado para tudo: alguém precisa ler a ocorrência, corrigir e liberar o reenvio (evita reenviar todo dia)
  const recusado = eventos.find((e) => e.status === 'erro' && !e.resolvido)
  if (recusado) return { acao: 'corrigir', motivo: `${recusado.tipo} recusado pelo eSocial. Veja a ocorrência, corrija e libere o reenvio.` }
  if (!processado('S-1000')) return { acao: 'enviar', tipo: 'S-1000' }
  if (!processado('S-1005')) return { acao: 'enviar', tipo: 'S-1005' }
  const feitas = new Set(eventos.filter((e) => e.tipo === 'S-1299' && e.status === 'processado' && e.competencia).map((e) => mes(e.competencia!)))
  const fechavel = ultimaCompetenciaFechavel(hoje)
  const ultima = encerradaEm && mes(encerradaEm) < fechavel ? mes(encerradaEm) : fechavel
  if (mes(inicio) > ultima) return { acao: 'em_dia' }
  // Meses já fechados por outro sistema (até o informado no cadastro) não são enviados
  const corte = s1299EnviadosAte ? mes(s1299EnviadosAte) : null
  const faltam = mesesEntre(inicio, ultima).filter((m) => !feitas.has(m) && (!corte || m > corte))
  if (!faltam.length) return { acao: 'em_dia' }
  return { acao: 'enviar', tipo: 'S-1299', competencias: faltam.slice(0, 50) }
}

// -----------------------------------------------------------------------------------------------
// Dados da Base de Clientes + configuração do eSocial

/** Cliente como está na Base de Clientes (adm_clientes). */
export interface ClienteBase {
  cnpj: string | null
  razao_social: string
  data_abertura: string | null
  regime_tributario: string | null
  procuracao: string | null
  status?: string
  data_encerramento?: string | null
}

/** Configuração própria do eSocial (esoc_empresas). Vazio = usa o que está na Base de Clientes. */
export interface ConfigEsocial {
  /** Saiu do MEI para o Simples (desenquadramento): o eSocial começa nesse mês, como Simples (classTrib 01) */
  desenquadramento_mei?: string | null
  /** Último S-1299 já transmitido por outro sistema (AAAA-MM-01): o portal envia só os meses seguintes */
  s1299_enviados_ate?: string | null
  /** Já tem S-1000 e S-1005 no eSocial (enviados por outro sistema): vai direto para o S-1299 */
  tabelas_enviadas?: boolean
  competencia_inicio: string | null
  class_trib: string | null
  cnae_prep: string | null
  aliq_rat: number | null
  fap: number | null
  ind_porte: boolean
}

/**
 * Junta a Base de Clientes (CNPJ, abertura, regime) com a configuração do eSocial. O que foi informado na
 * configuração prevalece; o resto vem da base, sempre atualizado.
 */
export function empresaEfetiva(cfg: ConfigEsocial, cli: ClienteBase | null): { empresa: EmpresaEsocial; problemas: string[] } {
  const problemas: string[] = []
  if (!cli) problemas.push('Empresa não encontrada na Base de Clientes.')
  else if (!cli.cnpj) problemas.push('Empresa sem CNPJ na Base de Clientes.')
  // Início: o informado no eSocial; senão o desenquadramento do MEI; senão a abertura da Base de Clientes
  const inicio =
    cfg.competencia_inicio ?? (cfg.desenquadramento_mei ? `${mes(cfg.desenquadramento_mei)}-01` : cli?.data_abertura ? `${mes(cli.data_abertura)}-01` : '')
  if (!inicio) problemas.push('Sem data de abertura na Base de Clientes: informe o mês de início.')
  const empresa: EmpresaEsocial = {
    cnpj: cli?.cnpj ?? '',
    competencia_inicio: inicio,
    // Ex-MEI desenquadrado: Simples Nacional (01), mesmo que a Base ainda diga MEI
    class_trib: cfg.class_trib ?? (cfg.desenquadramento_mei && cli?.regime_tributario === 'mei' ? '01' : classTribPorRegime(cli?.regime_tributario)),
    cnae_prep: cfg.cnae_prep,
    aliq_rat: cfg.aliq_rat,
    fap: cfg.fap,
    ind_porte: cfg.ind_porte,
  }
  if (!problemas.length) problemas.push(...validarEmpresa(empresa))
  return { empresa, problemas }
}

export interface OcorrenciaRetorno {
  codigo: string
  descricao: string
}

/**
 * O retorno indica falta (ou insuficiência) de procuração eletrônica? O eSocial recusa o evento assinado por quem
 * não é o empregador nem tem procuração no e-CAC com os perfis do eSocial (ex.: ocorrência 411 "Assinante inválido.
 * Assinante não possui perfil de procuração eletrônica...").
 */
export function erroDeProcuracao(desc: string | null | undefined, ocorrencias: OcorrenciaRetorno[] = []) {
  const textos = [desc ?? '', ...ocorrencias.map((o) => `${o.codigo} ${o.descricao}`)]
  return textos.some((t) => /procura[cç][aã]o|assinante inv[aá]lido|n[aã]o consta como representante/i.test(t)) || ocorrencias.some((o) => o.codigo === '411')
}

/**
 * O eSocial recusou porque a informação já existe lá (S-1000/S-1005 já cadastrados com essa validade, ou
 * competência já fechada por outro sistema)? Nesse caso o passo está cumprido e o envio segue para o próximo.
 */
export function jaExisteNoEsocial(desc: string | null | undefined, ocorrencias: OcorrenciaRetorno[] = []) {
  // Só o texto da ocorrência, nunca a "Ação Sugerida" (ex.: a 130 sugere "verificar se já foi enviado" o S-1000,
  // o que é justamente o contrário: falta o cadastro do empregador no período)
  const textos = [desc ?? '', ...ocorrencias.map((o) => o.descricao.split(/a[cç][aã]o sugerida/i)[0])]
  if (ocorrencias.some((o) => o.codigo === '130')) return false
  // 620: "A folha de pagamento do período AAAA-MM já foi fechada" — o S-1299 daquele mês já existe
  if (ocorrencias.some((o) => o.codigo === '620')) return true
  if (textos.some((t) => /assinatura|certificado|procura[cç][aã]o|assinante|necess[aá]rio existir/i.test(t))) return false
  return textos.some((t) =>
    /j[aá] existe|j[aá] est[aá] fechad|j[aá] foi fechad|per[ií]odo de apura[cç][aã]o (j[aá] )?(est[aá] )?fechad|per[ií]odo de validade (conflitante|concomitante|sobrepost|coincidente)|duplicidade|registro duplicado/i.test(t),
  )
}

export const MENSAGEM_PROCURACAO =
  'Falta de procuração: a empresa não outorgou à ASAP procuração eletrônica no e-CAC com os perfis do eSocial (ou ela venceu / não tem os poderes). Peça a procuração (e-CAC → Procurações → eSocial e DCTFWeb), atualize a Base de Clientes e libere o reenvio.'

// -----------------------------------------------------------------------------------------------
// Prazo e atraso (para a MAED da DCTFWeb)

/**
 * Prazo do S-1299 e da DCTFWeb da competência: dia 15 do mês seguinte (MOS S-1.3, S-1299; IN RFB 2.005/2021,
 * art. 19). Calendário simples: não considera fim de semana e feriado; confira o vencimento nesses casos.
 */
export function prazoS1299(competencia: string) {
  return `${proximoMes(mes(competencia))}-15`
}

/** Dias de atraso entre o prazo e a data do envio (0 = no prazo). */
export function diasAtraso(competencia: string, dataEnvio: string) {
  const prazo = Date.parse(`${prazoS1299(competencia)}T12:00:00Z`)
  const envio = Date.parse(`${dataEnvio.slice(0, 10)}T12:00:00Z`)
  return Math.max(0, Math.round((envio - prazo) / 86_400_000))
}

/**
 * Multa por atraso na entrega da DCTFWeb (MAED): mínimo de R$ 200,00 na declaração sem movimento (Lei 8.212/1991,
 * art. 32-A, § 3º, I), com redução de 50% para ME/EPP do Simples Nacional e de 90% para o MEI (LC 123/2006,
 * art. 38-B; Manual da DCTFWeb). É estimativa: o valor a pagar é o da Notificação de Lançamento da MAED.
 */
export const MULTA_MINIMA_SEM_MOVIMENTO = 200

/** Multa mínima estimada pelo regime da Base de Clientes. */
export function multaMinimaEstimada(regime: string | null | undefined) {
  if (regime === 'mei') return 20
  if (regime?.startsWith('simples')) return 100
  return MULTA_MINIMA_SEM_MOVIMENTO
}

export interface MaedLida {
  /** Achou menção à MAED / multa por atraso no recibo */
  encontrada: boolean
  valor: number | null
  vencimento: string | null
  notificacao: string | null
  /** Trecho do recibo onde a MAED aparece (para conferência) */
  trecho: string | null
}

const numeroBR = (v: string) => Number(v.replace(/\./g, '').replace(',', '.'))
const dataISO = (d: string) => {
  const [dd, mm, aa] = d.split('/')
  return `${aa}-${mm}-${dd}`
}

/**
 * Lê a notificação da MAED no texto do recibo de entrega da DCTFWeb (Integra Contador, CONSRECIBO32). O layout do
 * recibo não é publicado: procura "MAED"/"Multa por Atraso" e, a partir daí, o primeiro valor em R$, a data de
 * vencimento e o número da notificação. Sempre conferir com o PDF.
 */
export function lerMaedDoRecibo(texto: string): MaedLida {
  const t = texto.replace(/\s+/g, ' ')
  const i = t.search(/MAED|multa por atraso|notifica[cç][aã]o de lan[cç]amento/i)
  if (i < 0) return { encontrada: false, valor: null, vencimento: null, notificacao: null, trecho: null }
  const trecho = t.slice(Math.max(0, i - 80), i + 600)
  const depois = t.slice(i, i + 1200)
  const valor = /(?:valor[^0-9R$]{0,40})?R\$\s*([\d.]+,\d{2})/i.exec(depois)?.[1]
  const venc = /vencimento[^0-9]{0,30}(\d{2}\/\d{2}\/\d{4})/i.exec(depois)?.[1] ?? /(\d{2}\/\d{2}\/\d{4})/.exec(/pag(?:ar|amento)[^.]{0,80}/i.exec(depois)?.[0] ?? '')?.[1]
  const notif = /notifica[cç][aã]o[^0-9]{0,40}(\d[\d./-]{5,})/i.exec(depois)?.[1]
  return {
    encontrada: true,
    valor: valor ? numeroBR(valor) : null,
    vencimento: venc ? dataISO(venc) : null,
    notificacao: notif ?? null,
    trecho,
  }
}

/** Sugestão de classificação tributária pelo regime da Base de Clientes (Tabela 08 do eSocial). */
export function classTribPorRegime(regime: string | null | undefined) {
  if (regime?.startsWith('simples')) return '01'
  if (regime === 'mei') return '04'
  return '99'
}

export const CLASSIFICACOES = [
  { value: '01', label: '01 - Simples Nacional com CPP substituída' },
  { value: '02', label: '02 - Simples Nacional com CPP não substituída (Anexo IV)' },
  { value: '03', label: '03 - Simples Nacional com CPP substituída e não substituída' },
  { value: '04', label: '04 - MEI' },
  { value: '99', label: '99 - Pessoa jurídica em geral (Presumido / Real)' },
]

// -----------------------------------------------------------------------------------------------
// Consulta aos Identificadores dos Eventos (Manual do Desenvolvedor, seção 7.7): o que já tem recibo no eSocial,
// enviado por qualquer sistema. Mensagens assinadas como os eventos (assinarDocumento).

const NS_CONSULTA_TABELA = 'http://www.esocial.gov.br/schema/consulta/identificadores-eventos/tabela/v1_0_0'
const NS_CONSULTA_EMPREGADOR = 'http://www.esocial.gov.br/schema/consulta/identificadores-eventos/empregador/v1_0_0'

/** S-1000 (sem chave) e S-1005 (chave tpInsc=1;nrInsc=CNPJ) — eventos de tabela. */
export function montarConsultaTabela(cnpj: string, tpEvt: 'S-1000' | 'S-1005') {
  const chave = tpEvt === 'S-1005' ? tag('chEvt', `tpInsc=1;nrInsc=${soDigitosCnpj(cnpj)}`) : ''
  return (
    `<eSocial xmlns="${NS_CONSULTA_TABELA}"><consultaIdentificadoresEvts>` +
    ideEmpregador(cnpj) +
    `<consultaEvtsTabela>${tag('tpEvt', tpEvt)}${chave}</consultaEvtsTabela>` +
    `</consultaIdentificadoresEvts></eSocial>`
  )
}

/** S-1299 de uma competência (AAAA-MM) — eventos do empregador. */
export function montarConsultaEmpregador(cnpj: string, tpEvt: 'S-1299', competencia: string) {
  return (
    `<eSocial xmlns="${NS_CONSULTA_EMPREGADOR}"><consultaIdentificadoresEvts>` +
    ideEmpregador(cnpj) +
    `<consultaEvtsEmpregador>${tag('tpEvt', tpEvt)}${tag('perApur', mes(competencia))}</consultaEvtsEmpregador>` +
    `</consultaIdentificadoresEvts></eSocial>`
  )
}

/** A consulta ao eSocial não funciona do dia 1 ao 7 de cada mês (horário de Brasília). */
export function consultaEsocialBloqueada(hoje = new Date()) {
  const dia = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', day: '2-digit' }).format(hoje))
  return dia <= 7
}

/** Resultado da verificação de uma empresa antes do envio. */
export interface Verificacao {
  /** true = já existe no eSocial; false = não existe; null = não verificado */
  s1000: boolean | null
  s1005: boolean | null
  /** Competências (AAAA-MM) já fechadas (S-1299 / DCTFWeb transmitida) */
  fechados: string[]
  /** Competências confirmadas em aberto */
  abertos: string[]
  /** Competências que não deu para verificar (limite diário, dias 1 a 7, falha) */
  naoVerificados: string[]
  avisos: string[]
  /** De onde veio cada mês fechado */
  fonte: Record<string, 'esocial' | 'dctfweb' | 'portal'>
}

// -----------------------------------------------------------------------------------------------
// Busca decrescente (verificação econômica): do mês mais recente para trás até achar o último fechado.

export type RespostaMes = 'fechado' | 'aberto' | null

export interface ResultadoBusca {
  /** Último mês fechado encontrado (os anteriores são considerados fechados) */
  ultimoFechado: string | null
  abertos: string[]
  /** Anteriores ao último fechado: considerados fechados sem consulta */
  presumidos: string[]
  naoVerificados: string[]
  fonte: Record<string, string>
}

/**
 * Consulta os meses pendentes do mais recente para o mais antigo e para no primeiro fechado: os seguintes estão em
 * aberto e os anteriores são considerados fechados (envios em sequência). `consultar` devolve null quando não deu
 * para saber (limite do dia, bloqueio do dia 1 a 7, falha) — aí a busca para e o resto fica "não verificado".
 * Meses em `abertosConhecidos` (verificação recente) contam como abertos sem gastar consulta.
 */
export async function buscaDecrescente(
  pendentes: string[],
  consultar: (m: string) => Promise<{ resposta: RespostaMes; fonte?: string }>,
  abertosConhecidos: Set<string> = new Set(),
): Promise<ResultadoBusca> {
  const ordem = [...pendentes].sort().reverse()
  const r: ResultadoBusca = { ultimoFechado: null, abertos: [], presumidos: [], naoVerificados: [], fonte: {} }
  for (let i = 0; i < ordem.length; i++) {
    const m = ordem[i]
    if (abertosConhecidos.has(m)) {
      r.abertos.push(m)
      r.fonte[m] = 'verificação recente'
      continue
    }
    const { resposta, fonte } = await consultar(m)
    if (resposta === 'aberto') {
      r.abertos.push(m)
      if (fonte) r.fonte[m] = fonte
    } else if (resposta === 'fechado') {
      r.ultimoFechado = m
      if (fonte) r.fonte[m] = fonte
      r.presumidos = ordem.slice(i + 1)
      for (const p of r.presumidos) r.fonte[p] = 'presumido (anterior ao último fechado)'
      break
    } else {
      r.naoVerificados = ordem.slice(i)
      break
    }
  }
  r.abertos.sort()
  r.presumidos.sort()
  r.naoVerificados.sort()
  return r
}

// -----------------------------------------------------------------------------------------------
// Status da empresa na lista

export type CodigoStatus = 'nao_verificada' | 'em_dia' | 'no_prazo' | 'em_atraso' | 'processando' | 'procuracao' | 'recusada' | 'cadastro'

export const ROTULO_STATUS_EMPRESA: Record<CodigoStatus, string> = {
  nao_verificada: 'Não verificada',
  em_dia: 'Em dia',
  no_prazo: 'Pendente no prazo',
  em_atraso: 'Em atraso',
  processando: 'Em processamento',
  procuracao: 'Falta de procuração',
  recusada: 'Recusada',
  cadastro: 'Cadastro incompleto',
}

/**
 * Status: "Em atraso" quando há mês em aberto com prazo (dia 15 do mês seguinte) vencido — ou S-1000/S-1005
 * faltando com meses já vencidos; "Não verificada" enquanto não houve verificação nem envio pelo portal.
 */
export function statusEmpresa(
  { problemas, passo, verificada, procuracao }: { problemas: string[]; passo: Passo | null; verificada: boolean; procuracao: boolean },
  inicio: string,
  hoje = new Date(),
  encerradaEm: string | null = null,
): { codigo: CodigoStatus; mesesAtraso: number } {
  if (problemas.length || !passo) return { codigo: 'cadastro', mesesAtraso: 0 }
  if (passo.acao === 'aguardar') return { codigo: 'processando', mesesAtraso: 0 }
  if (passo.acao === 'corrigir') return { codigo: procuracao ? 'procuracao' : 'recusada', mesesAtraso: 0 }
  if (passo.acao === 'em_dia') return { codigo: 'em_dia', mesesAtraso: 0 }
  if (!verificada) return { codigo: 'nao_verificada', mesesAtraso: 0 }
  const hojeISO = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(hoje)
  const abertos = passo.tipo === 'S-1299' ? passo.competencias : mesesEntre(inicio, ultimaCompetenciaFechavel(hoje)).filter((m) => !encerradaEm || m <= mes(encerradaEm))
  const vencidos = abertos.filter((m) => prazoS1299(m) < hojeISO).length
  return vencidos ? { codigo: 'em_atraso', mesesAtraso: vencidos } : { codigo: 'no_prazo', mesesAtraso: 0 }
}

/**
 * Ocorrência 174 do S-1000/S-1005 ("A data de ocorrência do evento 'DD/MM/AAAA' deve ser igual ou posterior ao
 * início da obrigatoriedade deste evento 'DD/MM/AAAA' para o empregador"): devolve o mês do início da
 * obrigatoriedade (AAAA-MM-01) para ajustar o início no eSocial e reenviar.
 */
export function inicioObrigatoriedade(ocorrencias: OcorrenciaRetorno[] = []): string | null {
  const o = ocorrencias.find((x) => x.codigo === '174')
  const datas = o ? [...o.descricao.matchAll(/(\d{2})\/(\d{2})\/(\d{4})/g)] : []
  const d = datas.at(-1)
  return d ? `${d[3]}-${d[2]}-01` : null
}
