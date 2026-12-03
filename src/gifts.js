// Regalos del Trucazo: trucoins, un ítem de la colección o consumibles que manda la administración.
import { CATEGORIES, categoryById } from './collection.js'

/** Lo que se puede regalar, por categoría: todo lo que no viene con la app (ni es de temporada). */
export const GIFTABLE = CATEGORIES.filter((c) => ['voices', 'decks', 'mesas', 'dialogs', 'consumables'].includes(c.id))
  .map((c) => ({ ...c, items: c.items.filter((it) => !it.default && !it.gift) }))
  .filter((c) => c.items.length)

const itemName = (kind, id) => categoryById(kind)?.items.find((it) => it.id === id)?.name ?? id

const SINGULAR = { voices: 'la voz', decks: 'la baraja', mesas: 'la mesa', dialogs: 'el diálogo' }

/** "500 trucoins", "la mesa Tango", "3 × Doble o nada"… → lista de partes. */
export function giftParts({ coins, kind, item_id, qty }) {
  const parts = []
  if (coins > 0) parts.push(`${coins.toLocaleString('es-AR')} trucoins`)
  if (kind === 'consumables') parts.push(`${qty > 1 ? `${qty} × ` : ''}${itemName(kind, item_id)}`)
  else if (kind) parts.push(`${SINGULAR[kind] ?? ''} ${itemName(kind, item_id)}`.trim())
  return parts
}

/** Todo el regalo en una frase: "500 trucoins y la mesa Tango". */
export const giftText = (g) => giftParts(g).join(' y ')
