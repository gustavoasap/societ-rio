// Ligação do portal com o Gmail do sócio (Apps Script "App da Web", automacoes/email-documentacao-mensal.gs).
import { supabase } from '../lib/supabase'

export const CHAVE_URL = 'doc_mensal_script_url'
export const CHAVE_MODELO = 'doc_mensal_modelo'
export const LOGO_EMAIL = '/logo-asap-email.png'

export async function lerConfig(chave: string) {
  const { data } = await supabase.from('adm_config').select('valor').eq('chave', chave).maybeSingle()
  return (data?.valor as string | null) ?? null
}

export async function salvarConfig(chave: string, valor: string | null) {
  const { error } = await supabase.from('adm_config').upsert({ chave, valor, atualizado_em: new Date().toISOString() })
  if (error) throw new Error(error.message)
}

export async function paraBase64(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

/** Chama o Apps Script (App da Web) com o login do portal. */
export async function chamarScript<T>(url: string, corpo: Record<string, unknown>): Promise<T & { ok: boolean; erro: string | null }> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Sessão expirada: entre no portal novamente.')
  let r: Response
  try {
    // text/plain evita a verificação prévia (CORS) que o Apps Script não responde
    r = await fetch(url, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ token, ...corpo }) })
  } catch {
    throw new Error('Não consegui falar com o script do Gmail. Confira a implantação do App da Web (acesso "Qualquer pessoa") e a URL.')
  }
  const texto = await r.text()
  try {
    return JSON.parse(texto)
  } catch {
    throw new Error('O script do Gmail respondeu fora do formato esperado. Confira se colou o código mais recente e fez uma nova implantação.')
  }
}
