import { supabase } from '../../lib/supabase'

/** Bucket privado dos documentos da Alteração de MEI (uma pasta por alteração). */
export const BUCKET_MEI = 'alteracao-mei'

export function nomeSeguro(nome: string) {
  const base = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_')
  return `${Date.now()}-${base}`
}

/** Envia os arquivos para a pasta da alteração; devolve os erros (vazio = tudo certo). */
export async function enviarDocumentosMei(alteracaoId: string, arquivos: File[]) {
  const erros: string[] = []
  for (const f of arquivos) {
    const { error } = await supabase.storage.from(BUCKET_MEI).upload(`${alteracaoId}/${nomeSeguro(f.name)}`, f, { contentType: f.type || undefined })
    if (error) erros.push(`${f.name}: ${error.message}`)
  }
  return erros
}
