// Colección: voces, barajas, mesas, diálogos y stickers.
// Los ítems "de regalo" (default) los tiene todo el mundo; los demás se ganan o se regalan
// y quedan en la tabla truco_items. Lo que elige cada uno vive en profiles.truco_collection.
import { VOICES, DEFAULT_VOICES } from './voices.js'
import { MESAS, MESAS_TIENDA, mesaFromId } from './mesas.js'

export const RANDOM = 'random'

/** Barajas: cada una es una carpeta en public/ con las 40 cartas y el dorso. */
/** Fin de la temporada de Navidad: 9 de enero a las 00:00 en Argentina. */
export const CHRISTMAS_UNTIL = '2027-01-09T03:00:00Z'
/** ¿Estamos en la temporada de Navidad? (del 1 de diciembre al 8 de enero) */
export const christmasOn = (now = Date.now()) => now >= Date.parse('2026-12-01T03:00:00Z') && now < Date.parse(CHRISTMAS_UNTIL)
/** Un regalo de temporada todavía vigente. */
export const giftActive = (it, now = Date.now()) => Boolean(it?.gift) && now < Date.parse(it.gift.until)

export const DECKS = [
  { id: 'clasica', name: 'Española clásica', path: 'naipes', default: true, hint: 'La baraja de siempre.' },
  // De la tienda: las mismas cartas con otro dorso
  { id: 'neon', name: 'Neón', path: 'naipes', back: 'dorso-neon.svg', hint: 'Un atardecer retro, fucsia y cian.' },
  { id: 'deco', name: 'Art déco', path: 'naipes', back: 'dorso-deco.svg', hint: 'Negro y oro, como en los salones de los años 20.' },
  { id: 'boca', name: 'Boca', path: 'naipes', back: 'dorso-boca.svg', hint: 'Azul con la franja amarilla.' },
  { id: 'river', name: 'River', path: 'naipes', back: 'dorso-river.svg', hint: 'Blanco con la banda roja.' },
  { id: 'celeste', name: 'Celeste y blanca', path: 'naipes', back: 'dorso-celeste.svg', hint: 'Bastones celestes, sol y tres estrellas.' },
  { id: 'fileteado', name: 'Fileteado porteño', path: 'naipes', back: 'dorso-fileteado.svg', hint: 'Volutas y flores de colores sobre negro.' },
  { id: 'racing', name: 'Racing', path: 'naipes', back: 'dorso-racing.svg', hint: 'Bastones celestes y blancos.' },
  { id: 'independiente', name: 'Independiente', path: 'naipes', back: 'dorso-independiente.svg', hint: 'Rojo entero con vivos blancos.' },
  { id: 'sanlorenzo', name: 'San Lorenzo', path: 'naipes', back: 'dorso-sanlorenzo.svg', hint: 'Bastones azules y rojos.' },
  { id: 'gaucho', name: 'Gaucho', path: 'naipes', back: 'dorso-gaucho.svg', hint: 'Cuero curtido con monedas de plata.' },
  // No se compra: se gana al llegar al nivel 14 del ranking (la entrega el servidor)
  {
    id: 'ancho',
    name: 'Ancho de espada',
    path: 'naipes',
    back: 'dorso-ancho.svg',
    unlock: 'Se gana al llegar al nivel 14 del ranking.',
    hint: 'De oro, para los que llegaron a lo más alto del ranking.',
  },
  // Regalo de temporada: la tienen todos hasta que vence (fin del 8 de enero, hora de Argentina)
  {
    id: 'navidad',
    name: 'Navidad',
    path: 'naipes',
    back: 'dorso-navidad.svg',
    gift: { until: CHRISTMAS_UNTIL, label: 'Regalo de Navidad' },
    hint: 'Regalo de Navidad: la tenés hasta el 8 de enero.',
  },
]

/** Diálogos: la decoración de los globitos cuando cantás (truco, envido…) y del chat. Clase CSS: dlg-<id>. */
export const DIALOGS = [
  // Regalo de temporada: lo tienen todos hasta que vence (fin del 8 de enero, hora de Argentina)
  {
    id: 'navidad',
    name: 'Navidad',
    gift: { until: CHRISTMAS_UNTIL, label: 'Regalo de Navidad' },
    hint: 'Regalo de Navidad: rojo y blanco, con nieve y acebo. Lo tenés hasta el 8 de enero.',
  },
  { id: 'neon', name: 'Neón', hint: 'Fucsia y cian que brillan en la oscuridad.' },
  { id: 'fuego', name: 'Fuego', hint: 'Para cantar retruco con todo.' },
  { id: 'historieta', name: 'Historieta', hint: 'Amarillo, puntitos y letras de cómic.' },
  { id: 'fileteado', name: 'Fileteado', hint: 'Negro y oro con volutas porteñas.' },
  { id: 'pizarra', name: 'Pizarra', hint: 'Letra de tiza, como el menú del bodegón.' },
  { id: 'trapo', name: 'Trapo', hint: 'El de la tribuna: celeste y blanco, flameando.' },
]

const MESA_NAMES = {
  clasica: 'Clásica',
  bodegon: 'Bodegón',
  bar: 'Bar',
  poker: 'Póker',
  campo: 'Campo',
  cafe: 'Café',
  club: 'Club',
  medianoche: 'Medianoche',
  tango: 'Tango',
  playa: 'Playa',
  parrilla: 'Parrilla',
  quincho: 'Quincho de verano',
  tribuna: 'Tribuna',
  fileteado: 'Fileteado',
  oficina: 'La oficina',
}
const VOICE_HINTS = { martin: 'Voz de hombre.', denis: 'Voz de hombre.', melani: 'Voz de mujer.' }
const MESA_HINTS = {
  bodegon: 'Mantel, copa de vino y panera.',
  poker: 'Paño rojo, fichas y dealer.',
  campo: 'Tablones, mate y termo.',
  cafe: 'Mármol, cafecito y medialuna.',
  club: 'Cuero, whisky y habano.',
  medianoche: 'Terciopelo azul, luna y velas.',
  tango: 'Rojo y negro, con rosa y sombrero.',
  playa: 'Arena, sombrilla y toalla a rayas.',
  parrilla: 'Quebracho, choripán y fernet.',
  quincho: 'Mesa de plástico, pileta y sandía.',
  tribuna: 'Pasto de cancha, bombo y papelitos.',
  fileteado: 'Negro laqueado con filete porteño.',
  oficina: 'Planillas, café y un post-it salvador.',
}

/** Categorías de la colección y sus ítems. */
export const CATEGORIES = [
  {
    id: 'voices',
    name: 'Voces',
    icon: 'voice',
    hint: 'La voz con la que cantás truco, envido y todo lo demás. La escuchan todos los de la mesa.',
    random: true,
    items: VOICES.map(([id, name]) => ({ id, name, default: DEFAULT_VOICES.includes(id), hint: VOICE_HINTS[id] })),
  },
  {
    id: 'decks',
    name: 'Barajas',
    icon: 'cards',
    hint: 'Las cartas con las que se juega. En una mesa online se usa la baraja de quien la creó.',
    random: true,
    items: DECKS,
  },
  {
    id: 'mesas',
    name: 'Mesas',
    icon: 'table',
    hint: 'El paño y el ambiente de la partida. En una mesa online se usa la de quien la creó.',
    random: true,
    items: [
      ...MESAS.map((id) => ({ id, name: MESA_NAMES[id] ?? id, default: true })),
      ...MESAS_TIENDA.map((id) => ({ id, name: MESA_NAMES[id], hint: MESA_HINTS[id] })),
    ],
  },
  {
    id: 'consumables',
    name: 'Consumibles',
    icon: 'bolt',
    hint: 'Multiplican las trucoins que ganás. Se activan de a uno y se gastan solo cuando ganás.',
    consumable: true,
    items: [
      { id: 'envion', name: 'Envión', mult: 1.5, wins: 5, hint: 'x1.5 trucoins durante 5 partidas ganadas.' },
      { id: 'doble', name: 'Doble o nada', mult: 2, wins: 5, hint: 'x2 trucoins durante 5 partidas ganadas.' },
      { id: 'racha', name: 'Racha de oro', mult: 3, wins: 3, hint: 'x3 trucoins durante 3 partidas ganadas.' },
    ],
  },
  {
    id: 'dialogs',
    name: 'Diálogos',
    icon: 'chat',
    hint: 'Cómo se ven tus globitos cuando cantás en la mesa. Los ven todos los jugadores.',
    none: 'Sin tema especial',
    items: DIALOGS,
  },
  {
    id: 'stickers',
    name: 'Stickers',
    icon: 'sticker',
    hint: 'Colecciones de stickers para mandar en la partida.',
    none: 'Sin stickers',
    items: [],
  },
]

export const categoryById = (id) => CATEGORIES.find((c) => c.id === id)

/** Los ítems que tiene un jugador en una categoría: los de regalo + los que ganó (`extra`: filas de truco_items). */
export function ownedItems(categoryId, extra = []) {
  const cat = categoryById(categoryId)
  const won = new Set(extra.filter((x) => x.kind === categoryId).map((x) => x.item_id))
  return cat.items.filter((it) => it.default || giftActive(it) || won.has(it.id))
}

/** Lo que eligió en una categoría: un id, RANDOM o null (lo de siempre). */
export const choiceOf = (profile, categoryId) => profile?.truco_collection?.[categoryId] ?? null

// ---------- Lo que eligió el jugador de este dispositivo (para las partidas contra la máquina) ----------
let mine = {}
let myItems = [] // filas de truco_items (lo que ganó o le regalaron)
export function setMyCollection(collection, items) {
  mine = collection ?? {}
  if (items) myItems = items
}
const pick = (list) => list[Math.floor(Math.random() * list.length)]

/** El tema de diálogo de un jugador (un id de DIALOGS) o null. */
export const dialogOf = (profile) => {
  const id = choiceOf(profile, 'dialogs')
  return inCatalog('dialogs', id) ? id : null // un regalo de temporada vencido ya no se ve
}
/** El mío, para las partidas contra la máquina (solo si lo tengo). */
export const myDialog = () => {
  const id = mine.dialogs
  return ownedItems('dialogs', myItems).some((it) => it.id === id) ? id : null
}

/** Elige entre los ítems: el elegido si es válido, uno al azar si eligió "aleatoria", o el primero. */
function resolve(categoryId, choice) {
  const ids = ownedItems(categoryId, myItems).map((it) => it.id)
  if (choice === RANDOM) return pick(ids)
  return ids.includes(choice) ? choice : ids[0]
}

/** Mesa y baraja para una partida nueva contra la máquina. */
export const pickMesa = () => resolve('mesas', mine.mesas ?? RANDOM) // si nunca eligió, una al azar (como siempre)
export const pickDeck = () => resolve('decks', mine.decks)
/** Voz para una partida nueva contra la máquina: null si no eligió "aleatoria" (usa la suya). */
export const pickMyVoice = () => (mine.voices === RANDOM ? pick(ownedItems('voices', myItems)).id : null)

/** Online: la mesa y la baraja son las de quien creó la sala (si eligió "aleatoria", salen del id de la sala). */
export function roomLooks(host, roomId) {
  const mesa = choiceOf(host, 'mesas')
  const deck = choiceOf(host, 'decks')
  return {
    mesa: inCatalog('mesas', mesa) ? mesa : mesaFromId(roomId),
    // "aleatoria" (o sin elegir): sale del id de la sala, entre las de regalo (no las de la tienda)
    deck: inCatalog('decks', deck) ? deck : fromId(DEFAULT_DECKS, roomId),
  }
}

// Un regalo de temporada vencido ya no vale (vuelve a lo de siempre)
const inCatalog = (categoryId, id) => categoryById(categoryId).items.some((it) => it.id === id && (!it.gift || giftActive(it)))
const DEFAULT_DECKS = DECKS.filter((d) => d.default).map((d) => d.id)

function fromId(list, id) {
  let h = 2166136261
  for (const c of String(id ?? '')) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return list[(h >>> 0) % list.length]
}

const deckOf = (id) => DECKS.find((d) => d.id === id) ?? DECKS[0]
export const deckPath = (id) => deckOf(id).path
/** El archivo del dorso de una baraja (dentro de su carpeta). */
export const deckBack = (id) => deckOf(id).back ?? 'dorso.webp'
