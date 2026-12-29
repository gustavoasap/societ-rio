// Sugere CNAEs a partir do que o cliente escreveu. Primeiro procura expressões conhecidas do dia a dia
// (que não aparecem na descrição oficial); depois compara as palavras com a tabela oficial.
// Sem semelhança suficiente, não sugere nada: o campo fica em branco para a equipe conferir.
import type { CnaeResposta } from './tipos'

const normal = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

/** Expressões comuns → subclasse. A ordem importa: a primeira que combina vale. */
export const COMUNS: [RegExp, string[]][] = [
  [/impressao 3d/, []],
  // Estas vêm antes porque contêm palavras de expressões mais genéricas abaixo
  [/instalac.*telefon/, []],
  [/call ?center|telemarketing|tele ?atendimento|atendimento telefonico/, ['8220200']],
  [/(operadora|servicos?).*(telefonia movel|celular)/, ['6120501']],
  [/(produtos?|materia(l|is)|artigos?) (de|para) limpeza/, ['4789005']],
  [/cadeiras? de rodas/, ['4773300']],
  [/guarda[- ]roupas?/, ['4754701']],
  [/marcenaria|moveis (planejados|sob medida)/, ['3101200']],
  [/(alug|loca[cr]).*(roupas?|vestidos?|trajes?|fantasias?)/, ['7723300']],
  [/costureir|alfaiat/, ['1412602']],
  [/peixes? ornamenta|alimentos? para animais/, ['4789004']],
  [/cameras? fotografica|artigos? fotografico/, ['4789008']],
  [/estetica automotiva/, ['4520005']],
  [/(loca|alugue).*(carros?|veiculos?|automove)/, ['7711000']],
  [/(vend|loja|revend|comerci).*(carros?|veiculos?|automove\w+) usad|(carros?|veiculos?) (semi ?novos|usados)/, ['4511102']],
  [/vinhos?\b|adega|bebidas?\b/, ['4723700']],
  [/advocacia|advogad/, ['6911701']],
  [/pet ?shop|\bracao|artigos? para animais|produtos? (para )?pets?/, ['4789004']],
  [/banho e tosa|tosa\b/, ['9609208']],
  [/veterinari/, ['7500100']],
  [/marmit|quentinha|comida (caseira|congelada)|refeic.*(entrega|delivery)/, ['5620104']],
  [/food ?truck|ambulante.*(comida|aliment|lanche)|barraca de (comida|lanche)/, ['5612100']],
  [/lanchonete|hamburguer|pastelaria|\bacai\b|casa de suco|cafeteria/, ['5611203']],
  [/restaurante|pizzaria|churrascaria/, ['5611201']],
  [/\bbar\b|\bbares\b|choperia/, ['5611204']],
  [/buffet|bufe\b/, ['5620102']],
  [/padaria|confeitaria/, ['4721102']],
  [/mini ?mercado|mercearia|mercadinho/, ['4712100']],
  [/barbearia|barbeiro|cabeleireir|salao de beleza|manicure|pedicure/, ['9602501']],
  [/estetic|depilac|design(er)? de sobrancelha|micropigmentac/, ['9602502']],
  [/academia|crossfit|pilates|musculacao/, ['9313100']],
  [/personal trainer/, ['8591100']],
  [/marketing digital|trafego pago|redes sociais|social media|gestao de trafego/, ['7319003']],
  [/agencia de publicidade|publicidade e propaganda/, ['7311400']],
  [/influenc(er|iador)|criador de conteudo|youtuber/, ['7319099']],
  [/desenvolv.*(software|sistema|aplicativo|\bapp)|programac(ao|ador)/, ['6201501']],
  [/criac(ao|oes) de sites?|desenvolv.*sites?|web ?design/, ['6201502']],
  [/suporte (tecnico )?(em|de) (ti\b|informatica)/, ['6209100']],
  [/(consertos?|manutenc(ao|oes)|assistencia tecnica|reparos?).*(celular|telefone)/, ['9512600']],
  [/(consertos?|manutenc(ao|oes)|assistencia tecnica|reparos?).*(computador|notebook|informatica)/, ['9511800']],
  [/capinhas?|celular|smartphone|telefon|iphone/, ['4752100']],
  [/eletronicos?|eletrodomestic|caixas? de som|fones? de ouvido|televis(ao|or|oes)|\btvs?\b|geladeira|refrigerador|\bfog(ao|oes)\b|maquinas? de lavar|micro-?ondas|air ?fryer|liquidificador|ventilador/, ['4753900']],
  [/computador|notebook|informatica|perifericos?|\btablets?\b|impressoras?/, ['4751201']],
  [/(confecc(ao|oes)|fabric(a|acao)|produc(ao|oes)).*(roupa|vestuario|camiseta)/, ['1412601']],
  [/roupas?|vestuario|moda (feminina|masculina|infantil|praia)|camisetas?|boutique|brecho|lingerie|\bcamisas?\b|\bcalcas?\b|bermudas?|vestidos?\b|\bbones?\b|jaquetas?/, ['4781400']],
  [/calcados?|sapatos?|tenis\b|sandalias?/, ['4782201']],
  [/bolsas?\b|malas?\b|mochilas?/, ['4782202']],
  [/oculos|\botica\b/, ['4774100']],
  [/joias?|joalheria|relogios?/, ['4783101']],
  [/bijuteria|souvenir|suvenir|artesanato|semijoia|semi-joia/, ['4789001']],
  [/perfum|cosmetic|maquiagem|higiene pessoal/, ['4772500']],
  [/brinquedos?/, ['4763601']],
  [/artigos? esportivos?|material esportivo|suplementos? .*esport/, ['4763602']],
  [/suplementos? alimentar/, ['4729699']],
  [/bicicletas?/, ['4763603']],
  [/papelaria/, ['4761003']],
  [/livraria|livros?\b/, ['4761001']],
  [/moveis\b|\bsofas?\b|\bcadeiras?\b|poltronas?/, ['4754701']],
  [/colch(ao|oes)\b/, ['4754702']],
  [/lampadas?|luminarias?|lustres?/, ['4754703']],
  [/tapetes?|persianas?|cortinas?/, ['4759801']],
  [/cama,? mesa e banho|enxoval/, ['4755503']],
  [/utilidades? domesticas?|artigos? para (casa|o lar)|panelas?|decorac(ao|oes)/, ['4759899']],
  [/variedades|importados|presentes|loja de 1,99/, ['4713002']],
  [/materia(l|is) de construc/, ['4744099']],
  [/ferragens?|ferramentas?/, ['4744001']],
  [/farmacia|drogaria|remedios?|medicamentos?/, ['4771701']],
  [/flores|floricultura|plantas?\b/, ['4789002']],
  [/\bferias|agencia de viage/, ['7911200']],
  [/transporte.*(escolar)/, ['4924800']],
  [/motoboy|entregas? rapidas?|delivery de encomendas/, ['5320202']],
  [/mudancas?\b/, ['4930204']],
  [/transporte.*(carga|frete|mercadoria)|frete/, ['4930202']],
  [/motorista de (app|aplicativo)|uber\b/, ['4929999']],
  [/estacionamento/, ['5223100']],
  [/lava ?(jato|rapido)|lavagem de (carros?|veiculos?)/, ['4520005']],
  [/oficina mecanica|mecanica (de )?(carros?|veiculos?|automo)/, ['4520001']],
  [/auto ?pecas|pecas (para|de) (carros?|veiculos?|automo)/, ['4530703']],
  [/pecas (para|de) motos?|pecas.*motocicleta/, ['4541206']],
  [/\b(motos?|motocicletas?) usad/, ['4541204']],
  [/(vend|loja|revend|comerci).*\b(motos?|motocicletas?)\b/, ['4541203']],
  [/\bpneus?\b/, ['4530705']],
  [/corretor(a)? de imoveis|imobiliaria|intermediac.*imoveis/, ['6821801']],
  [/corretor(a)? de seguros/, ['6622300']],
  [/pedreiro|obras? de alvenaria/, ['4399103']],
  [/construtora|construc(ao|oes) de (casas?|predios?|edificios?)/, ['4120400']],
  [/reformas?\b/, ['4330499']],
  [/eletricista|instalac(ao|oes) eletricas?/, ['4321500']],
  [/encanador|instalac(ao|oes) hidraulicas?/, ['4322301']],
  [/pintor(a)?\b|pintura (de|em) (casas?|predios?|edificios?|paredes?)/, ['4330404']],
  [/ar[- ]condicionado/, ['4322302']],
  [/arquitet/, ['7111100']],
  [/engenharia\b|engenheir/, ['7112000']],
  [/faxina|limpeza (de )?(casas?|predios?|escritorios?|residencia|comercial)|limpeza\b/, ['8121400']],
  [/fotograf|filmagem/, ['7420001']],
  [/eventos?|festas?\b/, ['8230001']],
  [/curso de (idiomas?|ingles|espanhol)|aulas? de (ingles|espanhol|idiomas?)/, ['8593700']],
  [/treinamentos?|cursos? profissional|cursos? online|infoprodut/, ['8599604']],
  [/reforco escolar|aulas? particular/, ['8599699']],
  [/consultoria|assessoria empresarial/, ['7020400']],
  [/contabilidade|escritorio contabil|contador\b/, ['6920601']],
  [/dentista|odontolog/, ['8630504']],
  [/psicolog/, ['8650003']],
  [/fisioterap/, ['8650004']],
  [/nutricionista/, ['8650002']],
  [/clinica medica|consultorio medico|\bmedic(o|a)\b/, ['8630503']],
  [/representa(cao|nte) comercial/, ['4619200']],
  [/holding|participac(ao|oes) em (outras )?empresas/, ['6462000']],
  [/grafica\b|impressao de/, ['1813099']],
  [/peixaria|\bpeixes?\b|pescados?|frutos do mar/, ['4722902']],
  [/horti ?fruti|\bfrutas?\b|verduras?|legumes?/, ['4724500']],
  [/sorveteria/, ['5611203']],
  [/(vend|loja|revend|comerci).*(\balimentos?\b|alimenticio|\bcafe\b|sorvetes?)/, ['4729699']],
  [/cigarros?|charutos?|narguile/, ['4729601']],
  [/gasolina|posto de combustive/, ['4731800']],
  [/\bcamping\b/, ['4763604']],
  [/dedetiza|desinsetiza|controle de pragas/, ['8122200']],
  [/jardinagem|jardineiro|paisagis/, ['8130300']],
  [/\bgesseiro|\bgesso\b/, ['4330403']],
  [/produtora de videos?|produc(ao|oes) de videos?/, ['5911199']],
  [/design(er)? grafico/, ['7410299']],
  [/co-?working/, ['8211300']],
  [/apoio administrativo|servicos? administrativos?|digitac/, ['8219999']],
]

const PARADAS = new Set(
  'a o os as um uma de da do das dos e em no na nos nas para por com sem que ou ao aos pela pelo pelas pelos se meu minha quero vou vamos ser sera trabalhar atividade atividades empresa empresas ramo area tipo geral outros outras outro outra produto produtos servico servicos artigo artigos anteriormente especificados especificadas nao exceto prestacao venda vendas vender loja lojas comercio comercializacao revenda varejo varejista atacado atacadista fabrica fabricacao fabricar producao online internet ecommerce commerce virtual fisica fisico marketplace marketplaces shopee mercado livre amazon especializado especializada'.split(
    ' ',
  ),
)

function radical(p: string) {
  let t = p.replace(/oes$/, 'ao').replace(/ais$/, 'al').replace(/eis$/, 'el').replace(/ns$/, 'm').replace(/res$/, 'r').replace(/s$/, '')
  if (t.startsWith('telefon')) return 'telefon' // telefone, telefonia, telefônico
  if (t.length > 4) t = t.replace(/[aeo]$/, '')
  return t
}
const palavras = (t: string) => [...new Set((normal(t).match(/[a-z]{3,}/g) ?? []).filter((p) => !PARADAS.has(p)).map(radical))]

/** Separa o que o cliente escreveu em atividades: linhas, vírgulas, ponto e vírgula, "e". */
export function separarAtividades(texto: string) {
  return texto
    .split(/[\n;,.•/]+|\s+e\s+|\s+-\s+|\s+também\s+/i)
    .map((t) => t.trim())
    .filter((t) => t.length > 2)
}

type Indice = { itens: { codigo: string; descricao: string; norm: string; ps: string[] }[]; peso: Map<string, number> }
let guardado: { tabela: Map<string, string>; indice: Indice } | null = null

function indexar(tabela: Map<string, string>): Indice {
  if (guardado?.tabela === tabela) return guardado.indice
  const itens = [...tabela].map(([codigo, descricao]) => ({ codigo, descricao, norm: normal(descricao), ps: palavras(descricao) }))
  const qtd = new Map<string, number>()
  for (const i of itens) for (const p of i.ps) qtd.set(p, (qtd.get(p) ?? 0) + 1)
  const peso = new Map([...qtd].map(([p, n]) => [p, Math.log(itens.length / n)]))
  const indice = { itens, peso }
  guardado = { tabela, indice }
  return indice
}

function porSemelhanca(trecho: string, { itens, peso }: Indice) {
  const n = normal(trecho)
  const ps = palavras(trecho)
  if (!ps.length) return null
  // O verbo diz o grupo da tabela em que se deve procurar
  const grupo = /fabric|industri/.test(n) ? /^fabricacao/ : /atacad|distribuidor/.test(n) ? /^comercio atacadista/ : /vend|loja|comerci|varej/.test(n) ? /^(comercio varejista|comercio a varejo)/ : null
  const maximo = Math.log(itens.length)
  const total = ps.reduce((t, p) => t + (peso.get(p) ?? maximo), 0)
  let melhor: { codigo: string; nota: number } | null = null
  for (const i of itens) {
    if (grupo && !grupo.test(i.norm)) continue
    const iguais = ps.filter((p) => i.ps.includes(p))
    if (!iguais.length) continue
    const soma = iguais.reduce((t, p) => t + (peso.get(p) ?? 0), 0)
    const cobre = soma / total
    if (cobre < 0.65) continue
    const nota = cobre + 0.4 * (iguais.length / i.ps.length)
    if (!melhor || nota > melhor.nota) melhor = { codigo: i.codigo, nota }
  }
  // Uma palavra só e genérica em descrição longa costuma ser coincidência
  return melhor && melhor.nota >= 0.85 ? melhor.codigo : null
}

export function sugerirCnaes(texto: string, tabela: Map<string, string>, jaIncluidos: string[] = []): CnaeResposta[] {
  const indice = indexar(tabela)
  const codigos: string[] = []
  const incluir = (c: string) => {
    if (tabela.has(c) && !codigos.includes(c) && !jaIncluidos.includes(c)) codigos.push(c)
  }
  for (const m of texto.match(/\b\d{2}\.?\d{2}-?\d[-/]?\d{2}\b/g) ?? []) incluir(m.replace(/\D/g, ''))
  // Expressão que contém vírgula ou "e" ("cama, mesa e banho") é procurada no texto inteiro
  const CAMA = /cama\s*,?\s*mesa\s+e\s+banho/gi
  if (CAMA.test(texto)) incluir('4755503')
  for (const trecho of separarAtividades(texto.replace(CAMA, ' '))) {
    const n = normal(trecho)
    // "conserto de…", "locação de…", "fabricação de…" não são comércio: não usa um CNAE de loja (45 a 47)
    const naoComercio =
      /consert|manutenc|reparo|\bloca[cr]|alug|fabric|industri|instalac|limpeza de|lavanderia|desenvolv|operadora|\baulas?\b|\bcursos?\b|transporte/.test(n) || (/\bservicos?\b/.test(n) && !/vend|comerci|loja/.test(n))
    const deLoja = (cs: string[]) => cs.some((c) => /^4(7|511|530|541)/.test(c))
    const conhecida = /atacad|distribuidor/.test(n) ? undefined : COMUNS.find(([re, cs]) => re.test(n) && !(naoComercio && deLoja(cs)))
    if (conhecida) conhecida[1].forEach(incluir)
    else {
      const c = porSemelhanca(trecho, indice)
      if (c) incluir(c)
    }
  }
  return codigos.slice(0, 15).map((codigo) => ({ codigo, descricao: tabela.get(codigo)! }))
}
