// Cadastro do formulário: seções, perguntas, opções, obrigatoriedade, condições e repetição por número de sócios.
import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, CopyPlus, Eye, GitBranch, Plus, Repeat, Save, Trash2, X } from 'lucide-react'
import { Field, Modal, Select } from '../../components/ui'
import { mascaraCep } from '../../lib/format'
import { Opcoes } from './Campo'
import type { BlocoSalvo } from './dados'
import { conferirEstrutura } from './motor'
import { Preenchimento } from './Preenchimento'
import {
  OPERADORES,
  PAPEIS,
  TIPOS,
  UFS,
  novaPergunta,
  novaSecao,
  novoId,
  temOpcoes,
  type Condicao,
  type EnderecoFixo,
  type Estrutura,
  type Operador,
  type Papel,
  type Pergunta,
  type Secao,
  type TipoPergunta,
} from './tipos'

interface Dados {
  nome: string
  descricao: string
  estrutura: Estrutura
}

const mover = <T,>(l: T[], i: number, d: number) => {
  const n = [...l]
  const [x] = n.splice(i, 1)
  n.splice(i + d, 0, x)
  return n
}
const trocar = <T,>(l: T[], i: number, x: T) => l.map((y, j) => (j === i ? x : y))

export function Editor({ inicial, blocos, onClose, onSalvar }: { inicial: Dados & { id?: string }; blocos: BlocoSalvo[]; onClose: () => void; onSalvar: (d: Dados) => Promise<void> }) {
  const [nome, setNome] = useState(inicial.nome)
  const [descricao, setDescricao] = useState(inicial.descricao)
  const [est, setEst] = useState(inicial.estrutura)
  const [erros, setErros] = useState<string[]>([])
  const [salvando, setSalvando] = useState(false)
  const [previa, setPrevia] = useState(false)
  const mudou = nome !== inicial.nome || descricao !== inicial.descricao || est !== inicial.estrutura

  const setSecoes = (secoes: Secao[]) => setEst((e) => ({ ...e, secoes }))
  const mapaBlocos = useMemo(() => Object.fromEntries(blocos.map((b) => [b.id, b])), [blocos])

  function fechar() {
    if (!mudou || confirm('Fechar sem salvar as alterações?')) onClose()
  }

  async function salvar() {
    const limpa: Estrutura = {
      ...est,
      secoes: est.secoes.map((s) => ({ ...s, perguntas: s.perguntas.map((p) => (p.opcoes ? { ...p, opcoes: [...new Set(p.opcoes.map((o) => o.trim()).filter(Boolean))] } : p)) })),
    }
    const x = conferirEstrutura(nome, limpa)
    setErros(x)
    if (x.length) return
    setSalvando(true)
    try {
      await onSalvar({ nome, descricao, estrutura: limpa })
    } catch (e) {
      setErros([e instanceof Error ? e.message : String(e)])
      setSalvando(false)
    }
  }

  return (
    <>
      <Modal
        title={inicial.id ? 'Editar formulário' : 'Novo formulário'}
        subtitulo={inicial.id ? 'As respostas já recebidas continuam com as perguntas da época do envio.' : undefined}
        onClose={fechar}
        footer={
          <div className="w-full space-y-3">
            {erros.length > 0 && (
              <ul role="alert" className="max-h-32 list-disc overflow-y-auto rounded-xl bg-rose-50 py-2 pr-4 pl-8 text-sm text-rose-700">
                {erros.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button className="btn-secondary mr-auto" onClick={() => setPrevia(true)}>
                <Eye className="h-4 w-4" /> Pré-visualizar
              </button>
              <button className="btn-secondary" onClick={fechar}>
                Cancelar
              </button>
              <button className="btn-primary" onClick={salvar} disabled={salvando}>
                <Save className="h-4 w-4" /> {salvando ? 'Salvando…' : 'Salvar formulário'}
              </button>
            </div>
          </div>
        }
      >
        <div className="grid gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 sm:grid-cols-2">
          <Field label="Nome do formulário">
            <input className="input" maxLength={150} value={nome} onChange={(e) => setNome(e.target.value)} />
          </Field>
          <Field label="Texto de abertura (o cliente lê no topo)">
            <input className="input" maxLength={300} value={descricao} onChange={(e) => setDescricao(e.target.value)} />
          </Field>
          <Field label="Primeira pergunta (sempre obrigatória; separa as respostas por cliente)">
            <input className="input" value={est.identificacao.rotulo} onChange={(e) => setEst({ ...est, identificacao: { ...est.identificacao, rotulo: e.target.value } })} />
          </Field>
          <Field label="Texto de ajuda da primeira pergunta">
            <input className="input" value={est.identificacao.ajuda ?? ''} onChange={(e) => setEst({ ...est, identificacao: { ...est.identificacao, ajuda: e.target.value } })} />
          </Field>
        </div>

        {est.secoes.map((s, i) => (
          <EditorSecao
            key={s.id}
            secao={s}
            numero={i + 1}
            anteriores={est.secoes.slice(0, i)}
            blocos={blocos}
            onChange={(x) => setSecoes(trocar(est.secoes, i, x))}
            onSubir={i > 0 ? () => setSecoes(mover(est.secoes, i, -1)) : undefined}
            onDescer={i < est.secoes.length - 1 ? () => setSecoes(mover(est.secoes, i, 1)) : undefined}
            onDuplicar={() => setSecoes([...est.secoes.slice(0, i + 1), copiarSecao(s), ...est.secoes.slice(i + 1)])}
            onExcluir={() => (!s.perguntas.some((p) => p.rotulo) || confirm(`Excluir a seção "${s.titulo}" e as suas perguntas?`)) && setSecoes(est.secoes.filter((_, j) => j !== i))}
          />
        ))}
        <button className="btn-secondary w-full border-dashed" onClick={() => setSecoes([...est.secoes, novaSecao()])}>
          <Plus className="h-4 w-4" /> Adicionar seção
        </button>
      </Modal>
      {previa && (
        <Modal title="Pré-visualização" subtitulo="É assim que o cliente vê. Nada é gravado." onClose={() => setPrevia(false)} largura="max-w-3xl">
          <Preenchimento form={{ nome, descricao, estrutura: est, blocos: mapaBlocos }} token={null} />
        </Modal>
      )}
    </>
  )
}

/** Copia a seção com ids novos, mantendo as condições internas apontando para as perguntas copiadas. */
function copiarSecao(s: Secao): Secao {
  const ids = new Map(s.perguntas.map((p) => [p.id, novoId()]))
  return {
    ...structuredClone(s),
    id: novoId(),
    titulo: `${s.titulo} (cópia)`,
    // As funções especiais (natureza, nº de sócios, nome do sócio) ficam só na pergunta original
    perguntas: s.perguntas.map((p) => ({ ...structuredClone(p), id: ids.get(p.id)!, papel: null, condicao: p.condicao ? { ...p.condicao, perguntaId: ids.get(p.condicao.perguntaId) ?? p.condicao.perguntaId } : null })),
  }
}

function EditorSecao({
  secao: s,
  numero,
  anteriores,
  blocos,
  onChange,
  onSubir,
  onDescer,
  onDuplicar,
  onExcluir,
}: {
  secao: Secao
  numero: number
  anteriores: Secao[]
  blocos: BlocoSalvo[]
  onChange: (s: Secao) => void
  onSubir?: () => void
  onDescer?: () => void
  onDuplicar: () => void
  onExcluir: () => void
}) {
  const [aberta, setAberta] = useState<string | null>(null)
  const perguntasAntes = anteriores.flatMap((x) => x.perguntas)
  const numericas = perguntasAntes.filter((p) => p.tipo === 'numero')
  const setPerguntas = (perguntas: Pergunta[]) => onChange({ ...s, perguntas })

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-end gap-2">
        <Field label={`Seção ${numero}`} className="min-w-52 flex-1">
          <input className="input font-bold" placeholder="Título da seção" value={s.titulo} onChange={(e) => onChange({ ...s, titulo: e.target.value })} />
        </Field>
        <Botoes nome="seção" onSubir={onSubir} onDescer={onDescer} onDuplicar={onDuplicar} onExcluir={onExcluir} />
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Descrição (opcional)">
          <input className="input" value={s.descricao ?? ''} onChange={(e) => onChange({ ...s, descricao: e.target.value })} />
        </Field>
        <Field label="Repetir a seção conforme o número informado em">
          <Select
            value={s.repetirPor ?? ''}
            vazio="Não repetir"
            opcoes={numericas.map((p) => ({ value: p.id, label: p.rotulo || '(sem texto)' }))}
            onChange={(v) => onChange({ ...s, repetirPor: v || null })}
          />
        </Field>
        {s.repetirPor && (
          <>
            <Field label='Nome de cada repetição (ex.: "Sócio" vira Sócio 1 de 2)'>
              <input className="input" value={s.rotuloItem ?? ''} onChange={(e) => onChange({ ...s, rotuloItem: e.target.value })} />
            </Field>
            <Field label="Aviso quando repetir 2 vezes ou mais">
              <input className="input" value={s.avisoVarias ?? ''} onChange={(e) => onChange({ ...s, avisoVarias: e.target.value })} />
            </Field>
          </>
        )}
        {perguntasAntes.length > 0 && (
          <div className="sm:col-span-2">
            <EditorCondicao texto="Mostrar esta seção só se" condicao={s.condicao} perguntas={perguntasAntes} onChange={(condicao) => onChange({ ...s, condicao })} />
          </div>
        )}
      </div>

      <ol className="mt-4 space-y-2">
        {s.perguntas.map((p, i) => (
          <EditorPergunta
            key={p.id}
            p={p}
            aberta={aberta === p.id || !p.rotulo}
            repetida={!!s.repetirPor}
            anteriores={[...perguntasAntes, ...s.perguntas.slice(0, i)]}
            blocos={blocos}
            onAbrir={() => setAberta(aberta === p.id ? null : p.id)}
            onChange={(x) => {
              setAberta(p.id)
              setPerguntas(trocar(s.perguntas, i, x))
            }}
            onSubir={i > 0 ? () => setPerguntas(mover(s.perguntas, i, -1)) : undefined}
            onDescer={i < s.perguntas.length - 1 ? () => setPerguntas(mover(s.perguntas, i, 1)) : undefined}
            onDuplicar={() => setPerguntas([...s.perguntas.slice(0, i + 1), { ...structuredClone(p), id: novoId(), papel: null, rotulo: `${p.rotulo} (cópia)` }, ...s.perguntas.slice(i + 1)])}
            onExcluir={() => (!p.rotulo || confirm(`Excluir a pergunta "${p.rotulo}"?`)) && setPerguntas(s.perguntas.filter((_, j) => j !== i))}
          />
        ))}
      </ol>
      <button
        className="btn-ghost btn-sm mt-3"
        onClick={() => {
          const nova = novaPergunta()
          setPerguntas([...s.perguntas, nova])
          setAberta(nova.id)
        }}
      >
        <Plus className="h-4 w-4" /> Adicionar pergunta
      </button>
    </section>
  )
}

function Botoes({ nome, onSubir, onDescer, onDuplicar, onExcluir }: { nome: string; onSubir?: () => void; onDescer?: () => void; onDuplicar: () => void; onExcluir: () => void }) {
  return (
    <div className="flex shrink-0">
      <button className="icon-btn disabled:opacity-30" disabled={!onSubir} onClick={onSubir} title={`Subir ${nome}`} aria-label={`Subir ${nome}`}>
        <ArrowUp className="h-4 w-4" />
      </button>
      <button className="icon-btn disabled:opacity-30" disabled={!onDescer} onClick={onDescer} title={`Descer ${nome}`} aria-label={`Descer ${nome}`}>
        <ArrowDown className="h-4 w-4" />
      </button>
      <button className="icon-btn" onClick={onDuplicar} title={`Duplicar ${nome}`} aria-label={`Duplicar ${nome}`}>
        <CopyPlus className="h-4 w-4" />
      </button>
      <button className="icon-btn hover:text-rose-600" onClick={onExcluir} title={`Excluir ${nome}`} aria-label={`Excluir ${nome}`}>
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  )
}

const FIXO_VAZIO: EnderecoFixo = { rotulo: 'Endereço pré-definido', rotuloComplemento: 'Complemento', cep: '', logradouro: '', numero: '', bairro: '', cidade: '', uf: '' }

function EditorPergunta({
  p,
  aberta,
  repetida,
  anteriores,
  blocos,
  onAbrir,
  onChange,
  ...acoes
}: {
  p: Pergunta
  aberta: boolean
  repetida: boolean
  anteriores: Pergunta[]
  blocos: BlocoSalvo[]
  onAbrir: () => void
  onChange: (p: Pergunta) => void
  onSubir?: () => void
  onDescer?: () => void
  onDuplicar: () => void
  onExcluir: () => void
}) {
  const fixo = p.enderecoFixo
  const setFixo = (x: Partial<EnderecoFixo>) => onChange({ ...p, enderecoFixo: { ...(fixo ?? FIXO_VAZIO), ...x } })
  const papeis = PAPEIS.filter((x) => (x.value === 'num_socios' ? p.tipo === 'numero' : x.value === 'nome_socio' ? p.tipo === 'texto' && repetida : p.tipo === 'escolha' || p.tipo === 'selecionar'))
  const caixa = 'flex cursor-pointer items-center gap-2 text-sm text-slate-700'

  return (
    <li className="rounded-xl border border-slate-200">
      <div className="flex items-center gap-2 py-1.5 pr-1.5 pl-3">
        <button className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left text-sm" onClick={onAbrir} aria-expanded={aberta}>
          <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition ${aberta ? '' : '-rotate-90'}`} />
          <span className="min-w-0 truncate font-semibold text-slate-800">
            {p.rotulo || 'Nova pergunta'}
            {p.obrigatoria && <span className="text-rose-600"> *</span>}
          </span>
          {p.condicao && <GitBranch className="h-3.5 w-3.5 shrink-0 text-violet-500" aria-label="Pergunta condicional" />}
          {p.papel === 'num_socios' && <Repeat className="h-3.5 w-3.5 shrink-0 text-brand-500" aria-label="Número de sócios" />}
          <span className="ml-auto hidden shrink-0 text-xs text-slate-500 sm:inline">{TIPOS.find((t) => t.value === p.tipo)?.label}</span>
        </button>
        <Botoes nome="pergunta" {...acoes} />
      </div>
      {aberta && (
        <div className="grid gap-3 border-t border-slate-100 p-4 sm:grid-cols-2">
          <Field label="Pergunta">
            <input className="input" value={p.rotulo} onChange={(e) => onChange({ ...p, rotulo: e.target.value })} />
          </Field>
          <Field label="Tipo de resposta">
            <Select
              value={p.tipo}
              opcoes={TIPOS}
              onChange={(t) => {
                const tipo = t as TipoPergunta
                onChange({ ...p, tipo, papel: null, opcoes: temOpcoes(tipo) ? (p.opcoes ?? ['Sim', 'Não']) : undefined })
              }}
            />
          </Field>
          <Field label="Texto de ajuda (opcional)" className="sm:col-span-2">
            <input className="input" value={p.ajuda ?? ''} onChange={(e) => onChange({ ...p, ajuda: e.target.value })} />
          </Field>
          <label className={`${caixa} sm:col-span-2`}>
            <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={p.obrigatoria} onChange={(e) => onChange({ ...p, obrigatoria: e.target.checked })} />
            Preenchimento obrigatório
          </label>

          {temOpcoes(p.tipo) && (
            <Field label="Opções (uma por linha)" className="sm:col-span-2">
              <textarea className="input" rows={Math.min(10, Math.max(3, (p.opcoes?.length ?? 0) + 1))} value={(p.opcoes ?? []).join('\n')} onChange={(e) => onChange({ ...p, opcoes: e.target.value.split('\n') })} />
            </Field>
          )}
          {p.tipo === 'numero' && (
            <>
              <Field label="Mínimo (opcional)">
                <input className="input" type="number" value={p.min ?? ''} onChange={(e) => onChange({ ...p, min: e.target.value === '' ? null : Number(e.target.value) })} />
              </Field>
              <Field label="Máximo (opcional)">
                <input className="input" type="number" value={p.max ?? ''} onChange={(e) => onChange({ ...p, max: e.target.value === '' ? null : Number(e.target.value) })} />
              </Field>
            </>
          )}
          {p.tipo === 'atividades' && (
            <Field label="Atividades pré-definidas (blocos do Gerador de Objeto Social)" className="sm:col-span-2">
              <Select value={p.blocoId ?? ''} vazio="Nenhuma: o cliente descreve as atividades" opcoes={blocos.map((b) => ({ value: b.id, label: b.nome }))} onChange={(v) => onChange({ ...p, blocoId: v || null })} />
              <span className="mt-1 block text-xs text-slate-500">Com um bloco, o cliente vê os CNAEs e a descrição e responde "Deseja acrescentar mais atividades?".</span>
            </Field>
          )}
          {p.tipo === 'endereco' && (
            <div className="space-y-3 sm:col-span-2">
              <label className={caixa}>
                <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={!!p.iptu} onChange={(e) => onChange({ ...p, iptu: e.target.checked })} />
                Pedir o número do IPTU (obrigatório)
              </label>
              <label className={caixa}>
                <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={!!fixo} onChange={(e) => onChange({ ...p, enderecoFixo: e.target.checked ? FIXO_VAZIO : null })} />
                Oferecer um endereço pré-definido (o cliente informa só o complemento)
              </label>
              {fixo && (
                <div className="grid gap-3 rounded-xl bg-slate-50 p-3 sm:grid-cols-3">
                  <Field label="Nome da opção">
                    <input className="input" value={fixo.rotulo} onChange={(e) => setFixo({ rotulo: e.target.value })} />
                  </Field>
                  <Field label="Nome do complemento (ex.: Box)">
                    <input className="input" value={fixo.rotuloComplemento} onChange={(e) => setFixo({ rotuloComplemento: e.target.value })} />
                  </Field>
                  <Field label="CEP">
                    <input className="input" value={fixo.cep} onChange={(e) => setFixo({ cep: mascaraCep(e.target.value) })} />
                  </Field>
                  <Field label="Logradouro">
                    <input className="input" value={fixo.logradouro} onChange={(e) => setFixo({ logradouro: e.target.value })} />
                  </Field>
                  <Field label="Número">
                    <input className="input" value={fixo.numero} onChange={(e) => setFixo({ numero: e.target.value })} />
                  </Field>
                  <Field label="Bairro">
                    <input className="input" value={fixo.bairro} onChange={(e) => setFixo({ bairro: e.target.value })} />
                  </Field>
                  <Field label="Cidade">
                    <input className="input" value={fixo.cidade} onChange={(e) => setFixo({ cidade: e.target.value })} />
                  </Field>
                  <Field label="Estado">
                    <Select value={fixo.uf} vazio="UF" opcoes={UFS} onChange={(uf) => setFixo({ uf })} />
                  </Field>
                </div>
              )}
            </div>
          )}
          {papeis.length > 0 && (
            <Field label="Função na regra da razão social (opcional)" className="sm:col-span-2">
              <Select value={p.papel ?? ''} vazio="Nenhuma" opcoes={papeis} onChange={(v) => onChange({ ...p, papel: (v || null) as Papel | null })} />
            </Field>
          )}
          {p.tipo === 'razao_social' && (
            <p className="text-xs text-slate-500 sm:col-span-2">
              Empresário Individual: usa o nome completo do sócio. Limitada: inclui "LTDA" no final. Para funcionar, marque a função nas perguntas de natureza jurídica e nome do sócio.
            </p>
          )}
          {anteriores.length > 0 && (
            <div className="sm:col-span-2">
              <EditorCondicao texto="Mostrar esta pergunta só se" condicao={p.condicao} perguntas={anteriores} onChange={(condicao) => onChange({ ...p, condicao })} />
            </div>
          )}
        </div>
      )}
    </li>
  )
}

function EditorCondicao({ texto, condicao: c, perguntas, onChange }: { texto: string; condicao?: Condicao | null; perguntas: Pergunta[]; onChange: (c: Condicao | null) => void }) {
  // Anexos, endereços e atividades não servem de condição
  const usaveis = perguntas.filter((p) => !['arquivo', 'endereco', 'atividades'].includes(p.tipo))
  const alvo = usaveis.find((p) => p.id === c?.perguntaId)
  if (!usaveis.length) return null
  if (!c)
    return (
      <button className="btn-ghost btn-sm -ml-2" onClick={() => onChange({ perguntaId: usaveis[usaveis.length - 1].id, operador: 'igual', valores: [] })}>
        <GitBranch className="h-3.5 w-3.5" /> Tornar condicional
      </button>
    )
  const opcoesOp = OPERADORES.filter((o) => alvo?.tipo === 'numero' || alvo?.tipo === 'moeda' || !/maior|menor/.test(o.value))
  return (
    <div className="space-y-3 rounded-xl bg-violet-50 p-3">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-violet-800">
          <GitBranch className="h-3.5 w-3.5" /> {texto}
        </span>
        <button className="icon-btn h-7 w-7" onClick={() => onChange(null)} aria-label="Remover a condição" title="Remover a condição">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Select value={alvo?.id ?? ''} vazio={alvo ? undefined : 'Escolha a pergunta'} opcoes={usaveis.map((p) => ({ value: p.id, label: p.rotulo || '(sem texto)' }))} onChange={(perguntaId) => onChange({ perguntaId, operador: 'igual', valores: [] })} />
        <Select value={c.operador} opcoes={opcoesOp} onChange={(o) => onChange({ ...c, operador: o as Operador })} />
      </div>
      {c.operador !== 'preenchida' &&
        alvo &&
        (temOpcoes(alvo.tipo) ? (
          <Opcoes
            nome={`cond-${alvo.id}`}
            varias
            opcoes={(alvo.opcoes ?? []).filter((o) => o.trim())}
            marcadas={c.valores}
            // Descarta de passagem respostas que não existem mais na pergunta
            onMarcar={(o) => onChange({ ...c, valores: c.valores.includes(o) ? c.valores.filter((x) => x !== o) : [...c.valores.filter((x) => alvo.opcoes?.includes(x)), o] })}
          />
        ) : (
          <input className="input" aria-label="Resposta que ativa a condição" placeholder="Resposta" value={c.valores[0] ?? ''} onChange={(e) => onChange({ ...c, valores: [e.target.value] })} />
        ))}
    </div>
  )
}
