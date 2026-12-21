// Arquivo de importação de lançamentos simples (layout do sistema contábil):
// aba "Lancamentos", colunas Data | Conta | Valor | Debito | Credito | Historico | SCP | Departamento | Documento | CNPJ.
// Cabeçalhos exatamente assim (sem espaços nem acentos). "Conta" é o complemento do histórico; Debito, Credito e
// Historico são códigos (reduzido da conta e código do histórico padrão). As colunas Documento e CNPJ vão sempre vazias (o nº da NF já vai no complemento).
import { strToU8, zipSync } from 'fflate'
import { CABECALHO_EXPORTACAO, type LinhaExportacao } from './lancamentos'

const esc = (s: string) =>
  s
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const letra = (i: number) => String.fromCharCode(65 + i)

function serial(iso: string) {
  const [a, m, d] = iso.split('-').map(Number)
  return (Date.UTC(a, m - 1, d) - Date.UTC(1899, 11, 30)) / 86_400_000
}

// estilos: 0 normal · 1 cabeçalho (negrito) · 2 data dd/mm/aaaa · 3 número 0,00
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="4">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`

function cel(ref: string, v: string | number | null, estilo = 0) {
  if (v === null || v === '') return ''
  if (typeof v === 'number') return `<c r="${ref}"${estilo ? ` s="${estilo}"` : ''}><v>${v}</v></c>`
  return `<c r="${ref}" t="inlineStr"${estilo ? ` s="${estilo}"` : ''}><is><t xml:space="preserve">${esc(v)}</t></is></c>`
}

/** Código numérico vai como número (como no modelo); com letras ou pontos, como texto. */
const codigo = (s: string) => (/^\d{1,15}$/.test(s.trim()) ? Number(s.trim()) : s.trim())

export function gerarArquivoLancamentos(linhas: LinhaExportacao[]) {
  const cab = `<row r="1">${CABECALHO_EXPORTACAO.map((t, i) => cel(`${letra(i)}1`, t, 1)).join('')}</row>`
  const corpo = linhas
    .map((l, k) => {
      const r = k + 2
      const vals: [string | number | null, number][] = [
        [serial(l.data), 2],
        [l.complemento, 0],
        [Math.round(l.valor * 100) / 100, 3],
        [codigo(l.debito), 0],
        [codigo(l.credito), 0],
        [codigo(l.historico), 0],
        [null, 0],
        [null, 0],
        [null, 0], // Documento: sempre vazio
        [null, 0], // CNPJ: sempre vazio, em qualquer empresa
      ]
      return `<row r="${r}">${vals.map(([v, s], i) => cel(`${letra(i)}${r}`, v, s)).join('')}</row>`
    })
    .join('')
  const larguras = [12, 60, 14, 10, 10, 11, 8, 14, 14, 18]
  const folha = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<dimension ref="A1:J${linhas.length + 1}"/>
<sheetViews><sheetView workbookViewId="0" tabSelected="1"/></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${larguras.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>
<sheetData>${cab}${corpo}</sheetData>
</worksheet>`
  return zipSync(
    {
      '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`),
      '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
      'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Lancamentos" sheetId="1" r:id="rId1"/></sheets></workbook>`),
      'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
      'xl/styles.xml': strToU8(STYLES),
      'xl/worksheets/sheet1.xml': strToU8(folha),
    },
    { level: 6 },
  )
}
