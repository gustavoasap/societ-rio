// Lançamentos em lote por grade: várias linhas (cliente + data + valor) gravadas de uma vez.
// Serve para cadastrar clientes, recebimentos de caução, taxas da junta e certificados.
import { lerNumeroBR } from '../../lib/format'
import { normalizarNome, type Problema } from './lote'
import type { Caucao } from './tipos'

export type TipoLote = 'clientes' | 'recebimentos' | 'taxas' | 'certificados'

export const TIPOS_LOTE: { id: TipoLote; label: string; acao: string }[] = [
  { id: 'clientes', label: 'Clientes', acao: 'cliente(s) cadastrado(s)' },
  { id: 'recebimentos', label: 'Recebimentos de caução', acao: 'recebimento(s) gravado(s)' },
  { id: 'taxas', label: 'Taxas da junta', acao: 'pagamento(s) de taxa gravado(s)' },
  { id: 'certificados', label: 'Certificados digitais', acao: 'pagamento(s) de certificado gravado(s)' },
]

export interface LinhaGrade {
  id: string
  /** Cliente escolhido (recebimentos, taxas e certificados). */
  caucaoId: string
  /** Nome do cliente novo (cadastro de clientes). */
  nome: string
  data: string
  valor: string
  juntaUf: string
  parceiroId: string
  responsavel: string
  cobertura: string
}

export const linhaVazia = (id: string, base: Partial<LinhaGrade> = {}): LinhaGrade => ({
  id,
  caucaoId: '',
  nome: '',
  data: '',
  valor: '',
  juntaUf: '',
  parceiroId: '',
  responsavel: 'cliente',
  cobertura: '0',
  ...base,
})

export interface LinhaValidada {
  linha: LinhaGrade
  vazia: boolean
  caucao: Caucao | null
  valor: number | null
  problemas: Problema[]
}

const dataBR = (iso: string) => iso.split('-').reverse().join('/')
const moedaBR = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

/** Campos do caução que cada tipo de lançamento preenche. */
const CAMPOS = {
  recebimentos: { valor: 'valor_caucao', data: 'data_recebimento', nome: 'recebimento' },
  taxas: { valor: 'taxa_junta', data: 'data_pagamento_taxa', nome: 'pagamento da taxa' },
  certificados: { valor: 'valor_certificado', data: 'data_pagamento_certificado', nome: 'pagamento do certificado' },
} as const

export function validarGrade(tipo: TipoLote, linhas: LinhaGrade[], caucoes: Caucao[], hoje: string): LinhaValidada[] {
  const porId = new Map(caucoes.map((c) => [c.id, c]))
  const cadastrados = new Map(caucoes.map((c) => [normalizarNome(c.cliente), c]))
  const vistos = new Map<string, number>()
  for (const l of linhas) {
    const chave = tipo === 'clientes' ? normalizarNome(l.nome) : l.caucaoId
    if (chave) vistos.set(chave, (vistos.get(chave) ?? 0) + 1)
  }

  return linhas.map((l) => {
    const problemas: Problema[] = []
    const erro = (texto: string) => problemas.push({ gravidade: 'erro', texto })
    const alerta = (texto: string) => problemas.push({ gravidade: 'alerta', texto })
    const valor = l.valor.trim() ? lerNumeroBR(l.valor) : null
    const vazia = tipo === 'clientes' ? !l.nome.trim() && !l.valor.trim() : !l.caucaoId && !l.valor.trim() && !l.data
    if (vazia) return { linha: l, vazia, caucao: null, valor: null, problemas }
    if (l.valor.trim() && valor === null) erro(`Valor "${l.valor}" não reconhecido.`)
    else if (valor !== null && valor < 0) erro('Valor não pode ser negativo.')

    if (tipo === 'clientes') {
      const chave = normalizarNome(l.nome)
      if (!l.nome.trim()) erro('Informe o nome do cliente.')
      else if ((vistos.get(chave) ?? 0) > 1) erro('Cliente repetido na lista.')
      else if (cadastrados.has(chave)) erro(`Já cadastrado como "${cadastrados.get(chave)!.cliente}".`)
      if (l.data && l.data > hoje) erro(`Data ${dataBR(l.data)} está no futuro.`)
      if (l.data && valor === null) erro('Informe o valor do caução recebido nessa data.')
      return { linha: l, vazia, caucao: null, valor, problemas }
    }

    const campos = CAMPOS[tipo]
    const c = porId.get(l.caucaoId) ?? null
    if (!l.caucaoId || !c) erro('Selecione o cliente.')
    else if ((vistos.get(l.caucaoId) ?? 0) > 1) erro('Cliente repetido na lista.')
    if (!l.data) erro('Informe a data.')
    else if (l.data > hoje) erro(`Data ${dataBR(l.data)} está no futuro.`)
    if (!l.valor.trim()) erro('Informe o valor.')
    else if (tipo === 'recebimentos' && valor === 0) erro('Valor do caução deve ser maior que zero.')

    if (c) {
      if (c.data_apropriacao) erro(`Já transferido para resultado em ${dataBR(c.data_apropriacao)} (aba Finalizados).`)
      const dataAtual = c[campos.data]
      const valorAtual = c[campos.valor]
      if (dataAtual) alerta(`Já consta ${campos.nome} em ${dataBR(dataAtual)}: será substituído.`)
      if (valor !== null && valorAtual !== null && Math.abs(valor - valorAtual) >= 0.005)
        alerta(`Valor diferente do cadastrado (${moedaBR(valorAtual)}): será atualizado.`)
      if (tipo !== 'recebimentos' && l.data && c.data_recebimento && l.data < c.data_recebimento)
        alerta(`Pago antes do recebimento do caução (${dataBR(c.data_recebimento)}).`)
    }
    return { linha: l, vazia, caucao: c, valor, problemas }
  })
}

export const comErro = (l: LinhaValidada) => l.problemas.some((p) => p.gravidade === 'erro')

/** Alteração a gravar no caução para a linha (recebimentos, taxas e certificados). */
export function alteracaoDaLinha(tipo: Exclude<TipoLote, 'clientes'>, l: LinhaValidada): Record<string, string | number | null> {
  const campos = CAMPOS[tipo]
  const alt: Record<string, string | number | null> = { [campos.valor]: l.valor, [campos.data]: l.linha.data || null }
  if (tipo === 'taxas' && l.linha.juntaUf) alt.junta_uf = l.linha.juntaUf
  return alt
}

/** Registro de cliente novo para inserir em soc_caucoes. */
export function novoClienteDaLinha(l: LinhaValidada) {
  const r = l.linha
  return {
    cliente: r.nome.trim().toUpperCase(),
    parceiro_id: r.parceiroId || null,
    responsavel_tipo: r.responsavel && r.responsavel !== 'cliente' ? 'parceiro' : 'cliente',
    responsavel_parceiro_id: r.responsavel && r.responsavel !== 'cliente' ? r.responsavel : null,
    cobertura_meses: Number(r.cobertura) || 0,
    valor_caucao: l.valor,
    data_recebimento: r.data || null,
    junta_uf: r.juntaUf || null,
  }
}

/** Clientes que ainda não têm esse lançamento (para puxar todos para a grade de uma vez). */
export function pendentesDoTipo(tipo: Exclude<TipoLote, 'clientes'>, caucoes: Caucao[]) {
  const campos = CAMPOS[tipo]
  return caucoes.filter((c) => !c.data_apropriacao && !c[campos.data] && !(tipo !== 'recebimentos' && c[campos.valor] === 0))
}
