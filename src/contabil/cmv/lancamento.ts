// Lançamento contábil do CMV no layout da planilha de importação do sistema contábil
// (PlanilhaImportaLancamentosContabeis): Data | Conta | Valor | Débito | Crédito | Histórico | SCP | Departamento | Documento | CNPJ.
// O arquivo é gerado a partir do próprio modelo (mesmo cabeçalho e formatação), com uma linha por competência.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

export interface ContasLancamento {
  debito: string
  credito: string
  historico: string
}

/** Contas padrão do lançamento do CMV: D 270 (CMV) · C 23 (Estoque) · Histórico 305. */
export const CONTAS_PADRAO: ContasLancamento = { debito: '270', credito: '23', historico: '305' }

export interface LinhaLancamento {
  competencia: string // AAAA-MM
  valor: number
}

/** Último dia do mês (AAAA-MM-DD). */
export function ultimoDia(competencia: string) {
  const [a, m] = competencia.split('-').map(Number)
  const d = new Date(Date.UTC(a, m, 0))
  return d.toISOString().slice(0, 10)
}

/** Número de série do Excel para uma data AAAA-MM-DD. */
const serial = (iso: string) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86_400_000)

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const numeroOuTexto = (ref: string, estilo: number, v: string) =>
  /^\d+$/.test(v.trim()) ? `<c r="${ref}" s="${estilo}"><v>${Number(v)}</v></c>` : `<c r="${ref}" s="${estilo}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`

/** Gera a planilha de importação preenchida a partir do modelo. */
export function gerarLancamento(modelo: Uint8Array, linhas: LinhaLancamento[], contas: ContasLancamento): Uint8Array {
  const zip = unzipSync(modelo)
  const caminho = 'xl/worksheets/sheet1.xml'
  const xml = strFromU8(zip[caminho])
  const ini = xml.indexOf('<sheetData>')
  const fim = xml.indexOf('</sheetData>')
  if (ini < 0 || fim < 0) throw new Error('Modelo da planilha de lançamentos inválido.')
  const corpo = xml.slice(ini + '<sheetData>'.length, fim)
  const cabecalho = corpo.match(/<row r="1"[\s\S]*?<\/row>/)?.[0]
  if (!cabecalho) throw new Error('Cabeçalho do modelo não encontrado.')
  // estilos das células de dados do modelo: A data · B texto · C valor · D/E/F números · G/H/I/J vazios (Documento e CNPJ sempre vazios)
  const linhasXml = linhas
    .map((l, i) => {
      const r = i + 2
      const mmaaaa = `${l.competencia.slice(5, 7)}/${l.competencia.slice(0, 4)}`
      return (
        `<row r="${r}" spans="1:10">` +
        `<c r="A${r}" s="4"><v>${serial(ultimoDia(l.competencia))}</v></c>` +
        `<c r="B${r}" s="12" t="inlineStr"><is><t>${mmaaaa}</t></is></c>` +
        `<c r="C${r}" s="5"><v>${Math.round(l.valor * 100) / 100}</v></c>` +
        numeroOuTexto(`D${r}`, 6, contas.debito) +
        numeroOuTexto(`E${r}`, 6, contas.credito) +
        numeroOuTexto(`F${r}`, 6, contas.historico) +
        `<c r="G${r}" s="7"/><c r="H${r}" s="7"/><c r="I${r}" s="9"/><c r="J${r}" s="9"/>` +
        `</row>`
      )
    })
    .join('')
  let novo = xml.slice(0, ini) + `<sheetData>${cabecalho}${linhasXml}</sheetData>` + xml.slice(fim + '</sheetData>'.length)
  novo = novo.replace(/<dimension ref="[^"]*"\/>/, `<dimension ref="A1:J${linhas.length + 1}"/>`).replace(/<selection [^>]*\/>/, '<selection activeCell="A2" sqref="A2"/>')
  zip[caminho] = strToU8(novo)
  return zipSync(zip, { level: 6 })
}
