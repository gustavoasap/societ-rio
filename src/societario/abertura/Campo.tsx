// Uma pergunta do formulário na página do cliente, no formato de cada tipo.
import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, FileText, Loader2, Paperclip, Plus, X } from 'lucide-react'
import { CampoData } from '../../components/CampoData'
import { Select } from '../../components/ui'
import { buscarCepPartes, mascaraCep, mascaraCpf, mascaraTelefone } from '../../lib/format'
import { formatarCnae } from '../gerador'
import { carregarTabelaCnae } from '../mei/tabelaCnae'
import { sugerirCnaes } from './cnaeInteligente'
import { comLtda, moedaBR } from './motor'
import {
  MAX_ARQUIVOS,
  MAX_MB,
  UFS,
  atividadesVazias,
  enderecoVazio,
  type Arquivo,
  type Atividades,
  type BlocoAtividades,
  type CnaeResposta,
  type Endereco,
  type Pergunta,
  type Valor,
} from './tipos'

interface Props {
  id: string
  p: Pergunta
  valor: Valor
  onChange: (v: Valor) => void
  erro?: string
  blocos: Record<string, BlocoAtividades>
  ltda: boolean
  razaoAutomatica: boolean
}

export function Campo(props: Props) {
  const { id, p, erro } = props
  const grupo = ['escolha', 'caixas', 'endereco', 'atividades', 'arquivo'].includes(p.tipo)
  const Rotulo = grupo ? 'div' : 'label'
  return (
    <div id={id} role={grupo ? 'group' : undefined} aria-labelledby={`${id}-r`} className="scroll-mt-24">
      <Rotulo id={`${id}-r`} {...(grupo ? {} : { htmlFor: `${id}-c` })} className="block text-sm font-semibold text-slate-800">
        {p.rotulo}
        {p.obrigatoria ? <span className="text-rose-600" title="Obrigatória"> *</span> : <span className="font-normal text-slate-400"> (opcional)</span>}
      </Rotulo>
      {p.ajuda && <p className="mt-0.5 text-xs text-slate-500">{p.ajuda}</p>}
      <div className={`mt-2 ${erro ? '[&_.input]:border-rose-400' : ''}`}>
        <Entrada {...props} />
      </div>
      {erro && (
        <p role="alert" className="mt-1.5 text-xs font-semibold text-rose-600">
          {erro}
        </p>
      )}
    </div>
  )
}

export function Opcoes({ nome, opcoes, marcadas, varias, onMarcar }: { nome: string; opcoes: string[]; marcadas: string[]; varias?: boolean; onMarcar: (o: string) => void }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {opcoes.map((o) => {
        const ativa = marcadas.includes(o)
        return (
          <label
            key={o}
            className={`flex cursor-pointer items-center gap-3 rounded-xl border bg-white px-3.5 py-2.5 text-sm transition has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-brand-100 ${ativa ? 'border-brand-500 font-semibold text-brand-700' : 'border-slate-200 text-slate-700 hover:border-slate-300'}`}
          >
            <input type={varias ? 'checkbox' : 'radio'} name={nome} className="h-4 w-4 shrink-0 accent-brand-600" checked={ativa} onChange={() => onMarcar(o)} />
            {o}
          </label>
        )
      })}
    </div>
  )
}

function Entrada({ id, p, valor, onChange, blocos, ltda, razaoAutomatica }: Props) {
  const v = typeof valor === 'string' ? valor : ''
  const cid = `${id}-c`
  const comum = { id: cid, className: 'input', value: v }
  switch (p.tipo) {
    case 'escolha':
      return <Opcoes nome={cid} opcoes={p.opcoes ?? []} marcadas={v ? [v] : []} onMarcar={onChange} />
    case 'caixas': {
      const l = Array.isArray(valor) ? (valor as string[]) : []
      return <Opcoes nome={cid} varias opcoes={p.opcoes ?? []} marcadas={l} onMarcar={(o) => onChange(l.includes(o) ? l.filter((x) => x !== o) : (p.opcoes ?? []).filter((x) => x === o || l.includes(x)))} />
    }
    case 'selecionar':
      return (
        <div className="relative">
          <select {...comum} className="input cursor-pointer appearance-none pr-9" onChange={(e) => onChange(e.target.value)}>
            <option value="">Selecione…</option>
            {p.opcoes?.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
        </div>
      )
    case 'texto_longo':
      return <textarea {...comum} rows={4} maxLength={5000} onChange={(e) => onChange(e.target.value)} />
    case 'numero':
      return <input {...comum} inputMode="decimal" maxLength={20} onChange={(e) => onChange(e.target.value.replace(p.papel === 'num_socios' ? /\D/g : /[^\d.,-]/g, ''))} />
    case 'moeda':
      return (
        <input
          {...comum}
          inputMode="decimal"
          maxLength={24}
          placeholder="R$ 0,00"
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => onChange(moedaBR(v))}
        />
      )
    case 'cpf':
      return <input {...comum} inputMode="numeric" placeholder="000.000.000-00" onChange={(e) => onChange(mascaraCpf(e.target.value))} />
    case 'telefone':
      return <input {...comum} type="tel" inputMode="tel" placeholder="(00) 00000-0000" onChange={(e) => onChange(mascaraTelefone(e.target.value))} />
    case 'email':
      return <input {...comum} type="email" maxLength={200} placeholder="nome@exemplo.com" onChange={(e) => onChange(e.target.value.replace(/\s/g, ''))} />
    case 'data':
      return <CampoData id={cid} value={v} onChange={onChange} />
    case 'razao_social':
      if (razaoAutomatica) return <p className="rounded-xl bg-brand-50 px-3.5 py-2.5 text-sm text-brand-700">No Empresário Individual, a razão social é o nome completo do titular. Ela será preenchida com o nome informado nas informações pessoais.</p>
      return (
        <>
          <input {...comum} maxLength={200} placeholder={ltda ? 'NOME DA EMPRESA LTDA' : ''} onChange={(e) => onChange(e.target.value)} onBlur={() => ltda && onChange(comLtda(v))} />
          {ltda && <p className="mt-1 text-xs text-slate-500">"LTDA" é incluído automaticamente no final.</p>}
        </>
      )
    case 'endereco':
      return <CampoEndereco id={cid} p={p} valor={(valor as Endereco | undefined) ?? enderecoVazio()} onChange={onChange} />
    case 'atividades':
      return <CampoAtividades id={cid} bloco={p.blocoId ? blocos[p.blocoId] : undefined} valor={valor as Atividades | undefined} onChange={onChange} />
    case 'arquivo':
      return <CampoArquivo rotulo={p.rotulo} valor={Array.isArray(valor) ? (valor as Arquivo[]) : []} onChange={onChange} />
    default:
      return <input {...comum} maxLength={300} onChange={(e) => onChange(e.target.value)} />
  }
}

function CampoEndereco({ id, p, valor, onChange }: { id: string; p: Pergunta; valor: Endereco; onChange: (v: Endereco) => void }) {
  const [buscando, setBuscando] = useState(false)
  const [aviso, setAviso] = useState('')
  const atual = useRef(valor)
  atual.current = valor
  const fixo = p.enderecoFixo

  async function mudarCep(texto: string) {
    const cep = mascaraCep(texto)
    onChange({ ...valor, cep })
    setAviso('')
    if (cep.length !== 9 || cep === valor.cep) return
    setBuscando(true)
    const a = await buscarCepPartes(cep)
    setBuscando(false)
    // Se o cliente já trocou o CEP (ou a opção) enquanto buscava, ignora esta resposta
    if (atual.current.cep !== cep || atual.current.fixo) return
    if (!a) return setAviso('CEP não encontrado. Preencha o endereço manualmente.')
    onChange({ ...atual.current, logradouro: a.rua || atual.current.logradouro, bairro: a.bairro || atual.current.bairro, cidade: a.cidade, uf: a.uf })
  }

  const campo = (chave: 'logradouro' | 'numero' | 'complemento' | 'bairro' | 'cidade' | 'iptu', rotulo: string, classe: string) => (
    <label className={classe}>
      <span className="mb-1 block text-xs font-medium text-slate-600">{rotulo}</span>
      <input className="input" maxLength={200} value={valor[chave] ?? ''} onChange={(e) => onChange({ ...valor, [chave]: e.target.value })} />
    </label>
  )

  return (
    <div className="space-y-3">
      {fixo && (
        <Opcoes
          nome={id}
          opcoes={[fixo.rotulo, 'Outro endereço']}
          marcadas={valor.fixo == null ? [] : [valor.fixo ? fixo.rotulo : 'Outro endereço']}
          onMarcar={(o) => {
            const quer = o === fixo.rotulo
            if (quer !== valor.fixo) onChange({ ...enderecoVazio(), fixo: quer })
          }}
        />
      )}
      {fixo && valor.fixo && (
        <div className="space-y-3 rounded-xl border border-brand-200 bg-brand-50 p-4">
          <p className="text-sm text-slate-700">
            {fixo.logradouro}, {fixo.numero}, {fixo.bairro}, {fixo.cidade}/{fixo.uf}
            <br />
            CEP {fixo.cep}
          </p>
          <label className="block sm:max-w-60">
            <span className="mb-1 block text-xs font-semibold text-slate-700">
              {fixo.rotuloComplemento} <span className="text-rose-600">*</span>
            </span>
            <input className="input" maxLength={200} value={valor.complemento} onChange={(e) => onChange({ ...valor, complemento: e.target.value })} />
          </label>
        </div>
      )}
      {(!fixo || valor.fixo === false) && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
          <label className="col-span-2 sm:col-span-2">
            <span className="mb-1 flex items-center gap-1.5 text-xs font-medium text-slate-600">CEP {buscando && <Loader2 className="h-3 w-3 animate-spin" />}</span>
            <input id={id} className="input" inputMode="numeric" placeholder="00000-000" value={valor.cep} onChange={(e) => mudarCep(e.target.value)} />
          </label>
          {campo('logradouro', 'Logradouro', 'col-span-2 sm:col-span-4')}
          {campo('numero', 'Número', 'sm:col-span-2')}
          {campo('complemento', 'Complemento (opcional)', 'sm:col-span-4')}
          {campo('bairro', 'Bairro', 'col-span-2')}
          {campo('cidade', 'Cidade', 'col-span-2 sm:col-span-3')}
          <label className="col-span-2 sm:col-span-1">
            <span className="mb-1 block text-xs font-medium text-slate-600">Estado</span>
            <Select value={valor.uf} vazio="UF" opcoes={UFS} onChange={(uf) => onChange({ ...valor, uf })} />
          </label>
          {p.iptu && campo('iptu', 'Número do IPTU', 'col-span-2 sm:col-span-6')}
          {aviso && <p className="col-span-full text-xs font-medium text-amber-700">{aviso}</p>}
        </div>
      )}
    </div>
  )
}

function ListaCnaes({ itens, onTirar }: { itens: CnaeResposta[]; onTirar?: (c: string) => void }) {
  return (
    <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
      {itens.map((c) => (
        <li key={c.codigo} className="flex items-start gap-3 px-3.5 py-2 text-sm">
          <span className="shrink-0 pt-px font-mono text-xs font-semibold text-brand-700">{formatarCnae(c.codigo)}</span>
          <span className="min-w-0 flex-1 text-slate-700">{c.descricao}</span>
          {onTirar && (
            <button type="button" className="icon-btn -my-1 shrink-0" onClick={() => onTirar(c.codigo)} aria-label={`Remover ${c.descricao}`}>
              <X className="h-4 w-4" />
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

function CampoAtividades({ id, bloco, valor, onChange }: { id: string; bloco?: BlocoAtividades; valor: Atividades | undefined; onChange: (v: Atividades) => void }) {
  const [tabela, setTabela] = useState<Map<string, string> | null>(null)
  const [verObjeto, setVerObjeto] = useState(false)
  const retirados = useRef(new Set<string>())
  const a = valor ?? atividadesVazias()
  const mudar = useRef(onChange)
  mudar.current = onChange

  useEffect(() => {
    let vivo = true
    carregarTabelaCnae().then(
      (t) => vivo && setTabela(t),
      () => vivo && setTabela(new Map()), // sem a tabela, o campo funciona só com o texto
    )
    return () => {
      vivo = false
    }
  }, [])

  // Atividades atuais do bloco do Gerador de Objeto Social
  useEffect(() => {
    if (!tabela || !bloco || valor?.predefinidas.length) return
    const codigos = [bloco.cnae_principal, ...bloco.cnaes_secundarios].filter((c): c is string => !!c).map((c) => c.replace(/\D/g, ''))
    if (codigos.length) mudar.current({ ...(valor ?? atividadesVazias()), predefinidas: codigos.map((codigo) => ({ codigo, descricao: tabela.get(codigo) ?? '' })), objeto: bloco.objeto ?? '' })
  }, [tabela, bloco, valor])

  // Quem escreveu antes de a tabela carregar também recebe as sugestões
  useEffect(() => {
    if (!tabela?.size || !valor?.texto || valor.cnaes.length || retirados.current.size) return
    const cnaes = sugerirCnaes(valor.texto, tabela, valor.predefinidas.map((c) => c.codigo))
    if (cnaes.length) mudar.current({ ...valor, cnaes })
  }, [tabela, valor])

  function escrever(texto: string) {
    const prontos = a.predefinidas.map((c) => c.codigo)
    const cnaes = tabela ? sugerirCnaes(texto, tabela, [...prontos, ...retirados.current]) : a.cnaes
    onChange({ ...a, texto, cnaes })
  }

  const temBloco = a.predefinidas.length > 0
  if (bloco && !tabela) return <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Carregando as atividades…</p>
  return (
    <div className="space-y-3">
      {temBloco && (
        <>
          <div className="max-h-72 overflow-y-auto rounded-xl">
            <ListaCnaes itens={a.predefinidas} />
          </div>
          {a.objeto && (
            <div>
              <button type="button" className="flex cursor-pointer items-center gap-1 text-xs font-semibold text-brand-600 hover:underline" aria-expanded={verObjeto} onClick={() => setVerObjeto((x) => !x)}>
                <ChevronDown className={`h-3.5 w-3.5 transition ${verObjeto ? 'rotate-180' : ''}`} /> Descrição das atividades (objeto social)
              </button>
              {verObjeto && <p className="mt-2 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">{a.objeto}</p>}
            </div>
          )}
          <p className="text-sm font-semibold text-slate-800">Deseja acrescentar mais atividades?</p>
          <Opcoes nome={id} opcoes={['Sim', 'Não']} marcadas={a.acrescentar ? [a.acrescentar] : []} onMarcar={(o) => onChange({ ...a, acrescentar: o as 'Sim' | 'Não' })} />
        </>
      )}
      {(!temBloco || a.acrescentar === 'Sim') && (
        <>
          <textarea
            className="input"
            rows={3}
            maxLength={5000}
            aria-label="Descrição das atividades"
            placeholder="Ex.: venda de roupas pela internet, marketing digital"
            value={a.texto}
            onChange={(e) => escrever(e.target.value)}
          />
          {a.cnaes.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-slate-600">CNAEs sugeridos pelo que você escreveu (remova o que não fizer sentido)</p>
              <ListaCnaes
                itens={a.cnaes}
                onTirar={(c) => {
                  retirados.current.add(c)
                  onChange({ ...a, cnaes: a.cnaes.filter((x) => x.codigo !== c) })
                }}
              />
            </div>
          )}
        </>
      )}
    </div>
  )
}

function CampoArquivo({ rotulo, valor, onChange }: { rotulo: string; valor: Arquivo[]; onChange: (v: Arquivo[]) => void }) {
  const [aviso, setAviso] = useState('')
  function incluir(lista: FileList | null) {
    const novos: Arquivo[] = []
    const recusas: string[] = []
    for (const f of lista ?? []) {
      // Alguns celulares não informam o tipo: vale a extensão
      const tipo = f.type || { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' }[f.name.split('.').pop()?.toLowerCase() ?? ''] || ''
      if (!['application/pdf', 'image/jpeg', 'image/png'].includes(tipo)) recusas.push(`"${f.name}": envie em PDF, JPG, JPEG ou PNG.`)
      else if (f.size > MAX_MB * 1024 * 1024) recusas.push(`"${f.name}": o limite é ${MAX_MB} MB.`)
      else if (!f.size) recusas.push(`"${f.name}": o arquivo está vazio.`)
      else if (valor.length + novos.length >= MAX_ARQUIVOS) recusas.push(`O limite é ${MAX_ARQUIVOS} arquivos.`)
      else novos.push({ nome: f.name, tamanho: f.size, tipo, file: f })
    }
    setAviso(recusas.join(' '))
    if (novos.length) onChange([...valor, ...novos])
  }
  return (
    <div className="space-y-2">
      {valor.map((a, i) => (
        <div key={i} className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-sm">
          <FileText className="h-4 w-4 shrink-0 text-emerald-600" />
          <span className="min-w-0 flex-1 truncate font-medium text-slate-700">{a.nome}</span>
          <Check className="h-4 w-4 shrink-0 text-emerald-600" />
          <button type="button" className="icon-btn -my-1 shrink-0" onClick={() => onChange(valor.filter((_, j) => j !== i))} aria-label={`Remover ${a.nome}`}>
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
      {valor.length < MAX_ARQUIVOS && (
        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-white px-4 py-4 text-sm font-semibold text-slate-600 transition hover:border-brand-400 hover:text-brand-700 has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-brand-100">
          {valor.length ? <Plus className="h-4 w-4" /> : <Paperclip className="h-4 w-4" />}
          {valor.length ? 'Anexar mais um arquivo' : 'Anexar arquivo (PDF, JPG, JPEG ou PNG)'}
          <input
            type="file"
            multiple
            className="sr-only"
            aria-label={`Anexar ${rotulo}`}
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            onChange={(e) => {
              incluir(e.target.files)
              e.target.value = ''
            }}
          />
        </label>
      )}
      {aviso && <p className="text-xs font-semibold text-rose-600">{aviso}</p>}
    </div>
  )
}
