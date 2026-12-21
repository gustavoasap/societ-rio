import { describe, expect, it } from 'vitest'
import {
  MODELO_PADRAO,
  competenciaPadrao,
  corpoHtml,
  dataLimitePadrao,
  emailHtml,
  formatarDataLimite,
  lerModelo,
  montarDestinatarios,
  preencher,
  separarEmails,
  type ClienteEmail,
} from './modelo'

describe('competência e prazo', () => {
  it('no dia 1º pede o mês encerrado (inclusive na virada do ano)', () => {
    expect(competenciaPadrao(new Date(2026, 10, 2))).toBe('2026-10-01')
    expect(competenciaPadrao(new Date(2026, 11, 1))).toBe('2026-11-01')
    expect(competenciaPadrao(new Date(2027, 0, 1))).toBe('2026-12-01')
  })

  it('data de referência no mês seguinte, pulando fim de semana', () => {
    expect(dataLimitePadrao('2026-10-01', 6)).toBe('2026-11-06') // sexta
    expect(dataLimitePadrao('2026-11-01', 5)).toBe('2026-12-07') // 05/12/2026 é sábado → segunda
    expect(dataLimitePadrao('2026-12-01', 5)).toBe('2027-01-05')
  })

  it('formata como no e-mail', () => {
    expect(formatarDataLimite('2026-11-06')).toBe('06/11/2026 (sexta-feira)')
  })
})

describe('texto', () => {
  it('preenche as variáveis', () => {
    const t = preencher('mês de {mes_ano}; no mês de {mes} de {ano}; até {data_limite}', { competencia: '2026-10-01', dataLimite: '2026-11-06' })
    expect(t).toBe('mês de Outubro/2026; no mês de Outubro de 2026; até 06/11/2026 (sexta-feira)')
  })

  it('tópicos, negrito, links e escape de HTML', () => {
    const h = corpoHtml('Olá <b>,\n\n- um **forte**\n- envie para contabil@asapcont.com;\n\nFim')
    expect(h).toContain('Olá &lt;b&gt;,')
    expect(h).toContain('<ul')
    expect(h.match(/<li/g)).toHaveLength(2)
    expect(h).toContain('<b>forte</b>')
    expect(h).toContain('<a href="mailto:contabil@asapcont.com"')
  })

  it('modelo padrão reproduz o e-mail de outubro', () => {
    const h = emailHtml(MODELO_PADRAO, { competencia: '2026-10-01', dataLimite: '2026-11-06' })
    expect(h).toContain('referente ao mês de Outubro/2026')
    expect(h).toContain('no mês de Outubro, gentileza')
    expect(h).toContain('<b>06/11/2026 (sexta-feira).</b>')
    expect(h).toContain('src="cid:logo"')
    expect(h).toContain('Head Accountant | Partner')
  })

  it('modelo salvo incompleto volta ao padrão nos campos que faltam', () => {
    const m = lerModelo(JSON.stringify({ assunto: 'X', assinatura: { telefone: '1' }, diaLimite: 99 }))
    expect(m.assunto).toBe('X')
    expect(m.assinatura.nome).toBe(MODELO_PADRAO.assinatura.nome)
    expect(m.assinatura.telefone).toBe('1')
    expect(m.diaLimite).toBe(5)
    expect(lerModelo('lixo')).toBe(MODELO_PADRAO)
  })
})

describe('destinatários', () => {
  it('separa e confere e-mails', () => {
    expect(separarEmails('A@x.com; b@y.com.br, a@x.com  nada')).toEqual({ validos: ['a@x.com', 'b@y.com.br'], invalidos: ['nada'] })
  })

  it('só clientes ativos, sem repetir e-mail, e lista quem está sem e-mail', () => {
    const c = (codigo: number, email: string | null, status = 'assinado'): ClienteEmail => ({
      id: String(codigo),
      codigo,
      razao_social: `EMPRESA ${codigo}`,
      email,
      status,
      empresa: 'ASAP',
    })
    const d = montarDestinatarios(
      [c(3, 'dono@x.com'), c(1, 'Dono@x.com'), c(2, null), c(4, 'fim@x.com', 'encerrado'), c(5, 'ruim'), c(6, 'p@x.com', 'pendente')],
      ['assinado'],
    )
    expect(d.lista.map((x) => x.email)).toEqual(['dono@x.com'])
    expect(d.lista[0].clientes.map((x) => x.codigo)).toEqual([1, 3])
    expect(d.semEmail.map((x) => x.codigo)).toEqual([2])
    expect(d.invalidos.map((x) => x.cliente.codigo)).toEqual([5])
  })

  it('padrão: todos os clientes, menos os encerrados', () => {
    const c = (codigo: number, status: string): ClienteEmail => ({ id: String(codigo), codigo, razao_social: `E${codigo}`, email: `c${codigo}@x.com`, status, empresa: null })
    const d = montarDestinatarios([c(1, 'assinado'), c(2, 'pendente'), c(3, 'encerrado')], MODELO_PADRAO.status)
    expect(d.lista.map((x) => x.email)).toEqual(['c1@x.com', 'c2@x.com'])
  })
})
