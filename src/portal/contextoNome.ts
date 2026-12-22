import { createContext } from 'react'

/** Nome cadastrado da ferramenta aberta (preenchido pelo Portal). */
export const ContextoNome = createContext<string | null>(null)
