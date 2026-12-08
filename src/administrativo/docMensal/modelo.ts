// E-mail da Documentação Mensal: modelo do texto, destinatários e montagem do HTML enviado pelo Gmail.

export interface ModeloEmail {
  /** Destinatário principal (os clientes vão em cópia oculta) */
  para: string
  /** Nome que aparece como remetente */
  nomeRemetente: string
  assunto: string
  /** Texto com marcações simples: linha com "- " vira tópico, **texto** vira negrito, e-mails viram link */
  corpo: string
  /** Dia do mês seguinte usado como data de referência para o envio (sábado/domingo passam para segunda) */
  diaLimite: number
  assinatura: { nome: string; cargo: string; telefone: string; site: string }
  /** Situações do cliente que recebem o e-mail (padrão: todos, menos os encerrados) */
  status: string[]
  /** E-mails de clientes desmarcados que ficam de fora nos próximos meses */
  excluidos: string[]
  /** E-mails a mais, que não estão na Base de Clientes */
  extras: string[]
}

export const MODELO_PADRAO: ModeloEmail = {
  para: 'contabil@asapcont.com',
  nomeRemetente: 'Gustavo Lamartine',
  assunto: 'Documentação Mensal - {mes_ano}',
  corpo: [
    'Prezados(as) parceiros(as),',
    '',
    'Segue em anexo as orientações para envio da Documentação Mensal referente ao mês de {mes_ano}.',
    '',
    'Alguns pontos em destaque:',
    '',
    '- Gentileza priorizar o envio **por e-mail** para o endereço: contabil@asapcont.com;',
    '- Aqueles que não tiverem movimentação no mês de {mes}, gentileza sinalizar nos devidos grupos do WhatsApp ou respondendo a este e-mail;',
    '- Ao separar a documentação, gentileza enviar em uma pasta .zip e, dentro dela, separado por tipo de documento (Ex: Extrato bancário, Notas de Compra, Notas de Venda etc.);',
    '- Não esquecer de anexar os relatórios da Central Seller da Amazon, para aquelas que se enquadrarem nessa solicitação.',
    '',
    '**EM CASO DE DÚVIDAS PARA BAIXAR AS NOTAS FISCAIS PARA ENVIO, GENTILEZA ENTRAR EM CONTATO NO GRUPO DO WHATSAPP.**',
    '',
    '**ATENÇÃO: O E-MAIL PARA ENVIO MUDOU, GENTILEZA ENVIAR PARA O E-MAIL SINALIZADO NO CORPO DESTE E-MAIL E NO PDF ANEXO.**',
    '',
    'Data de referência para envio da documentação: **{data_limite}.**',
    '',
    'Permaneço à disposição para eventuais dúvidas e esclarecimentos.',
    '',
    'Atenciosamente,',
  ].join('\n'),
  diaLimite: 5,
  assinatura: { nome: 'GUSTAVO LAMARTINE', cargo: 'Head Accountant | Partner', telefone: '(31) 98230-6053', site: 'asapcontabil.com.br' },
  status: ['assinado', 'pendente'],
  excluidos: [],
  extras: [],
}

/** Junta o modelo salvo com o padrão (campos novos ou apagados voltam ao padrão). */
export function lerModelo(valor: string | null | undefined): ModeloEmail {
  if (!valor) return MODELO_PADRAO
  try {
    const m = JSON.parse(valor) as Partial<ModeloEmail>
    return {
      ...MODELO_PADRAO,
      ...m,
      assinatura: { ...MODELO_PADRAO.assinatura, ...(m.assinatura ?? {}) },
      status: Array.isArray(m.status) && m.status.length ? m.status : MODELO_PADRAO.status,
      excluidos: Array.isArray(m.excluidos) ? m.excluidos : [],
      extras: Array.isArray(m.extras) ? m.extras : [],
      diaLimite: Number(m.diaLimite) >= 1 && Number(m.diaLimite) <= 28 ? Number(m.diaLimite) : MODELO_PADRAO.diaLimite,
    }
  } catch {
    return MODELO_PADRAO
  }
}

export const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const DIAS_SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado']

const iso = (a: number, m: number, d: number) => `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`

/** Competência = mês encerrado (no dia 1º de dezembro, novembro). Devolve 'AAAA-MM-01'. */
export function competenciaPadrao(hoje = new Date()) {
  const d = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1)
  return iso(d.getFullYear(), d.getMonth() + 1, 1)
}

export function rotuloCompetencia(comp: string) {
  const [a, m] = comp.split('-').map(Number)
  return { mes: MESES[m - 1], ano: String(a), mesAno: `${MESES[m - 1]}/${a}` }
}

/** Data de referência: o dia escolhido do mês seguinte à competência; sábado e domingo vão para segunda. */
export function dataLimitePadrao(comp: string, dia: number) {
  const [a, m] = comp.split('-').map(Number)
  const d = new Date(a, m, dia) // m (1-12) como índice = mês seguinte
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1)
  return iso(d.getFullYear(), d.getMonth() + 1, d.getDate())
}

/** '2026-11-06' → '06/11/2026 (sexta-feira)' */
export function formatarDataLimite(dataIso: string) {
  const [a, m, d] = dataIso.split('-').map(Number)
  const dia = new Date(a, m - 1, d).getDay()
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${a} (${DIAS_SEMANA[dia]})`
}

export interface Variaveis {
  competencia: string
  dataLimite: string
}

/** Troca {mes}, {ano}, {mes_ano} e {data_limite} pelos valores do envio. */
export function preencher(texto: string, v: Variaveis) {
  const r = rotuloCompetencia(v.competencia)
  return texto
    .replaceAll('{mes_ano}', r.mesAno)
    .replaceAll('{mes}', r.mes)
    .replaceAll('{ano}', r.ano)
    .replaceAll('{data_limite}', formatarDataLimite(v.dataLimite))
}

const escapar = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const RE_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g

/** Uma linha de texto já escapada: negrito e links de e-mail. */
function linha(texto: string) {
  return escapar(texto)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(RE_EMAIL, (e) => `<a href="mailto:${e}" style="color:#1a56db">${e}</a>`)
}

/** Corpo do e-mail em HTML (parágrafos separados por linha em branco; "- " vira tópico). */
export function corpoHtml(corpo: string) {
  const blocos = corpo.replace(/\r\n/g, '\n').split(/\n\s*\n/)
  return blocos
    .map((b) => b.split('\n').filter((l) => l.trim() !== ''))
    .filter((ls) => ls.length)
    .map((ls) => {
      if (ls.every((l) => /^\s*[-•]\s+/.test(l))) {
        const itens = ls.map((l) => `<li style="margin:0 0 4px">${linha(l.replace(/^\s*[-•]\s+/, ''))}</li>`).join('')
        return `<ul style="margin:0 0 14px;padding-left:28px">${itens}</ul>`
      }
      return `<p style="margin:0 0 14px">${ls.map(linha).join('<br>')}</p>`
    })
    .join('\n')
}

/** Assinatura com a logo (a imagem vai embutida no e-mail como "cid:logo"; na prévia, pela URL). */
export function assinaturaHtml(a: ModeloEmail['assinatura'], srcLogo = 'cid:logo') {
  const site = a.site.trim()
  const href = /^https?:\/\//.test(site) ? site : `https://${site}`
  return `<table cellpadding="0" cellspacing="0" border="0" style="margin-top:18px;font-family:Arial,Helvetica,sans-serif">
<tr>
<td style="padding:0 18px 0 0;vertical-align:middle"><img src="${escapar(srcLogo)}" alt="ASAP Assessoria Contábil" width="210" style="display:block;width:210px;height:auto;border:0"></td>
<td style="border-left:2px solid #1b2440;padding:0 0 0 18px;vertical-align:middle;font-size:13px;line-height:1.45;color:#333">
<div style="font-weight:bold;color:#1b3a6b;font-size:14px">${escapar(a.nome)}</div>
<div style="font-weight:bold;color:#333">${escapar(a.cargo)}</div>
<div>${escapar(a.telefone)}</div>
${site ? `<div><a href="${escapar(href)}" style="color:#1a56db">${escapar(site.replace(/^https?:\/\//, ''))}</a></div>` : ''}
</td>
</tr>
</table>`
}

/** HTML completo do e-mail. */
export function emailHtml(modelo: ModeloEmail, v: Variaveis, srcLogo = 'cid:logo') {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#222">
${corpoHtml(preencher(modelo.corpo, v))}
${assinaturaHtml(modelo.assinatura, srcLogo)}
</div>`
}

/** Separa e confere e-mails digitados (vírgula, ponto e vírgula, espaço ou quebra de linha). */
export function separarEmails(texto: string | null | undefined) {
  const validos: string[] = []
  const invalidos: string[] = []
  for (const parte of (texto ?? '').split(/[;,\s]+/)) {
    const e = parte.trim().replace(/^<|>$/g, '').toLowerCase()
    if (!e) continue
    if (/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(e)) {
      if (!validos.includes(e)) validos.push(e)
    } else invalidos.push(parte.trim())
  }
  return { validos, invalidos }
}

export interface ClienteEmail {
  id: string
  codigo: number
  razao_social: string
  email: string | null
  status: string
  empresa: string | null
}

export interface Destinatario {
  email: string
  /** Clientes que usam este e-mail (o mesmo e-mail pode servir a várias empresas) */
  clientes: { codigo: number; razao_social: string }[]
}

export interface Destinatarios {
  lista: Destinatario[]
  semEmail: ClienteEmail[]
  /** Clientes com e-mail preenchido, mas inválido */
  invalidos: { cliente: ClienteEmail; texto: string }[]
}

/** E-mails dos clientes (nas situações escolhidas), sem repetir, com quem usa cada um. */
export function montarDestinatarios(clientes: ClienteEmail[], status: string[]): Destinatarios {
  const mapa = new Map<string, Destinatario>()
  const semEmail: ClienteEmail[] = []
  const invalidos: Destinatarios['invalidos'] = []
  for (const c of [...clientes].sort((a, b) => a.codigo - b.codigo)) {
    if (!status.includes(c.status)) continue
    const { validos, invalidos: ruins } = separarEmails(c.email)
    if (!validos.length && !ruins.length) semEmail.push(c)
    for (const r of ruins) invalidos.push({ cliente: c, texto: r })
    for (const e of validos) {
      const d = mapa.get(e) ?? { email: e, clientes: [] }
      d.clientes.push({ codigo: c.codigo, razao_social: c.razao_social })
      mapa.set(e, d)
    }
  }
  return { lista: [...mapa.values()], semEmail, invalidos }
}

/** Limite por mensagem do Gmail (Google Workspace: até 500 destinatários externos por mensagem). */
export const LIMITE_POR_MENSAGEM = 500
