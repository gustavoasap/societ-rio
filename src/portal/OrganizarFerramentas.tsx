import { createElement, useState } from 'react'
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { Modal } from '../components/ui'
import { Erro, Rodape } from './Formularios'
import { iconeDe } from './icones'
import type { Departamento, Modulo } from './tipos'

/** Muda a posição das ferramentas do departamento: arrastando ou pelas setas (celular e teclado). */
export function OrganizarFerramentas({
  departamento,
  modulos,
  onClose,
  onSalvo,
}: {
  departamento: Departamento
  modulos: Modulo[]
  onClose: () => void
  onSalvo: () => void
}) {
  const [lista, setLista] = useState(modulos)
  const [arrastando, setArrastando] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  function mover(id: string, para: number) {
    setLista((l) => {
      const de = l.findIndex((m) => m.id === id)
      if (de < 0 || de === para || para < 0 || para >= l.length) return l
      const nova = [...l]
      nova.splice(para, 0, ...nova.splice(de, 1))
      return nova
    })
  }

  async function salvar() {
    setSalvando(true)
    const { error } = await supabase.rpc('portal_reordenar_modulos', { dep: departamento.id, ids: lista.map((m) => m.id) })
    setSalvando(false)
    if (error) return setErro(error.message)
    onSalvo()
  }

  return (
    <Modal
      title="Organizar ferramentas"
      subtitulo={departamento.nome}
      onClose={onClose}
      largura="max-w-lg"
      footer={<Rodape salvando={salvando} onClose={onClose} form="form-organizar" />}
    >
      <form
        id="form-organizar"
        onSubmit={(e) => {
          e.preventDefault()
          salvar()
        }}
        className="space-y-3"
      >
        <p className="text-sm text-slate-500">Arraste ou use as setas. A nova posição vale para toda a equipe.</p>
        <ol className="space-y-2">
          {lista.map((m, i) => (
            <li
              key={m.id}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData('text/plain', m.id)
                setArrastando(m.id)
              }}
              onDragEnter={() => arrastando && mover(arrastando, i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => e.preventDefault()}
              onDragEnd={() => setArrastando(null)}
              className={`flex cursor-grab items-center gap-3 rounded-xl bg-white px-3 py-2 ring-1 ${arrastando === m.id ? 'opacity-60 ring-brand-400' : 'ring-slate-200/70'}`}
            >
              <GripVertical className="h-4 w-4 shrink-0 text-slate-300" />
              <span className="w-5 shrink-0 text-right text-xs text-slate-400 tabular-nums">{i + 1}</span>
              {createElement(iconeDe(m.icone), { className: 'h-4.5 w-4.5 shrink-0 text-slate-400' })}
              <span className="min-w-0 flex-1 text-sm font-semibold text-slate-900">{m.nome}</span>
              <button type="button" className="icon-btn disabled:opacity-30" disabled={i === 0} onClick={() => mover(m.id, i - 1)} title="Subir" aria-label={`Subir ${m.nome}`}>
                <ArrowUp className="h-4 w-4" />
              </button>
              <button
                type="button"
                className="icon-btn disabled:opacity-30"
                disabled={i === lista.length - 1}
                onClick={() => mover(m.id, i + 1)}
                title="Descer"
                aria-label={`Descer ${m.nome}`}
              >
                <ArrowDown className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ol>
        <Erro msg={erro} />
      </form>
    </Modal>
  )
}
