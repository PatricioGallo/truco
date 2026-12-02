// Naipe de la baraja española (dibujos de Basquetteur, CC BY-SA 3.0; ver public/naipes/LICENCIA.txt).
import { parseCard } from '../engine/cards.js'
import { deckPath } from '../collection.js'

const FIGURES = { 10: 'Sota', 11: 'Caballo', 12: 'Rey' }
// La baraja de la partida (colección): la mesa la elige antes de dibujar las cartas
let deckDir = 'naipes'
export function setDeck(id) {
  const dir = deckPath(id)
  if (dir !== deckDir) loaded.length = 0 // otra baraja: hay que precargarla de nuevo
  deckDir = dir
}
const src = (name, dir = deckDir) => `${import.meta.env.BASE_URL}${dir}/${name}.webp`

// Todas las cartas se cargan y decodifican de antemano: así una carta nueva en la mesa
// se ve enseguida, sin un instante en blanco mientras se carga la imagen
const ALL = ['espada', 'basto', 'oro', 'copa'].flatMap((s) => [1, 2, 3, 4, 5, 6, 7, 10, 11, 12].map((n) => `${n}${s[0]}`))
const loaded = []
export function preloadCards() {
  if (loaded.length) return
  for (const name of [...ALL, 'dorso']) {
    const img = new Image()
    img.src = src(name)
    img.decode?.().catch(() => {})
    loaded.push(img)
  }
}

// La carta que acaba de salir de tu mano: desde dónde se soltó, para que vuele a la mesa desde ahí
let flight = null
export function launchCard(id, rect) {
  flight = rect ? { id, rect, at: Date.now() } : null
}
export function peekFlight(id) {
  return flight && flight.id === id && Date.now() - flight.at < 2000 ? flight : null
}
export function takeFlight(id) {
  const f = peekFlight(id)
  if (f) flight = null
  return f
}

/** Carta boca arriba (`id`) o boca abajo (`id` = null). */
export default function Card({ id, size = 'md', onClick, disabled, highlight, className = '', style, innerRef, deck }) {
  const dir = deck ? deckPath(deck) : deckDir // `deck`: para mostrar una baraja puntual (ej.: en la colección)
  if (!id) {
    return (
      <span ref={innerRef} className={`card card-${size} card-back ${className}`} style={style} aria-label="Carta boca abajo">
        <img src={src('dorso', dir)} alt="" draggable="false" />
      </span>
    )
  }
  const c = parseCard(id)
  const label = `${FIGURES[c.num] ?? c.num} de ${c.suit}`
  const Tag = onClick ? 'button' : 'span'
  return (
    <Tag
      ref={innerRef}
      className={`card card-${size} ${highlight ? 'is-highlight' : ''} ${className}`}
      style={style}
      onClick={onClick}
      disabled={onClick ? disabled : undefined}
      aria-label={label}
    >
      <img src={src(id, dir)} alt="" draggable="false" />
    </Tag>
  )
}
