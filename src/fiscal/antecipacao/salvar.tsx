// Salvamento automático (1 s depois da última alteração) com indicador, igual às demais ferramentas do Fiscal.
import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, CloudOff, Loader2 } from 'lucide-react'

export type EstadoSalvar = { s: 'ok'; quando: string } | { s: 'pendente' } | { s: 'salvando' } | { s: 'erro'; msg: string } | { s: 'conflito' }
export type Resultado = 'ok' | 'conflito' | { erro: string }

/** `gravar` salva o que estiver pendente; é chamado 1 s depois de `agendar()`, nunca duas vezes ao mesmo tempo. */
export function useAutoSalvar(gravar: () => Promise<Resultado>) {
  const [estado, setEstado] = useState<EstadoSalvar>({ s: 'ok', quando: '' })
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fn = useRef(gravar)
  fn.current = gravar
  const rodando = useRef<Promise<void> | null>(null)
  const deNovo = useRef(false)

  async function executar() {
    timer.current = null
    if (rodando.current) {
      deNovo.current = true
      return rodando.current
    }
    setEstado({ s: 'salvando' })
    rodando.current = (async () => {
      do {
        deNovo.current = false
        const r = await fn.current()
        if (r === 'conflito') return setEstado({ s: 'conflito' })
        if (r !== 'ok') return setEstado({ s: 'erro', msg: r.erro })
      } while (deNovo.current)
      if (!timer.current) setEstado({ s: 'ok', quando: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) })
    })()
    try {
      await rodando.current
    } finally {
      rodando.current = null
    }
  }

  function agendar() {
    setEstado({ s: 'pendente' })
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(executar, 1000)
  }

  /** Salva já o que estiver pendente (antes de trocar de empresa, mês ou projeção). */
  async function salvarJa() {
    if (timer.current) {
      clearTimeout(timer.current)
      await executar()
    } else if (rodando.current) await rodando.current
  }

  useEffect(() => {
    if (estado.s !== 'pendente' && estado.s !== 'salvando') return
    const avisar = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', avisar)
    return () => window.removeEventListener('beforeunload', avisar)
  }, [estado.s])

  return { estado, setEstado, agendar, salvarJa, tentarDeNovo: executar }
}

export function Indicador({ estado, onTentar, onRecarregar }: { estado: EstadoSalvar; onTentar: () => void; onRecarregar: () => void }) {
  if (estado.s === 'salvando' || estado.s === 'pendente')
    return (
      <span className="flex items-center gap-1.5 text-xs text-slate-500">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Salvando...
      </span>
    )
  if (estado.s === 'erro')
    return (
      <button className="flex items-center gap-1.5 text-xs font-semibold text-rose-600" onClick={onTentar} title={estado.msg}>
        <CloudOff className="h-3.5 w-3.5" /> Erro ao salvar — tentar de novo
      </button>
    )
  if (estado.s === 'conflito')
    return (
      <button className="flex items-center gap-1.5 text-xs font-semibold text-rose-600" onClick={onRecarregar}>
        <AlertTriangle className="h-3.5 w-3.5" /> Outra pessoa alterou este cálculo — recarregar
      </button>
    )
  return (
    <span className="flex items-center gap-1.5 text-xs text-emerald-600">
      <CheckCircle2 className="h-3.5 w-3.5" /> {estado.quando ? `Salvo às ${estado.quando}` : 'Tudo salvo'}
    </span>
  )
}
