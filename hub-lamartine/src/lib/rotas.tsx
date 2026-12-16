import { createContext, useContext, useEffect, useState, type AnchorHTMLAttributes, type MouseEvent } from 'react'

const EVENTO = 'rota-mudou'

/**
 * Endereço-base do módulo em que a tela está (ex.: "/financeiro").
 * Dentro de um módulo, os links e o `useRota` usam caminhos relativos a ele ("/plano" = "/financeiro/plano"),
 * então as telas de cada módulo não precisam saber onde o módulo mora no hub.
 * Um caminho que começa com "~" é absoluto ("~/" = início do hub).
 */
export const BaseModulo = createContext('')

/** Caminho completo a partir de um caminho do módulo (ou absoluto, com "~"). */
export function resolver(para: string, base: string) {
  if (para.startsWith('~')) return para.slice(1) || '/'
  if (!base) return para
  return para === '/' ? base : `${base}${para}`
}

export function navegar(para: string) {
  if (para === window.location.pathname) return
  window.history.pushState(null, '', para)
  window.dispatchEvent(new Event(EVENTO))
  window.scrollTo({ top: 0 })
}

/** Caminho completo da página (sem barra no fim). */
export function useCaminho() {
  const [caminho, setCaminho] = useState(window.location.pathname)
  useEffect(() => {
    const atualizar = () => setCaminho(window.location.pathname)
    window.addEventListener('popstate', atualizar)
    window.addEventListener(EVENTO, atualizar)
    return () => {
      window.removeEventListener('popstate', atualizar)
      window.removeEventListener(EVENTO, atualizar)
    }
  }, [])
  return caminho.replace(/\/+$/, '') || '/'
}

/** Caminho dentro do módulo atual ("/financeiro/plano" → "/plano"; "/financeiro" → "/"). */
export function useRota() {
  const base = useContext(BaseModulo)
  const caminho = useCaminho()
  if (base && (caminho === base || caminho.startsWith(`${base}/`))) return caminho.slice(base.length) || '/'
  return caminho
}

export function Link({ para, onClick, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { para: string }) {
  const destino = resolver(para, useContext(BaseModulo))
  function clicar(e: MouseEvent<HTMLAnchorElement>) {
    onClick?.(e)
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    navegar(destino)
  }
  return <a href={destino} onClick={clicar} {...props} />
}
