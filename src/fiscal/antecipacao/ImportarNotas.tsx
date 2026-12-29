// Importação das NF-e de compra (XML, PDF do DANFE ou .zip) para a apuração do mês, conferindo o CNPJ do
// destinatário com a empresa selecionada.
import { useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileUp, Loader2, X } from 'lucide-react'
import { fmtNcm, type Item } from './calculo'
import { mesAno } from './exportar'
import { conferirEmpresa, lerArquivosNota, type Conferencia, type NotaLida } from './nota'

const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const fmtCnpj = (c: string) => (c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : c)

interface Linha {
  nota: NotaLida
  conf: Conferencia
  repetida: boolean
  outroMes: boolean
  marcada: boolean
}

export function BotaoImportarNotas({
  cnpjEmpresa,
  competencia,
  itensDoMes,
  onImportar,
}: {
  cnpjEmpresa: string | null
  competencia: string
  itensDoMes: Item[]
  onImportar: (itens: Item[]) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [lendo, setLendo] = useState(false)
  const [linhas, setLinhas] = useState<Linha[] | null>(null)
  const [erros, setErros] = useState<string[]>([])

  async function ler(arquivos: File[]) {
    if (!arquivos.length) return
    setLendo(true)
    const { notas, erros } = await lerArquivosNota(arquivos)
    setLendo(false)
    const jaTem = new Set(itensDoMes.map((i) => i.nf.trim()).filter(Boolean))
    setErros(erros)
    setLinhas(
      notas.map((nota) => {
        const conf = conferirEmpresa(nota, cnpjEmpresa)
        const repetida = jaTem.has(nota.nf)
        const outroMes = !!nota.emissao && nota.emissao.slice(0, 7) !== competencia
        return { nota, conf, repetida, outroMes, marcada: !repetida && nota.itens.length > 0 && (conf.situacao === 'ok' || conf.situacao === 'filial' || conf.situacao === 'sem') }
      }),
    )
  }

  function importar() {
    if (!linhas) return
    onImportar(linhas.filter((l) => l.marcada).flatMap((l) => l.nota.itens.map((i) => ({ ...i, id: crypto.randomUUID() }))))
    setLinhas(null)
  }

  const marcadas = linhas?.filter((l) => l.marcada) ?? []
  return (
    <>
      <button className="btn-secondary btn-sm" onClick={() => input.current?.click()} disabled={lendo} title="XML ou PDF (DANFE) das notas de compra; pode ser vários arquivos ou um .zip">
        {lendo ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />} Importar NF (XML ou PDF)
      </button>
      <input
        ref={input}
        type="file"
        multiple
        accept=".xml,.pdf,.zip"
        className="hidden"
        onChange={(e) => {
          ler([...(e.target.files ?? [])])
          e.target.value = ''
        }}
      />
      {linhas && (
        <div className="animar-fundo fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={() => setLinhas(null)}>
          <div className="animar-modal flex max-h-[88vh] w-full max-w-4xl flex-col rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold text-slate-800">Importar notas fiscais — {mesAno(competencia)}</h3>
              <button className="icon-btn ml-auto" onClick={() => setLinhas(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-sm text-slate-600">
              Confira o destinatário de cada nota. Vêm NF, Estados, NCM, produto, valor unitário, quantidade e alíquota interestadual; a alíquota interna é preenchida pela memória
              (mesmo Estado e NCM). Informe ST e MVA quando houver.
            </p>
            <div className="mt-3 space-y-2 overflow-y-auto">
              {erros.map((e) => (
                <p key={e} className="flex items-start gap-1.5 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {e}
                </p>
              ))}
              {!linhas.length && !erros.length && <p className="text-sm text-slate-500">Nenhuma nota encontrada nos arquivos.</p>}
              {linhas.map((l, k) => {
                const ok = l.conf.situacao === 'ok' || l.conf.situacao === 'filial'
                const total = l.nota.itens.reduce((t, i) => t + (i.valorUnit ?? 0) * (i.quantidade ?? 0), 0)
                return (
                  <label key={`${l.nota.chave}${k}`} className={`block cursor-pointer rounded-xl p-3 ring-1 ${l.marcada ? 'bg-brand-50/50 ring-brand-300' : 'bg-white ring-slate-200'}`}>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                      <input type="checkbox" checked={l.marcada} onChange={(e) => setLinhas((ls) => ls?.map((x, j) => (j === k ? { ...x, marcada: e.target.checked } : x)) ?? ls)} />
                      <b>NF {l.nota.nf || '—'}</b>
                      <span className="text-slate-600">
                        {l.nota.ufOrigem || '?'} → {l.nota.ufDestino || '?'}
                      </span>
                      <span className="text-slate-600">{l.nota.emitNome || (l.nota.emitCnpj ? `Emitente ${fmtCnpj(l.nota.emitCnpj)}` : '')}</span>
                      <span className="text-slate-600">
                        {l.nota.itens.length} item(ns) · {moeda(total)}
                      </span>
                      <span className="text-xs text-slate-400">
                        {l.nota.arquivo} ({l.nota.origem.toUpperCase()})
                      </span>
                    </div>
                    <p className={`mt-1 flex items-center gap-1.5 text-xs ${ok ? 'text-emerald-700' : l.conf.situacao === 'sem' ? 'text-amber-700' : 'font-semibold text-rose-600'}`}>
                      {ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                      {l.conf.texto}
                      {l.conf.situacao !== 'outra' && l.nota.destCnpj && ` Destinatário: ${fmtCnpj(l.nota.destCnpj)}.`}
                    </p>
                    {l.repetida && <p className="mt-0.5 text-xs font-semibold text-amber-700">A NF {l.nota.nf} já está lançada neste mês.</p>}
                    {l.outroMes && <p className="mt-0.5 text-xs text-amber-700">Emitida em {l.nota.emissao.split('-').reverse().join('/')} (outro mês). Confira a competência da entrada.</p>}
                    {l.nota.avisos.map((a) => (
                      <p key={a} className="mt-0.5 text-xs text-amber-700">
                        {a}
                      </p>
                    ))}
                    {l.nota.itens.length > 0 && (
                      <ul className="mt-1.5 space-y-0.5 text-xs text-slate-600">
                        {l.nota.itens.slice(0, 6).map((i) => (
                          <li key={i.id}>
                            {fmtNcm(i.ncm)} · {i.produto} · {i.quantidade ?? '—'} × {i.valorUnit === null ? '—' : moeda(i.valorUnit)} · inter. {i.aliqInter === null ? '—' : `${Math.round(i.aliqInter * 100)}%`}
                          </li>
                        ))}
                        {l.nota.itens.length > 6 && <li>... e mais {l.nota.itens.length - 6} item(ns)</li>}
                      </ul>
                    )}
                  </label>
                )
              })}
            </div>
            <div className="mt-4 flex items-center justify-end gap-2">
              <span className="mr-auto text-sm text-slate-600">
                {marcadas.length} nota(s), {marcadas.reduce((t, l) => t + l.nota.itens.length, 0)} item(ns) selecionados
              </span>
              <button className="btn-secondary btn-sm" onClick={() => setLinhas(null)}>
                Cancelar
              </button>
              <button className="btn-primary btn-sm" disabled={!marcadas.length} onClick={importar}>
                Importar selecionadas
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
