import { describe, expect, it } from 'vitest'
import { alteracaoVazia, avisos, codigoCnae, diferencaCnaes, faseAtual, protocoloAtual, resumoTexto, statusAutomatico, type AlteracaoMei } from './tipos'

const nova = (extra: Partial<AlteracaoMei> = {}): AlteracaoMei => ({ id: 'x', ...alteracaoVazia('c1'), ...extra })

describe('alteração de MEI', () => {
  it('normaliza CNAE', () => {
    expect(codigoCnae('4713002 - Lojas de variedades')).toBe('4713-0-02')
    expect(codigoCnae('4713-0-02')).toBe('4713-0-02')
    expect(codigoCnae('123')).toBeNull()
  })

  it('compara CNAEs secundários', () => {
    expect(diferencaCnaes(['4713002 - X', '9602-5-01'], ['9602-5-01', '4781-4-00'])).toEqual({ incluidos: ['4781-4-00'], excluidos: ['4713-0-02'] })
  })

  it('status automático e fase atual', () => {
    const a = nova({ itens: ['contato'] })
    expect(statusAutomatico(a)).toBe('pendente')
    expect(faseAtual(a)?.label).toBe('Viabilidade')
    expect(statusAutomatico({ ...a, numero_viabilidade: 'SPN2633893093' })).toBe('andamento')
    expect(statusAutomatico({ ...a, status_viabilidade: 'em_analise' })).toBe('andamento')
    const viab = { ...a, status_viabilidade: 'nao_se_aplica' }
    expect(faseAtual(viab)?.label).toBe('DBE')
    const tudo = { ...viab, status_dbe: 'ok', status_registro: 'concluido', status_ccmei: 'emitido', status_cliente: 'enviado' }
    expect(statusAutomatico(tudo)).toBe('concluido')
    expect(faseAtual(tudo)).toBeNull()
    expect(statusAutomatico({ ...tudo, status: 'desistiu' })).toBe('desistiu')
  })

  it('protocolo mais avançado', () => {
    expect(protocoloAtual(nova())).toBeNull()
    expect(protocoloAtual(nova({ numero_viabilidade: 'A', numero_dbe: 'B' }))).toEqual({ rotulo: 'DBE', numero: 'B' })
    expect(protocoloAtual(nova({ numero_viabilidade: 'A', numero_registro: 'C' }))).toEqual({ rotulo: 'REG.', numero: 'C' })
  })

  it('avisa campos faltando e limite de 15 secundários', () => {
    const sec = Array.from({ length: 16 }, (_, i) => `4711-3-${String(i).padStart(2, '0')}`)
    const r = avisos(nova({ itens: ['cnaes', 'endereco'], cnae_principal: '4713-0-02', cnaes_secundarios: sec }))
    expect(r.some((x) => x.includes('15'))).toBe(true)
    expect(r.some((x) => x.startsWith('Endereço incompleto'))).toBe(true)
    expect(avisos(nova({ itens: ['contato'], email: 'a@b.com' }))).toEqual([])
  })

  it('monta o resumo', () => {
    const t = resumoTexto(nova({ itens: ['nome_fantasia'], novo_nome_fantasia: 'NOVO', atual: null, numero_dbe: 'DBE123' }), { razao_social: 'JOAO', cnpj: '12345678000195' })
    expect(t).toContain('12.345.678/0001-95')
    expect(t).toContain('DBE123')
    expect(t).toContain('→ NOVO')
  })
})
