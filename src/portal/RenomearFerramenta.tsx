import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { Field, Modal } from '../components/ui'
import { Erro, Rodape } from './Formularios'
import type { Modulo } from './tipos'

/** Troca só o nome da ferramenta. O banco recusa se não for o dono do portal. */
export function RenomearFerramenta({ modulo, onClose, onSalvo }: { modulo: Modulo; onClose: () => void; onSalvo: () => void }) {
  const [nome, setNome] = useState(modulo.nome)
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  async function salvar(e: FormEvent) {
    e.preventDefault()
    const novo = nome.trim()
    if (!novo) return setErro('Informe o nome da ferramenta.')
    if (novo === modulo.nome) return onClose()
    setSalvando(true)
    // .single(): sem linha alterada (ferramenta excluída, por exemplo) também vira erro
    const { error } = await supabase.from('portal_modulos').update({ nome: novo }).eq('id', modulo.id).select('id').single()
    setSalvando(false)
    if (error) return setErro(error.message)
    onSalvo()
  }

  return (
    <Modal title="Renomear ferramenta" onClose={onClose} largura="max-w-lg" footer={<Rodape salvando={salvando} onClose={onClose} form="form-renomear" />}>
      <form id="form-renomear" onSubmit={salvar} className="space-y-4 rounded-2xl bg-white p-5 ring-1 ring-slate-200/70">
        <Field label="Nome">
          <input className="input" value={nome} onChange={(e) => setNome(e.target.value)} onFocus={(e) => e.target.select()} maxLength={80} required autoFocus />
        </Field>
        <p className="text-xs text-slate-400">O novo nome aparece para toda a equipe. O link, os dados e os acessos não mudam.</p>
        <Erro msg={erro} />
      </form>
    </Modal>
  )
}
