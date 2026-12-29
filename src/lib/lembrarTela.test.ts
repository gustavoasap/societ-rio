import { beforeEach, describe, expect, it } from 'vitest'
import { gravarTela, parametrosDaTela } from './lembrarTela'

// janela mínima (os testes rodam em node)
const loja = new Map<string, string>()
const local = { pathname: '/contabil/x', search: '' }
Object.assign(globalThis, {
  window: {
    location: local,
    localStorage: { getItem: (k: string) => loja.get(k) ?? null, setItem: (k: string, v: string) => loja.set(k, v), clear: () => loja.clear() },
    history: {
      state: null,
      replaceState: (_s: unknown, _t: string, url: string) => {
        const [p, q] = url.split('?')
        local.pathname = p
        local.search = q ? `?${q}` : ''
      },
    },
  },
})

describe('lembrarTela', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.history.replaceState(null, '', '/contabil/x')
  })

  it('usa o endereço quando ele tem parâmetros', () => {
    window.localStorage.setItem('tela:x', 'empresa=antiga')
    window.history.replaceState(null, '', '/contabil/x?empresa=nova')
    expect(parametrosDaTela('x').get('empresa')).toBe('nova')
  })

  it('sem parâmetros no endereço, volta para a última tela usada', () => {
    gravarTela('x', new URLSearchParams({ empresa: 'c1', ini: '2026-10-01' }))
    expect(window.location.search).toBe('?empresa=c1&ini=2026-10-01')
    window.history.replaceState(null, '', '/contabil/x')
    const q = parametrosDaTela('x')
    expect(q.get('empresa')).toBe('c1')
    expect(q.get('ini')).toBe('2026-10-01')
  })

  it('cada tela guarda a sua', () => {
    gravarTela('a', new URLSearchParams({ empresa: '1' }))
    window.history.replaceState(null, '', '/contabil/x')
    expect(parametrosDaTela('b').get('empresa')).toBeNull()
  })
})
