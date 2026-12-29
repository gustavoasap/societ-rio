import { useMemo, useState, type ReactNode } from 'react'
import { Box, Ellipsis, LayoutDashboard, LayoutGrid, LogOut, Plus, Printer, Receipt, ShoppingCart, Store, Wrench, X, type LucideIcon, Package } from 'lucide-react'
import { Casca, I3D_ITENS, SeletorTema } from '../components/Casca'
import { ProtecaoErro } from '../components/ProtecaoErro'
import { Carregando, Erro } from '../components/ui'
import { useDados } from '../lib/dados'
import { calcularEstoque, calcularProdutos } from '../lib/i3d/calculos'
import { buscarBaseI3D } from '../lib/i3d/dados'
import { Link, useRota } from '../lib/rotas'
import { supabase } from '../lib/supabase'
import { I3D, type ContextoI3D, type FormI3D } from './contexto'
import { FormulariosI3D } from './formularios'
import { Cadastros } from './paginas/Cadastros'
import { Compras } from './paginas/Compras'
import { Despesas } from './paginas/Despesas'
import { Estoque } from './paginas/Estoque'
import { Impressoes } from './paginas/Impressoes'
import { Painel } from './paginas/Painel'
import { Precificacao } from './paginas/Precificacao'
import { ProjetoDetalhe, Projetos } from './paginas/Projetos'
import { Relatorios } from './paginas/Relatorios'
import { Vendas } from './paginas/Vendas'

export const BASE_I3D = '/impressao3d'
const abs = (p: string) => (p === '/' ? BASE_I3D : `${BASE_I3D}${p}`)
const SECAO = I3D_ITENS.map((i) => ({ ...i, para: abs(i.para) }))

const NOVOS: { form: FormI3D; label: string; descricao: string; icone: LucideIcon }[] = [
  { form: { tipo: 'impressao' }, label: 'Impressão', descricao: 'Peças impressas (baixa o filamento)', icone: Printer },
  { form: { tipo: 'venda' }, label: 'Venda', descricao: 'Avulsa ou marketplace', icone: Store },
  { form: { tipo: 'compra' }, label: 'Compra de material', descricao: 'Filamentos e insumos', icone: ShoppingCart },
  { form: { tipo: 'equipamento' }, label: 'Compra de equipamento', descricao: 'Impressora, ferramentas', icone: Wrench },
  { form: { tipo: 'projeto' }, label: 'Projeto', descricao: 'Foto, STL, 3MF, filamento por cor', icone: Box },
  { form: { tipo: 'kit' }, label: 'Kit', descricao: 'Vários projetos vendidos juntos', icone: Package },
  { form: { tipo: 'despesa' }, label: 'Despesa', descricao: 'Anúncios, taxas, embalagens…', icone: Receipt },
]

/** Módulo Impressão 3D: projetos, compras, estoque, produção, vendas e relatórios. */
export function AreaImpressao3D({ nomeCompleto }: { nomeCompleto: string }) {
  const rota = useRota()
  const d = useDados(buscarBaseI3D, [])
  const [form, setForm] = useState<FormI3D | null>(null)
  const [escolher, setEscolher] = useState(false)
  const [mais, setMais] = useState(false)

  const ctx = useMemo<ContextoI3D | null>(() => {
    if (!d.dados) return null
    const estoque = calcularEstoque(d.dados)
    return { b: d.dados, estoque, produtos: calcularProdutos(d.dados, estoque), abrir: setForm }
  }, [d.dados])

  const ativo = (p: string) => (p === '/' ? rota === '/' : rota === p || rota.startsWith(`${p}/`))
  const atual = I3D_ITENS.filter((i) => ativo(i.para)).sort((a, b) => b.para.length - a.para.length)[0]
  const acoesBusca = useMemo(() => NOVOS.map((n) => ({ id: `i3d-${n.label}`, label: `Nova ${n.label.toLowerCase()}`.replace('Nova projeto', 'Novo projeto').replace('Nova kit', 'Novo kit'), icone: n.icone, busca: `3d ${n.descricao}`, agir: () => setForm(n.form) })), [])

  let pagina: ReactNode
  if (rota.startsWith('/projetos/pasta/')) pagina = <Projetos key={rota} pastaId={rota.slice('/projetos/pasta/'.length)} />
  else if (rota.startsWith('/projetos/')) pagina = <ProjetoDetalhe id={rota.slice('/projetos/'.length)} />
  else {
    const PAGINAS: Record<string, () => ReactNode> = {
      '/': () => <Painel />,
      '/projetos': () => <Projetos />,
      '/impressoes': () => <Impressoes />,
      '/estoque': () => <Estoque />,
      '/compras': () => <Compras />,
      '/vendas': () => <Vendas />,
      '/despesas': () => <Despesas />,
      '/relatorios': () => <Relatorios />,
      '/precificacao': () => <Precificacao />,
      '/cadastros': () => <Cadastros />,
    }
    pagina = PAGINAS[rota]?.() ?? (
      <div className="py-16 text-center text-sm text-slate-500">
        Página não encontrada.{' '}
        <Link para="/" className="font-semibold text-azul-600 hover:underline">
          Voltar ao painel
        </Link>
      </div>
    )
  }

  return (
    <Casca
      nomeCompleto={nomeCompleto}
      trilha={atual && atual.para !== '/' ? ['Impressão 3D', atual.label] : ['Impressão 3D']}
      titulo={atual && atual.para !== '/' ? atual.label : 'Impressão 3D'}
      secao={{ titulo: 'Impressão 3D', itens: SECAO }}
      acaoPrincipal={{ label: 'Novo', agir: () => setEscolher(true) }}
      acoesBusca={acoesBusca}
      barra={[
        { label: 'Painel', icone: LayoutDashboard, para: BASE_I3D, ativo: rota === '/' },
        { label: 'Projetos', icone: Box, para: abs('/projetos'), ativo: ativo('/projetos') },
        { label: 'Novo', icone: Plus, principal: true, onClick: () => setEscolher(true) },
        { label: 'Vendas', icone: Store, para: abs('/vendas'), ativo: ativo('/vendas') },
        { label: 'Mais', icone: Ellipsis, onClick: () => setMais(true), ativo: rota !== '/' && !ativo('/projetos') && !ativo('/vendas') },
      ]}
    >
      <div className="mx-auto max-w-7xl px-4 pt-5 pb-menu sm:px-6 lg:px-8 lg:pt-7 lg:pb-12">
        <main className="min-w-0">
          {d.erro ? (
            <Erro>
              {d.erro.includes('schema cache') || d.erro.includes('does not exist')
                ? 'O banco ainda não tem as tabelas do módulo Impressão 3D. Rode o arquivo supabase/migrations/20261229100000_impressao3d.sql no SQL Editor do Supabase.'
                : `Não foi possível carregar os dados: ${d.erro}`}
            </Erro>
          ) : !ctx ? (
            <Carregando />
          ) : (
            <I3D.Provider value={ctx}>
              <ProtecaoErro key={rota}>{pagina}</ProtecaoErro>
            </I3D.Provider>
          )}
        </main>
      </div>

      {ctx && form && (
        <I3D.Provider value={ctx}>
          <ProtecaoErro onFechar={() => setForm(null)}>
            <FormulariosI3D form={form} onClose={() => setForm(null)} />
          </ProtecaoErro>
        </I3D.Provider>
      )}

      {escolher && (
        <Folha titulo="Registrar" onClose={() => setEscolher(false)}>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {NOVOS.map((n) => (
              <button
                key={n.label}
                className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2.5 text-left hover:bg-slate-50 active:bg-slate-100"
                onClick={() => {
                  setEscolher(false)
                  setForm(n.form)
                }}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-azul-700">
                  <n.icone className="h-[1.125rem] w-[1.125rem]" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[0.9375rem] font-medium text-slate-900">{n.label}</span>
                  <span className="block truncate text-sm text-slate-500">{n.descricao}</span>
                </span>
              </button>
            ))}
          </div>
        </Folha>
      )}

      {mais && (
        <Folha titulo="Impressão 3D" onClose={() => setMais(false)} soCelular>
          <Link para="~/" onClick={() => setMais(false)} className="flex items-center gap-3 rounded-lg px-2 py-2.5 text-[0.9375rem] text-slate-800 active:bg-slate-100">
            <LayoutGrid className="h-5 w-5 text-slate-500" /> Início do hub
          </Link>
          {I3D_ITENS.map((it, i) => (
            <div key={it.para}>
              {I3D_ITENS[i - 1]?.grupo !== it.grupo && <div className="px-2 pt-3 pb-1 text-xs font-medium text-slate-400">{it.grupo}</div>}
              <Link
                para={it.para}
                onClick={() => setMais(false)}
                className={`flex items-center gap-3 rounded-lg px-2 py-2.5 text-[0.9375rem] active:bg-slate-100 ${ativo(it.para) ? 'bg-azul-50 font-medium text-azul-700' : 'text-slate-800'}`}
              >
                <it.icone className={`h-5 w-5 ${ativo(it.para) ? '' : 'text-slate-500'}`} />
                {it.label}
              </Link>
            </div>
          ))}
          <div className="mt-3 space-y-2 border-t border-slate-200 px-2 pt-3">
            <SeletorTema />
            <button className="btn-secondary w-full" onClick={() => supabase.auth.signOut()}>
              <LogOut className="h-4 w-4" /> Sair
            </button>
          </div>
        </Folha>
      )}
    </Casca>
  )
}

/** Folha que sobe de baixo no celular (e janela no computador). */
function Folha({ titulo, onClose, children, soCelular }: { titulo: string; onClose: () => void; children: ReactNode; soCelular?: boolean }) {
  return (
    <div className={`animar-fundo fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-6 ${soCelular ? 'lg:hidden' : ''}`} onClick={onClose}>
      <div className="animar-modal safe-bottom max-h-[88dvh] w-full overflow-y-auto rounded-t-2xl bg-superficie sm:max-w-xl sm:rounded-xl sm:border sm:border-slate-200" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mt-2 h-1 w-9 rounded-full bg-slate-300 sm:hidden" />
        <div className="flex items-center justify-between px-4 pt-2 pb-1 sm:pt-3">
          <span className="text-base font-semibold text-slate-900">{titulo}</span>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="px-2 pb-3">{children}</div>
      </div>
    </div>
  )
}
