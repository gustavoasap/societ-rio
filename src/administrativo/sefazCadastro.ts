// Consulta Cadastro da SEFAZ (NF-e, serviço CadConsultaCadastro4): monta o pedido e lê o retorno.
// Compartilhado entre o servidor (api/consulta-ie.ts, que fala com a SEFAZ usando o certificado A1 da ASAP) e a tela.
// Base legal: Ajuste SINIEF 07/2005 (NF-e) e Manual de Orientação do Contribuinte da NF-e (serviço de consulta cadastro).

export const NS_NFE = 'http://www.portalfiscal.inf.br/nfe'
export const NS_WSDL = 'http://www.portalfiscal.inf.br/nfe/wsdl/CadConsultaCadastro4'

/** Endereço do serviço por UF (por enquanto só SP). */
export const URL_CONSULTA_CADASTRO: Record<string, string> = {
  SP: 'https://nfe.fazenda.sp.gov.br/ws/cadconsultacadastro4.asmx',
}

export function montarConsulta(cnpj: string, uf: string) {
  const d = cnpj.replace(/\D/g, '')
  if (d.length !== 14) throw new Error('CNPJ inválido.')
  const cons = `<ConsCad xmlns="${NS_NFE}" versao="2.00"><infCons><xServ>CONS-CAD</xServ><UF>${uf}</UF><CNPJ>${d}</CNPJ></infCons></ConsCad>`
  return (
    `<?xml version="1.0" encoding="utf-8"?><soap12:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap12="http://www.w3.org/2003/05/soap-envelope">` +
    `<soap12:Body><nfeDadosMsg xmlns="${NS_WSDL}">${cons}</nfeDadosMsg></soap12:Body></soap12:Envelope>`
  )
}

const tagRe = (nome: string, g = '') => new RegExp(`<(?:[\\w-]+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${nome}>`, g)
const des = (v: string) =>
  v
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim()
function tag(xml: string, nome: string) {
  const v = tagRe(nome).exec(xml)?.[1]
  return v === undefined ? null : des(v)
}

export interface CadastroSefaz {
  ie: string
  cnpj: string | null
  uf: string | null
  /** 1 = habilitado, 0 = não habilitado */
  habilitada: boolean
  nome: string | null
  fantasia: string | null
  regime: string | null
  cnae: string | null
  inicioAtividade: string | null
  ultimaSituacao: string | null
  baixa: string | null
  municipio: string | null
}

export interface RetornoConsulta {
  cStat: string
  motivo: string
  cadastros: CadastroSefaz[]
}

/** Lê o retConsCad (dentro do envelope SOAP). */
export function lerRetorno(xml: string): RetornoConsulta {
  const ret = tagRe('retConsCad').exec(xml)?.[0] ?? xml
  const inf = tagRe('infCons').exec(ret)?.[1] ?? ret
  const cadastros = [...ret.matchAll(tagRe('infCad', 'g'))].map((m) => {
    const c = m[1]
    const ender = tagRe('ender').exec(c)?.[1] ?? ''
    return {
      ie: tag(c, 'IE') ?? '',
      cnpj: tag(c, 'CNPJ'),
      uf: tag(c, 'UF'),
      habilitada: tag(c, 'cSit') === '1',
      nome: tag(c, 'xNome'),
      fantasia: tag(c, 'xFant'),
      regime: tag(c, 'xRegApur'),
      cnae: tag(c, 'CNAE'),
      inicioAtividade: tag(c, 'dIniAtiv'),
      ultimaSituacao: tag(c, 'dUltSit'),
      baixa: tag(c, 'dBaixa'),
      municipio: tag(ender, 'xMun'),
    }
  })
  return { cStat: tag(inf, 'cStat') ?? '', motivo: tag(inf, 'xMotivo') ?? '', cadastros }
}

/** A IE a usar: a habilitada (se houver mais de uma, a de início de atividade mais recente). */
export function iePrincipal(cadastros: CadastroSefaz[]): CadastroSefaz | null {
  const validas = cadastros.filter((c) => c.ie && !/^ISENTO$/i.test(c.ie))
  const ordem = [...validas].sort((a, b) => Number(b.habilitada) - Number(a.habilitada) || (b.inicioAtividade ?? '').localeCompare(a.inicioAtividade ?? ''))
  return ordem[0] ?? null
}

/** IE de SP no formato 000.000.000.000 (outras UFs ficam como vieram). */
export function formatarIe(ie: string, uf = 'SP') {
  const d = ie.replace(/\D/g, '')
  if (uf === 'SP' && d.length === 12) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{3})$/, '$1.$2.$3.$4')
  return ie
}

export const mesmaIe = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.replace(/\D/g, '') === b.replace(/\D/g, '')

/** Mensagem amigável para os códigos de retorno mais comuns. */
export function explicarRetorno(r: RetornoConsulta) {
  if (r.cStat === '111' || r.cStat === '112') return null
  if (r.cStat === '259') return 'CNPJ sem inscrição estadual em SP (não é contribuinte de ICMS no estado).'
  if (r.cStat === '656') return 'A SEFAZ bloqueou por consumo indevido (consultas repetidas). Espere 1 hora e tente de novo.'
  return `${r.cStat ? `${r.cStat} - ` : ''}${r.motivo || 'Resposta sem motivo.'}`
}
