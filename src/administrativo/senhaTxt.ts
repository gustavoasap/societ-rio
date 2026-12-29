// Tira a senha de verdade do texto do SENHA CERTIFICADO.txt.
// Os arquivos costumam vir como "Senha certificado: 1234" (mesma linha) ou com a senha na linha de baixo.

export interface SenhaExtraida {
  /** Só a senha ('' quando o arquivo não tem senha, só o rótulo) */
  senha: string
  /** O arquivo tem mais texto do que o esperado: vale conferir antes de guardar */
  conferir: boolean
}

// "Senha certificado", "Senha do certificado digital", "SENHA CERT." — seguido ou não de ":" "-" "=".
// "Senha" sozinha só conta como rótulo com ":" ou "=" depois (ou sozinha na linha), para não cortar uma senha como "senha@2024".
const ROTULO_CERT = /^senha\s+(?:d[oea]\s+)?(?:certificado|cert\.?)(?:\s+digital)?(?:\s+a[13])?(?=[\s:=\-–—]|$)\s*[:=\-–—]?\s*/i
const ROTULO_SENHA = /^senha\s*(?:[:=]\s*|$)/i

function tirarRotulo(linha: string): string | null {
  if (ROTULO_CERT.test(linha)) return linha.replace(ROTULO_CERT, '').trim()
  if (ROTULO_SENHA.test(linha)) return linha.replace(ROTULO_SENHA, '').trim()
  return null
}

export function extrairSenhaTxt(conteudo: string): SenhaExtraida {
  const linhas = conteudo
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (!linhas.length) return { senha: '', conferir: false }

  const i = linhas.findIndex((l) => tirarRotulo(l) !== null)
  if (i === -1) {
    // Sem rótulo: o arquivo é só a senha (uma linha). Com mais linhas, pega a primeira e pede conferência.
    return { senha: linhas[0], conferir: linhas.length > 1 }
  }

  const resto = tirarRotulo(linhas[i])!
  if (resto) return { senha: resto, conferir: linhas.length > 1 }
  // Rótulo sozinho na linha: a senha é a linha de baixo
  const proxima = linhas[i + 1] ?? ''
  return { senha: proxima, conferir: linhas.length > i + 2 || i > 0 }
}
