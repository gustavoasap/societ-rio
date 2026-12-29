// Estado da tela no endereço + cópia no navegador: o F5 (e voltar pelo menu) abre na mesma empresa/período/filtros,
// mesmo quando o endereço chega sem os parâmetros.

const chave = (tela: string) => `tela:${tela}`

/** Parâmetros da tela: os do endereço; se o endereço não tiver nenhum, os últimos usados neste navegador. */
export function parametrosDaTela(tela: string): URLSearchParams {
  const doEndereco = new URLSearchParams(window.location.search)
  if ([...doEndereco.keys()].length) return doEndereco
  try {
    return new URLSearchParams(window.localStorage.getItem(chave(tela)) ?? '')
  } catch {
    return doEndereco
  }
}

/** Grava os parâmetros no endereço (sem criar histórico) e no navegador. */
export function gravarTela(tela: string, q: URLSearchParams) {
  const busca = q.toString()
  const novo = `${window.location.pathname}${busca ? `?${busca}` : ''}`
  if (novo !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(window.history.state, '', novo)
  try {
    window.localStorage.setItem(chave(tela), busca)
  } catch {
    // navegador sem armazenamento: fica só no endereço
  }
}
