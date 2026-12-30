import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { AlertTriangle, CheckCircle2, Clock, Download, FileCode, History, House, KeyRound, LogOut, Search, Pencil, Play, RefreshCw, Send, ShieldCheck, TimerOff } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Link } from '../../lib/rotas'
import { comRetentativa } from '../../lib/retentar'
import { formatarData, formatarMoeda, lerNumeroBR, mascaraCnpj, moedaDigitada } from '../../lib/format'
import { consultarCnpj } from '../../lib/cnpj'
import { consultarSerpro } from '../../lib/cnpjSerpro'
import { gerarXlsxAbas } from '../../lib/planilha'
import { Badge, Field, Modal, Select } from '../../components/ui'
import { BuscaCliente } from '../../components/BuscaCliente'
import { RodadaEnvio } from './RodadaEnvio'
import { base64ParaBytes, textoDoPdf } from './pdfTexto'
import {
  CLASSIFICACOES,
  MENSAGEM_PROCURACAO,
  lerMaedDoRecibo,
  multaMinimaEstimada,
  classTribPorRegime,
  diasAtraso,
  empresaEfetiva,
  mes,
  prazoS1299,
  proximoMes,
  proximoPasso,
  ehMatriz,
  ROTULO_STATUS_EMPRESA,
  statusEmpresa,
  type CodigoStatus,
  type ClienteBase,
  type ConfigEsocial,
  type EventoRegistrado,
  type Passo,
  type TipoEvento,
} from './eventos'
import { NomeFerramenta } from '../../portal/NomeFerramenta'

type Cliente = ClienteBase & { id: string; codigo: number; status: string; motivo_encerramento: string | null }

type Config = ConfigEsocial & {
  cliente_id: string
  verificado_em?: string | null
  verificacao?: { ambiente?: number } | null
  com_movimento?: boolean
  transmitir_dctfweb: boolean
  ativo: boolean
  observacao: string | null
}

type Evento = EventoRegistrado & {
  id: string
  cliente_id: string
  ambiente: number
  origem: 'api' | 'manual' | 'existente'
  id_evento: string | null
  protocolo: string | null
  recibo: string | null
  cd_resposta: number | null
  desc_resposta: string | null
  ocorrencias: { codigo: string; descricao: string; tipo: string; localizacao: string }[]
  falta_procuracao: boolean
  maed_valor: number | null
  maed_paga: boolean
  maed_paga_em: string | null
  maed_observacao: string | null
  maed_vencimento: string | null
  maed_notificacao: string | null
  maed_consultado_em: string | null
  maed_trecho: string | null
  /** Marcado como "Não gera multa" (ex.: DCTFWeb sem movimento não obrigatória): ignorado nos atrasos */
  maed_nao_gera: boolean
  enviado_em: string
  processado_em: string | null
}

type StatusServidor = { ambiente: 1 | 2; certificado: { cnpj: string | null; titular: string | null; validade: string } | null; problema: string | null; cron: boolean; admin?: boolean; chave?: boolean; integra?: boolean }

const competenciaBR = (c: string | null) => (c ? `${c.slice(5, 7)}/${c.slice(0, 4)}` : '—')

const ROTULO_PROCURACAO: Record<string, string> = { concluida: 'Concluída', pdf_enviado: 'PDF enviado', pendente: 'Pendente', na: 'Não se aplica' }

async function chamarApi<T>(session: Session, caminho: string, corpo?: unknown): Promise<T> {
  const r = await fetch(caminho, {
    method: corpo === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  })
  const d = await r.json().catch(() => ({ erro: `O servidor respondeu ${r.status}.` }))
  if (!r.ok) throw new Error(d.erro ?? `O servidor respondeu ${r.status}.`)
  return d as T
}

function descreverPasso(p: Passo, procuracao: boolean): { texto: string; cor: string } {
  if (p.acao === 'em_dia') return { texto: 'Em dia', cor: 'ok' }
  if (p.acao === 'aguardar') return { texto: 'Em processamento', cor: 'pendente' }
  if (p.acao === 'corrigir') return { texto: procuracao ? 'Falta de procuração' : 'Recusado: ver ocorrência', cor: 'atrasado' }
  if (p.tipo === 'S-1299') return { texto: `Falta S-1299 (${p.competencias.length} ${p.competencias.length > 1 ? 'meses' : 'mês'})`, cor: 'analise' }
  return { texto: `Falta ${p.tipo}`, cor: 'analise' }
}

const COR_STATUS_EMPRESA: Record<CodigoStatus, string> = {
  nao_verificada: 'neutro',
  em_dia: 'ok',
  no_prazo: 'analise',
  em_atraso: 'atrasado',
  processando: 'pendente',
  procuracao: 'atrasado',
  recusada: 'atrasado',
  cadastro: 'atrasado',
}

const COR_STATUS: Record<string, string> = { processado: 'ok', enviado: 'pendente', erro: 'atrasado', existente: 'ok' }
const ROTULO_STATUS: Record<string, string> = { processado: 'Processado', enviado: 'Em processamento', erro: 'Recusado', existente: 'Já no eSocial' }

function baixar(nome: string, dados: Uint8Array | string, tipo: string) {
  const url = URL.createObjectURL(new Blob([dados as BlobPart], { type: tipo }))
  const a = document.createElement('a')
  a.href = url
  a.download = nome
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// -----------------------------------------------------------------------------------------------
// Cadastro: CNPJ, razão social, abertura, regime e procuração vêm da Base de Clientes

type Rascunho = { cliente_id: string; desenquadramento_mei: string; tabelas_enviadas: boolean; s1299_enviados_ate: string; competencia_inicio: string; class_trib: string; cnae_prep: string; aliq_rat: string; fap: string; ind_porte: boolean; transmitir_dctfweb: boolean; ativo: boolean; observacao: string }

const paraRascunho = (c: Config): Rascunho => ({
  cliente_id: c.cliente_id,
  tabelas_enviadas: !!c.tabelas_enviadas,
  desenquadramento_mei: c.desenquadramento_mei ? mes(c.desenquadramento_mei) : '',
  s1299_enviados_ate: c.s1299_enviados_ate ? mes(c.s1299_enviados_ate) : '',
  competencia_inicio: c.competencia_inicio ? mes(c.competencia_inicio) : '',
  class_trib: c.class_trib ?? '',
  cnae_prep: c.cnae_prep ?? '',
  aliq_rat: c.aliq_rat === null ? '' : String(c.aliq_rat),
  fap: c.fap === null ? '' : c.fap.toFixed(4).replace('.', ','),
  ind_porte: c.ind_porte,
  transmitir_dctfweb: c.transmitir_dctfweb,
  ativo: c.ativo,
  observacao: c.observacao ?? '',
})

const paraConfig = (r: Rascunho): Config => ({
  cliente_id: r.cliente_id,
  tabelas_enviadas: r.tabelas_enviadas,
  desenquadramento_mei: r.desenquadramento_mei ? `${r.desenquadramento_mei}-01` : null,
  s1299_enviados_ate: r.tabelas_enviadas && r.s1299_enviados_ate ? `${r.s1299_enviados_ate}-01` : null,
  competencia_inicio: r.competencia_inicio ? `${r.competencia_inicio}-01` : null,
  class_trib: r.class_trib || null,
  cnae_prep: r.cnae_prep.replace(/\D/g, '') || null,
  aliq_rat: r.aliq_rat ? Number(r.aliq_rat) : null,
  fap: r.fap.trim() ? Number(r.fap.replace(',', '.')) : null,
  ind_porte: r.ind_porte,
  transmitir_dctfweb: r.transmitir_dctfweb,
  ativo: r.ativo,
  observacao: r.observacao.trim() || null,
})

function FormEmpresa({ inicial, clientes, jaCadastrados, onClose, onSalvo }: {
  inicial: Config | null
  clientes: Cliente[]
  jaCadastrados: Set<string>
  onClose: () => void
  onSalvo: () => void
}) {
  const [r, setR] = useState<Rascunho | null>(inicial ? paraRascunho(inicial) : null)
  const [buscando, setBuscando] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const opcoes = useMemo(() => clientes.filter((c) => c.cnpj && c.status !== 'encerrado' && !jaCadastrados.has(c.id)), [clientes, jaCadastrados])
  const cli = clientes.find((c) => c.id === r?.cliente_id) ?? null

  async function escolher(id: string) {
    const c = clientes.find((x) => x.id === id)
    if (!c?.cnpj) return
    setR({ cliente_id: c.id, desenquadramento_mei: '', tabelas_enviadas: false, s1299_enviados_ate: '', competencia_inicio: '', class_trib: '', cnae_prep: '', aliq_rat: '', fap: '1,0000', ind_porte: false, transmitir_dctfweb: true, ativo: true, observacao: '' })
    setErro(null)
    // CNAE principal (e a abertura, se faltar na Base) pela Receita
    setBuscando(true)
    try {
      const d = await consultarCnpj(c.cnpj, undefined, { serpro: consultarSerpro })
      const cnae = (d.atividadePrincipal ?? '').split(' - ')[0].replace(/\D/g, '').slice(0, 7)
      setR((atual) =>
        atual && atual.cliente_id === c.id
          ? { ...atual, cnae_prep: cnae || atual.cnae_prep, competencia_inicio: atual.competencia_inicio || (!c.data_abertura && d.abertura ? mes(d.abertura) : '') }
          : atual,
      )
    } catch {
      setErro('Não consegui consultar a Receita agora: preencha o CNAE à mão.')
    } finally {
      setBuscando(false)
    }
  }

  async function salvar() {
    if (!r) return
    const cfg = paraConfig(r)
    const { problemas } = empresaEfetiva(cfg, cli)
    if (problemas.length) return setErro(problemas.join(' '))
    setSalvando(true)
    const { error } = await supabase.from('esoc_empresas').upsert(cfg)
    setSalvando(false)
    if (error) return setErro(error.message)
    onSalvo()
  }

  const set = (p: Partial<Rascunho>) => r && setR({ ...r, ...p })
  const sugerida = classTribPorRegime(cli?.regime_tributario)

  return (
    <Modal
      title={inicial ? 'Editar empresa' : 'Adicionar empresa sem movimento'}
      subtitulo={cli ? `${cli.razao_social} · ${mascaraCnpj(cli.cnpj ?? '')}` : 'Escolha a empresa na Base de Clientes'}
      onClose={onClose}
      largura="max-w-3xl"
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" onClick={salvar} disabled={!r || salvando || buscando}>{salvando ? 'Salvando...' : 'Salvar'}</button>
        </>
      }
    >
      {!inicial && (
        <Field label="Empresa (Base de Clientes)">
          <BuscaCliente itens={opcoes} value={r?.cliente_id ?? ''} onChange={escolher} />
        </Field>
      )}
      {r && cli && (
        <>
          <div className="grid gap-2 rounded-2xl bg-white p-4 text-sm ring-1 ring-slate-200/70 sm:grid-cols-4">
            <div><div className="text-xs text-slate-500">CNPJ (Base)</div><div className="font-semibold tabular-nums">{mascaraCnpj(cli.cnpj ?? '')}</div></div>
            <div><div className="text-xs text-slate-500">Abertura (Base)</div><div className="font-semibold">{cli.data_abertura ? formatarData(cli.data_abertura) : 'não informada'}</div></div>
            <div><div className="text-xs text-slate-500">Regime (Base)</div><div className="font-semibold capitalize">{cli.regime_tributario ?? 'não informado'}</div></div>
            <div>
              <div className="text-xs text-slate-500">Procuração (Base)</div>
              <div className={`font-semibold ${cli.procuracao === 'concluida' ? 'text-emerald-700' : 'text-rose-700'}`}>{ROTULO_PROCURACAO[cli.procuracao ?? 'pendente'] ?? cli.procuracao}</div>
            </div>
            <p className="text-xs text-slate-500 sm:col-span-4">Esses dados são lidos da Base de Clientes a cada envio: se mudar lá, o eSocial usa o valor novo.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {(cli.regime_tributario === 'mei' || r.desenquadramento_mei) && (
              <Field label="Saiu do MEI para o Simples em (desenquadramento)" className="sm:col-span-2">
                <input className="input" type="month" value={r.desenquadramento_mei} onChange={(e) => set({ desenquadramento_mei: e.target.value })} />
                <span className="mt-1 block text-xs text-slate-500">
                  {r.desenquadramento_mei
                    ? 'O eSocial começa neste mês, como Simples Nacional (classificação 01), e a empresa não fica oculta em "Desconsiderar MEI".'
                    : 'Preencha se a empresa saiu do MEI: o envio passa a valer a partir do desenquadramento.'}
                </span>
              </Field>
            )}
            <Field label="Mês de início no eSocial">
              <input className="input" type="month" value={r.competencia_inicio} onChange={(e) => set({ competencia_inicio: e.target.value })} />
              <span className="mt-1 block text-xs text-slate-500">
                {r.competencia_inicio
                  ? 'Informado aqui (prevalece sobre a Base e o desenquadramento).'
                  : r.desenquadramento_mei
                    ? `Vazio: usa o desenquadramento do MEI (${competenciaBR(`${r.desenquadramento_mei}-01`)}).`
                    : cli.data_abertura
                      ? `Vazio: usa a abertura da Base (${competenciaBR(cli.data_abertura)}).`
                      : 'Sem abertura na Base: informe o mês.'}
              </span>
            </Field>
            <Field label={buscando ? 'CNAE preponderante (consultando a Receita...)' : 'CNAE preponderante (7 dígitos)'}>
              <input className="input tabular-nums" value={r.cnae_prep} onChange={(e) => set({ cnae_prep: e.target.value })} placeholder="Ex.: 4751201" />
            </Field>
            <Field label="Classificação tributária (Tabela 08)" className="sm:col-span-2">
              <Select
                value={r.class_trib}
                onChange={(v) => set({ class_trib: v })}
                vazio={`Pela Base (regime): ${CLASSIFICACOES.find((c) => c.value === sugerida)?.label ?? sugerida}`}
                opcoes={CLASSIFICACOES}
              />
            </Field>
            <Field label="RAT (Anexo V do Decreto 3.048/1999)">
              <Select value={r.aliq_rat} onChange={(v) => set({ aliq_rat: v })} vazio="Não informar" opcoes={[{ value: '1', label: '1% - risco leve' }, { value: '2', label: '2% - risco médio' }, { value: '3', label: '3% - risco grave' }]} />
            </Field>
            <Field label="FAP (vazio = 1,0000)">
              <input className="input tabular-nums" value={r.fap} onChange={(e) => set({ fap: e.target.value })} placeholder="1,0000" />
            </Field>
            {(r.class_trib || sugerida) === '99' && (
              <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
                <input type="checkbox" checked={r.ind_porte} onChange={(e) => set({ ind_porte: e.target.checked })} /> ME ou EPP fora do Simples (indPorte)
              </label>
            )}
            <label className="flex items-start gap-2 rounded-xl bg-white p-3 text-sm text-slate-700 ring-1 ring-slate-200/70 sm:col-span-2">
              <input type="checkbox" className="mt-0.5" checked={r.tabelas_enviadas} onChange={(e) => set({ tabelas_enviadas: e.target.checked })} />
              <span>
                <b>Já tem S-1000 e S-1005 no eSocial</b> (enviados por outro sistema): o portal não envia esses dois e vai direto para o S-1299 dos meses que faltam.
                <span className="block text-xs text-slate-500">Mesmo sem marcar, se o eSocial responder que já existem, o portal reconhece e segue.</span>
              </span>
            </label>
            {r.tabelas_enviadas && (
              <Field label="S-1299 já enviados (fechados) até" className="sm:col-span-2">
                <input className="input" type="month" value={r.s1299_enviados_ate} onChange={(e) => set({ s1299_enviados_ate: e.target.value })} />
                <span className="mt-1 block text-xs text-slate-500">
                  {r.s1299_enviados_ate
                    ? `O portal envia só a partir de ${competenciaBR(proximoMes(r.s1299_enviados_ate))}, até o mês anterior ao do envio.`
                    : 'Vazio: o portal considera todos os meses desde o início em aberto.'}
                </span>
              </Field>
            )}
            <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
              <input type="checkbox" checked={r.transmitir_dctfweb} onChange={(e) => set({ transmitir_dctfweb: e.target.checked })} /> Transmitir a DCTFWeb junto com o S-1299 (transDCTFWeb)
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
              <input type="checkbox" checked={r.ativo} onChange={(e) => set({ ativo: e.target.checked })} /> Envio ativo (entra no "Processar todas" e no envio automático mensal)
            </label>
            <Field label="Observação" className="sm:col-span-2">
              <input className="input" value={r.observacao} onChange={(e) => set({ observacao: e.target.value })} />
            </Field>
          </div>
        </>
      )}
      <p className="text-xs text-slate-500">
        Os eventos são assinados e transmitidos com o certificado da ASAP. A empresa precisa ter dado procuração eletrônica à ASAP no e-CAC com os perfis do eSocial e da DCTFWeb; sem ela o eSocial recusa e o portal mostra "Falta de procuração".
      </p>
      {erro && <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{erro}</div>}
    </Modal>
  )
}

// -----------------------------------------------------------------------------------------------

// -----------------------------------------------------------------------------------------------
// Certificado do escritório: enviado pelo portal (funciona no celular), guardado criptografado no servidor

function CertificadoEscritorio({ session, atual, integra, onClose, onSalvo }: { session: Session; atual: StatusServidor['certificado']; integra: boolean; onClose: () => void; onSalvo: () => void }) {
  const [chave, setChave] = useState('')
  const [segredo, setSegredo] = useState('')
  const [salvandoIntegra, setSalvandoIntegra] = useState(false)

  async function salvarIntegra() {
    setSalvandoIntegra(true)
    setErro(null)
    try {
      await chamarApi(session, '/api/integra-credenciais', { consumerKey: chave, consumerSecret: segredo })
      setChave('')
      setSegredo('')
      setOk('Credenciais do Integra Contador salvas.')
      onSalvo()
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    } finally {
      setSalvandoIntegra(false)
    }
  }

  const [arquivo, setArquivo] = useState<File | null>(null)
  const [senha, setSenha] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)

  async function salvar() {
    if (!arquivo || !senha) return
    setSalvando(true)
    setErro(null)
    try {
      const bytes = new Uint8Array(await arquivo.arrayBuffer())
      let bin = ''
      for (const b of bytes) bin += String.fromCharCode(b)
      const r = await chamarApi<{ certificado: { cnpj: string; titular: string | null; validade: string } }>(session, '/api/esocial-certificado', { pfxBase64: btoa(bin), senha })
      setSenha('')
      setOk(`Certificado salvo: ${r.certificado.titular ?? mascaraCnpj(r.certificado.cnpj)} · válido até ${formatarData(r.certificado.validade)}.`)
      onSalvo()
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Modal
      title="Certificado do escritório"
      subtitulo="e-CNPJ A1 da ASAP usado para assinar e transmitir ao eSocial"
      onClose={onClose}
      largura="max-w-xl"
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>Fechar</button>
          <button className="btn-primary" onClick={salvar} disabled={!arquivo || !senha || salvando}>{salvando ? 'Conferindo...' : 'Salvar certificado'}</button>
        </>
      }
    >
      <div className="rounded-2xl bg-white p-4 text-sm ring-1 ring-slate-200/70">
        {atual ? (
          <>Em uso: <b>{atual.titular ?? mascaraCnpj(atual.cnpj ?? '')}</b> · válido até <b>{formatarData(atual.validade)}</b></>
        ) : (
          <span className="text-rose-700">Nenhum certificado cadastrado ainda.</span>
        )}
      </div>
      <Field label="Arquivo do certificado (.pfx ou .p12)">
        <input className="input" type="file" accept=".pfx,.p12,application/x-pkcs12" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
      </Field>
      <Field label="Senha do certificado">
        <input className="input" type="password" autoComplete="off" value={senha} onChange={(e) => setSenha(e.target.value)} />
      </Field>
      <p className="text-xs text-slate-500">
        O servidor confere se o arquivo abre com a senha e se está válido, e guarda os dois criptografados. A senha não fica aberta no banco e não volta para a tela. Para trocar (certificado renovado), é só enviar o novo.
      </p>
      <div className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200/70">
        <div className="text-sm font-bold text-slate-800">
          Integra Contador (Serpro) <span className={`ml-1 text-xs font-semibold ${integra ? 'text-emerald-700' : 'text-slate-500'}`}>{integra ? '· configurado' : '· não configurado'}</span>
        </div>
        <p className="text-xs text-slate-500">Usado para puxar o recibo da DCTFWeb com a notificação da MAED. A autenticação usa o certificado da ASAP acima.</p>
        <Field label="Consumer Key">
          <input className="input" autoComplete="off" value={chave} onChange={(e) => setChave(e.target.value)} />
        </Field>
        <Field label="Consumer Secret">
          <input className="input" type="password" autoComplete="off" value={segredo} onChange={(e) => setSegredo(e.target.value)} />
        </Field>
        <div className="flex justify-end">
          <button className="btn-secondary btn-sm" onClick={salvarIntegra} disabled={!chave.trim() || !segredo.trim() || salvandoIntegra}>
            {salvandoIntegra ? 'Salvando...' : integra ? 'Trocar credenciais' : 'Salvar credenciais'}
          </button>
        </div>
      </div>
      {ok && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{ok}</div>}
      {erro && <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{erro}</div>}
    </Modal>
  )
}

function Historico({ cfg, cli, eventos, ambiente, onClose, onAlterado }: { cfg: Config; cli: Cliente | null; eventos: Evento[]; ambiente: number; onClose: () => void; onAlterado: () => void }) {
  const [erro, setErro] = useState<string | null>(null)
  const [manual, setManual] = useState<{ tipo: TipoEvento; recibo: string } | null>(null)
  const inicio = empresaEfetiva(cfg, cli).empresa.competencia_inicio || null

  async function liberar(ev: Evento) {
    const { error } = await supabase.from('esoc_eventos').update({ resolvido: true }).eq('id', ev.id)
    if (error) setErro(error.message)
    else onAlterado()
  }

  async function registrarManual() {
    if (!manual) return
    const { error } = await supabase.from('esoc_eventos').insert({
      cliente_id: cfg.cliente_id,
      tipo: manual.tipo,
      competencia: inicio,
      ambiente,
      status: 'processado',
      origem: 'manual',
      recibo: manual.recibo.trim() || null,
      desc_resposta: 'Enviado por outro sistema (registrado manualmente no portal).',
      processado_em: new Date().toISOString(),
    })
    if (error) return setErro(error.message)
    setManual(null)
    onAlterado()
  }

  async function verXml(ev: Evento) {
    const { data, error } = await supabase.from('esoc_eventos').select('xml').eq('id', ev.id).single()
    if (error || !data?.xml) return setErro(error?.message ?? 'Evento sem XML.')
    baixar(`${ev.tipo}_${cli?.cnpj ?? ''}_${ev.competencia?.slice(0, 7) ?? ''}_${ev.id_evento ?? ev.id}.xml`, data.xml, 'application/xml')
  }

  const processado = (t: TipoEvento) => eventos.some((e) => e.tipo === t && e.status === 'processado')

  return (
    <Modal title="Histórico no eSocial" subtitulo={`${cli?.razao_social ?? ''} · ${mascaraCnpj(cli?.cnpj ?? '')}`} onClose={onClose} largura="max-w-5xl">
      {erro && <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{erro}</div>}
      {eventos.some((e) => e.status === 'erro' && !e.resolvido && e.falta_procuracao) && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{MENSAGEM_PROCURACAO}</div>
      )}
      {(!processado('S-1000') || !processado('S-1005')) && (
        <div className="space-y-2 rounded-2xl bg-white p-4 ring-1 ring-slate-200/70">
          <p className="text-sm text-slate-600">
            Já enviou o S-1000 ou o S-1005 por outro sistema? Registre aqui para o portal seguir direto para o S-1299 (o eSocial recusa um segundo S-1000 com a mesma validade).
          </p>
          {manual ? (
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Evento">
                <Select value={manual.tipo} onChange={(v) => setManual({ ...manual, tipo: v as TipoEvento })} opcoes={(['S-1000', 'S-1005'] as const).filter((t) => !processado(t))} />
              </Field>
              <Field label="Recibo (opcional)" className="min-w-60 flex-1">
                <input className="input" value={manual.recibo} onChange={(e) => setManual({ ...manual, recibo: e.target.value })} />
              </Field>
              <button className="btn-primary" onClick={registrarManual}>Registrar</button>
              <button className="btn-ghost" onClick={() => setManual(null)}>Cancelar</button>
            </div>
          ) : (
            <button className="btn-secondary btn-sm" onClick={() => setManual({ tipo: processado('S-1000') ? 'S-1005' : 'S-1000', recibo: '' })}>
              Registrar envio feito por fora
            </button>
          )}
        </div>
      )}
      <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200/70">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
            <tr>
              <th className="px-3 py-2">Evento</th>
              <th className="px-3 py-2">Competência</th>
              <th className="px-3 py-2">Situação</th>
              <th className="px-3 py-2">Enviado em</th>
              <th className="px-3 py-2">Protocolo / recibo</th>
              <th className="px-3 py-2">Retorno</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {eventos.map((ev) => (
              <tr key={ev.id} className="align-top">
                <td className="px-3 py-2 font-semibold whitespace-nowrap">{ev.tipo}{ev.origem === 'manual' && <span className="ml-1 text-xs font-normal text-slate-400">(manual)</span>}</td>
                <td className="px-3 py-2 tabular-nums">{competenciaBR(ev.competencia)}</td>
                <td className="px-3 py-2">
                  <Badge cor={COR_STATUS[ev.status]}>{ev.falta_procuracao ? 'Falta de procuração' : ev.origem === 'existente' ? 'Já existia no eSocial' : ROTULO_STATUS[ev.status]}{ev.status === 'erro' && ev.resolvido ? ' (liberado)' : ''}</Badge>
                </td>
                <td className="px-3 py-2 whitespace-nowrap">{formatarData(ev.enviado_em)}</td>
                <td className="px-3 py-2 text-xs break-all text-slate-600">{ev.recibo ? `Recibo ${ev.recibo}` : ev.protocolo ?? '—'}</td>
                <td className="px-3 py-2 text-xs text-slate-600">
                  {ev.cd_resposta !== null && <div>{ev.cd_resposta} - {ev.desc_resposta}</div>}
                  {ev.ocorrencias?.map((o, i) => (
                    <div key={i} className={o.tipo === '1' ? 'text-rose-700' : 'text-amber-700'}>
                      {o.codigo}: {o.descricao}{o.localizacao ? ` (${o.localizacao})` : ''}
                    </div>
                  ))}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {ev.id_evento && <button className="icon-btn" title="Baixar XML assinado" onClick={() => verXml(ev)}><FileCode className="h-4 w-4" /></button>}
                  {ev.status === 'erro' && !ev.resolvido && <button className="btn-secondary btn-sm" onClick={() => liberar(ev)}>Liberar reenvio</button>}
                </td>
              </tr>
            ))}
            {!eventos.length && (
              <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-400">Nada enviado ainda neste ambiente.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}

// -----------------------------------------------------------------------------------------------
// Enviados em atraso: S-1299 (e a DCTFWeb) transmitidos depois do dia 15 do mês seguinte → MAED

type Atraso = { ev: Evento; cli: Cliente | null; prazo: string; dias: number }

type Puxada = { estado: 'puxando' | 'ok' | 'sem_maed' | 'erro'; mensagem?: string; pdf?: string }

/** Busca o recibo da DCTFWeb no Integra Contador, lê a notificação da MAED e grava no evento. */
async function puxarMaed(session: Session, a: Atraso): Promise<Puxada> {
  try {
    const r = await chamarApi<{ pdf: string }>(session, '/api/integra-recibo', { eventoId: a.ev.id })
    const texto = await textoDoPdf(base64ParaBytes(r.pdf))
    const m = lerMaedDoRecibo(texto)
    if (!m.encontrada) return { estado: 'sem_maed', mensagem: 'O recibo não traz notificação de MAED.', pdf: r.pdf }
    const { error } = await supabase
      .from('esoc_eventos')
      .update({
        ...(m.valor !== null ? { maed_valor: m.valor } : {}),
        maed_vencimento: m.vencimento,
        maed_notificacao: m.notificacao,
        maed_trecho: m.trecho,
      })
      .eq('id', a.ev.id)
    if (error) return { estado: 'erro', mensagem: error.message, pdf: r.pdf }
    return { estado: 'ok', mensagem: m.valor === null ? 'MAED encontrada, mas sem valor legível: confira no recibo.' : undefined, pdf: r.pdf }
  } catch (e) {
    return { estado: 'erro', mensagem: e instanceof Error ? e.message : String(e) }
  }
}

function LinhaAtraso({ a, puxada, podePuxar, onPuxar, onAlterado }: { a: Atraso; puxada?: Puxada; podePuxar: boolean; onPuxar: () => void; onAlterado: () => void }) {
  const [valor, setValor] = useState(a.ev.maed_valor === null ? '' : moedaDigitada(String(a.ev.maed_valor).replace('.', ',')))
  const [erro, setErro] = useState<string | null>(null)
  useEffect(() => {
    setValor(a.ev.maed_valor === null ? '' : moedaDigitada(String(a.ev.maed_valor).replace('.', ',')))
  }, [a.ev.maed_valor])

  async function gravar(campos: Partial<Evento>) {
    const { error } = await supabase.from('esoc_eventos').update(campos).eq('id', a.ev.id)
    if (error) setErro(error.message)
    else onAlterado()
  }

  return (
    <tr className={`align-top ${a.ev.maed_paga || a.ev.maed_nao_gera ? 'opacity-60' : ''}`}>
      <td className="px-3 py-2">
        <div className="font-semibold text-slate-800">{a.cli?.razao_social ?? '—'}</div>
        <div className="text-xs text-slate-500 tabular-nums">{mascaraCnpj(a.cli?.cnpj ?? '')}</div>
        {erro && <div className="text-xs text-rose-700">{erro}</div>}
        {puxada?.mensagem && <div className={`text-xs ${puxada.estado === 'erro' ? 'text-rose-700' : 'text-slate-500'}`}>{puxada.mensagem}</div>}
      </td>
      <td className="px-3 py-2 tabular-nums">{competenciaBR(a.ev.competencia)}</td>
      <td className="px-3 py-2 tabular-nums whitespace-nowrap">{formatarData(a.prazo)} · {formatarData(a.ev.enviado_em)}</td>
      <td className="px-3 py-2 text-right tabular-nums">{a.dias}</td>
      <td className="px-3 py-2 text-right tabular-nums">{formatarMoeda(multaMinimaEstimada(a.cli?.regime_tributario))}</td>
      <td className="px-3 py-2">
        <input
          className="input w-28 tabular-nums"
          inputMode="decimal"
          value={valor}
          placeholder="R$ 0,00"
          onChange={(e) => setValor(e.target.value)}
          onBlur={() => {
            const v = lerNumeroBR(valor)
            setValor(v === null ? '' : moedaDigitada(valor))
            if (v !== a.ev.maed_valor) gravar({ maed_valor: v })
          }}
        />
        {(a.ev.maed_vencimento || a.ev.maed_notificacao) && (
          <div className="mt-1 text-xs text-slate-500">
            {a.ev.maed_vencimento && <>Vence {formatarData(a.ev.maed_vencimento)}</>}
            {a.ev.maed_notificacao && <> · Notif. {a.ev.maed_notificacao}</>}
          </div>
        )}
      </td>
      <td className="px-3 py-2 whitespace-nowrap">
        <div className="flex flex-col items-start gap-1">
          <button className="btn-secondary btn-sm" disabled={!podePuxar || puxada?.estado === 'puxando'} onClick={onPuxar} title="Buscar o recibo da DCTFWeb pelo Integra Contador e ler a MAED">
            <Download className="h-4 w-4" />
            {puxada?.estado === 'puxando' ? 'Puxando...' : a.ev.maed_consultado_em ? 'Puxar de novo' : 'Puxar da DCTFWeb'}
          </button>
          {puxada?.pdf && (
            <button className="btn-ghost btn-sm" onClick={() => window.open(URL.createObjectURL(new Blob([base64ParaBytes(puxada.pdf!) as BlobPart], { type: 'application/pdf' })), '_blank')}>
              <FileCode className="h-4 w-4" />
              Ver recibo
            </button>
          )}
        </div>
      </td>
      <td className="px-3 py-2 whitespace-nowrap">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={a.ev.maed_paga} onChange={(e) => gravar({ maed_paga: e.target.checked, maed_paga_em: e.target.checked ? new Date().toISOString().slice(0, 10) : null })} />
          {a.ev.maed_paga ? (
            <input className="input w-36" type="date" value={a.ev.maed_paga_em ?? ''} onChange={(e) => gravar({ maed_paga_em: e.target.value || null })} />
          ) : (
            <span className="text-xs text-slate-500">A pagar</span>
          )}
        </label>
        <label className="mt-1 flex items-center gap-2 text-xs text-slate-600" title="DCTFWeb sem movimento não obrigatória (em geral só a primeira competência sem movimento é exigida): some da lista e dos totais">
          <input type="checkbox" checked={a.ev.maed_nao_gera} onChange={(e) => gravar({ maed_nao_gera: e.target.checked })} />
          Não gera multa
        </label>
      </td>
    </tr>
  )
}

function ListaAtrasos({ session, atrasos, ambiente, integra, onAlterado }: { session: Session; atrasos: Atraso[]; ambiente: number; integra: boolean; onAlterado: () => void }) {
  const [soAPagar, setSoAPagar] = useState(true)
  const [empresaFiltro, setEmpresaFiltro] = useState('')
  const [mostrarNaoGera, setMostrarNaoGera] = useState(false)
  // "Não gera multa" é ignorado (some da lista e dos totais), a não ser que peça para mostrar
  const validos = atrasos.filter((a) => !a.ev.maed_nao_gera)
  const ignorados = atrasos.length - validos.length
  const empresas = [...new Map(atrasos.map((a) => [a.ev.cliente_id, a.cli?.razao_social ?? '—'])).entries()].sort((x, y) => x[1].localeCompare(y[1]))
  const [puxadas, setPuxadas] = useState<Record<string, Puxada>>({})
  const [puxandoTodas, setPuxandoTodas] = useState(false)
  const lista = (mostrarNaoGera ? atrasos : validos)
    .filter((a) => !empresaFiltro || a.ev.cliente_id === empresaFiltro)
    .filter((a) => !soAPagar || !a.ev.maed_paga || a.ev.maed_nao_gera)
  const aPagar = validos.filter((a) => !a.ev.maed_paga && (!empresaFiltro || a.ev.cliente_id === empresaFiltro))
  const totalAPagar = aPagar.reduce((s, a) => s + (a.ev.maed_valor ?? multaMinimaEstimada(a.cli?.regime_tributario)), 0)
  const podePuxar = ambiente === 1 && integra

  async function puxar(a: Atraso) {
    setPuxadas((m) => ({ ...m, [a.ev.id]: { estado: 'puxando' } }))
    const r = await puxarMaed(session, a)
    setPuxadas((m) => ({ ...m, [a.ev.id]: r }))
    return r
  }

  async function puxarTodas() {
    setPuxandoTodas(true)
    for (const a of lista.filter((x) => !x.ev.maed_paga && !x.ev.maed_nao_gera)) await puxar(a)
    setPuxandoTodas(false)
    onAlterado()
  }

  function exportar() {
    const arq = gerarXlsxAbas([
      {
        aba: 'Enviados em atraso',
        colunas: [
          { titulo: 'Empresa', largura: 40 },
          { titulo: 'CNPJ', largura: 20 },
          { titulo: 'Competência', largura: 12 },
          { titulo: 'Prazo', tipo: 'data', largura: 12 },
          { titulo: 'Transmitida em', tipo: 'data', largura: 14 },
          { titulo: 'Dias de atraso', tipo: 'numero', largura: 13 },
          { titulo: 'Recibo eSocial', largura: 26 },
          { titulo: 'Multa mínima estimada', tipo: 'moeda', largura: 18 },
          { titulo: 'Valor da MAED', tipo: 'moeda', largura: 15 },
          { titulo: 'Vencimento da MAED', tipo: 'data', largura: 15 },
          { titulo: 'Notificação', largura: 22 },
          { titulo: 'Situação', largura: 12 },
          { titulo: 'Paga em', tipo: 'data', largura: 12 },
          { titulo: 'Não gera multa', largura: 14 },
        ],
        linhas: lista.map((a) => [
          a.cli?.razao_social ?? '',
          mascaraCnpj(a.cli?.cnpj ?? ''),
          competenciaBR(a.ev.competencia),
          a.prazo,
          a.ev.enviado_em.slice(0, 10),
          a.dias,
          a.ev.recibo ?? '',
          multaMinimaEstimada(a.cli?.regime_tributario),
          a.ev.maed_valor,
          a.ev.maed_vencimento,
          a.ev.maed_notificacao ?? '',
          a.ev.maed_paga ? 'Paga' : 'A pagar',
          a.ev.maed_paga_em,
          a.ev.maed_nao_gera ? 'Sim' : '',
        ]),
      },
    ])
    baixar(`esocial-enviados-em-atraso-${new Date().toISOString().slice(0, 10)}.xlsx`, arq, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-3 text-sm shadow-sm ring-1 ring-slate-200/70">
        <span>
          <b>{validos.length}</b> competência(s) em atraso · <b>{aPagar.length}</b> MAED a pagar · estimado <b>{formatarMoeda(totalAPagar)}</b>
          {ignorados > 0 && <span className="text-slate-500"> · {ignorados} marcada(s) "Não gera multa"</span>}
        </span>
        <div className="w-64">
          <Select value={empresaFiltro} onChange={setEmpresaFiltro} vazio={`Todas as empresas (${empresas.length})`} opcoes={empresas.map(([id, nome]) => ({ value: id, label: nome }))} />
        </div>
        <label className="ml-auto flex items-center gap-2"><input type="checkbox" checked={soAPagar} onChange={(e) => setSoAPagar(e.target.checked)} /> Só as não pagas</label>
        {ignorados > 0 && (
          <label className="flex items-center gap-2"><input type="checkbox" checked={mostrarNaoGera} onChange={(e) => setMostrarNaoGera(e.target.checked)} /> Mostrar "Não gera multa"</label>
        )}
        <button className="btn-primary btn-sm" onClick={puxarTodas} disabled={!podePuxar || puxandoTodas || !lista.some((a) => !a.ev.maed_paga && !a.ev.maed_nao_gera)}>
          <Download className="h-4 w-4" />
          {puxandoTodas ? 'Puxando...' : 'Puxar MAED de todas'}
        </button>
        <button className="btn-secondary btn-sm" onClick={exportar} disabled={!lista.length}><Download className="h-4 w-4" />Excel</button>
      </div>
      {!podePuxar && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          {ambiente !== 1
            ? 'Puxar a MAED só funciona na produção oficial: na produção restrita não existe DCTFWeb de verdade.'
            : 'Para puxar a MAED, cadastre as credenciais do Integra Contador em "Trocar certificado" (só administradores).'}
        </div>
      )}
      <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
            <tr>
              <th className="px-3 py-2">Empresa</th>
              <th className="px-3 py-2">Competência</th>
              <th className="px-3 py-2">Prazo · transmitida</th>
              <th className="px-3 py-2 text-right">Dias de atraso</th>
              <th className="px-3 py-2 text-right">Multa estimada</th>
              <th className="px-3 py-2">Valor da MAED</th>
              <th className="px-3 py-2">DCTFWeb</th>
              <th className="px-3 py-2">Pagamento / multa</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lista.map((a) => <LinhaAtraso key={a.ev.id} a={a} puxada={puxadas[a.ev.id]} podePuxar={podePuxar} onPuxar={() => puxar(a).then(onAlterado)} onAlterado={onAlterado} />)}
            {!lista.length && <tr><td colSpan={8} className="px-3 py-8 text-center text-slate-400">Nenhuma competência transmitida em atraso{soAPagar ? ' com MAED a pagar' : ''}.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">
        Prazo: dia 15 do mês seguinte à competência (MOS S-1.3; IN RFB 2.005/2021) — confira quando o dia 15 cair em fim de semana ou feriado. "Puxar da DCTFWeb" busca, pelo Integra Contador, o recibo de entrega da declaração e lê a Notificação de Lançamento da MAED (valor, vencimento e número): confira no "Ver recibo". O DARF da MAED continua sendo emitido no e-CAC (o serviço do Serpro para isso ainda não está em produção). Multa mínima: R$ 200,00 sem movimento (Lei 8.212/1991, art. 32-A, § 3º, I), com redução de 50% para ME/EPP do Simples e de 90% para o MEI (LC 123/2006, art. 38-B).
      </p>
    </div>
  )
}

// -----------------------------------------------------------------------------------------------

export function EsocialSemMovimento({ session }: { session: Session }) {
  const [configs, setConfigs] = useState<Config[]>([])
  const [eventos, setEventos] = useState<Evento[]>([])
  const [clientes, setClientes] = useState<Cliente[]>([])
  const [servidor, setServidor] = useState<StatusServidor | null>(null)
  const [erroServidor, setErroServidor] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [editando, setEditando] = useState<Config | 'nova' | null>(null)
  const [historico, setHistorico] = useState<string | null>(null)
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set())
  const [rodada, setRodada] = useState<string[] | null>(null)
  const [modoRodada, setModoRodada] = useState<'enviar' | 'verificar'>('enviar')
  // Verificar no eSocial/DCTFWeb antes de enviar (lembrado neste navegador)
  const [verificarAntes, setVerificarAntes] = useState(() => {
    try {
      return localStorage.getItem('esocial-verificar-antes') !== '0'
    } catch {
      return true
    }
  })
  const mudarVerificarAntes = (v: boolean) => {
    setVerificarAntes(v)
    try {
      localStorage.setItem('esocial-verificar-antes', v ? '1' : '0')
    } catch {
      // sem armazenamento: vale só nesta visita
    }
  }
  const [liberarNaRodada, setLiberarNaRodada] = useState(false)
  const [busca, setBusca] = useState('')
  const [aba, setAba] = useState<'sem' | 'com' | 'atrasos'>('sem')
  const [filtroStatus, setFiltroStatus] = useState<CodigoStatus | ''>('')
  // Filtro por evento: "S-1000:erro" = S-1000 recusado, etc.
  const [filtroEvento, setFiltroEvento] = useState('')
  const [motivo, setMotivo] = useState<{ clienteId: string; tipo?: TipoEvento } | null>(null)
  // MEI fora da lista (regime "MEI" na Base de Clientes); lembrado neste navegador
  const [desconsiderarMei, setDesconsiderarMei] = useState(() => {
    try {
      return localStorage.getItem('esocial-desconsiderar-mei') !== '0'
    } catch {
      return true
    }
  })
  const mudarDesconsiderarMei = (v: boolean) => {
    setDesconsiderarMei(v)
    setSelecionadas(new Set())
    try {
      localStorage.setItem('esocial-desconsiderar-mei', v ? '1' : '0')
    } catch {
      // sem armazenamento: vale só nesta visita
    }
  }
  // DCTFWeb (Integra Contador, pago) só para o que o eSocial não responder (lembrado neste navegador)
  const [usarDctfweb, setUsarDctfweb] = useState(() => {
    try {
      return localStorage.getItem('esocial-usar-dctfweb') === '1'
    } catch {
      return false
    }
  })
  const mudarUsarDctfweb = (v: boolean) => {
    setUsarDctfweb(v)
    try {
      localStorage.setItem('esocial-usar-dctfweb', v ? '1' : '0')
    } catch {
      // sem armazenamento: vale só nesta visita
    }
  }
  const [certAberto, setCertAberto] = useState(false)

  // Ambiente escolhido na tela para ver e enviar (lembrado neste navegador); sem escolha, o padrão do servidor
  const [escolhaAmbiente, setEscolhaAmbiente] = useState<1 | 2 | null>(() => {
    try {
      const v = localStorage.getItem('esocial-ambiente')
      return v === '1' ? 1 : v === '2' ? 2 : null
    } catch {
      return null
    }
  })
  const ambiente: 1 | 2 = escolhaAmbiente ?? servidor?.ambiente ?? 2
  const escolherAmbiente = (a: 1 | 2) => {
    setEscolhaAmbiente(a)
    try {
      localStorage.setItem('esocial-ambiente', String(a))
    } catch {
      // sem armazenamento: vale só nesta visita
    }
  }
  // Envio para a produção oficial pede confirmação
  const [confirmarProducao, setConfirmarProducao] = useState<{ ids: string[]; liberar: boolean } | null>(null)
  const iniciarRodada = (ids: string[], liberar: boolean) => {
    if (!ids.length) return
    setModoRodada('enviar')
    if (ambiente === 1) return setConfirmarProducao({ ids, liberar })
    setLiberarNaRodada(liberar)
    setRodada(ids)
  }
  /** Só pesquisa no eSocial/DCTFWeb o que já existe (sem enviar); o pop-up oferece "Enviar agora só o que falta". */
  const iniciarVerificacao = (ids: string[]) => {
    if (!ids.length) return
    setModoRodada('verificar')
    setLiberarNaRodada(false)
    setRodada(ids)
  }

  const ambienteRef = useRef(2)
  useEffect(() => {
    ambienteRef.current = ambiente
  }, [ambiente])

  /** Recarrega tudo e devolve os eventos do ambiente atual (usado pela rodada de envio). */
  const carregar = useCallback(async (): Promise<Evento[]> => {
    const [e, ev, c] = await comRetentativa(() =>
      Promise.all([
        supabase.from('esoc_empresas').select('*'),
        supabase
          .from('esoc_eventos')
          .select('id, cliente_id, tipo, competencia, ambiente, status, origem, resolvido, falta_procuracao, id_evento, protocolo, recibo, cd_resposta, desc_resposta, ocorrencias, maed_valor, maed_paga, maed_paga_em, maed_observacao, maed_vencimento, maed_notificacao, maed_consultado_em, maed_trecho, maed_nao_gera, enviado_em, processado_em')
          .order('enviado_em', { ascending: false }),
        supabase.from('adm_clientes').select('id, codigo, razao_social, cnpj, data_abertura, regime_tributario, procuracao, status, data_encerramento, motivo_encerramento').order('razao_social'),
      ]),
    )
    setErro(e.error?.message ?? ev.error?.message ?? c.error?.message ?? null)
    // Todas as empresas da Base de Clientes (com CNPJ e não encerradas) entram como "sem movimento"
    let cfgs = (e.data as Config[]) ?? []
    const comConfig = new Set(cfgs.map((x) => x.cliente_id))
    // Só matrizes (filiais ficam de fora por enquanto)
    const faltam = ((c.data as Cliente[]) ?? []).filter((x) => ehMatriz(x.cnpj) && x.status !== 'encerrado' && !comConfig.has(x.id))
    if (!e.error && faltam.length) {
      const { error: e2 } = await supabase.from('esoc_empresas').upsert(
        faltam.map((x) => ({ cliente_id: x.id })),
        { onConflict: 'cliente_id', ignoreDuplicates: true },
      )
      if (e2) setErro(e2.message)
      else cfgs = ((await supabase.from('esoc_empresas').select('*')).data as Config[]) ?? cfgs
    }
    setConfigs(cfgs)
    setEventos((ev.data as Evento[]) ?? [])
    setClientes((c.data as Cliente[]) ?? [])
    setCarregando(false)
    return ((ev.data as Evento[]) ?? []).filter((x) => x.ambiente === ambienteRef.current)
  }, [])

  const lerStatus = useCallback(
    () =>
      chamarApi<StatusServidor>(session, '/api/esocial-status').then(
        (s) => {
          setServidor(s)
          setErroServidor(null)
        },
        (e) => setErroServidor(e.message),
      ),
    [session],
  )

  useEffect(() => {
    carregar()
    lerStatus()
  }, [carregar, lerStatus])

  const clientePorId = useMemo(() => new Map(clientes.map((c) => [c.id, c])), [clientes])
  const eventosDoAmbiente = useMemo(() => eventos.filter((e) => e.ambiente === ambiente), [eventos, ambiente])
  const porEmpresa = useMemo(() => {
    const m = new Map<string, Evento[]>()
    for (const ev of eventosDoAmbiente) m.set(ev.cliente_id, [...(m.get(ev.cliente_id) ?? []), ev])
    return m
  }, [eventosDoAmbiente])

  const todasLinhas = useMemo(() => {
    return configs
      .filter((cfg) => {
        const cli = clientePorId.get(cfg.cliente_id)
        // Baixada continua na lista enquanto faltar algum mês até a baixa (ver o filtro depois do próximo passo)
        const noControle = cli?.status !== 'encerrado' || (cli.motivo_encerramento === 'baixa' && !!cli.data_encerramento)
        return noControle && ehMatriz(cli?.cnpj) && !(desconsiderarMei && cli?.regime_tributario === 'mei' && !cfg.desenquadramento_mei)
      })
      .map((cfg) => {
        const cli = clientePorId.get(cfg.cliente_id) ?? null
        const { empresa, problemas } = empresaEfetiva(cfg, cli)
        const evs = porEmpresa.get(cfg.cliente_id) ?? []
        const encerradaEm = cli?.status === 'encerrado' ? (cli.data_encerramento ?? null) : null
        const passo = problemas.length
          ? null
          : proximoPasso(empresa.competencia_inicio, evs, new Date(), { tabelasJaEnviadas: !!cfg.tabelas_enviadas, s1299EnviadosAte: cfg.s1299_enviados_ate ?? null, encerradaEm })
        const procuracaoRecusada = evs.some((x) => x.status === 'erro' && !x.resolvido && x.falta_procuracao)
        const ultimo1299 =
          [...evs.filter((x) => x.tipo === 'S-1299' && x.status === 'processado' && x.competencia).map((x) => x.competencia!), ...(cfg.tabelas_enviadas && cfg.s1299_enviados_ate ? [cfg.s1299_enviados_ate] : [])]
            .sort()
            .at(-1) ?? null
        const st = (t: TipoEvento) =>
          cfg.tabelas_enviadas || evs.some((x) => x.tipo === t && x.status === 'processado' && x.origem === 'existente')
            ? 'existente'
            : evs.find((x) => x.tipo === t && x.status === 'processado')
              ? 'processado'
              : (evs.find((x) => x.tipo === t)?.status ?? null)
        const verificada = evs.length > 0 || !!cfg.tabelas_enviadas || (!!cfg.verificado_em && cfg.verificacao?.ambiente === ambiente)
        const status = statusEmpresa({ problemas, passo, verificada, procuracao: procuracaoRecusada }, empresa.competencia_inicio || '2000-01-01', new Date(), encerradaEm)
        // Recusas em aberto (não liberadas) por evento, para o filtro e o "ver motivo"
        const recusas = evs.filter((x) => x.status === 'erro' && !x.resolvido)
        const situacaoEvento = (t: TipoEvento) =>
          recusas.some((x) => x.tipo === t)
            ? 'erro'
            : t === 'S-1299'
              ? evs.some((x) => x.tipo === t && x.status === 'enviado')
                ? 'enviado'
                : evs.some((x) => x.tipo === t && x.status === 'processado')
                  ? 'processado'
                  : 'nenhum'
              : (st(t) ?? 'nenhum')
        const eventosSit: Record<string, string> = { 'S-1000': situacaoEvento('S-1000'), 'S-1005': situacaoEvento('S-1005'), 'S-1299': situacaoEvento('S-1299') }
        return { cfg, cli, empresa, problemas, passo, procuracaoRecusada, ultimo1299, s1000: st('S-1000'), s1005: st('S-1005'), status, recusas, eventosSit }
      })
      .filter((l) => l.cli?.status !== 'encerrado' || (!!l.passo && l.passo.acao !== 'em_dia'))
      .sort((a, b) => (a.cli?.razao_social ?? '').localeCompare(b.cli?.razao_social ?? ''))
  }, [configs, clientePorId, porEmpresa, ambiente, desconsiderarMei])
  const meisOcultos = useMemo(
    () => (desconsiderarMei ? configs.filter((c) => !c.desenquadramento_mei && clientePorId.get(c.cliente_id)?.regime_tributario === 'mei' && ehMatriz(clientePorId.get(c.cliente_id)?.cnpj)).length : 0),
    [configs, clientePorId, desconsiderarMei],
  )

  const daAba = useMemo(() => todasLinhas.filter((l) => (aba === 'com' ? !!l.cfg.com_movimento : !l.cfg.com_movimento)), [todasLinhas, aba])
  const contagemStatus = useMemo(() => {
    const m: Partial<Record<CodigoStatus, number>> = {}
    for (const l of daAba) m[l.status.codigo] = (m[l.status.codigo] ?? 0) + 1
    return m
  }, [daAba])
  const linhas = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return daAba
      .filter((l) => aba === 'com' || !filtroStatus || l.status.codigo === filtroStatus)
      .filter((l) => {
        if (aba === 'com' || !filtroEvento) return true
        const [t, sit] = filtroEvento.split(':')
        const atual = l.eventosSit[t]
        return sit === 'feito' ? atual === 'processado' || atual === 'existente' : atual === sit
      })
      .filter((l) => !termo || (l.cli?.razao_social ?? '').toLowerCase().includes(termo) || (l.cli?.cnpj ?? '').includes(termo.replace(/[./-]/g, '')))
  }, [daAba, filtroStatus, filtroEvento, busca, aba])
  const contagemEvento = useMemo(() => {
    const m: Record<string, number> = {}
    for (const l of daAba)
      for (const [t, sit] of Object.entries(l.eventosSit)) {
        m[`${t}:${sit}`] = (m[`${t}:${sit}`] ?? 0) + 1
        if (sit === 'processado' || sit === 'existente') m[`${t}:feito`] = (m[`${t}:feito`] ?? 0) + 1
      }
    return m
  }, [daAba])

  async function marcarMovimento(clienteId: string, comMovimento: boolean) {
    const { error } = await supabase.from('esoc_empresas').update({ com_movimento: comMovimento }).eq('cliente_id', clienteId)
    if (error) setErro(error.message)
    setSelecionadas((s) => {
      const n = new Set(s)
      n.delete(clienteId)
      return n
    })
    carregar()
  }

  const atrasos = useMemo<Atraso[]>(
    () =>
      eventosDoAmbiente
        .filter((ev) => ev.tipo === 'S-1299' && ev.status === 'processado' && ev.origem === 'api' && ev.competencia)
        .map((ev) => ({ ev, cli: clientePorId.get(ev.cliente_id) ?? null, prazo: prazoS1299(ev.competencia!), dias: diasAtraso(ev.competencia!, ev.enviado_em) }))
        .filter((a) => a.dias > 0)
        .sort((a, b) => (a.cli?.razao_social ?? '').localeCompare(b.cli?.razao_social ?? '') || a.ev.competencia!.localeCompare(b.ev.competencia!)),
    [eventosDoAmbiente, clientePorId],
  )

  const resumo = useMemo(() => {
    const sem = todasLinhas.filter((l) => !l.cfg.com_movimento)
    const n = (c: CodigoStatus) => sem.filter((l) => l.status.codigo === c).length
    return {
      sem: sem.length,
      emDia: n('em_dia'),
      emAtraso: n('em_atraso'),
      naoVerificadas: n('nao_verificada'),
      problemas: n('procuracao') + n('recusada') + n('cadastro'),
      maedAPagar: atrasos.filter((a) => !a.ev.maed_paga && !a.ev.maed_nao_gera).length,
    }
  }, [todasLinhas, atrasos])

  const visiveis = linhas.map((l) => l.cfg.cliente_id)
  const todasMarcadas = visiveis.length > 0 && visiveis.every((id) => selecionadas.has(id))
  const marcar = (id: string) =>
    setSelecionadas((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const marcarTodas = () => setSelecionadas(todasMarcadas ? new Set() : new Set(visiveis))
  const nomes = useMemo(() => new Map(clientes.map((c) => [c.id, { razao_social: c.razao_social, cnpj: c.cnpj }])), [clientes])

  const cfgHistorico = configs.find((c) => c.cliente_id === historico)
  const podeEnviar = !!servidor?.certificado && !servidor.problema

  return (
    <div className="min-h-screen">
      <div className="relative overflow-hidden bg-gradient-to-br from-asap-950 via-asap-900 to-asap-700 pb-20 text-white">
        <div className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-brand-500/25 blur-3xl" />
        <header className="relative flex w-full max-w-none items-center gap-4 px-3 py-4 sm:px-4 md:px-6 lg:px-8">
          <Link para="/" aria-label="Ir para a página inicial do portal">
            <img src="/logo-asap.png" alt="ASAP Assessoria Contábil" className="h-9 w-auto sm:h-10" />
          </Link>
          <Link para="/" className="btn btn-sm bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20">
            <House className="h-4 w-4" />
            <span className="hidden sm:inline">Página inicial</span>
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-sm text-white/70 md:inline">{session.user.email}</span>
            <button className="btn btn-sm bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20" onClick={() => supabase.auth.signOut()} title="Sair">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>
        <div className="relative w-full max-w-none px-3 pt-4 sm:px-4 md:px-6 lg:px-8">
          <p className="text-sm font-medium text-cyan-300">
            <Link para="/" className="hover:underline">Página inicial</Link> ›{' '}
            <Link para="/d/pessoal" className="hover:underline">Departamento Pessoal</Link> · <NomeFerramenta padrao="eSocial sem movimento" />
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl"><NomeFerramenta padrao="eSocial sem movimento" /></h1>
          <p className="mt-1 text-sm text-white/60">
            S-1000 e S-1005 a partir do mês de abertura e o S-1299 de todos os meses até o mês anterior, com a transmissão da DCTFWeb, assinados com o certificado da ASAP. Dados lidos da Base de Clientes.
          </p>
        </div>
      </div>

      <main className="relative -mt-12 w-full max-w-none space-y-5 px-3 pb-10 sm:px-4 md:px-6 lg:px-8">
        <div className={`flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-sm shadow-sm ring-1 ${ambiente === 1 ? 'bg-rose-50 text-rose-800 ring-rose-200' : 'bg-amber-50 text-amber-900 ring-amber-200'}`}>
          <ShieldCheck className="h-5 w-5 shrink-0" />
          <div className="inline-flex overflow-hidden rounded-xl bg-white/70 p-0.5 ring-1 ring-black/10" role="group" aria-label="Ambiente do eSocial">
            <button
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${ambiente === 2 ? 'bg-amber-500 text-white shadow' : 'text-slate-600 hover:bg-white'}`}
              onClick={() => escolherAmbiente(2)}
              aria-pressed={ambiente === 2}
            >
              Produção restrita (testes)
            </button>
            <button
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${ambiente === 1 ? 'bg-rose-600 text-white shadow' : 'text-slate-600 hover:bg-white'}`}
              onClick={() => escolherAmbiente(1)}
              aria-pressed={ambiente === 1}
            >
              Produção oficial
            </button>
          </div>
          <span className="font-bold">{ambiente === 1 ? 'Envios com valor legal' : 'Testes, sem valor legal'}</span>
          {servidor?.certificado && (
            <span>
              · Certificado da ASAP: {servidor.certificado.titular ?? mascaraCnpj(servidor.certificado.cnpj ?? '')} · válido até {formatarData(servidor.certificado.validade)}
            </span>
          )}
          {servidor && <span>· Envio automático diário: {servidor.cron ? 'ligado' : 'desligado'}</span>}
          {(servidor?.problema || erroServidor) && <span className="font-semibold text-rose-700">· {servidor?.problema ?? erroServidor}</span>}
          {servidor?.admin && (
            <button className="btn-secondary btn-sm ml-auto" onClick={() => setCertAberto(true)}>
              <KeyRound className="h-4 w-4" />
              {servidor.certificado ? 'Trocar certificado' : 'Cadastrar certificado'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
          {[
            { n: resumo.sem, t: 'Empresas sem movimento', I: Send, c: 'from-violet-500 to-indigo-600' },
            { n: resumo.emDia, t: 'Em dia', I: CheckCircle2, c: 'from-emerald-400 to-teal-600' },
            { n: resumo.emAtraso, t: 'Em atraso', I: Clock, c: 'from-rose-400 to-red-600' },
            { n: resumo.naoVerificadas, t: 'Não verificadas', I: Search, c: 'from-sky-400 to-blue-600' },
            { n: resumo.problemas, t: 'Procuração / recusa / cadastro', I: AlertTriangle, c: 'from-amber-400 to-orange-600' },
            { n: resumo.maedAPagar, t: 'MAED a pagar', I: TimerOff, c: 'from-orange-400 to-amber-600' },
          ].map(({ n, t, I, c }) => (
            <div key={t} className="rounded-2xl bg-white p-5 shadow-lg shadow-asap-900/5 ring-1 ring-slate-200/70">
              <span className={`flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br ${c} text-white shadow-lg`}>
                <I className="h-5 w-5" />
              </span>
              <div className="mt-4 text-3xl font-extrabold text-slate-900">{n}</div>
              <div className="text-sm font-medium text-slate-500">{t}</div>
            </div>
          ))}
        </div>

        {erro && <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{erro}</div>}

        <div className="flex flex-wrap gap-2">
          <button className={aba === 'sem' ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'} onClick={() => setAba('sem')}>
            Empresas sem movimento · {todasLinhas.filter((l) => !l.cfg.com_movimento).length}
          </button>
          <button className={aba === 'com' ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'} onClick={() => setAba('com')}>
            Empresas com movimento · {todasLinhas.filter((l) => l.cfg.com_movimento).length}
          </button>
          <button className={aba === 'atrasos' ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'} onClick={() => setAba('atrasos')}>
            Enviados em atraso (MAED){atrasos.length ? ` · ${atrasos.length}` : ''}
          </button>
        </div>

        {aba === 'atrasos' ? (
          <ListaAtrasos session={session} atrasos={atrasos} ambiente={ambiente} integra={!!servidor?.integra} onAlterado={carregar} />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/70">
              <input className="input min-w-60 flex-1" placeholder="Buscar empresa ou CNPJ" value={busca} onChange={(e) => setBusca(e.target.value)} />
              {aba === 'sem' && (
                <div className="w-56">
                  <Select
                    value={filtroStatus}
                    onChange={(v) => setFiltroStatus(v as CodigoStatus | '')}
                    vazio={`Todos os status (${daAba.length})`}
                    opcoes={(Object.keys(ROTULO_STATUS_EMPRESA) as CodigoStatus[]).map((c) => ({ value: c, label: `${ROTULO_STATUS_EMPRESA[c]} (${contagemStatus[c] ?? 0})` }))}
                  />
                </div>
              )}
              {aba === 'sem' && (
                <div className="w-56">
                  <Select
                    value={filtroEvento}
                    onChange={setFiltroEvento}
                    vazio="Todos os eventos"
                    opcoes={(['S-1000', 'S-1005', 'S-1299'] as const).flatMap((t) =>
                      (
                        [
                          ['erro', 'recusado'],
                          ['feito', 'aceito / já no eSocial'],
                          ['enviado', 'em processamento'],
                          ['nenhum', 'não enviado'],
                        ] as const
                      ).map(([sit, rot]) => ({ value: `${t}:${sit}`, label: `${t} ${rot} (${contagemEvento[`${t}:${sit}`] ?? 0})` })),
                    )}
                  />
                </div>
              )}
              <label className="flex items-center gap-2 text-sm text-slate-700" title="MEI (regime na Base de Clientes) fica fora da lista, da verificação e do envio">
                <input type="checkbox" checked={desconsiderarMei} onChange={(e) => mudarDesconsiderarMei(e.target.checked)} />
                Desconsiderar MEI{meisOcultos ? ` (${meisOcultos})` : ''}
              </label>
              <button className="btn-secondary" onClick={carregar} title="Atualizar"><RefreshCw className="h-4 w-4" /></button>
            </div>
            {aba === 'sem' && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/70">
              <label className="flex items-center gap-2 text-sm text-slate-700" title="Antes de enviar, pesquisa no eSocial e na DCTFWeb o que já existe e envia só o que falta">
                <input type="checkbox" checked={verificarAntes} onChange={(e) => mudarVerificarAntes(e.target.checked)} />
                Verificar antes de enviar
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700" title="O eSocial é consultado primeiro (gratuito). A DCTFWeb pelo Integra Contador é cobrada por consulta e só é usada para o que o eSocial não responder (dias 1 a 7, limite do dia)">
                <input type="checkbox" checked={usarDctfweb} onChange={(e) => mudarUsarDctfweb(e.target.checked)} />
                Usar DCTFWeb (pago) se o eSocial não responder
              </label>
              <button className="btn-secondary" onClick={() => iniciarVerificacao(linhas.map((l) => l.cfg.cliente_id))} disabled={!podeEnviar || !linhas.length} title="Verifica todas as empresas da lista (com o filtro aplicado)">
                <Search className="h-4 w-4" />
                Verificar todas ({linhas.length})
              </button>
              <button className="btn-secondary" onClick={() => iniciarVerificacao([...selecionadas])} disabled={!podeEnviar || !selecionadas.size}>
                <Search className="h-4 w-4" />
                Verificar selecionadas ({selecionadas.size})
              </button>
              <button className="btn-secondary" onClick={() => iniciarRodada([...selecionadas], false)} disabled={!podeEnviar || !selecionadas.size}>
                <Play className="h-4 w-4" />
                Enviar selecionadas ({selecionadas.size})
              </button>
            </div>
            )}

            <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
                  <tr>
                    <th className="w-10 px-4 py-3">
                      <input type="checkbox" checked={todasMarcadas} onChange={marcarTodas} aria-label="Selecionar todas" title="Selecionar todas" />
                    </th>
                    <th className="px-4 py-3">Empresa</th>
                    <th className="px-4 py-3">Início</th>
                    <th className="px-4 py-3">Procuração (Base)</th>
                    <th className="px-4 py-3">S-1000</th>
                    <th className="px-4 py-3">S-1005</th>
                    <th className="px-4 py-3">Último S-1299</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {linhas.map(({ cfg, cli, empresa, problemas, passo, procuracaoRecusada, ultimo1299, s1000, s1005, status, recusas, eventosSit }) => {
                    const d = {
                      texto: status.codigo === 'em_atraso' ? `Em atraso (${status.mesesAtraso} ${status.mesesAtraso > 1 ? 'meses' : 'mês'})` : passo && status.codigo === 'no_prazo' ? descreverPasso(passo, false).texto : ROTULO_STATUS_EMPRESA[status.codigo],
                      cor: COR_STATUS_EMPRESA[status.codigo],
                    }
                    const procBase = cli?.procuracao ?? 'pendente'
                    return (
                      <tr key={cfg.cliente_id} className={cfg.ativo ? '' : 'opacity-50'}>
                        <td className="px-4 py-3">
                          <input type="checkbox" checked={selecionadas.has(cfg.cliente_id)} onChange={() => marcar(cfg.cliente_id)} aria-label={`Selecionar ${cli?.razao_social ?? ''}`} />
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-800">{cli?.razao_social ?? '—'}</div>
                          <div className="text-xs text-slate-500 tabular-nums">{mascaraCnpj(cli?.cnpj ?? '')}{!cfg.ativo && ' · envio desligado'}</div>
                          {cli?.status === 'encerrado' && <div className="mt-1 text-xs font-medium text-amber-700">Baixada em {cli.data_encerramento?.split('-').reverse().join('/')}: falta enviar até o mês da baixa</div>}
                          {problemas.length > 0 && <div className="mt-1 text-xs text-rose-700">{problemas.join(' ')}</div>}
                          {cfg.verificado_em && <div className="mt-1 text-xs text-slate-400">Verificado no eSocial/DCTFWeb em {new Date(cfg.verificado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</div>}
                          {procuracaoRecusada && <div className="mt-1 text-xs font-medium text-rose-700">{MENSAGEM_PROCURACAO}</div>}
                        </td>
                        <td className="px-4 py-3 tabular-nums">{competenciaBR(empresa.competencia_inicio || null)}</td>
                        <td className="px-4 py-3">
                          <Badge cor={procuracaoRecusada ? 'atrasado' : procBase === 'concluida' ? 'ok' : 'pendente'}>
                            {procuracaoRecusada ? 'Recusada pelo eSocial' : ROTULO_PROCURACAO[procBase] ?? procBase}
                          </Badge>
                        </td>
                        {(['S-1000', 'S-1005'] as const).map((t) => {
                          const sit = eventosSit[t] === 'erro' ? 'erro' : t === 'S-1000' ? s1000 : s1005
                          return (
                            <td key={t} className="px-4 py-3">
                              {sit === 'erro' ? (
                                <button className="cursor-pointer" title="Ver o motivo da recusa" onClick={() => setMotivo({ clienteId: cfg.cliente_id, tipo: t })}>
                                  <Badge cor="atrasado">{procuracaoRecusada && recusas.some((x) => x.tipo === t && x.falta_procuracao) ? 'Falta de procuração' : 'Recusado'} · ver motivo</Badge>
                                </button>
                              ) : sit ? (
                                <Badge cor={COR_STATUS[sit]}>{ROTULO_STATUS[sit]}</Badge>
                              ) : (
                                '—'
                              )}
                            </td>
                          )
                        })}
                        <td className="px-4 py-3 tabular-nums">
                          {competenciaBR(ultimo1299)}
                          {eventosSit['S-1299'] === 'erro' && (
                            <button className="mt-1 block cursor-pointer" title="Ver o motivo da recusa" onClick={() => setMotivo({ clienteId: cfg.cliente_id, tipo: 'S-1299' })}>
                              <Badge cor="atrasado">S-1299 recusado · ver motivo</Badge>
                            </button>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {recusas.length ? (
                            <button className="cursor-pointer" title="Ver o motivo da recusa" onClick={() => setMotivo({ clienteId: cfg.cliente_id })}>
                              <Badge cor={d.cor}>{d.texto} · ver motivo</Badge>
                            </button>
                          ) : (
                            <Badge cor={d.cor}>{d.texto}</Badge>
                          )}
                          {cfg.desenquadramento_mei && <div className="mt-1 text-xs text-slate-500">Ex-MEI · Simples desde {competenciaBR(cfg.desenquadramento_mei)}</div>}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            className="btn-primary btn-sm"
                            disabled={!podeEnviar || !cfg.ativo || !!cfg.com_movimento}
                            // Travada por recusa: o botão é "Reenviar" e libera a recusa antiga antes de tentar de novo
                            onClick={() => iniciarRodada([cfg.cliente_id], passo?.acao === 'corrigir')}
                            title={passo?.acao === 'em_dia' ? 'Em dia: confere e envia só se faltar algo' : undefined}
                          >
                            <Send className="h-4 w-4" />
                            {passo?.acao === 'aguardar' ? 'Consultar' : passo?.acao === 'corrigir' ? 'Reenviar' : 'Enviar'}
                          </button>
                          <button className="icon-btn" title="Histórico" onClick={() => setHistorico(cfg.cliente_id)}><History className="h-4 w-4" /></button>
                          <button className="icon-btn" title="Editar" onClick={() => setEditando(cfg)}><Pencil className="h-4 w-4" /></button>
                          {cfg.com_movimento ? (
                            <button className="btn-ghost btn-sm" title="Volta para a lista de empresas sem movimento" onClick={() => marcarMovimento(cfg.cliente_id, false)}>Sem movimento</button>
                          ) : (
                            <button className="btn-ghost btn-sm" title="Empresa com movimento: sai desta lista e não entra no envio" onClick={() => marcarMovimento(cfg.cliente_id, true)}>Com movimento</button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                  {!linhas.length && (
                    <tr>
                      <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                        {carregando ? 'Carregando...' : aba === 'com' ? 'Nenhuma empresa marcada como "com movimento".' : 'Nenhuma empresa com esse filtro.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}

        <p className="text-xs text-slate-500">
          Base legal: Decreto 8.373/2014 (eSocial); Manual de Orientação do eSocial S-1.3 (S-1000, S-1005 e S-1299); IN RFB 2.005/2021 (DCTFWeb), com a redação da IN RFB 2.237/2024; Lei 8.212/1991, art. 32-A, e LC 123/2006, art. 38-B (MAED).
        </p>
      </main>

      {editando && (
        <FormEmpresa
          inicial={editando === 'nova' ? null : editando}
          clientes={clientes}
          jaCadastrados={new Set(configs.map((c) => c.cliente_id))}
          onClose={() => setEditando(null)}
          onSalvo={() => {
            setEditando(null)
            carregar()
          }}
        />
      )}
      {certAberto && <CertificadoEscritorio session={session} atual={servidor?.certificado ?? null} integra={!!servidor?.integra} onClose={() => setCertAberto(false)} onSalvo={lerStatus} />}
      {confirmarProducao && (
        <Modal
          title="Enviar para a PRODUÇÃO oficial?"
          subtitulo="Os eventos terão valor legal"
          onClose={() => setConfirmarProducao(null)}
          largura="max-w-lg"
          footer={
            <>
              <button className="btn-secondary" onClick={() => setConfirmarProducao(null)}>Cancelar</button>
              <button
                className="btn-danger"
                onClick={() => {
                  setLiberarNaRodada(confirmarProducao.liberar)
                  setRodada(confirmarProducao.ids)
                  setConfirmarProducao(null)
                }}
              >
                Sim, enviar para a produção
              </button>
            </>
          }
        >
          <div className="space-y-2 rounded-2xl bg-white p-4 text-sm text-slate-700 ring-1 ring-slate-200/70">
            <p>
              Você vai enviar <b>{confirmarProducao.ids.length} empresa(s)</b> para o eSocial <b>oficial</b>:
            </p>
            <ul className="list-disc space-y-1 pl-5">
              {confirmarProducao.ids.slice(0, 8).map((id) => (
                <li key={id}>{clientePorId.get(id)?.razao_social ?? id}</li>
              ))}
              {confirmarProducao.ids.length > 8 && <li>e mais {confirmarProducao.ids.length - 8}</li>}
            </ul>
            <p>Os S-1299 transmitem as DCTFWeb; os enviados depois do dia 15 do mês seguinte geram MAED. Confira o cadastro ("Já tem S-1000 e S-1005" e "S-1299 já enviados até") antes de continuar.</p>
          </div>
        </Modal>
      )}
      {rodada && (
        <RodadaEnvio
          session={session}
          idsIniciais={rodada}
          modo={modoRodada}
          verificarAntes={verificarAntes}
          usarDctfweb={usarDctfweb}
          liberarNaPrimeira={liberarNaRodada}
          jaTemTabelas={new Set(configs.filter((c) => c.tabelas_enviadas).map((c) => c.cliente_id))}
          nomes={nomes}
          eventos={eventosDoAmbiente}
          ambiente={ambiente}
          atualizar={carregar}
          onClose={() => {
            setRodada(null)
            setSelecionadas(new Set())
          }}
          onVerAtrasos={() => {
            setRodada(null)
            setAba('atrasos')
          }}
        />
      )}
      {motivo && (() => {
        const l = todasLinhas.find((x) => x.cfg.cliente_id === motivo.clienteId)
        if (!l) return null
        const lista = l.recusas.filter((x) => !motivo.tipo || x.tipo === motivo.tipo)
        return (
          <Modal
            title="Motivo da recusa"
            subtitulo={`${l.cli?.razao_social ?? ''} · ${mascaraCnpj(l.cli?.cnpj ?? '')}${motivo.tipo ? ` · ${motivo.tipo}` : ''}`}
            onClose={() => setMotivo(null)}
            largura="max-w-3xl"
            footer={
              <>
                <button className="btn-secondary" onClick={() => { setHistorico(l.cfg.cliente_id); setMotivo(null) }}>
                  <History className="h-4 w-4" />
                  Histórico completo
                </button>
                <button className="btn-primary" disabled={!podeEnviar} onClick={() => { setMotivo(null); iniciarRodada([l.cfg.cliente_id], true) }}>
                  <Send className="h-4 w-4" />
                  Reenviar
                </button>
              </>
            }
          >
            {lista.some((x) => x.falta_procuracao) && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{MENSAGEM_PROCURACAO}</div>
            )}
            <ul className="space-y-2">
              {lista.map((ev) => (
                <li key={ev.id} className="rounded-2xl bg-white p-4 text-sm ring-1 ring-slate-200/70">
                  <div className="font-semibold text-slate-800">
                    {ev.tipo}
                    {ev.competencia ? ` · ${competenciaBR(ev.competencia)}` : ''}
                    <span className="ml-2 text-xs font-normal text-slate-500">recusado em {formatarData(ev.processado_em ?? ev.enviado_em)}</span>
                  </div>
                  {ev.cd_resposta !== null && <div className="text-xs text-slate-500">{ev.cd_resposta} - {ev.desc_resposta}</div>}
                  {(ev.ocorrencias ?? []).map((o, i) => (
                    <div key={i} className={`mt-1 ${o.tipo === '2' ? 'text-amber-700' : 'text-rose-700'}`}>
                      <b>{o.codigo}</b>: {o.descricao}
                      {o.localizacao && <div className="text-xs text-slate-400">{o.localizacao}</div>}
                    </div>
                  ))}
                </li>
              ))}
              {!lista.length && <li className="text-sm text-slate-500">Nenhuma recusa em aberto.</li>}
            </ul>
            <p className="text-xs text-slate-500">"Reenviar" libera estas recusas e tenta de novo. Corrija antes o que a ocorrência pede (cadastro, procuração no e-CAC etc.).</p>
          </Modal>
        )
      })()}
      {cfgHistorico && (
        <Historico
          cfg={cfgHistorico}
          cli={clientePorId.get(cfgHistorico.cliente_id) ?? null}
          eventos={porEmpresa.get(cfgHistorico.cliente_id) ?? []}
          ambiente={ambiente}
          onClose={() => setHistorico(null)}
          onAlterado={carregar}
        />
      )}
    </div>
  )
}
