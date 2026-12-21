import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Building2,
  ClipboardCopy,
  FileText,
  ListChecks,
  Paperclip,
  Loader2,
  MapPin,
  Phone,
  RefreshCw,
  Save,
  Sparkles,
  Store,
  StickyNote,
  Tags,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { buscarCepPartes, formatarData, mascaraCep, mascaraCnae, mascaraCnpj, mascaraTelefone } from '../../lib/format'
import { consultarCnpj, enderecoTexto } from '../../lib/cnpj'
import { consultarSerpro } from '../../lib/cnpjSerpro'
import { BuscaCliente } from '../../components/BuscaCliente'
import { CnaesInput } from '../../components/CnaesInput'
import { CampoData } from '../../components/CampoData'
import { Field, Info, Modal, Section, Select } from '../../components/ui'
import { UFS } from '../legalizacao/tipos'
import { OPCOES_PADRAO, gerarObjetoSocial } from '../gerador'
import {
  ETAPAS_MEI,
  FORMAS_ATUACAO,
  ITENS_ALTERACAO,
  MAX_CNAES_SECUNDARIOS,
  STATUS_ALTERACAO,
  ajustarEtapas,
  alteracaoVazia,
  avisos,
  codigoCnae,
  diferencaCnaes,
  etapaExigida,
  resumoTexto,
  statusAutomatico,
  type AlteracaoMei,
  type ClienteMei,
  type DadosAtuaisMei,
  type ItemAlteracao,
} from './tipos'
import { carregarTabelaCnae } from './tabelaCnae'
import { DocumentosMei } from './DocumentosMei'
import { enviarDocumentosMei } from './documentosMei'

type Rascunho = Omit<AlteracaoMei, 'id'> & { id?: string }


const limpo = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null)

export function AlteracaoMeiForm({
  inicial,
  clientes,
  onClose,
  onSalvo,
}: {
  inicial: AlteracaoMei | null
  clientes: ClienteMei[]
  onClose: () => void
  onSalvo: () => void
}) {
  const [a, setA] = useState<Rascunho>(() => inicial ?? alteracaoVazia())
  const [somenteMei, setSomenteMei] = useState(() => !inicial && clientes.some((c) => c.regime_tributario === 'mei'))
  const [tabela, setTabela] = useState<Map<string, string>>(new Map())
  const [objetos, setObjetos] = useState<{ id: string; nome: string; texto: string }[]>([])
  const [consultando, setConsultando] = useState(false)
  const [erroConsulta, setErroConsulta] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [copiado, setCopiado] = useState(false)
  const [pendentes, setPendentes] = useState<File[]>([])

  useEffect(() => {
    carregarTabelaCnae().then(setTabela)
    supabase
      .from('soc_objetos_sociais')
      .select('id, nome, texto')
      .order('nome')
      .then(({ data }) => setObjetos((data as { id: string; nome: string; texto: string }[]) ?? []))
  }, [])

  const cliente = clientes.find((c) => c.id === a.cliente_id) ?? null
  const set = <K extends keyof Rascunho>(k: K, v: Rascunho[K]) => setA((p) => ({ ...p, [k]: v }))
  const tem = (i: ItemAlteracao) => a.itens.includes(i)
  const descricao = (c: string | null | undefined) => tabela.get((c ?? '').replace(/\D/g, ''))

  const opcoesClientes = useMemo(
    () => clientes.filter((c) => c.id === a.cliente_id || ((!somenteMei || c.regime_tributario === 'mei') && c.status !== 'encerrado')),
    [clientes, somenteMei, a.cliente_id],
  )

  async function consultar(c: ClienteMei | null) {
    setErroConsulta(null)
    if (!c?.cnpj) {
      setA((p) => ({
        ...p,
        atual: c
          ? {
              razao_social: c.razao_social,
              nome_fantasia: c.nome_fantasia,
              cnae_principal: null,
              cnaes_secundarios: [],
              endereco: c.endereco,
              email: c.email,
              telefone: c.telefone,
              mei: null,
              situacao: null,
              consultado_em: new Date().toISOString(),
              fonte: 'Base de Clientes',
            }
          : null,
      }))
      if (c) setErroConsulta('Cliente sem CNPJ na Base de Clientes: os dados atuais vieram só do cadastro interno.')
      return
    }
    setConsultando(true)
    try {
      const d = await consultarCnpj(c.cnpj, undefined, { serpro: consultarSerpro })
      const atual: DadosAtuaisMei = {
        razao_social: d.razaoSocial || c.razao_social,
        nome_fantasia: d.nomeFantasia,
        cnae_principal: codigoCnae(d.atividadePrincipal),
        cnaes_secundarios: d.atividadesSecundarias.map(codigoCnae).filter((x): x is string => !!x),
        endereco: enderecoTexto(d.endereco) || c.endereco,
        email: d.email ?? c.email,
        telefone: d.telefones[0] ?? c.telefone,
        mei: d.mei,
        situacao: d.situacao,
        consultado_em: new Date().toISOString(),
        fonte: d.fonte,
      }
      setA((p) => ({ ...p, atual }))
    } catch (e) {
      setErroConsulta(e instanceof Error ? e.message : 'Não foi possível consultar a Receita.')
    } finally {
      setConsultando(false)
    }
  }

  function escolherCliente(id: string) {
    const c = clientes.find((x) => x.id === id) ?? null
    setA((p) => ({ ...p, cliente_id: id, atual: null }))
    consultar(c)
  }

  function alternarItem(i: ItemAlteracao) {
    setA((p) => {
      const itens = p.itens.includes(i) ? p.itens.filter((x) => x !== i) : [...p.itens, i]
      const r = ajustarEtapas({ ...p, itens })
      // Ao marcar CNAEs, começa pelo cadastro atual (é só incluir/excluir)
      if (i === 'cnaes' && itens.includes(i) && !p.cnae_principal && !p.cnaes_secundarios.length && p.atual) {
        r.cnae_principal = p.atual.cnae_principal
        r.cnaes_secundarios = p.atual.cnaes_secundarios
      }
      return { ...r, status: statusAutomatico(r) }
    })
  }

  function mudarEtapa(campo: (typeof ETAPAS_MEI)[number]['campo'], valor: string) {
    setA((p) => {
      const r = { ...p, [campo]: valor }
      const status = statusAutomatico(r)
      return { ...r, status, data_conclusao: status === 'concluido' ? (p.data_conclusao ?? new Date().toISOString().slice(0, 10)) : p.data_conclusao }
    })
  }

  async function preencherCep(cep: string) {
    set('cep', mascaraCep(cep))
    if (cep.replace(/\D/g, '').length !== 8) return
    const r = await buscarCepPartes(cep)
    if (r) setA((p) => ({ ...p, logradouro: r.rua || p.logradouro, bairro: r.bairro || p.bairro, municipio: r.cidade || p.municipio, uf: r.uf || p.uf }))
  }

  function gerarObjeto() {
    const codigos = [codigoCnae(a.cnae_principal), ...a.cnaes_secundarios].filter((c): c is string => !!c)
    const atividades = codigos.map((c) => ({ codigo: c.replace(/\D/g, ''), descricao: descricao(c) ?? '' })).filter((x) => x.descricao)
    if (!atividades.length) return
    set('objeto_social', gerarObjetoSocial(atividades, { ...OPCOES_PADRAO, finalidade: 'alteracao' }))
  }

  const listaAvisos = useMemo(() => (a.cliente_id ? avisos({ id: '', ...a } as AlteracaoMei) : []), [a])
  const difCnaes = a.atual && tem('cnaes') ? diferencaCnaes(a.atual.cnaes_secundarios, a.cnaes_secundarios) : null

  async function copiarResumo() {
    if (!cliente) return
    await navigator.clipboard.writeText(resumoTexto({ id: '', ...a } as AlteracaoMei, cliente, (c) => descricao(c)))
    setCopiado(true)
    setTimeout(() => setCopiado(false), 2500)
  }

  async function salvar() {
    setErro(null)
    if (!a.cliente_id) return setErro('Escolha a empresa.')
    if (!a.itens.length) return setErro('Marque o que será alterado.')
    setSalvando(true)
    const tem2 = (i: ItemAlteracao) => a.itens.includes(i)
    const dados = {
      cliente_id: a.cliente_id,
      status: a.status,
      data_inicio: a.data_inicio,
      data_conclusao: a.data_conclusao,
      itens: a.itens,
      atual: a.atual,
      // Só guarda os campos dos itens marcados
      nova_razao_social: tem2('razao_social') ? limpo(a.nova_razao_social)?.toUpperCase() ?? null : null,
      novo_nome_fantasia: tem2('nome_fantasia') ? limpo(a.novo_nome_fantasia)?.toUpperCase() ?? null : null,
      cnae_principal: tem2('cnaes') ? codigoCnae(a.cnae_principal) : null,
      cnaes_secundarios: tem2('cnaes') ? a.cnaes_secundarios : [],
      objeto_social: tem2('objeto') ? limpo(a.objeto_social) : null,
      cep: tem2('endereco') ? limpo(a.cep) : null,
      logradouro: tem2('endereco') ? limpo(a.logradouro) : null,
      numero: tem2('endereco') ? limpo(a.numero) : null,
      complemento: tem2('endereco') ? limpo(a.complemento) : null,
      bairro: tem2('endereco') ? limpo(a.bairro) : null,
      municipio: tem2('endereco') ? limpo(a.municipio) : null,
      uf: tem2('endereco') ? limpo(a.uf) : null,
      formas_atuacao: tem2('forma_atuacao') ? a.formas_atuacao : [],
      email: tem2('contato') ? limpo(a.email)?.toLowerCase() ?? null : null,
      telefone: tem2('contato') ? limpo(a.telefone) : null,
      outros_descricao: tem2('outros') ? limpo(a.outros_descricao) : null,
      status_documentos: a.status_documentos,
      status_viabilidade: a.status_viabilidade,
      status_portal: a.status_portal,
      status_ccmei: a.status_ccmei,
      status_inscricoes: a.status_inscricoes,
      status_cliente: a.status_cliente,
      observacoes: limpo(a.observacoes),
    }
    const res = a.id
      ? await supabase.from('soc_alteracoes_mei').update(dados).eq('id', a.id).select('id').single()
      : await supabase.from('soc_alteracoes_mei').insert(dados).select('id').single()
    if (res.error) {
      setSalvando(false)
      return setErro(res.error.message)
    }
    // Documentos escolhidos antes de salvar: sobem agora para a pasta da alteração
    const id = (res.data as { id: string }).id
    if (!a.id) setA((p) => ({ ...p, id }))
    if (pendentes.length) {
      const erros = await enviarDocumentosMei(id, pendentes)
      if (erros.length) {
        setSalvando(false)
        setPendentes((l) => l.filter((f) => erros.some((e) => e.startsWith(`${f.name}:`))))
        return setErro(`Alteração salva, mas alguns documentos não foram enviados: ${erros.join(' · ')}`)
      }
      setPendentes([])
    }
    setSalvando(false)
    onSalvo()
  }

  const at = a.atual

  return (
    <Modal
      title={a.id ? 'Editar alteração de MEI' : 'Nova alteração de MEI'}
      subtitulo={cliente ? `${cliente.razao_social}${cliente.cnpj ? ` · ${mascaraCnpj(cliente.cnpj)}` : ''}` : 'Escolha a empresa e marque o que será alterado'}
      onClose={onClose}
      largura="max-w-5xl"
      footer={
        <>
          {erro && <span className="mr-auto self-center text-sm text-rose-600">{erro}</span>}
          <button className="btn-secondary" onClick={copiarResumo} disabled={!cliente || !a.itens.length} title="Copia o resumo das alterações">
            <ClipboardCopy className="h-4 w-4" />
            {copiado ? 'Copiado!' : 'Copiar resumo'}
          </button>
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" onClick={salvar} disabled={salvando}>
            <Save className="h-4 w-4" />
            {salvando ? 'Salvando...' : 'Salvar'}
          </button>
        </>
      }
    >
      <Section icone={Building2} title="Empresa">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <Field label="Empresa da Base de Clientes">
            <BuscaCliente itens={opcoesClientes} value={a.cliente_id} onChange={escolherCliente} />
          </Field>
          <Field label="Data de início">
            <CampoData value={a.data_inicio} onChange={(v) => set('data_inicio', v || new Date().toISOString().slice(0, 10))} />
          </Field>
          <Field label="Status">
            <Select
              value={a.status}
              onChange={(v) =>
                setA((p) => ({
                  ...p,
                  status: v as Rascunho['status'],
                  data_conclusao: v === 'concluido' ? (p.data_conclusao ?? new Date().toISOString().slice(0, 10)) : p.data_conclusao,
                }))
              }
              opcoes={STATUS_ALTERACAO}
            />
          </Field>
        </div>
        <label className="mt-2 flex w-fit cursor-pointer items-center gap-2 text-xs text-slate-500">
          <input type="checkbox" className="h-3.5 w-3.5 accent-brand-600" checked={somenteMei} onChange={(e) => setSomenteMei(e.target.checked)} />
          Mostrar só clientes com regime MEI na Base de Clientes
        </label>

        {a.cliente_id && (
          <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50/70 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold tracking-wide text-slate-500 uppercase">Dados atuais (Cartão CNPJ)</span>
              <button type="button" className="btn-ghost btn-sm" onClick={() => consultar(cliente)} disabled={consultando}>
                {consultando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                {consultando ? 'Consultando a Receita...' : 'Consultar a Receita'}
              </button>
            </div>
            {erroConsulta && <p className="mb-2 text-xs text-amber-700">{erroConsulta}</p>}
            {at ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Info label="Nome empresarial" value={at.razao_social} />
                <Info label="Nome fantasia" value={at.nome_fantasia} />
                <Info
                  label="Enquadramento"
                  value={
                    at.mei === null ? (
                      'Não informado'
                    ) : at.mei ? (
                      <span className="font-semibold text-emerald-700">Optante pelo SIMEI</span>
                    ) : (
                      <span className="font-semibold text-rose-600">Não é MEI</span>
                    )
                  }
                />
                <Info label="CNAE principal" value={at.cnae_principal ? `${at.cnae_principal}${descricao(at.cnae_principal) ? ` - ${descricao(at.cnae_principal)}` : ''}` : null} className="lg:col-span-2" />
                <Info label="Situação" value={at.situacao} />
                <Info label={`CNAEs secundários (${at.cnaes_secundarios.length})`} value={at.cnaes_secundarios.join(', ')} className="sm:col-span-2 lg:col-span-3" />
                <Info label="Endereço" value={at.endereco} className="sm:col-span-2" />
                <Info label="Contato" value={[at.email, at.telefone].filter(Boolean).join(' · ')} />
                <p className="text-[0.6875rem] text-slate-400 sm:col-span-2 lg:col-span-3">
                  Fonte: {at.fonte} · consultado em {formatarData(at.consultado_em.slice(0, 10))}
                </p>
              </div>
            ) : (
              !consultando && <p className="text-xs text-slate-400">Clique em “Consultar a Receita” para trazer os dados atuais.</p>
            )}
          </div>
        )}
      </Section>

      <Section icone={ListChecks} cor="violet" title="O que será alterado">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {ITENS_ALTERACAO.map((i) => {
            const ativo = tem(i.value)
            return (
              <button
                key={i.value}
                type="button"
                onClick={() => alternarItem(i.value)}
                className={`cursor-pointer rounded-xl border p-3 text-left transition ${ativo ? 'border-violet-300 bg-violet-50 ring-1 ring-violet-300' : 'border-slate-200 bg-white hover:border-slate-300'}`}
                aria-pressed={ativo}
              >
                <span className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                  <input type="checkbox" readOnly checked={ativo} className="pointer-events-none h-4 w-4 accent-violet-600" tabIndex={-1} />
                  {i.label}
                </span>
                <span className="mt-0.5 block pl-6 text-xs text-slate-500">{i.dica}</span>
              </button>
            )
          })}
        </div>
      </Section>

      {(tem('razao_social') || tem('nome_fantasia')) && (
        <Section icone={Tags} cor="sky" title="Nome">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {tem('razao_social') && (
              <Field label="Novo nome empresarial">
                <input className="input uppercase" value={a.nova_razao_social ?? ''} onChange={(e) => set('nova_razao_social', e.target.value)} />
                <span className="mt-1 block text-xs text-slate-400">Atual: {at?.razao_social ?? '—'}</span>
              </Field>
            )}
            {tem('nome_fantasia') && (
              <Field label="Novo nome fantasia">
                <input className="input uppercase" value={a.novo_nome_fantasia ?? ''} onChange={(e) => set('novo_nome_fantasia', e.target.value)} />
                <span className="mt-1 block text-xs text-slate-400">Atual: {at?.nome_fantasia || '(sem nome fantasia)'}</span>
              </Field>
            )}
          </div>
        </Section>
      )}

      {tem('cnaes') && (
        <Section
          icone={FileText}
          cor="emerald"
          title="CNAEs / ocupações"
          actions={
            at && (
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => setA((p) => ({ ...p, cnae_principal: at.cnae_principal, cnaes_secundarios: at.cnaes_secundarios }))}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Voltar aos atuais
              </button>
            )
          }
        >
          <Field label="CNAE principal">
            <input
              className="input font-mono"
              value={a.cnae_principal ?? ''}
              placeholder="0000-0-00"
              onChange={(e) => set('cnae_principal', mascaraCnae(e.target.value))}
            />
            <span className="mt-1 block text-xs text-slate-500">
              {descricao(a.cnae_principal) ?? (codigoCnae(a.cnae_principal) ? 'CNAE não encontrado na tabela oficial.' : '')}
              {at?.cnae_principal && codigoCnae(a.cnae_principal) !== at.cnae_principal && <span className="text-slate-400"> · antes: {at.cnae_principal}</span>}
            </span>
          </Field>
          <div className="mt-4">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">
              CNAEs secundários (máximo {MAX_CNAES_SECUNDARIOS} no MEI)
            </span>
            <CnaesInput valores={a.cnaes_secundarios} onChange={(v) => set('cnaes_secundarios', v)} />
            {a.cnaes_secundarios.length > 0 && (
              <ul className="mt-2 space-y-0.5 text-xs text-slate-600">
                {a.cnaes_secundarios.map((c) => (
                  <li key={c}>
                    <span className="font-mono font-semibold">{c}</span> {descricao(c) ?? <span className="text-rose-500">não encontrado na tabela oficial</span>}
                  </li>
                ))}
              </ul>
            )}
            {difCnaes && (difCnaes.incluidos.length > 0 || difCnaes.excluidos.length > 0) && (
              <div className="mt-3 flex flex-wrap gap-4 rounded-xl bg-slate-50 p-3 text-xs">
                {difCnaes.incluidos.length > 0 && (
                  <span>
                    <b className="text-emerald-700">Incluir:</b> {difCnaes.incluidos.join(', ')}
                  </span>
                )}
                {difCnaes.excluidos.length > 0 && (
                  <span>
                    <b className="text-rose-600">Excluir:</b> {difCnaes.excluidos.join(', ')}
                  </span>
                )}
              </div>
            )}
          </div>
          <p className="mt-3 text-xs text-slate-500">
            Confira se cada CNAE está na tabela de ocupações permitidas ao MEI (Anexo XI da Resolução CGSN nº 140/2018) antes de enviar no Portal do Empreendedor.
          </p>
        </Section>
      )}

      {tem('objeto') && (
        <Section
          icone={Sparkles}
          cor="amber"
          title="Objeto (descrição das atividades)"
          actions={
            <div className="flex flex-wrap gap-2">
              {objetos.length > 0 && (
                <Select
                  value=""
                  onChange={(id) => {
                    const o = objetos.find((x) => x.id === id)
                    if (o) set('objeto_social', o.texto)
                  }}
                  opcoes={objetos.map((o) => ({ value: o.id, label: o.nome }))}
                  vazio="Usar modelo salvo..."
                  className="input py-1.5 text-xs"
                />
              )}
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={gerarObjeto}
                disabled={!codigoCnae(a.cnae_principal) && !a.cnaes_secundarios.length}
                title="Monta o texto pelas descrições oficiais dos CNAEs informados"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Gerar pelos CNAEs
              </button>
            </div>
          }
        >
          <textarea className="input min-h-28" value={a.objeto_social ?? ''} onChange={(e) => set('objeto_social', e.target.value)} />
        </Section>
      )}

      {tem('endereco') && (
        <Section icone={MapPin} cor="rose" title="Novo endereço">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-6">
            <Field label="CEP" className="sm:col-span-2">
              <input className="input font-mono" value={a.cep ?? ''} onChange={(e) => preencherCep(e.target.value)} placeholder="00000-000" />
            </Field>
            <Field label="Logradouro" className="sm:col-span-4">
              <input className="input" value={a.logradouro ?? ''} onChange={(e) => set('logradouro', e.target.value)} />
            </Field>
            <Field label="Número" className="sm:col-span-1">
              <input className="input" value={a.numero ?? ''} onChange={(e) => set('numero', e.target.value)} />
            </Field>
            <Field label="Complemento" className="sm:col-span-2">
              <input className="input" value={a.complemento ?? ''} onChange={(e) => set('complemento', e.target.value)} />
            </Field>
            <Field label="Bairro" className="sm:col-span-3">
              <input className="input" value={a.bairro ?? ''} onChange={(e) => set('bairro', e.target.value)} />
            </Field>
            <Field label="Município" className="sm:col-span-4">
              <input className="input" value={a.municipio ?? ''} onChange={(e) => set('municipio', e.target.value)} />
            </Field>
            <Field label="UF" className="sm:col-span-2">
              <Select value={a.uf ?? ''} onChange={(v) => set('uf', v || null)} opcoes={UFS.map((u) => ({ value: u.sigla, label: `${u.sigla} - ${u.nome}` }))} vazio="Selecione" />
            </Field>
          </div>
          <p className="mt-2 text-xs text-slate-400">Atual: {at?.endereco ?? '—'}</p>
          {at?.endereco && a.municipio && !at.endereco.toUpperCase().includes(a.municipio.toUpperCase()) && (
            <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-amber-700">
              <AlertTriangle className="h-3.5 w-3.5" />
              Mudança de município: confira a nova inscrição municipal, o alvará e a baixa no município antigo.
            </p>
          )}
        </Section>
      )}

      {tem('forma_atuacao') && (
        <Section icone={Store} cor="sky" title="Forma de atuação">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {FORMAS_ATUACAO.map((f) => (
              <label key={f} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-brand-600"
                  checked={a.formas_atuacao.includes(f)}
                  onChange={(e) => set('formas_atuacao', e.target.checked ? [...a.formas_atuacao, f] : a.formas_atuacao.filter((x) => x !== f))}
                />
                {f}
              </label>
            ))}
          </div>
        </Section>
      )}

      {tem('contato') && (
        <Section icone={Phone} cor="violet" title="Novo contato">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="E-mail">
              <input className="input" type="email" value={a.email ?? ''} onChange={(e) => set('email', e.target.value)} />
              <span className="mt-1 block text-xs text-slate-400">Atual: {at?.email ?? '—'}</span>
            </Field>
            <Field label="Telefone">
              <input className="input" value={a.telefone ?? ''} onChange={(e) => set('telefone', mascaraTelefone(e.target.value))} />
              <span className="mt-1 block text-xs text-slate-400">Atual: {at?.telefone ?? '—'}</span>
            </Field>
          </div>
        </Section>
      )}

      {tem('outros') && (
        <Section icone={StickyNote} title="Outras alterações">
          <textarea className="input min-h-20" value={a.outros_descricao ?? ''} onChange={(e) => set('outros_descricao', e.target.value)} />
        </Section>
      )}

      <Section icone={ListChecks} cor="emerald" title="Acompanhamento">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {ETAPAS_MEI.map((e) => (
            <Field key={e.campo} label={e.label + (etapaExigida(e, a.itens) ? '' : ' (opcional)')}>
              <Select value={a[e.campo]} onChange={(v) => mudarEtapa(e.campo, v)} opcoes={e.opcoes} />
            </Field>
          ))}
          {a.status === 'concluido' && (
            <Field label="Data de conclusão">
              <CampoData value={a.data_conclusao} onChange={(v) => set('data_conclusao', v || null)} />
            </Field>
          )}
        </div>
      </Section>

      {listaAvisos.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          <div className="mb-1 flex items-center gap-2 font-bold">
            <AlertTriangle className="h-4 w-4" />
            Conferir antes de enviar
          </div>
          <ul className="list-disc space-y-0.5 pl-6">
            {listaAvisos.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
      )}

      <Section icone={Paperclip} cor="sky" title="Documentos do processo">
        <DocumentosMei alteracaoId={a.id} nomeEmpresa={cliente?.razao_social} pendentes={pendentes} onPendentes={setPendentes} />
      </Section>

      <Section icone={StickyNote} title="Observações">
        <textarea className="input min-h-20" value={a.observacoes ?? ''} onChange={(e) => set('observacoes', e.target.value)} />
      </Section>
    </Modal>
  )
}
