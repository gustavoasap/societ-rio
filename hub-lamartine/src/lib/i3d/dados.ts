// Leitura e gravação do módulo Impressão 3D no Supabase (tabelas i3d_* e o bucket "i3d").
import { avisarMudanca } from '../dados'
import { supabase } from '../supabase'
import type { BaseI3D, ConfigI3D } from './tipos'

export type TabelaI3D =
  | 'i3d_tipos_material'
  | 'i3d_fornecedores'
  | 'i3d_materiais'
  | 'i3d_equipamentos'
  | 'i3d_compras'
  | 'i3d_compra_itens'
  | 'i3d_projetos'
  | 'i3d_projeto_materiais'
  | 'i3d_projeto_arquivos'
  | 'i3d_kits'
  | 'i3d_marcas'
  | 'i3d_pastas'
  | 'i3d_projeto_partes'
  | 'i3d_icones'
  | 'i3d_tipos_impressao'
  | 'i3d_kit_itens'
  | 'i3d_impressoes'
  | 'i3d_impressao_materiais'
  | 'i3d_canais'
  | 'i3d_vendas'
  | 'i3d_venda_itens'
  | 'i3d_tipos_despesa'
  | 'i3d_despesas'

const BUCKET = 'i3d'

function ok<T>(r: { data: T | null; error: { message: string; code?: string } | null }): T {
  if (r.error) {
    if (r.error.code === '23503') throw new Error('Este item está em uso (em compras, projetos, impressões ou vendas). Desative-o em vez de excluir.')
    if (r.error.code === '23505') throw new Error('Já existe um cadastro com esse nome.')
    throw new Error(r.error.message)
  }
  return r.data as T
}

/** Lê a tabela inteira (em páginas de 1000) e converte os campos numeric para número. */
async function tudo<T>(tabela: TabelaI3D, numericos: string[], ordem = 'criado_em'): Promise<T[]> {
  const linhas: Record<string, unknown>[] = []
  for (let de = 0; ; de += 1000) {
    let q = supabase.from(tabela).select('*').range(de, de + 999)
    if (ordem) q = q.order(ordem)
    const r = ok(await q) as Record<string, unknown>[]
    linhas.push(...r)
    if (r.length < 1000) break
  }
  return linhas.map((l) => {
    for (const k of numericos) if (l[k] !== null && l[k] !== undefined) l[k] = Number(l[k])
    return l as T
  })
}

const CONFIG_PADRAO: ConfigI3D = { kwh: 0.95, mao_obra_hora: 0, margem_pct: 50, falha_pct: 5, embalagem: 0 }

export async function buscarBaseI3D(): Promise<BaseI3D> {
  const [tipos, fornecedores, materiais, equipamentos, compras, compraItens, projetos, projetoMateriais, arquivos, partes, pastas, icones, marcas, kits, kitItens, tiposImpressao, impressoes, impressaoMateriais, canais, vendas, vendaItens, tiposDespesa, despesas, config] =
    await Promise.all([
      tudo<BaseI3D['tipos'][number]>('i3d_tipos_material', [], 'nome'),
      tudo<BaseI3D['fornecedores'][number]>('i3d_fornecedores', [], 'nome'),
      tudo<BaseI3D['materiais'][number]>('i3d_materiais', ['estoque_minimo'], 'nome'),
      tudo<BaseI3D['equipamentos'][number]>('i3d_equipamentos', ['valor', 'potencia_w', 'vida_util_horas'], 'data_compra'),
      tudo<BaseI3D['compras'][number]>('i3d_compras', ['frete', 'desconto']),
      tudo<BaseI3D['compraItens'][number]>('i3d_compra_itens', ['quantidade', 'valor'], 'id'),
      tudo<BaseI3D['projetos'][number]>('i3d_projetos', ['preco_venda'], 'nome'),
      tudo<BaseI3D['projetoMateriais'][number]>('i3d_projeto_materiais', ['quantidade'], 'ordem'),
      tudo<BaseI3D['arquivos'][number]>('i3d_projeto_arquivos', ['tamanho']),
      tudo<BaseI3D['partes'][number]>('i3d_projeto_partes', [], 'ordem'),
      tudo<BaseI3D['pastas'][number]>('i3d_pastas', [], 'nome'),
      tudo<BaseI3D['icones'][number]>('i3d_icones', [], 'criado_em'),
      tudo<BaseI3D['marcas'][number]>('i3d_marcas', [], 'nome'),
      tudo<BaseI3D['kits'][number]>('i3d_kits', ['preco_venda'], 'nome'),
      tudo<BaseI3D['kitItens'][number]>('i3d_kit_itens', [], 'ordem'),
      tudo<BaseI3D['tiposImpressao'][number]>('i3d_tipos_impressao', [], 'ordem'),
      tudo<BaseI3D['impressoes'][number]>('i3d_impressoes', []),
      tudo<BaseI3D['impressaoMateriais'][number]>('i3d_impressao_materiais', ['quantidade'], 'id'),
      tudo<BaseI3D['canais'][number]>('i3d_canais', ['comissao_pct', 'tarifa_fixa', 'anuncio_pct', 'imposto_pct']),
      tudo<BaseI3D['vendas'][number]>('i3d_vendas', ['frete_cobrado', 'desconto', 'taxas', 'impostos', 'frete_pago']),
      tudo<BaseI3D['vendaItens'][number]>('i3d_venda_itens', ['preco_unitario'], 'id'),
      tudo<BaseI3D['tiposDespesa'][number]>('i3d_tipos_despesa', [], 'nome'),
      tudo<BaseI3D['despesas'][number]>('i3d_despesas', ['valor']),
      supabase.from('i3d_config').select('*').maybeSingle(),
    ])
  const c = (config.data ?? {}) as Record<string, unknown>
  return {
    tipos,
    fornecedores,
    materiais,
    equipamentos,
    compras,
    compraItens,
    projetos,
    projetoMateriais,
    partes,
    arquivos,
    pastas,
    icones,
    marcas,
    kits,
    kitItens,
    tiposImpressao,
    impressoes,
    impressaoMateriais,
    canais,
    vendas,
    vendaItens,
    tiposDespesa,
    despesas,
    config: {
      kwh: Number(c.kwh ?? CONFIG_PADRAO.kwh),
      mao_obra_hora: Number(c.mao_obra_hora ?? CONFIG_PADRAO.mao_obra_hora),
      margem_pct: Number(c.margem_pct ?? CONFIG_PADRAO.margem_pct),
      falha_pct: Number(c.falha_pct ?? CONFIG_PADRAO.falha_pct),
      embalagem: Number(c.embalagem ?? CONFIG_PADRAO.embalagem),
    },
  }
}

export async function salvarI3D<T extends object>(tabela: TabelaI3D, id: string | null | undefined, valores: T, avisar = true) {
  const r = id ? await supabase.from(tabela).update(valores).eq('id', id).select().single() : await supabase.from(tabela).insert(valores).select().single()
  const d = ok(r) as T & { id: string }
  if (avisar) avisarMudanca()
  return d
}

export async function excluirI3D(tabela: TabelaI3D, id: string) {
  ok(await supabase.from(tabela).delete().eq('id', id))
  avisarMudanca()
}

/** Troca as linhas filhas (itens de compra, materiais do projeto/impressão, itens da venda). */
export async function substituirFilhos<T extends object>(tabela: TabelaI3D, chave: string, paiId: string, linhas: T[]) {
  ok(await supabase.from(tabela).delete().eq(chave, paiId))
  if (linhas.length) ok(await supabase.from(tabela).insert(linhas.map((l) => ({ ...l, [chave]: paiId }))))
}

export async function salvarConfigI3D(c: ConfigI3D) {
  ok(await supabase.from('i3d_config').upsert({ unico: true, ...c, atualizado_em: new Date().toISOString() }))
  avisarMudanca()
}

export { avisarMudanca }

// ---------------------------------------------------------------- arquivos

const limpo = (nome: string) =>
  nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w.-]+/g, '_')
    .slice(-80)

export async function enviarArquivo(pasta: string, arquivo: Blob, nome: string) {
  const caminho = `${pasta}/${crypto.randomUUID().slice(0, 8)}-${limpo(nome)}`
  const r = await supabase.storage.from(BUCKET).upload(caminho, arquivo, { contentType: arquivo.type || 'application/octet-stream', upsert: false })
  if (r.error) {
    const msg = r.error.message
    if (/exceeded|too large|maximum/i.test(msg)) throw new Error(`O arquivo ${nome} é maior que o limite do armazenamento (no plano gratuito do Supabase, 50 MB por arquivo).`)
    throw new Error(`Não foi possível enviar ${nome}: ${msg}`)
  }
  return caminho
}

export async function apagarArquivos(caminhos: string[]) {
  if (caminhos.length) await supabase.storage.from(BUCKET).remove(caminhos)
}

const cacheUrl = new Map<string, { url: string; ate: number }>()

export async function urlAssinada(caminho: string, baixarComo?: string) {
  const chave = `${caminho}|${baixarComo ?? ''}`
  const c = cacheUrl.get(chave)
  if (c && c.ate > Date.now()) return c.url
  const r = await supabase.storage.from(BUCKET).createSignedUrl(caminho, 3600, baixarComo ? { download: baixarComo } : undefined)
  if (r.error || !r.data) throw new Error(r.error?.message ?? 'Arquivo não encontrado')
  cacheUrl.set(chave, { url: r.data.signedUrl, ate: Date.now() + 50 * 60 * 1000 })
  return r.data.signedUrl
}

/** Reduz a foto (celular tira fotos de 5–10 MB) para no máximo 1600 px em JPEG. */
export async function reduzirFoto(arquivo: Blob, max = 1600): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(arquivo)
    const escala = Math.min(1, max / Math.max(bmp.width, bmp.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * escala)
    canvas.height = Math.round(bmp.height * escala)
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.85))
    return blob && blob.size < arquivo.size ? blob : arquivo
  } catch {
    return arquivo
  }
}
