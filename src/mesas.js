// Estéticas de la mesa de juego. Se elige una al azar por partida:
// contra la compu se guarda en la partida; online sale del id de la sala,
// así todos los de la mesa ven la misma.

/** Mesas de regalo (las tiene todo el mundo). */
export const MESAS = ['clasica', 'bar']
/** Mesas que se compran en la tienda (no salen al azar para quien no las tiene). */
export const MESAS_TIENDA = ['bodegon', 'poker', 'campo', 'cafe', 'club', 'medianoche', 'tango', 'playa', 'parrilla', 'quincho', 'tribuna', 'fileteado', 'oficina']

/** Mesas de superficie clara: los textos sobre el paño van más oscuros. */
export const MESAS_CLARAS = ['bodegon', 'cafe', 'playa', 'quincho', 'oficina']

export const randomMesa = (random = Math.random) => MESAS[Math.floor(random() * MESAS.length)]

/** Siempre la misma mesa para el mismo id (ej.: el de la sala online). */
export function mesaFromId(id) {
  if (!id) return 'clasica'
  let h = 2166136261
  for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return MESAS[(h >>> 0) % MESAS.length]
}

export const isMesa = (m) => MESAS.includes(m) || MESAS_TIENDA.includes(m)
