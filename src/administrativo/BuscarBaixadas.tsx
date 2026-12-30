import { useRef, useState } from 'react'
import { ArchiveX, Square, Undo2 } from 'lucide-react'
import { consultarSerpro } from '../lib/cnpjSerpro'
import { consultarCnpj } from '../lib/cnpj'
import { formatarData } from '../lib/format'
import { Modal } from '../components/ui'
import { inativarPorBaixa } from './acoes'
import { pausa } from './AtualizarTodas'
import { avaliarBaixa, entraNaBusca } from './baixadas'
import type { Cliente } from './tipos'

interface Baixada {
  cliente: Cliente
  data: string
  desfazer: () => Promise<string | null>
  desfeito?: boolean
}
interface Aviso {
  cliente: Cliente
  texto: string
}

/** Consulta a situação de cada CNPJ na Receita e passa as empresas baixadas para Inativos com a data da baixa. */
export function BuscarBaixadas({ clientes, onClose, onFeito }: { clientes: Cliente[]; onClose: () => void; onFeito: () => void }) {
  const [usarSerpro, setUsarSerpro] = useState(false)
  const [rodando, setRodando] = useState(false)
  const [atual, setAtual] = useState<string | null>(null)
  // Lista fixada ao iniciar: a base é recarregada durante o uso da janela
  const [total, setTotal] = useState(0)
  const [feitos, setFeitos] = useState(0)
  const [baixadas, setBaixadas] = useState<Baixada[]>([])
  const [avisos, setAvisos] = useState<Aviso[]>([])
  const [desfazendo, setDesfazendo] = useState<string | null>(null)
  const ctrl = useRef<AbortController | null>(null)

  const alvo = clientes.filter(entraNaBusca)
  const semCnpj = clientes.filter((c) => c.status !== 'encerrado' && (c.cnpj ?? '').length !== 14).length
  const inativosSemData = alvo.filter((c) => c.status === 'encerrado').length

  async function iniciar() {
    const c = new AbortController()
    ctrl.current = c
    setRodando(true)
    setTotal(alvo.length)
    setFeitos(0)
    setBaixadas([])
    setAvisos([])
    for (const cli of alvo) {
      if (c.signal.aborted) break
      setAtual(cli.razao_social)
      const avisar = (texto: string) => setAvisos((l) => [...l, { cliente: cli, texto }])
      try {
        const r = avaliarBaixa(await consultarCnpj(cli.cnpj!, c.signal, { emLote: true, serpro: usarSerpro ? consultarSerpro : undefined }))
        if (c.signal.aborted) break
        if (r.tipo === 'baixada') {
          const { erro, desfazer } = await inativarPorBaixa(cli, r.data)
          if (erro) avisar(`Baixada em ${formatarData(r.data)}, mas houve erro ao gravar: ${erro}`)
          else setBaixadas((l) => [...l, { cliente: cli, data: r.data, desfazer }])
        } else if (r.tipo === 'sem_data') avisar('Baixada na Receita, mas a consulta não trouxe a data. Não foi alterada: encerre pelo cadastro.')
        else if (!r.situacao) avisar('A consulta não informou a situação cadastral.')
        else if (r.situacao !== 'ATIVA') avisar(`Situação na Receita: ${r.situacao}. Não é baixa, então não foi alterada.`)
      } catch (e) {
        if (c.signal.aborted) break
        avisar(e instanceof Error ? e.message : String(e))
      }
      setFeitos((n) => n + 1)
      // Intervalo entre consultas para não ser bloqueado pelas fontes públicas
      await pausa(350, c.signal)
    }
    setRodando(false)
    setAtual(null)
    onFeito()
  }

  async function desfazer(b: Baixada) {
    setDesfazendo(b.cliente.id)
    const erro = await b.desfazer()
    setDesfazendo(null)
    if (erro) return setAvisos((l) => [...l, { cliente: b.cliente, texto: `Não foi possível desfazer: ${erro}` }])
    setBaixadas((l) => l.map((x) => (x.cliente.id === b.cliente.id ? { ...x, desfeito: true } : x)))
    onFeito()
  }

  const pct = total ? Math.round((feitos / total) * 100) : 0
  const iniciou = rodando || total > 0
  const cod = (c: Cliente) => String(c.codigo).padStart(3, '0')

  return (
    <Modal
      title="Buscar empresas baixadas"
      subtitulo="Consulta a Receita Federal e passa as baixadas para Inativos, com a data da baixa"
      onClose={() => {
        ctrl.current?.abort()
        onClose()
      }}
      largura="max-w-3xl"
      footer={
        rodando ? (
          <button className="btn-secondary" onClick={() => ctrl.current?.abort()}>
            <Square className="h-4 w-4" />
            Parar
          </button>
        ) : (
          <>
            <button className="btn-secondary" onClick={onClose}>
              Fechar
            </button>
            <button className="btn-primary" onClick={iniciar} disabled={!alvo.length || !!desfazendo}>
              <ArchiveX className="h-4 w-4" />
              {iniciou ? 'Buscar de novo' : `Buscar em ${alvo.length} empresa(s)`}
            </button>
          </>
        )
      }
    >
      <div className="space-y-2 rounded-2xl bg-white p-4 text-sm text-slate-600 ring-1 ring-slate-200/70">
        <p>
          A empresa com situação <b>BAIXADA</b> na Receita vai direto para <b>Inativos</b>, com o motivo Baixa da Empresa e a data da baixa. O honorário
          vigente é encerrado nessa data, e os controles dos departamentos e de honorários vão até o mês da baixa.
        </p>
        {inativosSemData > 0 && !iniciou && (
          <p className="text-xs text-slate-500">Inclui {inativosSemData} cliente(s) que já estão em Inativos sem data: se estiverem baixados, a data é preenchida.</p>
        )}
        {!iniciou && (
          <label className="flex cursor-pointer items-center gap-2 pt-1 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={usarSerpro} onChange={(e) => setUsarSerpro(e.target.checked)} />
            Usar o Serpro (dados atualizados, consulta paga: {alvo.length} consulta(s))
          </label>
        )}
        <p className="text-xs text-slate-500">As fontes gratuitas são atualizadas uma vez por mês: uma baixa recente pode ainda não aparecer nelas.</p>
        {semCnpj > 0 && <p className="text-xs text-amber-700">{semCnpj} cliente(s) sem CNPJ completo ficam de fora.</p>}
      </div>

      {iniciou && (
        <div className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200/70">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="font-semibold text-slate-700">
              {feitos} de {total} · {pct}%
            </span>
            {atual && <span className="truncate text-xs text-slate-500">Consultando: {atual}</span>}
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-emerald-400 transition-all" style={{ width: `${pct}%` }} />
          </div>

          <h3 className="text-sm font-bold text-slate-800">Baixadas: {baixadas.length}</h3>
          {baixadas.length > 0 ? (
            <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto text-sm">
              {baixadas.map((b) => (
                <li key={b.cliente.id} className="flex items-center gap-2 py-2">
                  <span className="font-mono text-xs text-slate-400">{cod(b.cliente)}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`font-semibold ${b.desfeito ? 'text-slate-400 line-through' : 'text-slate-700'}`}>{b.cliente.razao_social}</span>
                    <span className="block text-xs text-slate-500">
                      {b.desfeito
                        ? 'Desfeito: voltou a ficar como estava'
                        : `${b.cliente.status === 'encerrado' ? 'Já era inativa; data preenchida' : 'Passou para Inativos'}: baixa em ${formatarData(b.data)}`}
                    </span>
                  </span>
                  {!b.desfeito && (
                    <button className="btn-ghost btn-sm" onClick={() => desfazer(b)} disabled={rodando || !!desfazendo}>
                      <Undo2 className="h-3.5 w-3.5" />
                      Desfazer
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            !rodando && <p className="text-sm text-slate-500">Nenhuma empresa baixada encontrada{feitos < total ? ' até onde a busca foi' : ''}.</p>
          )}

          {avisos.length > 0 && (
            <>
              <h3 className="text-sm font-bold text-amber-800">Para conferir: {avisos.length}</h3>
              <ul className="max-h-56 divide-y divide-slate-100 overflow-y-auto text-xs">
                {avisos.map((a, i) => (
                  <li key={i} className="py-1.5">
                    <span className="font-mono text-slate-400">{cod(a.cliente)}</span> <span className="font-semibold text-slate-700">{a.cliente.razao_social}</span>
                    <span className="text-slate-500"> · {a.texto}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </Modal>
  )
}
