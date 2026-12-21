// Movimentação Bancária (cliente), lado do escritório: o que foi perguntado em um link e o que o cliente respondeu.
import { useEffect, useState } from 'react'
import { Download, FileText, Loader2 } from 'lucide-react'
import { Modal } from '../../components/ui'
import { baixarArquivo, gerarXlsxAbas, TIPO_XLSX } from '../../lib/planilha'
import { AnexosDoItem } from './AnexosEscritorio'
import { baixarAnexo, carregarRespostasDoLink, marcarVisto, tamanhoArquivo, textoPeriodo, type LinkCliente, type RespostasDoLink } from './links'

type Filtro = 'todas' | 'respondidas' | 'sem'

const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const diaIso = (s: string | null) => (s ? s.slice(0, 10).split('-').reverse().join('/') : '—')
const quando = (s: string | null) => (s ? new Date(s).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '')

function Resposta({ texto, em }: { texto: string; em: string | null }) {
  if (!texto.trim()) return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Aguardando resposta</span>
  return (
    <div className="rounded-lg bg-sky-50 px-2 py-1 text-sm whitespace-pre-wrap text-sky-900 ring-1 ring-sky-100">
      {texto}
      {em && <div className="mt-0.5 text-[11px] text-sky-700/70">respondido em {quando(em)}</div>}
    </div>
  )
}

export function RespostasLink({ link, onClose }: { link: LinkCliente; onClose: () => void }) {
  const [dados, setDados] = useState<RespostasDoLink | null>(null)
  const [erro, setErro] = useState('')
  const [filtro, setFiltro] = useState<Filtro>('todas')

  useEffect(() => {
    carregarRespostasDoLink(link)
      .then(setDados)
      .catch((e) => setErro(e instanceof Error ? e.message : String(e)))
    marcarVisto(link.cliente_id).catch(() => {})
  }, [link])

  const passa = (resposta: string) => filtro === 'todas' || (filtro === 'respondidas') === !!resposta.trim()
  const movs = (dados?.movs ?? []).filter((m) => passa(m.resposta))
  const notas = (dados?.notas ?? []).filter((n) => passa(n.resposta))
  const anexosDe = (campo: 'movimento_id' | 'nota_id', id: string) => (dados?.anexos ?? []).filter((a) => a[campo] === id)
  const gerais = (dados?.anexos ?? []).filter((a) => !a.movimento_id && !a.nota_id)

  const total = (dados?.movs.length ?? 0) + (dados?.notas.length ?? 0)
  const respondidas = (dados?.movs.filter((m) => m.resposta.trim()).length ?? 0) + (dados?.notas.filter((n) => n.resposta.trim()).length ?? 0)
  const empresa = link.adm_clientes ? `${String(link.adm_clientes.codigo).padStart(3, '0')} - ${link.adm_clientes.razao_social}` : ''

  function exportar() {
    if (!dados) return
    const nomesAnexos = (campo: 'movimento_id' | 'nota_id', id: string) =>
      anexosDe(campo, id)
        .map((a) => a.nome)
        .join(', ')
    const arq = gerarXlsxAbas([
      {
        aba: 'Movimentos',
        colunas: [
          { titulo: 'Data', tipo: 'data' },
          { titulo: 'Conta bancária', largura: 24 },
          { titulo: 'Descrição no extrato', largura: 50 },
          { titulo: 'Entrada', tipo: 'moeda' },
          { titulo: 'Saída', tipo: 'moeda' },
          { titulo: 'Pergunta do escritório', largura: 50 },
          { titulo: 'Resposta do cliente', largura: 60 },
          { titulo: 'Respondido em', largura: 18 },
          { titulo: 'Anexos', largura: 30 },
        ],
        linhas: dados.movs.map((m) => [
          m.data,
          dados.contas.get(m.conta_bancaria_id) ?? '',
          m.descricao,
          m.natureza === 'C' ? m.valor : null,
          m.natureza === 'D' ? m.valor : null,
          m.pergunta,
          m.resposta,
          quando(m.resposta_em),
          nomesAnexos('movimento_id', m.id),
        ]),
      },
      {
        aba: 'Notas de fornecedores',
        colunas: [
          { titulo: 'Fornecedor', largura: 40 },
          { titulo: 'NF', largura: 12 },
          { titulo: 'Data', tipo: 'data' },
          { titulo: 'Valor da nota', tipo: 'moeda' },
          { titulo: 'Em aberto', tipo: 'moeda' },
          { titulo: 'Observação do escritório', largura: 50 },
          { titulo: 'Resposta do cliente', largura: 60 },
          { titulo: 'Respondido em', largura: 18 },
          { titulo: 'Anexos', largura: 30 },
        ],
        linhas: dados.notas.map((n) => [n.fornecedor, n.nf, n.data, n.valor, n.aberto, n.pergunta, n.resposta, quando(n.resposta_em), nomesAnexos('nota_id', n.id)]),
      },
    ])
    baixarArquivo(`Respostas ${link.adm_clientes?.razao_social ?? 'cliente'}.xlsx`, arq, TIPO_XLSX)
  }

  return (
    <Modal
      title={`Respostas — ${empresa}`}
      subtitulo={`Link gerado em ${quando(link.created_at)} · ${textoPeriodo(link.ini, link.fim) || 'todos os períodos'}${dados ? ` · ${respondidas} de ${total} respondida(s)` : ''}`}
      onClose={onClose}
      largura="max-w-6xl"
    >
      {erro && <div className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{erro}</div>}
      {!dados ? (
        !erro && (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando…
          </div>
        )
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1 rounded-xl bg-slate-100 p-1 text-sm">
              {(
                [
                  ['todas', 'Todas'],
                  ['respondidas', 'Respondidas'],
                  ['sem', 'Sem resposta'],
                ] as const
              ).map(([f, t]) => (
                <button key={f} className={`cursor-pointer rounded-lg px-3 py-1 ${filtro === f ? 'bg-white font-semibold text-slate-800 shadow-sm' : 'text-slate-600'}`} onClick={() => setFiltro(f)}>
                  {t}
                </button>
              ))}
            </div>
            <button className="btn-secondary inline-flex items-center gap-1.5" onClick={exportar} disabled={!total}>
              <Download className="h-4 w-4" /> Exportar Excel
            </button>
          </div>

          <section>
            <h3 className="mb-2 text-sm font-bold text-slate-700">Movimentos bancários ({movs.length})</h3>
            {!movs.length ? (
              <div className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500">Nada aqui.</div>
            ) : (
              <div className="overflow-x-auto rounded-xl ring-1 ring-slate-200">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Data</th>
                      <th className="px-3 py-2">Movimento</th>
                      <th className="px-3 py-2 text-right">Valor</th>
                      <th className="px-3 py-2">Pergunta do escritório</th>
                      <th className="px-3 py-2">Resposta do cliente</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movs.map((m) => (
                      <tr key={m.id} className="border-t border-slate-100 align-top">
                        <td className="px-3 py-2 whitespace-nowrap">{diaIso(m.data)}</td>
                        <td className="px-3 py-2">
                          <div className="text-slate-800">{m.descricao}</div>
                          <div className="text-xs text-slate-400">{dados.contas.get(m.conta_bancaria_id)}</div>
                        </td>
                        <td className={`px-3 py-2 text-right whitespace-nowrap tabular-nums ${m.natureza === 'C' ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {m.natureza === 'D' ? '-' : ''}
                          {moeda(m.valor)}
                        </td>
                        <td className="px-3 py-2 whitespace-pre-wrap text-slate-700">{m.pergunta || <span className="text-xs text-slate-400">(sem pergunta — o cliente informou por conta própria)</span>}</td>
                        <td className="min-w-64 px-3 py-2">
                          <Resposta texto={m.resposta} em={m.resposta_em} />
                          <AnexosDoItem lista={anexosDe('movimento_id', m.id)} onErro={setErro} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section>
            <h3 className="mb-2 text-sm font-bold text-slate-700">Notas de fornecedores ({notas.length})</h3>
            {!notas.length ? (
              <div className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500">Nada aqui.</div>
            ) : (
              <div className="overflow-x-auto rounded-xl ring-1 ring-slate-200">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Fornecedor / NF</th>
                      <th className="px-3 py-2 text-right">Valor</th>
                      <th className="px-3 py-2 text-right">Em aberto</th>
                      <th className="px-3 py-2">Observação do escritório</th>
                      <th className="px-3 py-2">Resposta do cliente</th>
                    </tr>
                  </thead>
                  <tbody>
                    {notas.map((n) => (
                      <tr key={n.id} className="border-t border-slate-100 align-top">
                        <td className="px-3 py-2">
                          <div className="text-slate-800">{n.fornecedor}</div>
                          <div className="text-xs text-slate-400">
                            NF {n.nf || '—'} · {diaIso(n.data)}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{moeda(n.valor)}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{moeda(n.aberto)}</td>
                        <td className="px-3 py-2 whitespace-pre-wrap text-slate-700">{n.pergunta || <span className="text-xs text-slate-400">(sem observação)</span>}</td>
                        <td className="min-w-64 px-3 py-2">
                          <Resposta texto={n.resposta} em={n.resposta_em} />
                          <AnexosDoItem lista={anexosDe('nota_id', n.id)} onErro={setErro} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {gerais.length > 0 && (
            <section>
              <h3 className="mb-2 text-sm font-bold text-slate-700">Documentos enviados pelo cliente ({gerais.length})</h3>
              <div className="flex flex-wrap gap-2">
                {gerais.map((a) => (
                  <button
                    key={a.id}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-violet-50 px-3 py-1.5 text-sm text-violet-800 ring-1 ring-violet-100 hover:bg-violet-100"
                    onClick={() => baixarAnexo(a).catch((e) => setErro(e instanceof Error ? e.message : String(e)))}
                    title={`Enviado em ${quando(a.created_at)}`}
                  >
                    <FileText className="h-4 w-4" /> {a.nome} <span className="text-xs text-violet-500">({tamanhoArquivo(a.tamanho)})</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </Modal>
  )
}
