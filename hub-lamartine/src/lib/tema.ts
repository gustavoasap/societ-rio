import { useEffect, useState } from 'react'

export type Tema = 'sistema' | 'claro' | 'escuro'
const CHAVE = 'hub-tema'
const evento = 'hub-tema-mudou'

function ler(): Tema {
  try {
    const t = localStorage.getItem(CHAVE)
    return t === 'claro' || t === 'escuro' ? t : 'sistema'
  } catch {
    return 'sistema'
  }
}

const sistemaEscuro = () => window.matchMedia('(prefers-color-scheme: dark)').matches

/** Coloca (ou tira) a classe do modo escuro e ajusta a cor da barra do celular. */
export function aplicarTema(t: Tema = ler()) {
  const escuro = t === 'escuro' || (t === 'sistema' && sistemaEscuro())
  document.documentElement.classList.toggle('escuro', escuro)
  for (const m of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) m.content = escuro ? '#0f2f86' : '#003399'
}

export function definirTema(t: Tema) {
  try {
    if (t === 'sistema') localStorage.removeItem(CHAVE)
    else localStorage.setItem(CHAVE, t)
  } catch {
    /* sem armazenamento: vale só nesta visita */
  }
  aplicarTema(t)
  window.dispatchEvent(new CustomEvent(evento, { detail: t }))
}

/** Tema escolhido (claro, escuro ou automático) e se a tela está escura agora. */
export function useTema() {
  const [tema, setTema] = useState<Tema>(ler)
  const [escuro, setEscuro] = useState(() => document.documentElement.classList.contains('escuro'))
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const atualizar = () => {
      const t = ler()
      aplicarTema(t)
      setTema(t)
      setEscuro(document.documentElement.classList.contains('escuro'))
    }
    mq.addEventListener('change', atualizar)
    window.addEventListener(evento, atualizar)
    return () => {
      mq.removeEventListener('change', atualizar)
      window.removeEventListener(evento, atualizar)
    }
  }, [])
  return { tema, escuro, definirTema }
}
