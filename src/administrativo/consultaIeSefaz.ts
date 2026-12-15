// Consulta de IE na SEFAZ-SP pela tela: chama /api/consulta-ie e decide o que gravar no cadastro.
import { supabase } from '../lib/supabase'
import type { Cliente } from './tipos'
import { formatarIe, mesmaIe, type CadastroSefaz, type RetornoConsulta } from './sefazCadastro'

/** UF do endereço vindo da Receita ("... SAO PAULO/SP - CEP 00000-000"). */
export const ufDoEndereco = (endereco: string | null) => /\/([A-Z]{2})\s*-\s*CEP/.exec(endereco ?? '')?.[1] ?? null

export async function consultarIeSefaz(cnpj: string, uf = 'SP'): Promise<RetornoConsulta & { aviso: string | null }> {
  const { data } = await supabase.auth.getSession()
  const r = await fetch('/api/consulta-ie', {
    method: 'POST',
    headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ cnpj, uf }),
  })
  const d = await r.json().catch(() => ({ erro: `O servidor respondeu ${r.status}.` }))
  if (!r.ok) throw new Error(d.erro ?? `O servidor respondeu ${r.status}.`)
  return d
}

export interface Proposta {
  inscricao: string
  tipo: string
  texto: string
  marcar: boolean
}

/** O que fazer no cadastro com a IE encontrada. */
export function propor(c: Cliente, cad: CadastroSefaz): Proposta | null {
  const ie = formatarIe(cad.ie)
  const tipo = c.tipo_inscricao
  if (!cad.habilitada) return null
  if (tipo === 'municipal' && c.inscricao?.trim())
    return {
      inscricao: c.inscricao,
      tipo: 'ambas',
      texto: `Tem inscrição municipal nº ${c.inscricao}: marcar "Estadual e municipal" (o cadastro guarda um número só)`,
      marcar: false,
    }
  if (!c.inscricao?.trim())
    return { inscricao: ie, tipo: tipo === 'municipal' ? 'ambas' : (tipo ?? 'estadual'), texto: 'Preencher a IE no cadastro', marcar: true }
  if (mesmaIe(c.inscricao, cad.ie)) {
    if (tipo === 'estadual' || tipo === 'ambas') return null
    return { inscricao: ie, tipo: 'estadual', texto: 'IE confere: marcar o tipo Estadual', marcar: true }
  }
  return { inscricao: ie, tipo: tipo === 'municipal' ? 'ambas' : 'estadual', texto: `Diferente do cadastro (nº ${c.inscricao}): substituir?`, marcar: false }
}
