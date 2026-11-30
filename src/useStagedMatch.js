// Muestra las cartas de a una. En las partidas online, cuando la compu juega por alguien
// (o por la compu de la mesa), el servidor manda varias jugadas juntas; acá se van
// mostrando de a una para que se entienda qué pasó.
import { useCallback, useEffect, useRef, useState } from 'react'

const STEP_MS = 650

/** Cartas jugadas en la mano actual. */
export const countPlays = (m) => (m?.hand ? m.hand.rounds.reduce((n, r) => n + r.plays.length, 0) : 0)

/** La partida con solo las primeras `n` cartas de la mano a la vista (lo demás, como si no hubiera pasado). */
function trimPlays(m, n) {
  const h = m.hand
  let left = n
  const rounds = []
  for (const r of h.rounds) {
    if (left <= 0 && rounds.length) break
    const plays = r.plays.slice(0, Math.max(0, left))
    left -= plays.length
    const complete = plays.length === r.plays.length
    rounds.push({ ...r, plays, winner: complete ? r.winner : null, winnerSeat: complete ? r.winnerSeat : null })
  }
  const last = rounds[rounds.length - 1]
  const players = m.config.players
  return {
    ...m,
    winner: null,
    hand: {
      ...h,
      rounds,
      turn: (last.lead + last.plays.length) % players,
      pending: null,
      finished: false,
      result: null,
      showdown: false,
    },
  }
}

/**
 * @returns { view, staging, reveal(n) }: `view` es la partida a mostrar, `staging` es true mientras
 * faltan cartas por mostrar (no se puede jugar), y `reveal(n)` marca n cartas como ya vistas
 * (por ejemplo, la propia que se muestra al instante).
 */
export function useStagedMatch(match) {
  const handNo = match?.handNo ?? null
  const total = countPlays(match)
  // Al abrir la partida se ve todo lo que ya pasó
  const [shown, setShown] = useState({ handNo, n: total })
  const timer = useRef(null)

  useEffect(() => {
    clearTimeout(timer.current)
    if (shown.handNo !== handNo) {
      // Mano nueva: se arranca de cero (si la compu ya salió, se ve después de un momento)
      setShown({ handNo, n: 0 })
      return
    }
    // Si ya se mostró de más (la carta propia, antes de que conteste el servidor) no se vuelve atrás:
    // si no, la carta desaparecía y volvía a aparecer
    if (shown.n < total) timer.current = setTimeout(() => setShown((s) => ({ ...s, n: s.n + 1 })), STEP_MS)
    return () => clearTimeout(timer.current)
  }, [handNo, total, shown])

  const reveal = useCallback((n) => setShown((s) => (s.handNo === handNo && s.n < n ? { ...s, n } : s)), [handNo])

  const n = shown.handNo === handNo ? Math.min(shown.n, total) : 0 // mano nueva: todavía no se mostró nada
  const staging = Boolean(match?.hand) && n < total
  return { view: staging ? trimPlays(match, n) : match, staging, reveal }
}
