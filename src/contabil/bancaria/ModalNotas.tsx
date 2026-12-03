// Cadastros das notas usadas na baixa de pagamentos/recebimentos: relatório de notas da empresa,
// conta e histórico de cada tipo de nota e exceções (descrições que nunca procuram nota, ex.: AMAZON).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Ban, Loader2, Plus, Trash2 } from 'lucide-react'
import { Modal } from '../../components/ui'
import { CampoCodigo } from './CampoCodigo'
import { Importador } from './Cadastros'
import type { Catalogo } from './catalogo'
import { contarNotas, excluirContaNota, excluirExcecao, excluirNotas, incluirExcecao, inserirNotas, salvarContaNota } from './dados'
import { contaDoTipo, NOMES_TIPO_NOTA, TIPOS_NOTA } from './documentos'
import { detectarMapaNotas, lerNotas, type MapaNotas } from './relatorioNotas'
import type { ContaNota, Excecao, TipoNota } from './tipos'

export type AbaNotas = 'notas' | 'contas' | 'excecoes'
const NOMES_ABA: Record<AbaNotas, string> = { notas: 'Relatórios de notas', contas: 'Conta de cada tipo', excecoes: 'Exceções' }
const CAIXA = 'h-5 w-5 shrink-0 cursor-pointer accent-brand-600'

const AJUDA_TIPO: Record<TipoNota, string> = {
  entrada: 'Compras (comércio). Baixa os pagamentos do extrato.',
  servico_tomado: 'Serviços contratados (comércio e serviços). Baixa os pagamentos.',
  servico_prestado: 'Notas de serviço emitidas. Baixa os recebimentos.',
  saida: 'Vendas a prazo. Baixa os recebimentos.',
}

export function ModalNotas({
  aba: abaInicial,
  clienteId,
  empresaNome,
  catalogo,
  configs,
  excecoes,
  onClose,
  onMudou,
}: {
  aba: AbaNotas
  clienteId: string
  empresaNome: string
  catalogo: Catalogo
  configs: ContaNota[]
  excecoes: Excecao[]
  onClose: () => void
  /** Recarrega notas, contas e exceções na tela principal. */
  onMudou: () => Promise<void>
}) {
  const [aba, setAba] = useState(abaInicial)
  return (
    <Modal title="Notas para baixa" subtitulo={empresaNome} onClose={onClose} largura="max-w-5xl">
      <div className="mb-4 flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
        {(Object.keys(NOMES_ABA) as AbaNotas[]).map((a) => (
          <button key={a} className={`cursor-pointer rounded-lg px-3 py-1.5 text-sm font-semibold ${aba === a ? 'bg-white text-asap-900 shadow' : 'text-slate-500 hover:text-slate-800'}`} onClick={() => setAba(a)}>
            {NOMES_ABA[a]}
          </button>
        ))}
      </div>
      {aba === 'notas' && <AbaRelatorios clienteId={clienteId} onMudou={onMudou} />}
      {aba === 'contas' && <AbaContas clienteId={clienteId} catalogo={catalogo} configs={configs} onMudou={onMudou} />}
      {aba === 'excecoes' && <AbaExcecoes clienteId={clienteId} excecoes={excecoes} onMudou={onMudou} />}
    </Modal>
  )
}

function AbaRelatorios({ clienteId, onMudou }: { clienteId: string; onMudou: () => Promise<void> }) {
  const [tipo, setTipo] = useState<TipoNota>('entrada')
  const [contagem, setContagem] = useState<Awaited<ReturnType<typeof contarNotas>> | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  const contar = useCallback(() => {
    contarNotas(clienteId)
      .then(setContagem)
      .catch(() => setContagem(null))
  }, [clienteId])
  useEffect(contar, [contar])

  const ler = useMemo(
    () => (l: string[][], m: MapaNotas) => {
      const r = lerNotas(l, m, tipo)
      const fmt = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2 })
      return {
        total: r.notas.length,
        novos: r.notas.length,
        avisos: r.avisos,
        exemplo: r.notas.slice(0, 6).map((n) => [n.numero, n.data.split('-').reverse().join('/'), n.vencimento?.split('-').reverse().join('/') ?? '', n.cnpj, n.nome, fmt(n.valor), n.valor_liquido !== n.valor ? `líq. ${fmt(n.valor_liquido)}` : '', n.iss ? `ISS ${fmt(n.iss)}` : '']),
      }
    },
    [tipo],
  )

  async function apagar(t: TipoNota) {
    if (!confirm(`Excluir as notas de "${NOMES_TIPO_NOTA[t]}" desta empresa que ainda não foram baixadas? As já baixadas ficam.`)) return
    try {
      await excluirNotas(clienteId, t, true)
      contar()
      await onMudou()
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {TIPOS_NOTA.map((t) => (
          <label key={t} className={`flex cursor-pointer gap-3 rounded-2xl border p-3 ${tipo === t ? 'border-brand-400 bg-brand-50/60 ring-2 ring-brand-100' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
            <input type="radio" className={`${CAIXA} mt-0.5`} checked={tipo === t} onChange={() => setTipo(t)} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold text-slate-800">{NOMES_TIPO_NOTA[t]}</span>
              <span className="block text-xs text-slate-500">{AJUDA_TIPO[t]}</span>
              <span className="mt-1 flex items-center gap-2 text-xs text-slate-600">
                {contagem?.[t] ? (
                  <>
                    <b>{contagem[t]!.total}</b> nota(s) · <b className="text-amber-700">{contagem[t]!.abertas}</b> em aberto
                    {contagem[t]!.total > 0 && (
                      <button
                        className="ml-auto text-rose-500 hover:text-rose-700"
                        title="Excluir as notas deste tipo ainda não baixadas"
                        onClick={(e) => {
                          e.preventDefault()
                          apagar(t)
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </>
                ) : (
                  <Loader2 className="h-3 w-3 animate-spin text-slate-300" />
                )}
              </span>
            </span>
          </label>
        ))}
      </div>
      {erro && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-600">{erro}</p>}
      <Importador<MapaNotas>
        key={tipo}
        titulo={`Importar relatório: ${NOMES_TIPO_NOTA[tipo]}`}
        explicacao="Excel (.xlsx) ou CSV do sistema fiscal: Registro de Entradas/Saídas – Detalhado (uma linha por item: os itens são somados por nota), Registro de Serviços ou qualquer relatório com número, data, CNPJ/CPF, razão social e valor. Importar de novo não duplica."
        detectar={detectarMapaNotas}
        campos={[
          { chave: 'numero', rotulo: 'Número da nota' },
          { chave: 'data', rotulo: 'Data de emissão' },
          { chave: 'vencimento', rotulo: 'Vencimento (opcional)' },
          { chave: 'cnpj', rotulo: 'CNPJ / CPF' },
          { chave: 'nome', rotulo: 'Razão social' },
          { chave: 'valor', rotulo: 'Valor da nota' },
          { chave: 'liquido', rotulo: 'Valor líquido (opcional)' },
          { chave: 'iss', rotulo: 'ISSQN (opcional)' },
          { chave: 'cfop', rotulo: 'CFOP (opcional)' },
        ]}
        ler={ler}
        semConferir
        gravar={async (l, m, nome) => {
          const n = await inserirNotas(clienteId, lerNotas(l, m, tipo).notas, nome)
          contar()
          await onMudou()
          return n
        }}
      />
    </div>
  )
}

function AbaContas({ clienteId, catalogo, configs, onMudou }: { clienteId: string; catalogo: Catalogo; configs: ContaNota[]; onMudou: () => Promise<void> }) {
  const [erro, setErro] = useState<string | null>(null)
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        Conta do plano usada como contrapartida do banco quando um pagamento ou recebimento baixa uma nota (ex.: Fornecedores a pagar, Clientes a receber). O padrão vale para todas as
        empresas; marque <b>só esta empresa</b> quando ela usar outra conta.
      </p>
      {erro && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-600">{erro}</p>}
      {TIPOS_NOTA.map((t) => (
        <LinhaConta key={`${t}:${configs.filter((c) => c.tipo === t).map((c) => `${c.cliente_id}=${c.conta}/${c.historico}`).join(",")}:${catalogo.plano.length}`} tipo={t} clienteId={clienteId} catalogo={catalogo} configs={configs} onErro={setErro} onMudou={onMudou} />
      ))}
    </div>
  )
}

function LinhaConta({
  tipo,
  clienteId,
  catalogo,
  configs,
  onErro,
  onMudou,
}: {
  tipo: TipoNota
  clienteId: string
  catalogo: Catalogo
  configs: ContaNota[]
  onErro: (e: string | null) => void
  onMudou: () => Promise<void>
}) {
  const atual = contaDoTipo(tipo, configs, clienteId, catalogo.plano)
  const [conta, setConta] = useState(atual.conta)
  const [historico, setHistorico] = useState(atual.historico)
  const [soEmpresa, setSoEmpresa] = useState(atual.origem === 'empresa')
  const [gravando, setGravando] = useState(false)
  const cp = catalogo.conta(conta)
  const hist = catalogo.historico(historico)
  const mudou = conta !== atual.conta || historico !== atual.historico || soEmpresa !== (atual.origem === 'empresa') || atual.origem === 'sugerida'

  async function salvar() {
    onErro(null)
    if (!conta) return onErro('Informe a conta.')
    setGravando(true)
    try {
      await salvarContaNota({ cliente_id: soEmpresa ? clienteId : null, tipo, conta, historico })
      if (!soEmpresa && atual.origem === 'empresa') await excluirContaNota(clienteId, tipo)
      await onMudou()
    } catch (e) {
      onErro(e instanceof Error ? e.message : String(e))
    }
    setGravando(false)
  }

  return (
    <div className="grid items-start gap-3 rounded-2xl border border-slate-200 p-3 md:grid-cols-[13rem_1fr_1fr_auto]">
      <div>
        <div className="text-sm font-bold text-slate-800">{NOMES_TIPO_NOTA[tipo]}</div>
        <div className="text-xs text-slate-500">
          {atual.origem === 'sugerida' ? <span className="text-amber-700">sugerida pelo plano — confirme</span> : atual.origem === 'empresa' ? 'só desta empresa' : 'padrão de todas as empresas'}
        </div>
      </div>
      <div>
        <CampoCodigo valor={conta} onChange={setConta} buscar={catalogo.buscarConta} resolver={catalogo.resolverConta} placeholder="Conta" className="input py-2" />
        <div className="mt-0.5 truncate text-xs text-slate-500">{cp ? `${cp.classificacao} ${cp.descricao}` : conta ? 'não está no plano' : ' '}</div>
      </div>
      <div>
        <CampoCodigo valor={historico} onChange={setHistorico} buscar={catalogo.buscarHistorico} resolver={catalogo.resolverHistorico} placeholder="Histórico padrão (opcional)" className="input py-2" />
        <div className="mt-0.5 truncate text-xs text-slate-500">{hist?.descricao ?? 'vazio = histórico da conta bancária'}</div>
      </div>
      <div className="flex flex-col items-end gap-2">
        <label className="flex items-center gap-2 text-xs font-semibold whitespace-nowrap text-slate-600">
          <input type="checkbox" className={CAIXA} checked={soEmpresa} onChange={(e) => setSoEmpresa(e.target.checked)} /> Só esta empresa
        </label>
        <button className="btn-primary btn-sm" disabled={!mudou || gravando} onClick={salvar}>
          {gravando && <Loader2 className="h-4 w-4 animate-spin" />} Salvar
        </button>
      </div>
    </div>
  )
}

function AbaExcecoes({ clienteId, excecoes, onMudou }: { clienteId: string; excecoes: Excecao[]; onMudou: () => Promise<void> }) {
  const [texto, setTexto] = useState('')
  const [todas, setTodas] = useState(true)
  const [erro, setErro] = useState<string | null>(null)

  async function incluir() {
    setErro(null)
    if (texto.trim().length < 3) return setErro('Digite ao menos 3 letras.')
    try {
      await incluirExcecao(todas ? null : clienteId, texto)
      setTexto('')
      await onMudou()
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        Movimentos do extrato com estes textos na descrição <b>nunca procuram nota</b> (ex.: <i>AMAZON</i>, <i>MERCADO LIVRE</i>, <i>TARIFA</i>). Use lançamentos padrão para classificá-los.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <input className="input max-w-sm flex-1 py-2.5 text-base" placeholder="Texto da descrição (ex.: AMAZON)" value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && incluir()} />
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="radio" className={CAIXA} checked={todas} onChange={() => setTodas(true)} /> Todas as empresas
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="radio" className={CAIXA} checked={!todas} onChange={() => setTodas(false)} /> Só esta empresa
        </label>
        <button className="btn-primary btn-sm" onClick={incluir}>
          <Plus className="h-4 w-4" /> Incluir
        </button>
      </div>
      {erro && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-600">{erro}</p>}
      <div className="flex flex-wrap gap-2">
        {excecoes.map((e) => (
          <span key={e.id} className="inline-flex items-center gap-2 rounded-full bg-slate-100 py-1 pr-1 pl-3 text-sm text-slate-700">
            <Ban className="h-3.5 w-3.5 text-slate-400" />
            {e.texto}
            <span className="text-xs text-slate-400">{e.cliente_id ? 'esta empresa' : 'todas'}</span>
            <button
              className="rounded-full p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-600"
              title="Excluir exceção"
              onClick={async () => {
                await excluirExcecao(e.id)
                await onMudou()
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </span>
        ))}
        {!excecoes.length && <span className="text-sm text-slate-400">Nenhuma exceção cadastrada.</span>}
      </div>
    </div>
  )
}
