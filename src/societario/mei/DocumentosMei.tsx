import { useCallback, useEffect, useRef, useState } from 'react'
import { zipSync } from 'fflate'
import { Download, FileArchive, FileText, Loader2, Paperclip, Trash2, Upload, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { BUCKET_MEI, enviarDocumentosMei } from './documentosMei'

const LIMITE_MB = 20
const ACEITOS = '.pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.zip,.txt,.xml'

interface Arquivo {
  nome: string
  caminho: string
  tamanho: number
  enviadoEm: string | null
}

// O nome salvo começa com um carimbo de tempo (para não sobrescrever); na tela aparece sem ele
const nomeExibido = (nome: string) => nome.replace(/^\d{10,}-/, '')

const tamanho = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

function validar(lista: File[]) {
  const grandes = lista.filter((f) => f.size > LIMITE_MB * 1024 * 1024)
  return grandes.length ? `Arquivo acima de ${LIMITE_MB} MB: ${grandes.map((f) => f.name).join(', ')}` : null
}

/**
 * Documentos do processo de alteração de MEI (bucket privado).
 * Sem `alteracaoId` (alteração ainda não salva), os arquivos ficam na fila e sobem ao salvar.
 */
export function DocumentosMei({
  alteracaoId,
  nomeEmpresa,
  pendentes = [],
  onPendentes,
  onMudou,
}: {
  alteracaoId?: string
  nomeEmpresa?: string
  pendentes?: File[]
  onPendentes?: (f: File[]) => void
  onMudou?: (qtd: number) => void
}) {
  const [arquivos, setArquivos] = useState<Arquivo[]>([])
  const [carregando, setCarregando] = useState(!!alteracaoId)
  const [enviando, setEnviando] = useState(false)
  const [zipando, setZipando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  // Guarda o callback numa ref: a lista não recarrega só porque o componente pai renderizou de novo
  const avisar = useRef(onMudou)
  useEffect(() => {
    avisar.current = onMudou
  })

  const listar = useCallback(async () => {
    if (!alteracaoId) return
    const { data, error } = await supabase.storage.from(BUCKET_MEI).list(alteracaoId, { sortBy: { column: 'created_at', order: 'desc' }, limit: 1000 })
    if (error) setErro(error.message)
    const lista = (data ?? [])
      .filter((f) => f.id)
      .map((f) => ({ nome: f.name, caminho: `${alteracaoId}/${f.name}`, tamanho: (f.metadata?.size as number) ?? 0, enviadoEm: f.created_at ?? null }))
    setArquivos(lista)
    setCarregando(false)
    avisar.current?.(lista.length)
  }, [alteracaoId])

  useEffect(() => {
    listar()
  }, [listar])

  async function enviar(fl: FileList | null) {
    const lista = [...(fl ?? [])]
    if (!lista.length) return
    setErro(null)
    const invalido = validar(lista)
    if (invalido) return setErro(invalido)
    if (input.current) input.current.value = ''
    if (!alteracaoId) return onPendentes?.([...pendentes, ...lista])
    setEnviando(true)
    const erros = await enviarDocumentosMei(alteracaoId, lista)
    setEnviando(false)
    if (erros.length) setErro(erros.join(' · '))
    listar()
  }

  async function baixar(a: Arquivo) {
    const { data, error } = await supabase.storage.from(BUCKET_MEI).createSignedUrl(a.caminho, 60, { download: nomeExibido(a.nome) })
    if (error || !data) return setErro(error?.message ?? 'Não foi possível gerar o link.')
    window.open(data.signedUrl, '_blank', 'noopener')
  }

  async function baixarTodos() {
    setErro(null)
    setZipando(true)
    try {
      const conteudo: Record<string, Uint8Array> = {}
      for (const a of arquivos) {
        const { data, error } = await supabase.storage.from(BUCKET_MEI).download(a.caminho)
        if (error || !data) throw new Error(`${nomeExibido(a.nome)}: ${error?.message ?? 'falha ao baixar'}`)
        let nome = nomeExibido(a.nome)
        for (let i = 2; conteudo[nome]; i++) nome = nomeExibido(a.nome).replace(/(\.[^.]*)?$/, ` (${i})$1`)
        conteudo[nome] = new Uint8Array(await data.arrayBuffer())
      }
      const zip = zipSync(conteudo, { level: 0 })
      const url = URL.createObjectURL(new Blob([zip as BlobPart], { type: 'application/zip' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `Alteracao MEI - ${(nomeEmpresa ?? 'documentos').replace(/[\\/:*?"<>|]+/g, ' ').trim()}.zip`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível montar o .zip.')
    } finally {
      setZipando(false)
    }
  }

  async function excluir(a: Arquivo) {
    if (!confirm(`Excluir o documento "${nomeExibido(a.nome)}"?`)) return
    const { error } = await supabase.storage.from(BUCKET_MEI).remove([a.caminho])
    if (error) return setErro(error.message)
    listar()
  }

  return (
    <div className="space-y-3">
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/60 px-4 py-3"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          enviar(e.dataTransfer.files)
        }}
      >
        <p className="text-sm text-slate-500">
          Arraste os documentos aqui (CCMEI, RG/CNH, comprovante de endereço, viabilidade, protocolos...) ou escolha os arquivos. PDF, imagem, Word, Excel ou
          .zip, até {LIMITE_MB} MB cada.
        </p>
        <div className="flex flex-wrap gap-2">
          {arquivos.length > 1 && (
            <button type="button" className="btn-secondary btn-sm" onClick={baixarTodos} disabled={zipando}>
              {zipando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileArchive className="h-3.5 w-3.5" />}
              {zipando ? 'Montando .zip...' : `Baixar todos (${arquivos.length})`}
            </button>
          )}
          <label className={`btn-secondary btn-sm cursor-pointer ${enviando ? 'pointer-events-none opacity-60' : ''}`}>
            {enviando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            {enviando ? 'Enviando...' : 'Anexar documentos'}
            <input ref={input} type="file" accept={ACEITOS} multiple className="hidden" onChange={(e) => enviar(e.target.files)} />
          </label>
        </div>
      </div>

      {erro && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-600">{erro}</p>}

      {pendentes.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-xl border border-amber-200 bg-amber-50/50">
          {pendentes.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center gap-3 px-3 py-2">
              <Paperclip className="h-4 w-4 shrink-0 text-amber-600" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-slate-700">{f.name}</div>
                <div className="text-xs text-amber-700">{tamanho(f.size)} · será enviado ao salvar</div>
              </div>
              <button type="button" className="icon-btn" title="Tirar da fila" onClick={() => onPendentes?.(pendentes.filter((_, j) => j !== i))}>
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {alteracaoId &&
        (carregando ? (
          <p className="text-sm text-slate-400">Carregando documentos...</p>
        ) : arquivos.length === 0 ? (
          <p className="text-sm text-slate-400">Nenhum documento anexado.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100 bg-white">
            {arquivos.map((a) => (
              <li key={a.caminho} className="flex items-center gap-3 px-3 py-2">
                <FileText className="h-5 w-5 shrink-0 text-rose-500" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-slate-700">{nomeExibido(a.nome)}</div>
                  <div className="text-xs text-slate-400">
                    {tamanho(a.tamanho)}
                    {a.enviadoEm && ` · enviado em ${new Date(a.enviadoEm).toLocaleDateString('pt-BR')}`}
                  </div>
                </div>
                <button type="button" className="icon-btn" title="Baixar" onClick={() => baixar(a)}>
                  <Download className="h-4 w-4" />
                </button>
                <button type="button" className="icon-btn hover:bg-rose-50 hover:text-rose-600" title="Excluir" onClick={() => excluir(a)}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        ))}
    </div>
  )
}
