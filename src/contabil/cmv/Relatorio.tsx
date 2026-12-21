// Relatório da Calculadora de CMV para PDF (janela de impressão do navegador → "Salvar como PDF").
// Mensal: a apuração aberta. Anual: as apurações gravadas do ano, com a evolução mês a mês e o consolidado por NCM.
import { useMemo, useState, type ReactNode } from 'react'
import { ArrowLeft, FileDown } from 'lucide-react'
import {
  NOME_TRATAMENTO,
  conferirMes,
  pendenciasDoResultado,
  resumoCfops,
  resumoNotas,
  resumoParceiros,
  type ArquivoCmv,
  type ConfigCmv,
  type EstoqueNcm,
  type LinhaCmv,
  type MovCmv,
  type OrigemEI,
  type ResultadoCmv,
} from './calculo'
import { memoriaTexto } from './exportar'
import { BASE_LEGAL, NOME_REGIME, ORIGEM_EI, fmtCnpj, fmtMoeda, fmtNcm, fmtNum, fmtQtd, fmtUnit, mesCurto, nomeMes } from './util'

export interface EmpresaRelatorio {
  codigo: number
  razao_social: string
  cnpj: string | null
  regime: string | null
  filiais: { cnpj: string | null; codigo: number }[]
}

export interface DadosMensal {
  competencia: string
  status: 'aberta' | 'fechada'
  res: ResultadoCmv
  movimento: MovCmv[]
  estoque: EstoqueNcm[]
  origem: OrigemEI
  config: ConfigCmv
  arquivos: ArquivoCmv[]
  observacao: string
}

export interface MesAnual {
  competencia: string
  status: 'aberta' | 'fechada'
  resultado: LinhaCmv[]
  arquivos: ArquivoCmv[]
  ei_valor: number
  compras_valor: number
  ef_valor: number
  cmv_valor: number
  receita_valor: number
}

const SECOES_MENSAL = [
  { id: 'resumo', label: 'Resumo e fórmula' },
  { id: 'criterios', label: 'Critérios e filtros' },
  { id: 'ncm', label: 'CMV por NCM' },
  { id: 'memoria', label: 'Memória de cálculo por NCM' },
  { id: 'estoque', label: 'Estoque final (inventário)' },
  { id: 'notas', label: 'Notas de compra' },
  { id: 'conferencia', label: 'Conferência do mês' },
  { id: 'legal', label: 'Base legal' },
] as const

const SECOES_ANUAL = [
  { id: 'resumo', label: 'Resumo do ano' },
  { id: 'evolucao', label: 'Evolução mensal (valores)' },
  { id: 'quantidade', label: 'Evolução mensal (quantidade)' },
  { id: 'ncm', label: 'CMV do ano por NCM' },
  { id: 'estoque', label: 'Estoque final do período' },
  { id: 'conferencia', label: 'Pendências por mês' },
  { id: 'anexo', label: 'Anexo: CMV por NCM de cada mês' },
  { id: 'legal', label: 'Base legal' },
] as const

const n = (v: number, d = 2) => fmtNum(v, d)
const margem = (receita: number, cmv: number) => (receita > 0 ? `${(((receita - cmv) / receita) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : '—')

// ---------------------------------------------------------------- moldura (barra de ações + folha)

function Moldura({
  titulo,
  nomeArquivo,
  secoes,
  marcadas,
  onMarcar,
  observacao,
  onObservacao,
  aviso,
  onVoltar,
  children,
}: {
  titulo: string
  nomeArquivo: string
  secoes: readonly { id: string; label: string }[]
  marcadas: Set<string>
  onMarcar: (id: string, on: boolean) => void
  observacao: string
  onObservacao: (t: string) => void
  aviso?: ReactNode
  onVoltar: () => void
  children: ReactNode
}) {
  function gerarPdf() {
    const t = document.title
    document.title = nomeArquivo
    window.print()
    document.title = t
  }
  return (
    <div className="min-h-screen bg-slate-100 pb-10 print:bg-white print:pb-0">
      {/* paisagem: as tabelas por NCM são largas */}
      <style>{`@media print { @page { size: A4 landscape; margin: 10mm; } }`}</style>
      <div className="no-print sticky top-0 z-20 border-b border-slate-200 bg-white/95 px-3 py-3 shadow-sm backdrop-blur sm:px-6">
        <div className="mx-auto flex max-w-[297mm] flex-wrap items-center gap-3">
          <button className="btn-secondary btn-sm" onClick={onVoltar}>
            <ArrowLeft className="h-4 w-4" /> Voltar à calculadora
          </button>
          <h2 className="text-base font-bold text-slate-800">{titulo}</h2>
          <button className="btn-primary ml-auto" onClick={gerarPdf}>
            <FileDown className="h-4 w-4" /> Gerar PDF
          </button>
        </div>
        <div className="mx-auto mt-2 max-w-[297mm] space-y-2">
          <p className="text-xs text-slate-500">Escolha as seções e clique em Gerar PDF — na janela de impressão, selecione “Salvar como PDF” (o relatório sai em A4 paisagem).</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-slate-700">
            {secoes.map((s) => (
              <label key={s.id} className="flex cursor-pointer items-center gap-1.5">
                <input type="checkbox" checked={marcadas.has(s.id)} onChange={(e) => onMarcar(s.id, e.target.checked)} />
                {s.label}
              </label>
            ))}
          </div>
          <textarea
            className="input min-h-14 text-sm"
            placeholder="Observações do contador (saem no relatório)"
            value={observacao}
            onChange={(e) => onObservacao(e.target.value)}
          />
          {aviso}
        </div>
      </div>
      <article className="relatorio mx-auto mt-5 max-w-[297mm] space-y-6 bg-white p-8 text-[0.75rem] leading-relaxed text-slate-800 shadow-lg ring-1 ring-slate-200 print:mt-0 print:max-w-none print:p-0 print:text-[9.5px] print:shadow-none print:ring-0">
        {children}
      </article>
    </div>
  )
}

function Cabecalho({ empresa, titulo, subtitulo }: { empresa: EmpresaRelatorio; titulo: string; subtitulo: ReactNode }) {
  return (
    <header className="flex items-start justify-between gap-6 border-b border-slate-300 pb-3">
      <div>
        <p className="text-[0.7rem] font-semibold tracking-wider text-brand-700 uppercase">{titulo}</p>
        <h1 className="mt-0.5 text-xl font-extrabold tracking-tight text-slate-900">{empresa.razao_social}</h1>
        <p className="text-slate-600">
          {empresa.cnpj ? `CNPJ ${fmtCnpj(empresa.cnpj)} · ` : ''}Código {String(empresa.codigo).padStart(3, '0')} · Regime:{' '}
          <strong>{empresa.regime ? NOME_REGIME[empresa.regime] : 'não informado'}</strong>
          {empresa.filiais.length > 0 && ` · Filiais consolidadas: ${empresa.filiais.map((f) => fmtCnpj(f.cnpj)).join(', ')}`}
        </p>
        <p className="text-slate-600">
          {subtitulo} · Emitido em {new Date().toLocaleDateString('pt-BR')} às {new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
        </p>
      </div>
      <img src="/logo-asap.png" alt="ASAP Assessoria Contábil" className="h-10 w-auto shrink-0 rounded bg-asap-900 p-1.5" />
    </header>
  )
}

function Bloco({ titulo, children, quebra }: { titulo: string; children: ReactNode; quebra?: boolean }) {
  return (
    <section className={`relatorio-bloco ${quebra ? 'relatorio-quebra' : ''}`}>
      <h2 className="mb-2 border-b border-slate-200 pb-1 text-sm font-bold text-slate-900">{titulo}</h2>
      {children}
    </section>
  )
}

function Cartoes({ itens }: { itens: [string, string, string?][] }) {
  return (
    <div className="grid grid-cols-4 gap-2 sm:grid-cols-7 print:grid-cols-7">
      {itens.map(([rot, val, sub]) => (
        <div key={rot} className="rounded-lg border border-slate-200 px-2.5 py-2">
          <div className="text-[0.6rem] font-semibold tracking-wide text-slate-500 uppercase">{rot}</div>
          <div className="text-sm font-extrabold text-slate-900 tabular-nums">{val}</div>
          {sub && <div className="text-[0.65rem] text-slate-500">{sub}</div>}
        </div>
      ))}
    </div>
  )
}

const th = 'border-b border-slate-300 px-1.5 py-1 text-right text-[0.62rem] font-semibold uppercase text-slate-600'
const thL = th.replace('text-right', 'text-left')
const td = 'border-b border-slate-100 px-1.5 py-0.5 text-right tabular-nums whitespace-nowrap'
const tdL = 'border-b border-slate-100 px-1.5 py-0.5 text-left'

function Assinatura() {
  return (
    <section className="relatorio-bloco grid grid-cols-2 gap-16 pt-10">
      <div className="border-t border-slate-400 pt-1 text-center text-slate-600">Responsável técnico — ASAP Assessoria Contábil</div>
      <div className="border-t border-slate-400 pt-1 text-center text-slate-600">Ciente — representante da empresa</div>
    </section>
  )
}

function BaseLegal() {
  return (
    <ul className="space-y-1">
      {BASE_LEGAL.map((b) => (
        <li key={b.sigla}>
          <strong>{b.sigla}</strong> — {b.texto} <span className="text-slate-500">({b.url})</span>
        </li>
      ))}
    </ul>
  )
}

/** Tabela de CMV por NCM (mensal ou anual consolidado). */
function TabelaNcm({ linhas, rotEI = 'Estoque inicial', rotEF = 'Estoque final' }: { linhas: LinhaCmv[]; rotEI?: string; rotEF?: string }) {
  const s = (f: (l: LinhaCmv) => number) => linhas.reduce((a, l) => a + f(l), 0)
  return (
    <table className="w-full border-collapse">
      <thead>
        <tr>
          <th className={thL}>NCM</th>
          <th className={thL}>Descrição</th>
          <th className={th}>{rotEI} qtd</th>
          <th className={th}>{rotEI} R$</th>
          <th className={th}>Compras qtd</th>
          <th className={th}>(−) Dev. compra R$</th>
          <th className={th}>Compras líq. R$</th>
          <th className={th}>Custo médio</th>
          <th className={th}>Saídas líq. qtd</th>
          <th className={th}>{rotEF} qtd</th>
          <th className={th}>{rotEF} R$</th>
          <th className={th}>CMV</th>
          <th className={th}>Receita líq.</th>
          <th className={th}>Margem</th>
        </tr>
      </thead>
      <tbody>
        {linhas.map((l) => (
          <tr key={l.ncm}>
            <td className={`${tdL} font-mono whitespace-nowrap`}>{fmtNcm(l.ncm)}</td>
            <td className={`${tdL} max-w-[60mm] truncate`}>
              {l.desc}
              {(l.negativo || (l.devExcQ ?? 0) > 0) && <span className="ml-1 font-semibold text-rose-600">⚠</span>}
            </td>
            <td className={td}>{fmtQtd(l.eiQ)}</td>
            <td className={td}>{n(l.eiV)}</td>
            <td className={td}>{fmtQtd(l.compQ)}</td>
            <td className={td}>{l.devCompV ? n(l.devCompV) : '—'}</td>
            <td className={td}>{n(l.liqV)}</td>
            <td className={td}>{l.dispQ > 0 ? n(l.custoMedio, 4) : '—'}</td>
            <td className={td}>{fmtQtd(l.saidaQ)}</td>
            <td className={td}>{fmtQtd(l.efQ)}</td>
            <td className={td}>{n(l.efV)}</td>
            <td className={`${td} font-semibold`}>{n(l.cmv)}</td>
            <td className={td}>{n(l.receita)}</td>
            <td className={td}>{margem(l.receita, l.cmv)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="font-bold">
          <td className={tdL} colSpan={2}>
            Total ({linhas.length} NCM)
          </td>
          <td className={td}>{fmtQtd(s((l) => l.eiQ))}</td>
          <td className={td}>{n(s((l) => l.eiV))}</td>
          <td className={td}>{fmtQtd(s((l) => l.compQ))}</td>
          <td className={td}>{n(s((l) => l.devCompV))}</td>
          <td className={td}>{n(s((l) => l.liqV))}</td>
          <td className={td} />
          <td className={td}>{fmtQtd(s((l) => l.saidaQ))}</td>
          <td className={td}>{fmtQtd(s((l) => l.efQ))}</td>
          <td className={td}>{n(s((l) => l.efV))}</td>
          <td className={td}>{n(s((l) => l.cmv))}</td>
          <td className={td}>{n(s((l) => l.receita))}</td>
          <td className={td}>{margem(s((l) => l.receita), s((l) => l.cmv))}</td>
        </tr>
      </tfoot>
    </table>
  )
}

function TabelaEstoque({ linhas }: { linhas: LinhaCmv[] }) {
  const com = linhas.filter((l) => l.efQ !== 0 || l.efV !== 0)
  return (
    <table className="w-full border-collapse">
      <thead>
        <tr>
          <th className={thL}>NCM</th>
          <th className={thL}>Descrição</th>
          <th className={thL}>Unid.</th>
          <th className={th}>Quantidade</th>
          <th className={th}>Custo médio</th>
          <th className={th}>Valor total</th>
        </tr>
      </thead>
      <tbody>
        {com.map((l) => (
          <tr key={l.ncm}>
            <td className={`${tdL} font-mono`}>{fmtNcm(l.ncm)}</td>
            <td className={tdL}>{l.desc}</td>
            <td className={tdL}>{l.unidades.join('/')}</td>
            <td className={td}>{fmtQtd(l.efQ)}</td>
            <td className={td}>{fmtUnit(l.efV, l.efQ)}</td>
            <td className={`${td} font-semibold`}>{n(l.efV)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="font-bold">
          <td className={tdL} colSpan={3}>
            Total ({com.length} NCM)
          </td>
          <td className={td}>{fmtQtd(com.reduce((a, l) => a + l.efQ, 0))}</td>
          <td className={td} />
          <td className={td}>{n(com.reduce((a, l) => a + l.efV, 0))}</td>
        </tr>
      </tfoot>
    </table>
  )
}

function useSecoes(ids: readonly { id: string }[], tirar: string[] = []) {
  const [m, setM] = useState<Set<string>>(() => new Set(ids.map((s) => s.id).filter((i) => !tirar.includes(i))))
  const marcar = (id: string, on: boolean) =>
    setM((x) => {
      const s = new Set(x)
      if (on) s.add(id)
      else s.delete(id)
      return s
    })
  return [m, marcar] as const
}

// ---------------------------------------------------------------- Relatório mensal

export function RelatorioMensal({ empresa, d, sujo, onVoltar }: { empresa: EmpresaRelatorio; d: DadosMensal; sujo: boolean; onVoltar: () => void }) {
  const [sec, marcar] = useSecoes(SECOES_MENSAL, ['memoria', 'notas'])
  const [obs, setObs] = useState(d.observacao)
  const t = d.res.totais
  const cfg = d.config
  const pend = useMemo(() => conferirMes(d.res, d.movimento, cfg, { arquivos: d.arquivos }), [d, cfg])
  const cfopsAlterados = resumoCfops(d.movimento, cfg).filter((c) => c.tratamento !== c.padrao)
  const cfopsFora = resumoCfops(d.movimento, cfg).filter((c) => c.tratamento === 'neutro')
  const parceirosFora = resumoParceiros(d.movimento, cfg).filter((p) => p.excluido)
  const notas = resumoNotas(d.movimento, cfg)
  const creditos = [cfg.deduzir.icms && 'ICMS', cfg.deduzir.pis && 'PIS', cfg.deduzir.cofins && 'COFINS'].filter(Boolean).join(', ')
  return (
    <Moldura
      titulo={`Relatório mensal — ${nomeMes(d.competencia)}`}
      nomeArquivo={`CMV ${String(empresa.codigo).padStart(3, '0')} - ${empresa.razao_social} - ${d.competencia}`}
      secoes={SECOES_MENSAL}
      marcadas={sec}
      onMarcar={marcar}
      observacao={obs}
      onObservacao={setObs}
      aviso={sujo ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Há alterações não salvas: o relatório mostra o cálculo como está na tela. Salve a apuração para gravá-lo.</p> : undefined}
      onVoltar={onVoltar}
    >
      <Cabecalho
        empresa={empresa}
        titulo="Apuração do CMV — custo médio ponderado por NCM"
        subtitulo={
          <>
            Competência: <strong className="first-letter:uppercase">{nomeMes(d.competencia)}</strong> · Situação: <strong>{d.status === 'fechada' ? 'Fechada' : 'Aberta'}</strong>
          </>
        }
      />
      {sec.has('resumo') && (
        <Bloco titulo="Resumo do mês">
          <Cartoes
            itens={[
              ['Estoque inicial', fmtMoeda(t.eiV), ORIGEM_EI[d.origem].split(' (')[0]],
              ['(+) Compras líquidas', fmtMoeda(t.liqV), `compras ${n(t.compV)} − dev. ${n(t.devCompV)}`],
              ['(−) Estoque final', fmtMoeda(t.efV)],
              ['(=) CMV', fmtMoeda(t.cmv)],
              ['Receita líquida', fmtMoeda(t.receita)],
              ['Lucro bruto', fmtMoeda(t.receita - t.cmv)],
              ['Margem bruta', margem(t.receita, t.cmv)],
            ]}
          />
          <p className="mt-2">
            <strong>CMV = Estoque inicial + Compras líquidas − Estoque final</strong> = {n(t.eiV)} + {n(t.liqV)} − {n(t.efV)} = <strong>{fmtMoeda(t.cmv)}</strong>. Custo médio
            ponderado mensal por NCM: (estoque inicial R$ + compras líquidas R$) ÷ (estoque inicial qtd + compras líquidas qtd). O estoque final é o saldo em
            quantidade × custo médio e vira o estoque inicial do mês seguinte.
          </p>
        </Bloco>
      )}
      {sec.has('criterios') && (
        <Bloco titulo="Critérios e filtros aplicados">
          <ul className="list-disc space-y-0.5 pl-5">
            <li>
              Custo de compra = produtos − desconto + frete + seguro + outras despesas + IPI + ICMS-ST{creditos ? ` − créditos de ${creditos}` : ' (sem créditos: ICMS, PIS e COFINS no custo)'} —{' '}
              {cfg.deduzirManual ? 'ajuste manual' : `regra do regime ${empresa.regime ? NOME_REGIME[empresa.regime] : 'não informado'}`}.
            </li>
            <li>Estoque inicial: {ORIGEM_EI[d.origem]}.</li>
            <li>
              Fora do cálculo: {d.res.ignorados.cfops} linha(s) por CFOP, {d.res.ignorados.parceiros} por fornecedor/cliente, {d.res.ignorados.notas} por nota, {d.res.ignorados.movidas} por
              nota levada a outra competência{d.res.ignorados.produtos ? `, ${d.res.ignorados.produtos} por produto desconsiderado` : ''}.
            </li>
            {cfopsFora.length > 0 && <li>CFOPs fora do CMV: {cfopsFora.map((c) => c.cfop).join(', ')}.</li>}
            {cfopsAlterados.length > 0 && <li>CFOPs com tratamento alterado: {cfopsAlterados.map((c) => `${c.cfop} → ${NOME_TRATAMENTO[c.tratamento]}`).join('; ')}.</li>}
            {parceirosFora.length > 0 && <li>Fornecedores/clientes desconsiderados: {parceirosFora.map((p) => p.nome).filter((x, i, a) => a.indexOf(x) === i).join('; ')}.</li>}
            {(cfg.estoqueDeOutra ?? []).length > 0 && (
              <li>
                Vendas com estoque de outra empresa (aqui só a receita; baixa e CMV na dona do estoque):{' '}
                {(cfg.estoqueDeOutra ?? []).map((r) => `${r.desc.slice(0, 40)}${r.chave.startsWith('N:') ? ` (NCM ${fmtNcm(r.ncmVenda)})` : ''} → empresa ${String(r.empresa.codigo).padStart(3, '0')}`).join('; ')}.
              </li>
            )}
            {Object.values(cfg.baixasDeOutras ?? {}).some((b) => b.itens.length) && (
              <li>
                Baixas de vendas feitas por outras empresas com o estoque desta (CMV aqui):{' '}
                {Object.values(cfg.baixasDeOutras ?? {})
                  .filter((b) => b.itens.length)
                  .map((b) => `empresa ${String(b.codigo).padStart(3, '0')}: ${b.itens.reduce((s2, i) => s2 + i.qtd, 0).toLocaleString('pt-BR')} un.`)
                  .join('; ')}
                .
              </li>
            )}
            {(cfg.produtosExcluidos ?? []).length > 0 && <li>Produtos desconsiderados: {(cfg.produtosExcluidos ?? []).map((k) => k.replace(/^[PD]:/, '')).join(', ')}.</li>}
            {(cfg.vinculos ?? []).length > 0 && (
              <li>
                Kits e vínculos:{' '}
                {(cfg.vinculos ?? [])
                  .map((v) => `${v.desc || v.chave.slice(2)} → ${v.componentes.map((c) => `${fmtQtd(c.fator)}× ${fmtNcm(c.ncm)}`).join(' + ')}`)
                  .join('; ')}
                .
              </li>
            )}
            <li>
              Notas de compra: {notas.filter((x) => !x.excluida && !x.movidaPara && !x.foraPorCfop).length} considerada(s),{' '}
              {notas.filter((x) => x.excluida || x.foraPorCfop).length} desconsiderada(s), {notas.filter((x) => x.movidaPara).length} levada(s) para outra competência
              {notas.some((x) => x.cedidaPara || x.veioDeEmpresa)
                ? `, ${notas.filter((x) => x.veioDeEmpresa).length} trazida(s) de outra empresa e ${notas.filter((x) => x.cedidaPara).length} cedida(s) a outra empresa (intercompany, sem crédito de impostos na empresa que vendeu)`
                : ''}
              .
            </li>
          </ul>
        </Bloco>
      )}
      {sec.has('ncm') && (
        <Bloco titulo="CMV por NCM" quebra>
          <TabelaNcm linhas={d.res.linhas} />
          <p className="mt-1 text-[0.65rem] text-slate-500">⚠ NCM com saída maior que o disponível ou devolução sem a compra (o estoque não fica negativo; veja a conferência do mês).</p>
        </Bloco>
      )}
      {sec.has('memoria') && (
        <Bloco titulo="Memória de cálculo por NCM" quebra>
          <table className="w-full border-collapse">
            <tbody>
              {d.res.linhas.map((l) => (
                <tr key={l.ncm}>
                  <td className={`${tdL} w-[22mm] font-mono align-top`}>{fmtNcm(l.ncm)}</td>
                  <td className={`${tdL} text-[0.68rem]`}>{memoriaTexto(l).split(' | ').join(' · ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Bloco>
      )}
      {sec.has('estoque') && (
        <Bloco titulo={`Estoque final em ${mesCurto(d.competencia)} (inventário por NCM)`} quebra>
          <TabelaEstoque linhas={d.res.linhas} />
        </Bloco>
      )}
      {sec.has('notas') && (
        <Bloco titulo="Notas de compra e devoluções de compra" quebra>
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={thL}>Situação</th>
                <th className={thL}>Tipo</th>
                <th className={thL}>Data</th>
                <th className={thL}>Nota</th>
                <th className={thL}>Fornecedor</th>
                <th className={thL}>CFOP</th>
                <th className={th}>Qtd</th>
                <th className={th}>Custo</th>
              </tr>
            </thead>
            <tbody>
              {notas.map((x) => (
                <tr key={x.chave} className={x.excluida || x.movidaPara || x.foraPorCfop || x.cedidaPara ? 'text-slate-400' : ''}>
                  <td className={tdL}>{x.cedidaPara ? `Cedida à empresa ${String(x.cedidaPara.codigo).padStart(3, '0')}` : x.veioDeEmpresa ? `Veio da empresa ${String(x.veioDeEmpresa.codigo).padStart(3, '0')} (intercompany)` : x.foraPorCfop ? `Fora (CFOP ${x.foraPorCfop})` : x.movidaPara ? `Em ${mesCurto(x.movidaPara)}` : x.excluida ? 'Desconsiderada' : x.veioDe ? `Veio de ${mesCurto(x.veioDe)}` : 'Considerada'}
                    {x.ajustada && !x.excluida && !x.foraPorCfop && !x.movidaPara ? ' · ajustada à mão' : ''}
                  </td>
                  <td className={tdL}>{x.tratamento === 'compra' ? 'Compra' : 'Dev. compra'}</td>
                  <td className={tdL}>{x.data ? x.data.split('-').reverse().join('/') : '—'}</td>
                  <td className={`${tdL} font-mono`}>{x.nota}</td>
                  <td className={tdL}>{x.nome}</td>
                  <td className={tdL}>{x.cfops.join(', ')}</td>
                  <td className={td}>{fmtQtd(x.qtd)}</td>
                  <td className={td}>{n(x.custo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Bloco>
      )}
      {sec.has('conferencia') && (
        <Bloco titulo="Conferência do mês">
          {pend.length ? (
            <ul className="space-y-1">
              {pend.map((p) => (
                <li key={p.id}>
                  <strong className={p.gravidade === 'erro' ? 'text-rose-700' : 'text-amber-700'}>{p.gravidade === 'erro' ? 'Erro' : 'Conferir'}:</strong> {p.titulo}. {p.detalhe}
                  {p.ncms.length > 0 && <span className="text-slate-500"> NCMs: {p.ncms.map(fmtNcm).join(', ')}.</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-emerald-700">Nenhuma inconsistência encontrada no mês.</p>
          )}
        </Bloco>
      )}
      {obs.trim() && (
        <Bloco titulo="Observações do contador">
          <p className="whitespace-pre-line">{obs}</p>
        </Bloco>
      )}
      {sec.has('legal') && (
        <Bloco titulo="Base legal">
          <BaseLegal />
        </Bloco>
      )}
      <Assinatura />
    </Moldura>
  )
}

// ---------------------------------------------------------------- Relatório anual

/** Consolida as linhas por NCM do ano: estoque inicial do 1º mês, somas do período e estoque final do último mês. */
function consolidarAno(meses: MesAnual[]): LinhaCmv[] {
  const ord = [...meses].sort((a, b) => a.competencia.localeCompare(b.competencia))
  const m = new Map<string, LinhaCmv>()
  const ultimo = ord[ord.length - 1]
  ord.forEach((mes, i) => {
    for (const l of mes.resultado ?? []) {
      const x =
        m.get(l.ncm) ??
        ({ ...l, eiQ: 0, eiV: 0, compQ: 0, compV: 0, devCompQ: 0, devCompV: 0, liqQ: 0, liqV: 0, dispQ: 0, dispV: 0, vendQ: 0, devVendQ: 0, saidaQ: 0, receita: 0, efQ: 0, efV: 0, cmv: 0, negativo: false, semEstoqueQ: 0, devExcQ: 0, devExcV: 0, memo: [] } as LinhaCmv)
      if (i === 0) {
        x.eiQ = l.eiQ
        x.eiV = l.eiV
      }
      x.compQ += l.compQ
      x.compV += l.compV
      x.devCompQ += l.devCompQ
      x.devCompV += l.devCompV
      x.liqQ += l.liqQ
      x.liqV += l.liqV
      x.vendQ += l.vendQ
      x.devVendQ += l.devVendQ
      x.saidaQ += l.saidaQ
      x.receita += l.receita
      x.cmv += l.cmv
      x.negativo = x.negativo || l.negativo
      x.semEstoqueQ = (x.semEstoqueQ ?? 0) + (l.semEstoqueQ ?? 0)
      x.devExcQ = (x.devExcQ ?? 0) + (l.devExcQ ?? 0)
      if (mes === ultimo) {
        x.efQ = l.efQ
        x.efV = l.efV
      }
      for (const u of l.unidades) if (!x.unidades.includes(u)) x.unidades.push(u)
      m.set(l.ncm, x)
    }
  })
  return [...m.values()]
    .map((x) => {
      const dispQ = x.eiQ + x.liqQ
      const dispV = x.eiV + x.liqV
      return { ...x, dispQ, dispV, custoMedio: dispQ > 0 ? dispV / dispQ : 0, cmv: Math.round(x.cmv * 100) / 100, receita: Math.round(x.receita * 100) / 100 }
    })
    .sort((a, b) => a.ncm.localeCompare(b.ncm))
}

export function RelatorioAnual({ empresa, ano, meses, onVoltar }: { empresa: EmpresaRelatorio; ano: string; meses: MesAnual[]; onVoltar: () => void }) {
  const [sec, marcar] = useSecoes(SECOES_ANUAL, ['anexo'])
  const [obs, setObs] = useState('')
  const ord = useMemo(() => [...meses].sort((a, b) => a.competencia.localeCompare(b.competencia)), [meses])
  const ncm = useMemo(() => consolidarAno(ord), [ord])
  const soma = (f: (m: MesAnual) => number) => ord.reduce((a, m) => a + Number(f(m)), 0)
  const ei = ord.length ? Number(ord[0].ei_valor) : 0
  const ef = ord.length ? Number(ord[ord.length - 1].ef_valor) : 0
  const compras = soma((m) => m.compras_valor)
  const cmv = soma((m) => m.cmv_valor)
  const receita = soma((m) => m.receita_valor)
  const qtd = (m: MesAnual) => {
    const s = (f: (l: LinhaCmv) => number) => (m.resultado ?? []).reduce((a, l) => a + (f(l) || 0), 0)
    return { ei: s((l) => l.eiQ), liq: s((l) => l.liqQ), saidas: s((l) => l.saidaQ), ef: s((l) => l.efQ), sem: s((l) => l.semEstoqueQ ?? 0) }
  }
  const periodo = ord.length ? `${mesCurto(ord[0].competencia.slice(0, 7))} a ${mesCurto(ord[ord.length - 1].competencia.slice(0, 7))}` : '—'
  const abertas = ord.filter((m) => m.status === 'aberta').length
  return (
    <Moldura
      titulo={`Relatório anual — ${ano}`}
      nomeArquivo={`CMV ${String(empresa.codigo).padStart(3, '0')} - ${empresa.razao_social} - ${ano}`}
      secoes={SECOES_ANUAL}
      marcadas={sec}
      onMarcar={marcar}
      observacao={obs}
      onObservacao={setObs}
      aviso={
        <p className="text-xs text-slate-500">
          Usa as apurações gravadas de {ano} ({ord.length} mês(es): {periodo}). {abertas ? `${abertas} ainda aberta(s).` : 'Todas fechadas.'}
        </p>
      }
      onVoltar={onVoltar}
    >
      <Cabecalho
        empresa={empresa}
        titulo={`Relatório anual do CMV — ${ano}`}
        subtitulo={
          <>
            Período: <strong>{periodo}</strong> ({ord.length} mês(es) apurados{abertas ? `, ${abertas} em aberto` : ''})
          </>
        }
      />
      {!ord.length && <p className="text-slate-500">Nenhuma apuração gravada em {ano}.</p>}
      {ord.length > 0 && sec.has('resumo') && (
        <Bloco titulo="Resumo do período">
          <Cartoes
            itens={[
              ['Estoque inicial', fmtMoeda(ei), mesCurto(ord[0].competencia.slice(0, 7))],
              ['(+) Compras líquidas', fmtMoeda(compras)],
              ['(−) Estoque final', fmtMoeda(ef), mesCurto(ord[ord.length - 1].competencia.slice(0, 7))],
              ['(=) CMV do período', fmtMoeda(cmv)],
              ['Receita líquida', fmtMoeda(receita)],
              ['Lucro bruto', fmtMoeda(receita - cmv)],
              ['Margem bruta', margem(receita, cmv)],
            ]}
          />
          <p className="mt-2">
            CMV do período = estoque inicial {n(ei)} + compras líquidas {n(compras)} − estoque final {n(ef)} = <strong>{fmtMoeda(ei + compras - ef)}</strong> (soma dos meses:{' '}
            {fmtMoeda(cmv)}). Cada mês usa como estoque inicial o estoque final do mês anterior.
          </p>
        </Bloco>
      )}
      {ord.length > 0 && sec.has('evolucao') && (
        <Bloco titulo="Evolução mensal — valores">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={thL}>Mês</th>
                <th className={th}>Estoque inicial</th>
                <th className={th}>(+) Compras líq.</th>
                <th className={th}>(−) Estoque final</th>
                <th className={th}>(=) CMV</th>
                <th className={th}>Receita líq.</th>
                <th className={th}>Lucro bruto</th>
                <th className={th}>Margem</th>
                <th className={thL}>Situação</th>
              </tr>
            </thead>
            <tbody>
              {ord.map((m) => (
                <tr key={m.competencia}>
                  <td className={tdL}>{mesCurto(m.competencia.slice(0, 7))}</td>
                  <td className={td}>{n(Number(m.ei_valor))}</td>
                  <td className={td}>{n(Number(m.compras_valor))}</td>
                  <td className={td}>{n(Number(m.ef_valor))}</td>
                  <td className={`${td} font-semibold`}>{n(Number(m.cmv_valor))}</td>
                  <td className={td}>{n(Number(m.receita_valor))}</td>
                  <td className={td}>{n(Number(m.receita_valor) - Number(m.cmv_valor))}</td>
                  <td className={td}>{margem(Number(m.receita_valor), Number(m.cmv_valor))}</td>
                  <td className={tdL}>{m.status === 'fechada' ? 'Fechada' : 'Aberta'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-bold">
                <td className={tdL}>Período</td>
                <td className={td}>{n(ei)}</td>
                <td className={td}>{n(compras)}</td>
                <td className={td}>{n(ef)}</td>
                <td className={td}>{n(cmv)}</td>
                <td className={td}>{n(receita)}</td>
                <td className={td}>{n(receita - cmv)}</td>
                <td className={td}>{margem(receita, cmv)}</td>
                <td className={tdL} />
              </tr>
            </tfoot>
          </table>
        </Bloco>
      )}
      {ord.length > 0 && sec.has('quantidade') && (
        <Bloco titulo="Evolução mensal — quantidade (soma das unidades de todos os NCMs)">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={thL}>Mês</th>
                <th className={th}>Estoque inicial</th>
                <th className={th}>(+) Compras líq.</th>
                <th className={th}>(−) Saídas líq.</th>
                <th className={th}>(=) Estoque final</th>
                <th className={th}>Saída sem estoque</th>
              </tr>
            </thead>
            <tbody>
              {ord.map((m) => {
                const x = qtd(m)
                return (
                  <tr key={m.competencia}>
                    <td className={tdL}>{mesCurto(m.competencia.slice(0, 7))}</td>
                    <td className={td}>{fmtQtd(x.ei)}</td>
                    <td className={td}>{fmtQtd(x.liq)}</td>
                    <td className={td}>{fmtQtd(x.saidas)}</td>
                    <td className={`${td} font-semibold`}>{fmtQtd(x.ef)}</td>
                    <td className={td}>{x.sem ? fmtQtd(x.sem) : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Bloco>
      )}
      {ord.length > 0 && sec.has('ncm') && (
        <Bloco titulo={`CMV do período por NCM (${periodo})`} quebra>
          <TabelaNcm linhas={ncm} rotEI="EI do período" rotEF="EF do período" />
          <p className="mt-1 text-[0.65rem] text-slate-500">
            Estoque inicial do primeiro mês, compras/saídas/CMV/receita somados no período e estoque final do último mês. Custo médio do período = (EI + compras líquidas)
            ÷ quantidade; o CMV é a soma dos CMVs mensais. ⚠ NCM com saída sem estoque ou devolução sem compra em algum mês.
          </p>
        </Bloco>
      )}
      {ord.length > 0 && sec.has('estoque') && (
        <Bloco titulo={`Estoque final em ${mesCurto(ord[ord.length - 1].competencia.slice(0, 7))} (inventário por NCM)`} quebra>
          <TabelaEstoque linhas={ord[ord.length - 1].resultado ?? []} />
        </Bloco>
      )}
      {ord.length > 0 && sec.has('conferencia') && (
        <Bloco titulo="Pendências por mês">
          <ul className="space-y-0.5">
            {ord.map((m) => {
              const ls = m.resultado ?? []
              const neg = ls.filter((l) => l.negativo)
              const dev = ls.filter((l) => (l.devExcQ ?? 0) > 0 || l.liqQ < 0)
              const p = pendenciasDoResultado(ls)
              return (
                <li key={m.competencia}>
                  <strong>{mesCurto(m.competencia.slice(0, 7))}:</strong>{' '}
                  {!(m.arquivos ?? []).length
                    ? 'sem relatórios importados.'
                    : !p
                      ? <span className="text-emerald-700">sem pendências.</span>
                      : `${neg.length ? `${neg.length} NCM(s) com saída sem estoque (${neg.map((l) => fmtNcm(l.ncm)).join(', ')})` : ''}${neg.length && dev.length ? '; ' : ''}${dev.length ? `${dev.length} NCM(s) com devolução sem compra (${dev.map((l) => fmtNcm(l.ncm)).join(', ')})` : ''}.`}
                </li>
              )
            })}
          </ul>
        </Bloco>
      )}
      {ord.length > 0 &&
        sec.has('anexo') &&
        ord.map((m) => (
          <Bloco key={m.competencia} titulo={`Anexo — CMV por NCM de ${nomeMes(m.competencia.slice(0, 7))}`} quebra>
            <TabelaNcm linhas={m.resultado ?? []} />
          </Bloco>
        ))}
      {obs.trim() && (
        <Bloco titulo="Observações do contador">
          <p className="whitespace-pre-line">{obs}</p>
        </Bloco>
      )}
      {sec.has('legal') && (
        <Bloco titulo="Base legal">
          <BaseLegal />
        </Bloco>
      )}
      <Assinatura />
    </Moldura>
  )
}
