import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export interface OpcaoCodigo {
  codigo: string
  titulo: string
  detalhe?: string
  /** Ex.: conta sintética (não recebe lançamento). */
  bloqueada?: boolean
}

/**
 * Campo de código com sugestões (conta do plano ou histórico padrão). Aceita o código reduzido, o código completo
 * (classificação) ou parte do nome; ao sair do campo, o texto é conferido e vira o código reduzido.
 */
export function CampoCodigo({
  valor,
  onChange,
  buscar,
  resolver,
  placeholder,
  className = '',
  titulo,
  autoFocus,
}: {
  valor: string
  onChange: (codigo: string) => void
  buscar: (termo: string) => OpcaoCodigo[]
  resolver: (texto: string) => OpcaoCodigo | null
  placeholder?: string
  className?: string
  /** Texto do tooltip (ex.: nome da conta escolhida). */
  titulo?: string
  autoFocus?: boolean
}) {
  const [texto, setTexto] = useState(valor)
  const [aberto, setAberto] = useState(false)
  const [ativo, setAtivo] = useState(0)
  const [erro, setErro] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number; width: number; acima: boolean } | null>(null)
  const ref = useRef<HTMLInputElement>(null)
  const listaRef = useRef<HTMLUListElement>(null)
  const focado = useRef(false)

  useEffect(() => {
    if (!focado.current) setTexto(valor)
  }, [valor])

  const opcoes = aberto ? buscar(texto === valor ? '' : texto) : []

  useLayoutEffect(() => {
    if (!aberto) return
    const posicionar = () => {
      const r = ref.current?.getBoundingClientRect()
      if (!r) return
      const acima = r.bottom + 330 > window.innerHeight && r.top > 340
      setPos({ left: r.left, top: acima ? r.top - 4 : r.bottom + 4, width: Math.min(Math.max(r.width, 480), window.innerWidth - r.left - 8), acima })
    }
    posicionar()
    window.addEventListener('scroll', posicionar, true)
    window.addEventListener('resize', posicionar)
    return () => {
      window.removeEventListener('scroll', posicionar, true)
      window.removeEventListener('resize', posicionar)
    }
  }, [aberto])

  useEffect(() => {
    listaRef.current?.querySelector<HTMLElement>(`[data-i="${ativo}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [ativo])

  function escolher(o: OpcaoCodigo | null) {
    if (o?.bloqueada) {
      setErro(true)
      return
    }
    setAberto(false)
    setErro(false)
    const cod = o?.codigo ?? ''
    setTexto(cod)
    if (cod !== valor) onChange(cod)
  }

  function confirmar() {
    const t = texto.trim()
    if (!t) return escolher(null)
    if (t === valor) return setAberto(false)
    const r = resolver(t)
    if (r && !r.bloqueada) return escolher(r)
    // nome digitado com uma única sugestão: fica com ela
    const s = buscar(t).filter((o) => !o.bloqueada)
    if (s.length === 1) return escolher(s[0])
    setErro(true)
    setAberto(false)
    setTexto(valor)
    setTimeout(() => setErro(false), 1800)
  }

  return (
    <>
      <input
        ref={ref}
        value={texto}
        autoFocus={autoFocus}
        placeholder={placeholder}
        title={erro ? 'Código não encontrado (ou conta sintética)' : titulo}
        className={`${className} ${erro ? 'border-rose-400 bg-rose-50 ring-2 ring-rose-200' : ''}`}
        onFocus={(e) => {
          focado.current = true
          e.target.select()
          setAtivo(0)
          setAberto(true)
        }}
        onBlur={() => {
          focado.current = false
          confirmar()
        }}
        onChange={(e) => {
          setTexto(e.target.value)
          setAtivo(0)
          setAberto(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setAtivo((a) => Math.min(a + 1, opcoes.length - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setAtivo((a) => Math.max(a - 1, 0))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            if (aberto && opcoes[ativo] && texto !== valor) escolher(opcoes[ativo])
            else confirmar()
            ref.current?.blur()
          } else if (e.key === 'Escape') {
            setTexto(valor)
            setAberto(false)
          }
        }}
      />
      {aberto &&
        pos &&
        opcoes.length > 0 &&
        createPortal(
          <ul
            ref={listaRef}
            className="fixed z-[60] max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 text-sm shadow-xl"
            style={{ left: pos.left, top: pos.acima ? undefined : pos.top, bottom: pos.acima ? window.innerHeight - pos.top : undefined, width: pos.width }}
          >
            {opcoes.map((o, i) => (
              <li
                key={o.codigo}
                data-i={i}
                className={`flex cursor-pointer items-baseline gap-2 px-3 py-2 ${i === ativo ? 'bg-brand-50' : ''} ${o.bloqueada ? 'cursor-not-allowed text-slate-400' : 'text-slate-700'}`}
                onMouseEnter={() => setAtivo(i)}
                onMouseDown={(e) => {
                  e.preventDefault()
                  escolher(o)
                  ref.current?.blur()
                }}
              >
                <b className="w-12 shrink-0 text-right tabular-nums">{o.codigo}</b>
                <span className="min-w-0 flex-1 truncate">{o.titulo}</span>
                {o.detalhe && <span className="shrink-0 text-xs text-slate-400 tabular-nums">{o.detalhe}</span>}
              </li>
            ))}
          </ul>,
          document.body,
        )}
    </>
  )
}
