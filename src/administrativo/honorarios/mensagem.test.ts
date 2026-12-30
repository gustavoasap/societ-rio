import { describe, expect, it } from 'vitest'
import type { ClienteHon, Inadimplente, Linha } from './calculo'
import { MODELO_PADRAO } from '../docMensal/modelo'
import { emailComunicadoHtml, mensagemSuspensao, textoEmailSuspensao } from './mensagem'

const cliente = { id: 'c1', codigo: 1, razao_social: 'MARIA STORE COMERCIO LTDA', cnpj: '65013172000145' } as ClienteHon
const linha = (mes: string, aberto: number, perda = 0) =>
  ({ competencia: `${mes}-01`, valor: 360, aberto, perda, situacao: perda ? 'perda' : 'aberto' }) as Linha

describe('mensagem de suspensão', () => {
  it('lista os meses, a mensalidade e o débito total', () => {
    const i: Inadimplente = { cliente, linhas: [linha('2026-10', 360), linha('2026-09', 0, 360)], total: 720, perda: 360, maisAntigo: '2026-09-10' }
    const t = mensagemSuspensao(i, 360, '2026-12-23')
    expect(t).toContain('MARIA STORE COMERCIO LTDA (CNPJ 65.013.172/0001-45) vencidos desde setembro de 2026')
    expect(t).toContain('SUSPENSA a partir de 23/12/2026')
    expect(t).toContain('Há 2 mensalidades em aberto')
    expect(t.indexOf('setembro de 2026: R$')).toBeLessThan(t.indexOf('outubro de 2026: R$'))
    expect(t).toMatch(/Débito total: R\$\s720,00\./)
    expect(t.trim().endsWith('ASAP Assessoria Contábil')).toBe(true)
  })

  it('sem honorário atual usa o valor do mês mais recente', () => {
    const i: Inadimplente = { cliente: { ...cliente, cnpj: null }, linhas: [linha('2026-11', 360)], total: 360, perda: 0, maisAntigo: '2026-11-10' }
    const t = mensagemSuspensao(i, null, '2026-12-23')
    expect(t).toContain('Há 1 mensalidade em aberto')
    expect(t).toMatch(/a mensalidade é de R\$\s360,00/)
    expect(t).not.toContain('(CNPJ')
  })

  it('e-mail: mesmo texto, com a assinatura da ASAP no lugar do nome', () => {
    const i: Inadimplente = { cliente: { ...cliente, razao_social: 'A & B <LTDA>' }, linhas: [linha('2026-11', 360)], total: 360, perda: 0, maisAntigo: '2026-11-10' }
    const texto = textoEmailSuspensao(mensagemSuspensao(i, null, '2026-08-31'))
    expect(texto.endsWith('Atenciosamente,')).toBe(true)
    const html = emailComunicadoHtml(texto, MODELO_PADRAO.assinatura)
    expect(html).toContain('A &amp; B &lt;LTDA&gt;')
    expect(html).toContain('<li')
    expect(html).toContain('src="cid:logo"')
    expect(html).toContain('31/08/2026')
  })
})
