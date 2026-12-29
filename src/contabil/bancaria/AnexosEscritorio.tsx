// Movimentação Bancária (cliente), lado do escritório: anexos que o cliente enviou pelo link (baixar / excluir).
import { useState } from 'react'
import { Download, FileText, Loader2, Trash2 } from 'lucide-react'
import { baixarAnexo, excluirAnexo, tamanhoArquivo, type AnexoLink } from './links'

/** Lista compacta de anexos (num movimento ou nota) com download. */
export function AnexosDoItem({ lista, onErro }: { lista: AnexoLink[]; onErro: (m: string) => void }) {
  if (!lista.length) return null
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {lista.map((a) => (
        <button
          key={a.id}
          className="inline-flex max-w-full cursor-pointer items-center gap-1 rounded-lg bg-violet-50 px-2 py-0.5 text-xs text-violet-800 ring-1 ring-violet-100 hover:bg-violet-100"
          title={`Baixar ${a.nome} (${tamanhoArquivo(a.tamanho)})`}
          onClick={() => baixarAnexo(a).catch((e) => onErro(e instanceof Error ? e.message : String(e)))}
        >
          <FileText className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{a.nome}</span>
        </button>
      ))}
    </div>
  )
}

/** Todos os anexos da empresa, para baixar ou excluir. */
export function AnexosEmpresa({ anexos, descricaoDe, onExcluido, onErro }: { anexos: AnexoLink[]; descricaoDe: (a: AnexoLink) => string; onExcluido: (id: string) => void; onErro: (m: string) => void }) {
  const [excluindo, setExcluindo] = useState('')
  if (!anexos.length) return <div className="p-6 text-center text-sm text-slate-500">O cliente ainda não enviou anexos.</div>
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
          <tr>
            <th className="px-5 py-2">Arquivo</th>
            <th className="px-2 py-2">Refere-se a</th>
            <th className="px-2 py-2">Enviado em</th>
            <th className="px-2 py-2 text-right">Tamanho</th>
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {[...anexos].reverse().map((a) => (
            <tr key={a.id} className="border-t border-slate-100">
              <td className="px-5 py-2">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                  <FileText className="h-4 w-4 text-violet-600" /> {a.nome}
                </span>
              </td>
              <td className="px-2 py-2 text-slate-600">{descricaoDe(a)}</td>
              <td className="px-2 py-2 whitespace-nowrap">{new Date(a.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
              <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{tamanhoArquivo(a.tamanho)}</td>
              <td className="px-3 py-2 text-right whitespace-nowrap">
                <button className="icon-btn" title="Baixar" onClick={() => baixarAnexo(a).catch((e) => onErro(e instanceof Error ? e.message : String(e)))}>
                  <Download className="h-4 w-4" />
                </button>
                <button
                  className="icon-btn text-rose-600"
                  title="Excluir o arquivo"
                  disabled={excluindo === a.id}
                  onClick={async () => {
                    if (!confirm(`Excluir o anexo "${a.nome}"?`)) return
                    setExcluindo(a.id)
                    try {
                      await excluirAnexo(a)
                      onExcluido(a.id)
                    } catch (e) {
                      onErro(e instanceof Error ? e.message : String(e))
                    }
                    setExcluindo('')
                  }}
                >
                  {excluindo === a.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
