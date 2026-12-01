// POST /api/integra-recibo { eventoId }: busca no Integra Contador o recibo de entrega da DCTFWeb da competência
// do S-1299 (onde aparece a notificação da MAED) e devolve o PDF. A leitura do valor é feita na tela.
import { clienteDoUsuario, erroResposta, json } from './_lib/esocial.js'
import { consultarReciboDctfweb } from './_lib/integra.js'

export const maxDuration = 60

export async function POST(req: Request) {
  try {
    const db = await clienteDoUsuario(req)
    const { eventoId } = (await req.json().catch(() => ({}))) as { eventoId?: string }
    if (!eventoId) return json({ erro: 'Informe o evento.' }, 400)
    const { data: ev, error } = await db.from('esoc_eventos').select('id, cliente_id, tipo, competencia, ambiente').eq('id', eventoId).maybeSingle()
    if (error) throw error
    if (!ev || ev.tipo !== 'S-1299' || !ev.competencia) return json({ erro: 'Evento não encontrado.' }, 404)
    if (ev.ambiente !== 1) return json({ erro: 'A DCTFWeb só existe para envios da produção oficial (os da produção restrita são testes).' }, 400)
    const { data: cli, error: e2 } = await db.from('adm_clientes').select('cnpj').eq('id', ev.cliente_id).maybeSingle()
    if (e2) throw e2
    const cnpj = cli?.cnpj as string | null | undefined
    if (!cnpj) return json({ erro: 'Empresa sem CNPJ na Base de Clientes.' }, 400)
    const r = await consultarReciboDctfweb(db, cnpj, ev.competencia as string)
    await db.from('esoc_eventos').update({ maed_consultado_em: new Date().toISOString() }).eq('id', eventoId)
    if (!r.ok) {
      const msg = r.mensagens.map((m) => `${m.codigo}: ${m.texto}`).join(' | ') || `Integra Contador respondeu ${r.status}.`
      return json({ erro: msg, mensagens: r.mensagens }, 502)
    }
    return json({ pdf: r.pdf, mensagens: r.mensagens })
  } catch (e) {
    return erroResposta(e)
  }
}
