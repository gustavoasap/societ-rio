import { useContext } from 'react'
import { ContextoNome } from './contextoNome'

/** Nome da ferramenta aberta, como está no cadastro do portal (muda sozinho quando ela é renomeada). */
export function NomeFerramenta({ padrao }: { padrao: string }) {
  return <>{useContext(ContextoNome) || padrao}</>
}
