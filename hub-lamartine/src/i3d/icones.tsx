import { Folder } from 'lucide-react'
import { DynamicIcon, iconNames, type IconName } from 'lucide-react/dynamic'
import type { Pasta } from '../lib/i3d/tipos'
import { useUrl } from './comum'

/** Cores para pastas: fundo claro + cor do ícone (funcionam no claro e no escuro). */
export const CORES_PASTA: { id: string; nome: string; fundo: string; cor: string }[] = [
  { id: 'ambar', nome: 'Âmbar', fundo: '#fef3c7', cor: '#d97706' },
  { id: 'vermelho', nome: 'Vermelho', fundo: '#fee2e2', cor: '#dc2626' },
  { id: 'rosa', nome: 'Rosa', fundo: '#fce7f3', cor: '#db2777' },
  { id: 'roxo', nome: 'Roxo', fundo: '#ede9fe', cor: '#7c3aed' },
  { id: 'azul', nome: 'Azul', fundo: '#dbeafe', cor: '#2563eb' },
  { id: 'ciano', nome: 'Ciano', fundo: '#cffafe', cor: '#0891b2' },
  { id: 'verde', nome: 'Verde', fundo: '#dcfce7', cor: '#16a34a' },
  { id: 'lima', nome: 'Lima', fundo: '#ecfccb', cor: '#65a30d' },
  { id: 'marrom', nome: 'Marrom', fundo: '#f5e6d8', cor: '#92400e' },
  { id: 'cinza', nome: 'Cinza', fundo: '#e2e8f0', cor: '#475569' },
  { id: 'preto', nome: 'Preto', fundo: '#1e293b', cor: '#f8fafc' },
]
export const corPasta = (id: string | null | undefined) => CORES_PASTA.find((c) => c.id === id) ?? CORES_PASTA[0]

const nomes = new Set<string>(iconNames)
export const iconeValido = (n: string | null | undefined): n is IconName => !!n && nomes.has(n)

/** Miniatura da pasta: foto, ou ícone na cor escolhida, ou a pasta padrão. */
export function IconePasta({ pasta, className = 'h-12 w-12', tamanho = 24 }: { pasta: Pick<Pasta, 'cor' | 'foto' | 'icone'>; className?: string; tamanho?: number }) {
  const url = useUrl(pasta.foto)
  const c = corPasta(pasta.cor)
  if (pasta.foto && url) return <img src={url} alt="" className={`${className} shrink-0 rounded-xl object-cover`} />
  return (
    <span className={`${className} flex shrink-0 items-center justify-center rounded-xl`} style={{ background: c.fundo, color: c.cor }}>
      {iconeValido(pasta.icone) ? <DynamicIcon name={pasta.icone} size={tamanho} fallback={() => <Folder size={tamanho} />} /> : <Folder size={tamanho} />}
    </span>
  )
}

export function Icone({ nome, tamanho = 20 }: { nome: string; tamanho?: number }) {
  return iconeValido(nome) ? <DynamicIcon name={nome} size={tamanho} fallback={() => <span style={{ width: tamanho, height: tamanho }} />} /> : null
}

// palavras em português → termos dos nomes dos ícones (em inglês)
const DICIONARIO: Record<string, string[]> = {
  cruz: ['cross', 'church'], igreja: ['church'], catolico: ['church', 'cross'], religiao: ['church', 'cross', 'hand-heart'], terco: ['circle-dot', 'cross'], santo: ['cross', 'sparkles'], anjo: ['feather', 'sparkles'], deus: ['cross', 'sun'], biblia: ['book', 'book-open'], oracao: ['hand', 'heart-handshake'], vela: ['flame'], pomba: ['bird'],
  estrela: ['star'], coracao: ['heart'], amor: ['heart'], flor: ['flower', 'flower-2'], planta: ['sprout', 'leaf', 'flower'], arvore: ['tree', 'trees'], folha: ['leaf'], vaso: ['flower', 'sprout'], natureza: ['leaf', 'trees', 'mountain'],
  serie: ['tv', 'clapperboard', 'film'], filme: ['film', 'clapperboard', 'popcorn'], tv: ['tv'], televisao: ['tv'], cinema: ['clapperboard', 'film', 'popcorn'], jogo: ['gamepad', 'dice', 'joystick'], game: ['gamepad', 'joystick'], videogame: ['gamepad'], dado: ['dice'], xadrez: ['chess'], quebracabeca: ['puzzle'],
  carro: ['car'], moto: ['bike', 'motorbike'], bicicleta: ['bike'], aviao: ['plane'], barco: ['ship', 'sailboat'], navio: ['ship'], trem: ['train'], foguete: ['rocket'], onibus: ['bus'], caminhao: ['truck'],
  casa: ['house', 'home'], decoracao: ['lamp', 'sofa', 'frame', 'sparkles'], cozinha: ['chef-hat', 'utensils', 'cooking-pot'], banheiro: ['bath', 'shower-head'], quarto: ['bed'], jardim: ['flower', 'shovel', 'sprout'], escritorio: ['briefcase', 'monitor'], ferramenta: ['wrench', 'hammer', 'drill'], ferramentas: ['wrench', 'hammer'], martelo: ['hammer'], chave: ['key', 'wrench'], parafuso: ['cog', 'bolt'], engrenagem: ['cog', 'settings'],
  chaveiro: ['key-round', 'key'], suporte: ['smartphone', 'stand'], celular: ['smartphone'], telefone: ['phone'], computador: ['monitor', 'laptop'], fone: ['headphones'], musica: ['music', 'guitar'], violao: ['guitar'], camera: ['camera'], foto: ['camera', 'image'], luz: ['lightbulb', 'lamp'], lampada: ['lightbulb', 'lamp'], relogio: ['clock', 'watch'],
  cachorro: ['dog'], gato: ['cat'], peixe: ['fish'], passaro: ['bird'], animal: ['paw', 'dog', 'cat', 'rabbit'], animais: ['paw', 'dog', 'cat'], coelho: ['rabbit'], tartaruga: ['turtle'], cobra: ['snake'], dinossauro: ['bone'], osso: ['bone'], pata: ['paw'], inseto: ['bug'], abelha: ['bee'],
  futebol: ['volleyball', 'trophy', 'goal'], bola: ['volleyball', 'circle'], esporte: ['trophy', 'dumbbell', 'medal'], trofeu: ['trophy'], medalha: ['medal'], academia: ['dumbbell'], time: ['shield', 'trophy', 'users'], escudo: ['shield'], bandeira: ['flag'],
  crianca: ['baby', 'toy-brick', 'blocks'], bebe: ['baby'], brinquedo: ['toy-brick', 'blocks', 'puzzle'], escola: ['school', 'graduation-cap', 'pencil'], livro: ['book', 'book-open'], lapis: ['pencil'], presente: ['gift'], festa: ['party-popper', 'cake'], aniversario: ['cake', 'party-popper'], natal: ['tree-pine', 'gift', 'snowflake'], pascoa: ['egg', 'rabbit'], halloween: ['ghost', 'skull'],
  comida: ['utensils', 'pizza', 'sandwich'], bolo: ['cake'], cafe: ['coffee'], copo: ['cup-soda', 'glass-water'], caneca: ['coffee'], cerveja: ['beer'], vinho: ['wine'], pizza: ['pizza'], fruta: ['apple', 'cherry', 'banana'], sorvete: ['ice-cream'],
  sol: ['sun'], lua: ['moon'], nuvem: ['cloud'], chuva: ['cloud-rain'], neve: ['snowflake'], fogo: ['flame'], agua: ['droplet', 'waves'], mar: ['waves', 'anchor', 'shell'], praia: ['umbrella', 'shell', 'waves'], montanha: ['mountain'], mundo: ['globe', 'earth'], mapa: ['map'],
  caveira: ['skull'], fantasma: ['ghost'], robo: ['bot'], alien: ['bot', 'rocket'], espada: ['sword'], coroa: ['crown'], rei: ['crown'], princesa: ['crown', 'sparkles'], magia: ['wand', 'sparkles'], mago: ['wand-sparkles'], dragao: ['flame', 'castle'], castelo: ['castle'], heroi: ['shield', 'zap'], raio: ['zap'],
  dinheiro: ['dollar-sign', 'banknote', 'coins'], loja: ['store', 'shopping-bag'], venda: ['shopping-cart', 'tag'], caixa: ['box', 'package'], pacote: ['package'], etiqueta: ['tag'], trabalho: ['briefcase'], saude: ['heart-pulse', 'stethoscope'], medico: ['stethoscope'], beleza: ['sparkles', 'gem'], joia: ['gem'], anel: ['gem', 'circle'], oculos: ['glasses'], roupa: ['shirt'], camisa: ['shirt'], sapato: ['footprints'],
  impressora: ['printer'], impressao: ['printer'], prototipo: ['box', 'shapes'], teste: ['flask-conical', 'test-tube'], forma: ['shapes'], geometria: ['shapes', 'triangle', 'hexagon'], letra: ['type', 'a-large-small'], numero: ['hash'], nome: ['type', 'tag'],
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 -]/g, '')
    .trim()

/** Ícones para o que foi digitado (português ou inglês), os mais parecidos primeiro. */
export function buscarIcones(termo: string, limite = 48): IconName[] {
  const t = norm(termo).replace(/\s+/g, '')
  if (t.length < 2) return []
  const chaves = new Set<string>()
  for (const [pt, en] of Object.entries(DICIONARIO)) {
    const k = pt.replace(/\s+/g, '')
    const sing = t.replace(/(oes|aes|es|s)$/, '')
    if (k === t || k === sing || (t.length >= 3 && (k.startsWith(t) || k.startsWith(sing)))) en.forEach((e) => chaves.add(e))
  }
  const pont = new Map<IconName, number>()
  for (const n of iconNames) {
    let p = 0
    for (const k of chaves) {
      if (n === k) p = Math.max(p, 100)
      else if (n.startsWith(`${k}-`)) p = Math.max(p, 60)
      else if (n.split('-').includes(k)) p = Math.max(p, 40)
    }
    if (n === t) p = Math.max(p, 90)
    else if (t.length >= 3 && n.includes(t)) p = Math.max(p, 20)
    if (p) pont.set(n, p - n.length / 100)
  }
  return [...pont].sort((a, b) => b[1] - a[1]).slice(0, limite).map(([n]) => n)
}
