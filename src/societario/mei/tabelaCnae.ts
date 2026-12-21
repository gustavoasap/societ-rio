// Tabela oficial de subclasses CNAE (carregada uma vez, sob demanda)
let tabelaCnae: Promise<Map<string, string>> | null = null
export function carregarTabelaCnae() {
  tabelaCnae ??= import('../cnaes.json').then((m) => new Map(m.default as [string, string][]))
  return tabelaCnae
}
