// Mensagem ao cliente inadimplente informando a suspensão dos serviços contábeis.
import { valorInad, type Inadimplente } from './calculo'
import { assinaturaHtml, corpoHtml, type ModeloEmail } from '../docMensal/modelo'
import { nomeMes, valorTexto } from './util'

const ASSINATURA = 'ASAP Assessoria Contábil'

const cnpjTexto = (c: string | null) =>
  c && c.length === 14 ? `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}` : c && c.length === 11 ? `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}` : null
const dataTexto = (d: string) => d.split('-').reverse().join('/')

/**
 * Texto para copiar e enviar ao cliente: meses em atraso com o valor de cada um, total do débito,
 * mensalidade do contrato e as consequências da suspensão.
 * `suspensaoEm`: data a partir da qual os serviços estão suspensos.
 * `mensalidade`: honorário atual do cliente (sem ele, o valor do mês mais recente em atraso).
 */
export function mensagemSuspensao(i: Inadimplente, mensalidade: number | null, suspensaoEm: string) {
  const meses = [...i.linhas].sort((a, b) => a.competencia.localeCompare(b.competencia))
  const n = meses.length
  const inicio = meses[0]?.competencia.slice(0, 7)
  const mens = mensalidade ?? meses[n - 1]?.valor ?? 0
  const doc = cnpjTexto(i.cliente.cnpj)
  const empresa = `${i.cliente.razao_social}${doc ? ` (CNPJ ${doc})` : ''}`
  const lista = meses.map((l) => `• ${nomeMes(l.competencia.slice(0, 7))}: ${valorTexto(valorInad(l))}`).join('\n')
  return [
    'Prezado(a),',
    '',
    `Até a presente data não identificamos o pagamento dos honorários contábeis da empresa ${empresa} vencidos desde ${inicio ? nomeMes(inicio) : '—'}, tampouco obtivemos retorno às nossas cobranças anteriores.`,
    '',
    `Diante disso, comunicamos que a prestação dos serviços contábeis está SUSPENSA a partir de ${dataTexto(suspensaoEm)}. Durante a suspensão não serão executadas as rotinas contábeis, fiscais e trabalhistas, incluindo a apuração de tributos, a emissão de guias e a entrega de declarações e obrigações acessórias. Eventuais multas, juros, autuações ou quaisquer outros prejuízos decorrentes do não cumprimento dessas obrigações no período são de responsabilidade exclusiva dos sócios.`,
    '',
    `Conforme o contrato de prestação de serviços enviado na liberação do CNPJ, a mensalidade é de ${valorTexto(mens)}. Há ${n} ${n === 1 ? 'mensalidade' : 'mensalidades'} em aberto:`,
    '',
    lista,
    '',
    `Débito total: ${valorTexto(i.total)}.`,
    '',
    'A retomada dos serviços está condicionada à quitação integral do débito.',
    '',
    'Caso deseje negociar o pagamento ou providenciar a baixa do CNPJ, permanecemos à disposição.',
    '',
    'Atenciosamente,',
    ASSINATURA,
  ].join('\n')
}

/** Texto do e-mail: o mesmo da mensagem, sem o nome no fim (entra a assinatura com a logo). */
export const textoEmailSuspensao = (mensagem: string) => (mensagem.endsWith(ASSINATURA) ? mensagem.slice(0, -ASSINATURA.length).trimEnd() : mensagem)

export const assuntoSuspensao = (razaoSocial: string) => `Comunicado de suspensão dos serviços contábeis - ${razaoSocial}`

/** E-mail na identidade da ASAP: faixa azul com o título, texto e assinatura com a logo. */
export function emailComunicadoHtml(texto: string, assinatura: ModeloEmail['assinatura'], srcLogo = 'cid:logo') {
  return `<div style="max-width:680px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#222">
<div style="background:#1b2440;color:#ffffff;padding:16px 22px;border-radius:8px 8px 0 0;font-size:16px;font-weight:bold">Comunicado de suspensão dos serviços contábeis</div>
<div style="border:1px solid #dfe3ec;border-top:0;border-radius:0 0 8px 8px;padding:22px">
${corpoHtml(texto)}
${assinaturaHtml(assinatura, srcLogo)}
</div>
</div>`
}
