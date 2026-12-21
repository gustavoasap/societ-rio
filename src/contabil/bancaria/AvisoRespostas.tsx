// Página inicial do portal: avisa quando um cliente respondeu pelo link da Movimentação Bancária (cliente).
import { useEffect, useState } from 'react'
import { ArrowRight, BellRing } from 'lucide-react'
import { Link } from '../../lib/rotas'
import { respostasNovas, type RespostaNova } from './links'

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

function quando(iso: string) {
  const d = new Date(iso)
  const hoje = new Date()
  const ontem = new Date(hoje.getTime() - 86_400_000)
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  if (d.toDateString() === hoje.toDateString()) return `hoje, ${hora}`
  if (d.toDateString() === ontem.toDateString()) return `ontem, ${hora}`
  return d.toLocaleDateString('pt-BR')
}

/** Para onde o botão leva: todos os períodos, na aba do que chegou (movimentos, notas ou anexos). */
function destino(r: RespostaNova) {
  const q = new URLSearchParams({ empresa: r.cliente_id, periodo: 'todos' })
  if (!r.movimentos && r.notas) q.set('aba', 'notas')
  else if (!r.movimentos && !r.notas && r.anexos) q.set('aba', 'anexos')
  return `/contabil/movimentacao-cliente?${q.toString()}`
}

export function AvisoRespostas() {
  const [lista, setLista] = useState<RespostaNova[]>([])

  useEffect(() => {
    let vivo = true
    const buscar = () => respostasNovas().then((r) => vivo && setLista(r))
    buscar()
    // confere de novo a cada 2 minutos enquanto a página inicial estiver aberta
    const t = setInterval(buscar, 120_000)
    return () => {
      vivo = false
      clearInterval(t)
    }
  }, [])

  if (!lista.length) return null
  return (
    <section className="rounded-2xl border border-sky-200 bg-sky-50 p-4 shadow-sm sm:p-5">
      <h2 className="flex items-center gap-2 text-base font-bold text-sky-900">
        <BellRing className="h-5 w-5 text-sky-600" />
        {lista.length === 1 ? 'Um cliente respondeu a Movimentação Bancária' : `${lista.length} clientes responderam a Movimentação Bancária`}
      </h2>
      <ul className="mt-3 divide-y divide-sky-100 overflow-hidden rounded-xl bg-white ring-1 ring-sky-100">
        {lista.map((r) => {
          const partes = [
            r.movimentos ? plural(r.movimentos, 'movimento respondido', 'movimentos respondidos') : '',
            r.notas ? plural(r.notas, 'nota respondida', 'notas respondidas') : '',
            r.anexos ? plural(r.anexos, 'anexo', 'anexos') : '',
          ].filter(Boolean)
          return (
            <li key={r.cliente_id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold text-slate-800">
                  {String(r.codigo).padStart(3, '0')} - {r.razao_social}
                </div>
                <div className="text-sm text-slate-500">
                  {partes.join(' · ')} · {quando(r.ultima)}
                </div>
              </div>
              <Link para={destino(r)} className="btn-primary btn-sm">
                Ver respostas <ArrowRight className="h-4 w-4" />
              </Link>
            </li>
          )
        })}
      </ul>
      <p className="mt-2 text-xs text-sky-800/70">O aviso de cada empresa some quando alguém do Contábil abre as respostas dela.</p>
    </section>
  )
}
