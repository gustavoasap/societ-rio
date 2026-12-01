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
  /** CNAE preponderante, 7 dígitos */
  cnae_prep: string
  /** Alíquota RAT 1, 2 ou 3 (Anexo V do Decreto 3.048/1999). Vazia: o grupo aliqGilrat não é enviado. */
  aliq_rat: number | null
  /** FAP (0,5000 a 2,0000). Só vai junto com o RAT. */
  fap: number | null
  /** ME/EPP fora do Simples (classTrib 99): indPorte = S */
  ind_porte: boolean
}

// -----------------------------------------------------------------------------------------------
// Utilidades

export const soDigitosCnpj = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '')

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
  const a = hoje.getFullYear()
  const m = hoje.getMonth() + 1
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
  if (!/^\d{7}$/.test((e.cnae_prep ?? '').replace(/\D/g, ''))) p.push('CNAE preponderante precisa ter 7 dígitos.')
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
    // Registro eletrônico de empregados: 0 = não optou
    tag('indOptRegEletron', 0) +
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
  const rat =
    e.aliq_rat !== null
      ? `<aliqGilrat>${tag('aliqRat', e.aliq_rat)}${e.fap !== null ? tag('fap', e.fap.toFixed(4)) : ''}</aliqGilrat>`
      : ''
  const xml =
    `<eSocial xmlns="${NS('evtTabEstab')}"><evtTabEstab Id="${id}">` +
    `<ideEvento>${tag('tpAmb', amb)}${tag('procEmi', 1)}${tag('verProc', VER_PROC)}</ideEvento>` +
    ideEmpregador(e.cnpj) +
    `<infoEstab><inclusao>` +
    `<ideEstab><tpInsc>1</tpInsc>${tag('nrInsc', soDigitosCnpj(e.cnpj))}${tag('iniValid', ini)}</ideEstab>` +
    `<dadosEstab>${tag('cnaePrep', e.cnae_prep.replace(/\D/g, ''))}${rat}</dadosEstab>` +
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
export function proximoPasso(inicio: string, eventos: EventoRegistrado[], hoje = new Date()): Passo {
  const processado = (t: TipoEvento) => eventos.some((e) => e.tipo === t && e.status === 'processado')
  if (eventos.some((e) => e.status === 'enviado')) return { acao: 'aguardar', motivo: 'Há lote em processamento no eSocial.' }
  // Evento recusado para tudo: alguém precisa ler a ocorrência, corrigir e liberar o reenvio (evita reenviar todo dia)
  const recusado = eventos.find((e) => e.status === 'erro' && !e.resolvido)
  if (recusado) return { acao: 'corrigir', motivo: `${recusado.tipo} recusado pelo eSocial. Veja a ocorrência, corrija e libere o reenvio.` }
  if (!processado('S-1000')) return { acao: 'enviar', tipo: 'S-1000' }
  if (!processado('S-1005')) return { acao: 'enviar', tipo: 'S-1005' }
  const feitas = new Set(eventos.filter((e) => e.tipo === 'S-1299' && e.status === 'processado' && e.competencia).map((e) => mes(e.competencia!)))
  const ultima = ultimaCompetenciaFechavel(hoje)
  if (mes(inicio) > ultima) return { acao: 'em_dia' }
  const faltam = mesesEntre(inicio, ultima).filter((m) => !feitas.has(m))
  if (!faltam.length) return { acao: 'em_dia' }
  return { acao: 'enviar', tipo: 'S-1299', competencias: faltam.slice(0, 50) }
}

/** Sugestão de classificação tributária pelo regime da Base de Clientes (Tabela 08 do eSocial). */
export function classTribPorRegime(regime: string | null | undefined) {
  if (regime === 'simples') return '01'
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
