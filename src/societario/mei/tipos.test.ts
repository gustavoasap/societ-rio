import { describe, expect, it } from 'vitest'
import { ajustarEtapas, alteracaoVazia, avisos, codigoCnae, diferencaCnaes, faseAtual, resumoTexto, statusAutomatico, type AlteracaoMei } from './tipos'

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

  it('etapas opcionais seguem os itens marcados', () => {
    const a = ajustarEtapas(nova({ itens: ['endereco'] }))
    expect(a.status_viabilidade).toBe('pendente')
    expect(a.status_inscricoes).toBe('pendente')
    const b = ajustarEtapas({ ...a, itens: ['contato'] })
    expect(b.status_viabilidade).toBe('nao_se_aplica')
    expect(b.status_inscricoes).toBe('nao_se_aplica')
  })

  it('status automático', () => {
    const a = nova({ itens: ['contato'] })
    expect(statusAutomatico(a)).toBe('pendente')
    expect(statusAutomatico({ ...a, status_documentos: 'ok' })).toBe('andamento')
    const tudo = { ...a, status_documentos: 'ok', status_portal: 'ok', status_ccmei: 'emitido', status_cliente: 'enviado' }
    expect(statusAutomatico(tudo)).toBe('concluido')
    expect(faseAtual(tudo)).toBeNull()
    expect(statusAutomatico({ ...tudo, status: 'desistiu' })).toBe('desistiu')
  })

  it('avisa campos faltando e limite de 15 secundários', () => {
    const sec = Array.from({ length: 16 }, (_, i) => `4711-3-${String(i).padStart(2, '0')}`)
    const r = avisos(nova({ itens: ['cnaes', 'endereco'], cnae_principal: '4713-0-02', cnaes_secundarios: sec }))
    expect(r.some((x) => x.includes('15'))).toBe(true)
    expect(r.some((x) => x.startsWith('Endereço incompleto'))).toBe(true)
    expect(avisos(nova({ itens: ['contato'], email: 'a@b.com' }))).toEqual([])
  })

  it('monta o resumo', () => {
    const t = resumoTexto(nova({ itens: ['nome_fantasia'], novo_nome_fantasia: 'NOVO', atual: null }), { razao_social: 'JOAO', cnpj: '12345678000195' })
    expect(t).toContain('12.345.678/0001-95')
    expect(t).toContain('→ NOVO')
  })
})
