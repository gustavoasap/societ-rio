// Envio em lote: lê cada PDF/XML, identifica a empresa pelo CNPJ e mostra para conferir antes de salvar.
// Guias, relatórios de apuração e notas fiscais podem vir misturados: o tipo é reconhecido e pode ser trocado.
// O que não foi identificado fica em destaque para informar a empresa.
import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileText, Loader2, Trash2, Upload, X } from 'lucide-react'
import { Modal } from '../../components/ui'
import { BuscaCliente } from '../../components/BuscaCliente'
import { lerNumeroBR } from '../../lib/format'
import { expandirZips } from '../../administrativo/arquivosZip'
import { encerrarOcr } from '../../administrativo/ocr'
import { ehXmlDeNota, formatarCnpj, lerDocumento, lerXml, MODELOS_NOTA, nomeCompetencia, TRIBUTOS_SUGERIDOS, type EmpresaBase, type Leitura, type TipoDoc } from './leitura'
import { hashArquivo, LIMITE, salvarGuia, tamanhoArquivo, textoDoPdf, textoDoXml } from './dados'

type Estado = 'lendo' | 'pronto' | 'salvando' | 'salvo' | 'repetido' | 'erro'

interface Item {
  key: string
  arquivo: File
  estado: Estado
  msg: string
  hash: string
  cnpjs: string[]
  como: 'cnpj' | 'raiz' | 'nenhum' | 'manual'
  ambigua: boolean
  clienteId: string
  competencia: string
  compLida: boolean
  tipo: TipoDoc
  tributo: string
  vencimento: string
  valor: number | null
  numero: string
  emissao: string
  contraparte: string
}

const numBR = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

async function emParalelo<T>(lista: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0
  await Promise.all(
    Array.from({ length: Math.min(n, lista.length) }, async () => {
      while (i < lista.length) await fn(lista[i++])
    }),
  )
}

export function EnviarGuias({
  empresas,
  competenciaPadrao,
  tipoPadrao,
  onClose,
  onSalvou,
}: {
  empresas: EmpresaBase[]
  competenciaPadrao: string
  tipoPadrao: TipoDoc
  onClose: () => void
  onSalvou: () => void
}) {
  const [itens, setItens] = useState<Item[]>([])
  const [padrao, setPadrao] = useState(competenciaPadrao)
  const [avisos, setAvisos] = useState<string[]>([])
  const [arrastando, setArrastando] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [filtro, setFiltro] = useState<'todos' | 'pendentes'>('todos')
  const entrada = useRef<HTMLInputElement>(null)
  const padraoRef = useRef(padrao)
  useEffect(() => {
    padraoRef.current = padrao
  }, [padrao])
  const salvouAlgum = useRef(false)

  useEffect(() => () => void encerrarOcr(), [])

  const mudar = (key: string, p: Partial<Item>) => setItens((l) => l.map((x) => (x.key === key ? { ...x, ...p } : x)))

  async function adicionar(lista: File[]) {
    const { r, erros } = await expandirZips(lista, (n) => /\.(pdf|xml)$/i.test(n))
    const ignorados = lista.filter((f) => !/\.(pdf|xml|zip)$/i.test(f.name)).map((f) => `${f.name}: envie em PDF ou XML (ou .zip com eles).`)
    const grandes = r.filter((x) => x.arquivo.size > LIMITE)
    setAvisos((a) => [...a, ...erros, ...ignorados, ...grandes.map((x) => `${x.arquivo.name}: maior que 25 MB.`)])
    const novos: Item[] = r
      .filter((x) => x.arquivo.size <= LIMITE)
      .map(({ arquivo }) => ({
        key: crypto.randomUUID(),
        arquivo,
        estado: 'lendo',
        msg: '',
        hash: '',
        cnpjs: [],
        como: 'nenhum',
        ambigua: false,
        clienteId: '',
        competencia: padraoRef.current,
        compLida: false,
        tipo: /\.xml$/i.test(arquivo.name) ? 'nota' : tipoPadrao,
        tributo: '',
        vencimento: '',
        valor: null,
        numero: '',
        emissao: '',
        contraparte: '',
      }))
    setItens((l) => [...l, ...novos])
    await emParalelo(novos, 3, async (it) => {
      try {
        const buf = await it.arquivo.arrayBuffer()
        const hash = await hashArquivo(buf)
        let l: Leitura
        if (/\.xml$/i.test(it.arquivo.name)) {
          const xml = textoDoXml(buf)
          if (!ehXmlDeNota(xml)) throw new Error('não parece XML de NF-e, NFC-e, CT-e ou NFS-e')
          l = lerXml(xml, empresas)
        } else l = lerDocumento(await textoDoPdf(buf, (m) => mudar(it.key, { msg: m })), it.arquivo.name, empresas)
        mudar(it.key, {
          estado: 'pronto',
          msg: '',
          hash,
          cnpjs: l.cnpjs,
          como: l.como,
          ambigua: l.ambigua,
          clienteId: l.clienteId ?? '',
          competencia: l.competencia ?? padraoRef.current,
          compLida: !!l.competencia,
          tipo: l.tipo,
          tributo: l.tributo,
          vencimento: l.vencimento ?? '',
          valor: l.valor,
          numero: l.numero ?? '',
          emissao: l.emissao ?? '',
          contraparte: l.contraparte ?? '',
        })
      } catch (e) {
        // Sem leitura (PDF protegido/corrompido): ainda dá para informar tudo à mão
        const hash = await hashArquivo(await it.arquivo.arrayBuffer()).catch(() => '')
        mudar(it.key, { estado: hash ? 'pronto' : 'erro', hash, msg: `Não consegui ler o arquivo (${e instanceof Error ? e.message : String(e)}). Informe os dados.` })
      }
    })
  }

  const contagem = useMemo(() => {
    const ativos = itens.filter((i) => i.estado !== 'salvo' && i.estado !== 'repetido')
    return {
      lendo: itens.filter((i) => i.estado === 'lendo').length,
      prontos: ativos.filter((i) => i.estado === 'pronto' && i.clienteId && i.competencia).length,
      semEmpresa: ativos.filter((i) => i.estado !== 'lendo' && !i.clienteId).length,
      conferir: ativos.filter((i) => i.clienteId && (i.ambigua || i.como === 'raiz')).length,
      salvos: itens.filter((i) => i.estado === 'salvo').length,
      repetidos: itens.filter((i) => i.estado === 'repetido').length,
    }
  }, [itens])

  async function salvarTodos() {
    const fila = itens.filter((i) => (i.estado === 'pronto' || i.estado === 'erro') && i.hash && i.clienteId && /^\d{4}-\d{2}$/.test(i.competencia))
    if (!fila.length) return
    setSalvando(true)
    await emParalelo(fila, 4, async (it) => {
      mudar(it.key, { estado: 'salvando', msg: '' })
      try {
        const r = await salvarGuia(it.arquivo, {
          cliente_id: it.clienteId,
          competencia: it.competencia,
          tipo: it.tipo,
          tributo: it.tributo.trim(),
          vencimento: it.tipo === 'nota' ? null : it.vencimento || null,
          valor: it.valor,
          numero: it.tipo === 'nota' ? it.numero.trim() || null : null,
          emissao: it.tipo === 'nota' ? it.emissao || null : null,
          contraparte: it.tipo === 'nota' ? it.contraparte.trim() || null : null,
          cnpj_lido: it.cnpjs[0] ?? null,
          hash: it.hash,
        })
        if (r === 'ok') salvouAlgum.current = true
        mudar(it.key, { estado: r === 'ok' ? 'salvo' : 'repetido', msg: r === 'ok' ? '' : 'Este arquivo já estava salvo para esta empresa.' })
      } catch (e) {
        mudar(it.key, { estado: 'erro', msg: e instanceof Error ? e.message : String(e) })
      }
    })
    setSalvando(false)
    if (salvouAlgum.current) onSalvou()
  }

  function fechar() {
    const pendentes = itens.filter((i) => i.estado === 'pronto' || i.estado === 'lendo').length
    if (pendentes && !confirm(`${pendentes} arquivo(s) ainda não foram salvos. Fechar mesmo assim?`)) return
    onClose()
  }

  const nomeEmpresa = (id: string) => {
    const e = empresas.find((x) => x.id === id)
    return e ? `${String(e.codigo).padStart(3, '0')} - ${e.razao_social}` : ''
  }

  const visiveis = filtro === 'pendentes' ? itens.filter((i) => i.estado !== 'salvo' && i.estado !== 'repetido' && (!i.clienteId || i.ambigua || i.como === 'raiz' || i.estado === 'erro')) : itens

  return (
    <Modal
      title="Enviar guias, relatórios de apuração e notas fiscais"
      subtitulo="Selecione vários PDFs e XMLs (ou um .zip), de várias empresas: o portal lê o CNPJ de cada um, identifica a empresa, o tipo e a competência. Confira e salve."
      onClose={fechar}
      largura="max-w-[96rem]"
      footer={
        <>
          <span className="mr-auto self-center text-xs text-slate-500">
            {contagem.salvos > 0 && <b className="text-emerald-600">{contagem.salvos} salvo(s). </b>}
            {contagem.repetidos > 0 && <span>{contagem.repetidos} já estavam salvos. </span>}
            {contagem.semEmpresa > 0 && <b className="text-rose-600">{contagem.semEmpresa} sem empresa (informe para salvar). </b>}
          </span>
          <button className="btn-secondary btn-sm" onClick={fechar}>
            Fechar
          </button>
          <button className="btn-primary btn-sm" disabled={salvando || contagem.lendo > 0 || !contagem.prontos} onClick={salvarTodos}>
            {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            Salvar {contagem.prontos || ''} arquivo(s)
          </button>
        </>
      }
    >
      <div
        className={`flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center transition ${arrastando ? 'border-brand-500 bg-brand-50' : 'border-slate-300 bg-white'}`}
        onDragOver={(e) => {
          e.preventDefault()
          setArrastando(true)
        }}
        onDragLeave={() => setArrastando(false)}
        onDrop={(e) => {
          e.preventDefault()
          setArrastando(false)
          adicionar([...e.dataTransfer.files])
        }}
      >
        <Upload className="h-8 w-8 text-slate-300" />
        <p className="text-sm text-slate-600">Arraste aqui os PDFs e XMLs (guias, relatórios de apuração e notas fiscais emitidas, de várias empresas ao mesmo tempo)</p>
        <button className="btn-secondary btn-sm" onClick={() => entrada.current?.click()}>
          <FileText className="h-4 w-4" /> Escolher arquivos
        </button>
        <input
          ref={entrada}
          type="file"
          multiple
          accept=".pdf,.xml,.zip,application/pdf,application/xml,text/xml,application/zip"
          className="hidden"
          onChange={(e) => {
            adicionar([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
        <label className="mt-1 flex items-center gap-2 text-xs text-slate-500">
          Competência quando o documento não informar:
          <CampoCompetencia valor={padrao} onChange={setPadrao} pequeno />
        </label>
      </div>

      {avisos.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl bg-amber-50 px-4 py-3 text-xs text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex-1 whitespace-pre-line">{avisos.join('\n')}</div>
          <button className="icon-btn" onClick={() => setAvisos([])} title="Limpar avisos">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {itens.length > 0 && (
        <div className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3 text-xs">
            <b className="text-slate-700">{itens.length} arquivo(s)</b>
            {contagem.lendo > 0 && (
              <span className="flex items-center gap-1 text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> lendo {contagem.lendo}...
              </span>
            )}
            <span className="text-emerald-600">{contagem.prontos} pronto(s) para salvar</span>
            {contagem.semEmpresa > 0 && <span className="font-semibold text-rose-600">{contagem.semEmpresa} sem empresa identificada</span>}
            {contagem.conferir > 0 && <span className="font-semibold text-amber-600">{contagem.conferir} para conferir</span>}
            <div className="ml-auto flex gap-1">
              {(['todos', 'pendentes'] as const).map((f) => (
                <button key={f} className={`btn btn-sm ${filtro === f ? 'bg-brand-50 text-brand-700' : 'text-slate-500 hover:bg-slate-100'}`} onClick={() => setFiltro(f)}>
                  {f === 'todos' ? 'Todos' : 'Só os que precisam de atenção'}
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-[0.68rem] font-semibold tracking-wide text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-2">Arquivo</th>
                  <th className="min-w-[18rem] px-2 py-2">Empresa</th>
                  <th className="px-2 py-2">Competência</th>
                  <th className="px-2 py-2">Tipo</th>
                  <th className="px-2 py-2">Tributo / modelo</th>
                  <th className="px-2 py-2">Nº da nota</th>
                  <th className="px-2 py-2">Vencimento / emissão</th>
                  <th className="px-2 py-2 text-right">Valor</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {visiveis.map((it) => {
                  const travado = it.estado === 'lendo' || it.estado === 'salvando' || it.estado === 'salvo' || it.estado === 'repetido'
                  const semEmpresa = it.estado !== 'lendo' && !it.clienteId
                  const conferir = !!it.clienteId && (it.ambigua || it.como === 'raiz')
                  return (
                    <tr key={it.key} className={`border-t border-slate-100 align-top ${semEmpresa ? 'bg-rose-50/60' : conferir ? 'bg-amber-50/50' : it.estado === 'salvo' ? 'bg-emerald-50/40' : ''}`}>
                      <td className="max-w-[18rem] px-4 py-2">
                        <div className="flex items-center gap-1.5 font-medium break-all text-slate-800">
                          <FileText className="h-4 w-4 shrink-0 text-slate-400" /> {it.arquivo.name}
                        </div>
                        <div className="mt-0.5 text-[0.7rem] text-slate-400">
                          {tamanhoArquivo(it.arquivo.size)}
                          {it.cnpjs.length > 0 && <> · CNPJ lido: {it.cnpjs.slice(0, 3).map(formatarCnpj).join(', ')}</>}
                        </div>
                        {it.estado === 'lendo' && (
                          <div className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" /> {it.msg || 'lendo...'}
                          </div>
                        )}
                        {it.estado === 'salvando' && (
                          <div className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" /> salvando...
                          </div>
                        )}
                        {it.estado === 'salvo' && (
                          <div className="mt-1 flex items-center gap-1 text-xs font-semibold text-emerald-600">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Salvo em {nomeEmpresa(it.clienteId)} · {nomeCompetencia(it.competencia)}
                          </div>
                        )}
                        {(it.estado === 'repetido' || it.estado === 'erro' || (it.estado === 'pronto' && it.msg)) && <div className={`mt-1 text-xs ${it.estado === 'repetido' ? 'text-slate-500' : 'text-rose-600'}`}>{it.msg}</div>}
                      </td>
                      <td className="px-2 py-2">
                        {it.estado === 'lendo' ? (
                          <span className="text-xs text-slate-400">—</span>
                        ) : (
                          <>
                            <div className={travado ? 'pointer-events-none opacity-70' : ''}>
                              <BuscaCliente itens={empresas} value={it.clienteId} onChange={(id) => mudar(it.key, { clienteId: id, como: 'manual', ambigua: false })} placeholder="Informe a empresa" />
                            </div>
                            {semEmpresa && <div className="mt-1 text-xs font-semibold text-rose-600">{it.cnpjs.length ? 'CNPJ lido não está na Base de Clientes.' : 'Nenhum CNPJ encontrado no documento.'} Informe a empresa.</div>}
                            {it.clienteId && it.ambigua && <div className="mt-1 text-xs font-semibold text-amber-600">Mais de uma empresa da base aparece no documento: confira.</div>}
                            {it.clienteId && !it.ambigua && it.como === 'raiz' && <div className="mt-1 text-xs font-semibold text-amber-600">Achada pela raiz do CNPJ (filial fora da base): confira.</div>}
                          </>
                        )}
                      </td>
                      <td className="px-2 py-2">
                        <CampoCompetencia valor={it.competencia} disabled={travado} onChange={(c) => mudar(it.key, { competencia: c, compLida: true })} />
                        {!travado && !it.compLida && <div className="mt-1 text-[0.7rem] text-amber-600">não lida no documento</div>}
                      </td>
                      <td className="px-2 py-2">
                        <select
                          className="input h-9 w-40 py-1 text-sm"
                          disabled={travado}
                          value={it.tipo}
                          onChange={(e) => {
                            const tipo = e.target.value as TipoDoc
                            // virou nota: modelo no lugar do tributo
                            mudar(it.key, { tipo, tributo: tipo === 'nota' && !MODELOS_NOTA.includes(it.tributo) ? 'NF-e' : tipo !== 'nota' && MODELOS_NOTA.includes(it.tributo) ? '' : it.tributo })
                          }}
                        >
                          <option value="guia">Guia</option>
                          <option value="relatorio">Relatório de apuração</option>
                          <option value="nota">Nota fiscal emitida</option>
                        </select>
                      </td>
                      <td className="px-2 py-2">
                        <input
                          className="input h-9 w-44 py-1 text-sm"
                          list={it.tipo === 'nota' ? 'guias-modelos' : 'guias-tributos'}
                          disabled={travado}
                          value={it.tributo}
                          placeholder={it.tipo === 'nota' ? 'NF-e, NFS-e...' : 'Ex.: DAS, ICMS'}
                          onChange={(e) => mudar(it.key, { tributo: e.target.value })}
                        />
                        {it.tipo === 'nota' && it.contraparte && <div className="mt-1 max-w-[11rem] truncate text-[0.7rem] text-slate-500" title={it.contraparte}>{it.contraparte}</div>}
                      </td>
                      <td className="px-2 py-2">
                        {it.tipo === 'nota' ? <input className="input h-9 w-24 py-1 text-sm" disabled={travado} value={it.numero} onChange={(e) => mudar(it.key, { numero: e.target.value })} /> : <span className="text-xs text-slate-300">—</span>}
                      </td>
                      <td className="px-2 py-2">
                        {it.tipo === 'nota' ? (
                          <input
                            type="date"
                            className="input h-9 w-36 py-1 text-sm"
                            title="Data de emissão"
                            disabled={travado}
                            value={it.emissao}
                            onChange={(e) => mudar(it.key, { emissao: e.target.value, ...(e.target.value ? { competencia: e.target.value.slice(0, 7), compLida: true } : {}) })}
                          />
                        ) : (
                          <input type="date" className="input h-9 w-36 py-1 text-sm" title="Vencimento" disabled={travado} value={it.vencimento} onChange={(e) => mudar(it.key, { vencimento: e.target.value })} />
                        )}
                      </td>
                      <td className="px-2 py-2 text-right">
                        <CampoValor valor={it.valor} disabled={travado} onChange={(v) => mudar(it.key, { valor: v })} />
                      </td>
                      <td className="px-3 py-2 text-right">
                        {!travado && (
                          <button className="icon-btn text-rose-600" title="Tirar da lista" onClick={() => setItens((l) => l.filter((x) => x.key !== it.key))}>
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
                {!visiveis.length && (
                  <tr>
                    <td colSpan={9} className="px-4 py-6 text-center text-sm text-slate-500">
                      Nenhum arquivo precisa de atenção.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <datalist id="guias-tributos">
            {TRIBUTOS_SUGERIDOS.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <datalist id="guias-modelos">
            {MODELOS_NOTA.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </div>
      )}
    </Modal>
  )
}

export function CampoValor({ valor, onChange, disabled }: { valor: number | null; onChange: (v: number | null) => void; disabled?: boolean }) {
  const [texto, setTexto] = useState<string | null>(null)
  return (
    <input
      className="input h-9 w-32 py-1 text-right text-sm tabular-nums"
      inputMode="decimal"
      disabled={disabled}
      placeholder="—"
      value={texto ?? (valor === null ? '' : numBR(valor))}
      onFocus={() => setTexto(valor === null ? '' : numBR(valor))}
      onChange={(e) => setTexto(e.target.value)}
      onBlur={() => {
        if (texto !== null) onChange(texto.trim() === '' ? null : (lerNumeroBR(texto) ?? valor))
        setTexto(null)
      }}
    />
  )
}

const NOMES_MES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']

/** Competência (AAAA-MM) escolhida em duas listas, mês e ano, como na Conciliação de Fornecedores. */
export function CampoCompetencia({ valor, onChange, disabled, pequeno }: { valor: string; onChange: (c: string) => void; disabled?: boolean; pequeno?: boolean }) {
  const [a, m] = /^\d{4}-\d{2}$/.test(valor) ? valor.split('-').map(Number) : [new Date().getFullYear(), new Date().getMonth() + 1]
  const atual = new Date().getFullYear()
  const anos = [...new Set([a, ...Array.from({ length: 8 }, (_, i) => atual + 1 - i)])].sort((x, y) => y - x)
  const cls = `input w-auto cursor-pointer ${pequeno ? 'h-8 py-1 text-xs' : 'h-9 py-1 text-sm'}`
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    <span className="inline-flex gap-1">
      <select className={cls} disabled={disabled} value={m} onChange={(e) => onChange(`${a}-${pad(Number(e.target.value))}`)} aria-label="Mês">
        {NOMES_MES.map((n, i) => (
          <option key={n} value={i + 1}>
            {n}
          </option>
        ))}
      </select>
      <select className={cls} disabled={disabled} value={a} onChange={(e) => onChange(`${e.target.value}-${pad(m)}`)} aria-label="Ano">
        {anos.map((x) => (
          <option key={x} value={x}>
            {x}
          </option>
        ))}
      </select>
    </span>
  )
}
