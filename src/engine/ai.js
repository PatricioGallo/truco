// Jugador de la compu. Decide solo con lo que vería una persona en su asiento
// (sus cartas, las jugadas y los cantos): nunca mira las cartas ajenas.

import { parseCard, rank, envidoPoints, hasFlor, florPoints } from './cards.js'
import { legalActions, teamOf, handWinner } from './game.js'

/** Niveles de la compu. */
export const LEVELS = ['facil', 'normal', 'dificil', 'experto']

const strength = (id) => (rank(parseCard(id)) - 1) / 13 // 0 (un 4) a 1 (ancho de espada)

/** Estimación (0 a 1) de ganar la mano con lo que queda. */
function trucoChance(m, seat) {
  const h = m.hand
  const mine = h.cards[seat].filter(Boolean)
  const team = teamOf(seat)
  const done = h.rounds.filter((r) => r.winner !== null)
  const sorted = mine.map(strength).sort((a, b) => b - a)
  let est = sorted.length ? sorted[0] * 0.6 + (sorted[1] ?? sorted[0] * 0.5) * 0.4 : 0
  if (done[0]) est += done[0].winner === team ? 0.25 : done[0].winner === 'tie' ? 0 : -0.3
  if (done[1]) est += done[1].winner === team ? 0.3 : done[1].winner === 'tie' ? 0 : -0.35
  // Si ya hay cartas en la mesa en esta baza, ¿la puedo ganar?
  const round = h.rounds[h.rounds.length - 1]
  const rivals = round.plays.filter((p) => teamOf(p.seat) !== team).map((p) => rank(parseCard(p.card)))
  if (rivals.length) {
    const top = Math.max(...rivals)
    est += mine.some((c) => rank(parseCard(c)) > top) ? 0.15 : -0.2
  }
  return Math.max(0, Math.min(1, est))
}

// ---------------------------------------------------------------------------
// Dificultad difícil: en vez de estimar a ojo, simula muchas veces cómo puede
// terminar la mano repartiendo al azar las cartas que todavía no vio.
// ---------------------------------------------------------------------------

const ALL_IDS = ['espada', 'basto', 'oro', 'copa'].flatMap((s) => [1, 2, 3, 4, 5, 6, 7, 10, 11, 12].map((n) => `${n}${s[0]}`))
const rankOf = (id) => rank(parseCard(id))

/** Juega una baza con criterio simple: matar con la más baja que alcance o tirar la más baja. */
function greedyCard(hand, plays, seat, roundNo) {
  const sorted = hand.slice().sort((a, b) => rankOf(a) - rankOf(b))
  if (!plays.length) return roundNo === 0 && sorted.length === 3 ? sorted[1] : sorted[sorted.length - 1]
  const top = Math.max(...plays.map((p) => rankOf(p.card)))
  const mineTop = plays.some((p) => teamOf(p.seat) === teamOf(seat) && rankOf(p.card) === top)
  if (mineTop) return sorted[0]
  return sorted.find((c) => rankOf(c) > top) ?? sorted[0]
}

/** Probabilidad (0 a 1) de que el equipo de `seat` gane la mano jugándola hasta el final. */
export function simulatedChance(m, seat, random = Math.random, samples = 80) {
  const h = m.hand
  const n = m.config.players
  const seen = new Set([...h.initial[seat], ...h.rounds.flatMap((r) => r.plays.map((p) => p.card))])
  const pool = ALL_IDS.filter((id) => !seen.has(id))
  const team = teamOf(seat)
  let wins = 0
  for (let k = 0; k < samples; k++) {
    // Reparto al azar de las cartas que no veo
    const deck = pool.slice()
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[deck[i], deck[j]] = [deck[j], deck[i]]
    }
    const hands = h.cards.map((c, s) => (s === seat ? c.slice() : c.map(() => deck.pop())))
    const rounds = h.rounds.map((r) => ({ ...r, plays: r.plays.slice() }))
    let winner = null
    let guard = 0
    while (winner === null && guard++ < 12) {
      const r = rounds[rounds.length - 1]
      if (r.plays.length < n) {
        const s = (r.lead + r.plays.length) % n
        const card = greedyCard(hands[s], r.plays, s, rounds.length - 1)
        hands[s] = hands[s].filter((c) => c !== card)
        r.plays.push({ seat: s, card })
        continue
      }
      const top = Math.max(...r.plays.map((p) => rankOf(p.card)))
      const best = r.plays.filter((p) => rankOf(p.card) === top)
      const teams = new Set(best.map((p) => teamOf(p.seat)))
      r.winner = teams.size === 1 ? teamOf(best[0].seat) : 'tie'
      r.winnerSeat = teams.size === 1 ? best[0].seat : null
      winner = handWinner(rounds, teamOf(m.mano))
      if (winner === null) {
        if (rounds.length === 3) break
        rounds.push({ lead: r.winner === 'tie' ? r.lead : r.winnerSeat, plays: [], winner: null, winnerSeat: null })
      }
    }
    if (winner === team) wins++
  }
  return wins / samples
}

/** Fácil: a veces se equivoca a propósito. Devuelve null para decidir normalmente. */
function easyMistake(m, seat, acts, random) {
  const p = m.hand.pending
  if (p?.kind === 'declare' || p?.kind === 'flor') return null
  if (p) {
    if (random() < 0.35) return pick(acts, (a) => a.type === (random() < 0.5 ? 'accept' : 'reject'))
    return null
  }
  const plays = acts.filter((a) => a.type === 'play')
  if (plays.length && random() < 0.4) return plays[Math.floor(random() * plays.length)]
  return null
}

const pick = (acts, pred) => acts.find(pred)
const callOf = (acts, c) => pick(acts, (a) => a.type === 'call' && a.call === c)

/** Elige la carta: matar con la más baja que alcance, o tirar la más baja. */
function chooseCard(m, seat, acts) {
  const h = m.hand
  const team = teamOf(seat)
  const plays = acts.filter((a) => a.type === 'play')
  const byRank = plays.map((a) => ({ a, r: rank(parseCard(a.card)) })).sort((x, y) => x.r - y.r)
  const round = h.rounds[h.rounds.length - 1]
  const lowest = byRank[0].a
  const highest = byRank[byRank.length - 1].a

  if (round.plays.length) {
    const top = Math.max(...round.plays.map((p) => rank(parseCard(p.card))))
    const topIsPartner = round.plays.some((p) => teamOf(p.seat) === team && rank(parseCard(p.card)) === top)
    if (topIsPartner) return lowest // el compañero ya la tiene
    const winner = byRank.find((x) => x.r > top)
    if (winner) return winner.a
    const tie = byRank.find((x) => x.r === top)
    const wonFirst = h.rounds[0].winner === team
    if (tie && wonFirst) return tie.a // empardar alcanza si ganamos la primera
    return lowest
  }

  // Abro la baza
  const done = h.rounds.filter((r) => r.winner !== null)
  if (done.length === 0) return byRank.length === 3 ? byRank[1].a : highest // guardo la mejor
  return highest
}

/**
 * Decide la acción de la compu.
 * @param m vista del partido para ese asiento (viewFor)
 * @param random función aleatoria (para que a veces mienta)
 * @param level 'facil' | 'normal' | 'dificil' | 'experto' (si no se pasa, el de la partida o 'normal')
 * El estilo del rival (m.config.style, opcional) cambia cómo juega:
 *   bluff: cuánto miente (1 = normal, 0 = nunca, 3 = el triple)
 *   envido: puntos de más (o de menos) con los que se anima a cantar y querer el envido
 *   truco: cuánto más (o menos) se anima con el truco (0.1 = canta y quiere con 10% menos de chance)
 */
export function chooseAction(m, seat, random = Math.random, level = m.config?.level ?? 'normal') {
  const acts = legalActions(m, seat)
  if (!acts.length) return null
  if (level === 'experto') return expertAction(m, seat, acts, random)
  if (level === 'facil') {
    const oops = easyMistake(m, seat, acts, random)
    if (oops) return oops
  }
  const hard = level === 'dificil'
  const style = m.config?.style ?? {}
  const bluff = style.bluff ?? 1
  const envBold = style.envido ?? 0
  const trucoBold = style.truco ?? 0
  const chanceOf = () => (hard ? simulatedChance(m, seat, random) : trucoChance(m, seat))
  const h = m.hand
  const mine = h.initial[seat].map(parseCard)
  const envido = envidoPoints(mine)
  const manoBonus = teamOf(seat) === teamOf(m.mano) ? 1 : 0 // los empates los gana el mano
  const p = h.pending

  // --- Cantar los puntos del envido: siempre la verdad ---
  if (p?.kind === 'declare') {
    return pick(acts, (a) => a.type === 'declare') ?? pick(acts, (a) => a.type === 'buenas')
  }

  // --- Responder un canto ---
  if (p) {
    if (p.kind === 'flor') {
      const fp = hasFlor(mine) ? florPoints(mine) : 0
      const last = h.flor.chain[h.flor.chain.length - 1]
      if (last === 'flor') {
        if (fp >= 36 && callOf(acts, 'contraflor_resto')) return callOf(acts, 'contraflor_resto')
        if (fp >= 31 && callOf(acts, 'contraflor')) return callOf(acts, 'contraflor')
        return pick(acts, (a) => a.type === 'achico')
      }
      if (fp >= (last === 'contraflor_resto' ? 35 : 32)) return pick(acts, (a) => a.type === 'accept')
      return pick(acts, (a) => a.type === 'reject')
    }

    if (callOf(acts, 'flor')) return callOf(acts, 'flor') // la flor se canta siempre

    if (p.kind === 'envido') {
      const chain = h.envido.chain
      const need = (chain.includes('falta') ? 31 : chain.includes('real') ? 28 : chain.length > 1 ? 28 : 26) - envBold
      if (envido + manoBonus >= 32 && callOf(acts, 'falta') && m.score[teamOf(seat)] < m.config.target / 2)
        return callOf(acts, 'falta')
      if (envido + manoBonus + envBold >= 30 && callOf(acts, 'real')) return callOf(acts, 'real')
      if (envido + manoBonus >= need) return pick(acts, (a) => a.type === 'accept')
      return pick(acts, (a) => a.type === 'reject')
    }

    if (p.kind === 'truco') {
      // El envido está primero
      if (envido + envBold >= 29 && callOf(acts, 'envido')) return callOf(acts, 'envido')
      const chance = chanceOf() + trucoBold
      const raise = acts.find((a) => a.type === 'call' && ['retruco', 'vale4'].includes(a.call))
      if (hard) {
        // Aceptar conviene si la chance de ganar compensa lo que se arriesga
        const stake = p.call // lo que vale si se acepta
        const lose = p.prevValue // lo que se pierde si se rechaza
        // Si el rival canta, seguramente tiene con qué: se desconfía un poco de la simulación
        const c = chance - 0.12
        if (raise && c > 0.72) return raise
        if (c * stake - (1 - c) * stake > -lose) return pick(acts, (a) => a.type === 'accept')
        return pick(acts, (a) => a.type === 'reject')
      }
      if (raise && (chance > 0.8 || (chance > 0.55 && random() < 0.12 * bluff))) return raise
      if (chance > 0.42 || random() < 0.08 * bluff) return pick(acts, (a) => a.type === 'accept')
      return pick(acts, (a) => a.type === 'reject')
    }
  }

  // --- Mi turno ---
  if (callOf(acts, 'flor')) return callOf(acts, 'flor')

  if (callOf(acts, 'envido')) {
    if (envido + envBold >= 33 && random() < 0.3 && m.score[teamOf(seat)] < m.config.target / 2) return callOf(acts, 'falta')
    if (envido + envBold >= 30 && random() < 0.5) return callOf(acts, 'real')
    if (envido + envBold >= 27) return callOf(acts, 'envido')
    if (envido <= 21 && random() < 0.07 * bluff) return callOf(acts, 'envido') // a veces miente
  }

  const trucoCall = acts.find((a) => a.type === 'call' && ['truco', 'retruco', 'vale4'].includes(a.call))
  if (trucoCall) {
    const chance = chanceOf() + trucoBold
    if (hard) {
      if (chance > 0.66 || (chance < 0.2 && random() < 0.1 * bluff)) return trucoCall
    } else if (chance > 0.72 || (chance < 0.25 && random() < 0.06 * bluff)) return trucoCall
  }

  return chooseCard(m, seat, acts)
}

// ===========================================================================
// Nivel experto (los jugadores de la casa del online).
// Como el difícil, simula cómo puede seguir la mano, pero además:
//  - reparte las cartas que no ve de forma coherente con lo que pasó en la mesa
//    (los puntos que cantaron, si cantaron o no envido, flor o truco),
//  - elige cada carta probando las tres y quedándose con la que más gana,
//  - decide cantos y respuestas mirando el tanteador: no es lo mismo arriesgar
//    dos puntos yendo 5 a 5 que yendo 28 a 29.
// Igual que los demás niveles, nunca mira las cartas ajenas.
// ===========================================================================

const SAMPLES = 160
const TRIES = 40
const parsed = (ids) => ids.map(parseCard)
const strengthOf = (ids) => Math.max(0, ...ids.map(strength))

/** Probabilidad aproximada de ganar el partido a `target` yendo `a` (nosotros) a `b` (ellos). */
export function matchWin(a, b, target) {
  const na = target - a
  const nb = target - b
  if (na <= 0) return 1
  if (nb <= 0) return 0
  const x = Math.pow(na, 1.35)
  const y = Math.pow(nb, 1.35)
  return y / (x + y)
}

/** Lo que se sabe de cada asiento por lo que hizo en la mano (sale del registro de la mano). */
function readTable(m) {
  const h = m.hand
  const n = m.config.players
  const info = Array.from({ length: n }, () => ({
    declared: null, buenas: false, flor: false, envidoCall: false, envidoReject: false, envidoSkip: false, truco: 0, trucoAccept: false,
  }))
  let envidoOpen = true
  for (const e of m.log ?? []) {
    if (e.seat == null) continue
    const it = info[e.seat]
    if (!it) continue
    if (e.t === 'declare') it.declared = e.points
    if (e.t === 'buenas') it.buenas = true
    if (e.t === 'call') {
      if (e.call === 'flor') it.flor = true
      if (['envido', 'real', 'falta'].includes(e.call)) it.envidoCall = true
      if (['truco', 'retruco', 'vale4'].includes(e.call)) it.truco++
      if (['envido', 'real', 'falta', 'flor'].includes(e.call) || ['truco', 'retruco', 'vale4'].includes(e.call)) envidoOpen = false
    }
    if (e.t === 'reject' && e.kind === 'envido') it.envidoReject = true
    if (e.t === 'accept' && e.kind === 'truco') it.trucoAccept = true
    // Jugó su primera carta pudiendo cantar envido y no lo cantó
    if (e.t === 'play' && envidoOpen && !h.envido.done && h.rounds[0].plays.some((p) => p.seat === e.seat && p.card === e.card)) it.envidoSkip = true
  }
  const declaredMax = Math.max(-1, ...info.map((i) => i.declared ?? -1))
  return { info, declaredMax }
}

/**
 * Un reparto posible de las cartas que no se ven, coherente con lo que pasó.
 * Devuelve las tres cartas de cada asiento (`initial`) y las que le quedan (`cards`).
 */
function sampleWorld(m, seat, random, table) {
  const h = m.hand
  const n = m.config.players
  const known = (s) => h.initial[s] !== null && h.initial[s] !== undefined
  const played = (s) => h.rounds.flatMap((r) => r.plays.filter((p) => p.seat === s).map((p) => p.card))
  const seen = new Set()
  for (let s = 0; s < n; s++) {
    if (known(s)) h.initial[s].forEach((c) => seen.add(c))
    played(s).forEach((c) => seen.add(c))
  }
  const pool = ALL_IDS.filter((id) => !seen.has(id))
  const myTeam = teamOf(seat)
  let last = null
  for (let t = 0; t < TRIES; t++) {
    const deck = pool.slice()
    const initial = []
    const cards = []
    let ok = true
    let weight = 1
    for (let s = 0; s < n; s++) {
      if (known(s)) {
        initial[s] = h.initial[s].slice()
        cards[s] = h.cards[s].slice()
        continue
      }
      const rest = []
      for (let k = 0; k < h.cards[s].length; k++) {
        const j = Math.floor(random() * deck.length)
        rest.push(deck[j])
        deck[j] = deck[deck.length - 1]
        deck.pop()
      }
      cards[s] = rest
      initial[s] = [...played(s), ...rest]
      const it = table.info[s]
      const pc = parsed(initial[s])
      const env = envidoPoints(pc)
      const flor = hasFlor(pc)
      // Datos seguros
      if (it.declared !== null && env !== it.declared) ok = false
      if (it.flor && m.config.flor && !flor) ok = false
      if (it.buenas && table.declaredMax >= 0 && env > table.declaredMax) ok = false
      // Si había flor y jugó sin cantarla, casi seguro que no tenía
      if (m.config.flor && !it.flor && flor && played(s).length) ok = false
      // Indicios (pesan, no descartan)
      if (teamOf(s) !== myTeam) {
        if (it.envidoCall && it.declared === null) weight *= env >= 27 ? 1 : 0.35
        if (it.envidoReject) weight *= env >= 28 ? 0.25 : 1
        if (it.envidoSkip && it.declared === null) weight *= env >= 29 ? 0.4 : 1
        if (it.truco) weight *= 0.35 + 0.65 * strengthOf(initial[s])
        if (it.trucoAccept) weight *= 0.55 + 0.45 * strengthOf(initial[s])
      }
    }
    last = { initial, cards }
    if (ok && random() < weight) return last
  }
  return last
}

/** Termina la mano a lo "razonable" desde un reparto dado. Devuelve el equipo ganador. */
function rollout(m, cards, forced = null, rnd = Math.random) {
  const h = m.hand
  const n = m.config.players
  const hands = cards.map((c) => c.slice())
  const rounds = h.rounds.map((r) => ({ ...r, plays: r.plays.slice() }))
  let winner = null
  let guard = 0
  let first = forced
  while (winner === null && guard++ < 14) {
    const r = rounds[rounds.length - 1]
    if (r.plays.length < n) {
      const s = (r.lead + r.plays.length) % n
      let card
      if (first && first.seat === s) {
        card = first.card
        first = null
      } else card = smartCard(hands[s], r.plays, s, rounds, rnd)
      hands[s] = hands[s].filter((c) => c !== card)
      r.plays.push({ seat: s, card })
      continue
    }
    const top = Math.max(...r.plays.map((p) => rankOf(p.card)))
    const best = r.plays.filter((p) => rankOf(p.card) === top)
    const teams = new Set(best.map((p) => teamOf(p.seat)))
    r.winner = teams.size === 1 ? teamOf(best[0].seat) : 'tie'
    r.winnerSeat = teams.size === 1 ? best[0].seat : null
    winner = handWinner(rounds, teamOf(m.mano))
    if (winner === null) {
      if (rounds.length === 3) break
      rounds.push({ lead: r.winner === 'tie' ? r.lead : r.winnerSeat, plays: [], winner: null, winnerSeat: null })
    }
  }
  return winner
}

/** Carta "de buen jugador" para las simulaciones: sabe pardar, matar justo y guardar. */
function smartCard(hand, plays, seat, rounds, rnd) {
  const team = teamOf(seat)
  const sorted = hand.slice().sort((a, b) => rankOf(a) - rankOf(b))
  const done = rounds.filter((r) => r.winner !== null)
  if (!plays.length) {
    if (done.length === 0) return sorted.length === 3 ? sorted[1] : sorted[sorted.length - 1]
    // Ganada la primera: con una que no pierde, sale con la baja (la otra cierra en la tercera);
    // si no, sale con la alta para cerrar ahora
    if (done[0].winner === team && sorted.length > 1) return rankOf(sorted[sorted.length - 1]) >= 13 || rnd() < 0.5 ? sorted[0] : sorted[sorted.length - 1]
    return sorted[sorted.length - 1]
  }
  const top = Math.max(...plays.map((p) => rankOf(p.card)))
  const ourTop = plays.some((p) => teamOf(p.seat) === team && rankOf(p.card) === top)
  if (ourTop) return sorted[0]
  const beat = sorted.find((c) => rankOf(c) > top)
  const tie = sorted.find((c) => rankOf(c) === top)
  // Primera baza: si puedo pardar y me queda una carta que gana casi seguro, pardo
  if (done.length === 0 && tie && sorted.some((c) => c !== tie && rankOf(c) >= 11)) return tie
  if (done.length && done[0].winner === team && tie) return tie // ganada la primera, la parda alcanza
  return beat ?? sorted[0]
}

/** Repartos de muestra para tomar una decisión (los mismos para comparar opciones). */
function worlds(m, seat, random, k = SAMPLES) {
  const table = readTable(m)
  return Array.from({ length: k }, () => sampleWorld(m, seat, random, table))
}

const handChance = (m, seat, ws, forced = null) =>
  ws.reduce((n, w) => n + (rollout(m, w.cards, forced) === teamOf(seat) ? 1 : 0), 0) / ws.length

/** Probabilidad de ganar el envido con lo que se sabe. */
function envidoChance(m, seat, ws) {
  const n = m.config.players
  const myTeam = teamOf(seat)
  const order = [...Array(n).keys()].map((k) => (m.mano + k) % n)
  let wins = 0
  for (const w of ws) {
    let best = -1
    let bestTeam = null
    for (const s of order) {
      const e = envidoPoints(parsed(w.initial[s]))
      if (e > best) {
        best = e
        bestTeam = teamOf(s)
      }
    }
    if (bestTeam === myTeam) wins++
  }
  return wins / ws.length
}

/** Envido del mejor de cada equipo en un reparto (desempata el mano). */
function envidoResult(m, w) {
  const n = m.config.players
  const order = [...Array(n).keys()].map((k) => (m.mano + k) % n)
  const best = [-1, -1]
  let bestTeam = null
  let top = -1
  for (const s of order) {
    const e = envidoPoints(parsed(w.initial[s]))
    best[teamOf(s)] = Math.max(best[teamOf(s)], e)
    if (e > top) {
      top = e
      bestTeam = teamOf(s)
    }
  }
  return { best, winner: bestTeam }
}

/** Qué tan seguido el rival quiere un canto de envido, según sus puntos. */
const ENV_THRESHOLD = { envido: 27, real: 29, falta: 31 }
function envidoAcceptProb(e, call) {
  const thr = ENV_THRESHOLD[call]
  return e >= thr ? 0.92 : e >= thr - 3 ? 0.35 : 0.06
}

/**
 * Si canto `call`: chance de que no quieran, y chance de ganar el envido si quieren
 * (si quieren, es porque tienen puntos: eso baja mi chance).
 */
function envidoCallOdds(m, seat, ws, call) {
  const team = teamOf(seat)
  let acc = 0
  let accWin = 0
  for (const w of ws) {
    const r = envidoResult(m, w)
    const a = envidoAcceptProb(r.best[1 - team], call)
    acc += a
    if (r.winner === team) accWin += a
  }
  return { reject: 1 - acc / ws.length, win: acc ? accWin / acc : 0.5 }
}

/** Qué tan seguido el rival quiere un truco, según sus cartas y cómo viene la mano. */
function trucoAcceptProb(m, seat, w) {
  const h = m.hand
  const n = m.config.players
  const team = teamOf(seat)
  let best = 0
  let second = 0
  for (let s = 0; s < n; s++) {
    if (teamOf(s) === team) continue
    for (const c of w.cards[s]) {
      const v = strength(c)
      if (v > best) [best, second] = [v, best]
      else if (v > second) second = v
    }
  }
  const done = h.rounds.filter((r) => r.winner !== null)
  let est = best * 0.65 + second * 0.35
  if (done[0]) est += done[0].winner === 1 - team ? 0.25 : done[0].winner === 'tie' ? 0.05 : -0.25
  return Math.max(0.08, Math.min(0.95, (est - 0.3) / 0.4))
}

function trucoCallOdds(m, seat, ws, forced = null) {
  const team = teamOf(seat)
  let acc = 0
  let accWin = 0
  let win = 0
  for (const w of ws) {
    const a = trucoAcceptProb(m, seat, w)
    const won = rollout(m, w.cards, forced) === team ? 1 : 0
    acc += a
    accWin += a * won
    win += won
  }
  return { reject: 1 - acc / ws.length, win: acc ? accWin / acc : 0.5, all: win / ws.length }
}

const ENV_VALUE = { envido: 2, real: 3 }
function envidoStake(m, chain, team) {
  if (chain.includes('falta')) {
    const { target } = m.config
    const leader = Math.max(...m.score)
    return leader < target / 2 ? target - m.score[team] : target - leader
  }
  return chain.reduce((s, c) => s + ENV_VALUE[c], 0)
}

/** Valor esperado (en chance de ganar el partido) de terminar un envido querido con la cadena dada. */
function envidoEV(m, team, chain, p) {
  const T = m.config.target
  const [us, them] = team === 0 ? [m.score[0], m.score[1]] : [m.score[1], m.score[0]]
  const mine = envidoStake(m, chain, team)
  const theirs = envidoStake(m, chain, 1 - team)
  return p * matchWin(us + mine, them, T) + (1 - p) * matchWin(us, them + theirs, T)
}

function scoresFor(m, team) {
  return team === 0 ? [m.score[0], m.score[1]] : [m.score[1], m.score[0]]
}

/** El experto decide. */
function expertAction(m, seat, acts, random) {
  const h = m.hand
  const p = h.pending
  const team = teamOf(seat)
  const T = m.config.target
  const [us, them] = scoresFor(m, team)
  const W = (a, b) => matchWin(a, b, T)
  const mine = parsed(h.initial[seat])

  if (p?.kind === 'declare') return pick(acts, (a) => a.type === 'declare') ?? pick(acts, (a) => a.type === 'buenas')

  // Flor: como el resto de los niveles, pero mirando el tanteador para la contraflor al resto
  if (p?.kind === 'flor') {
    const fp = hasFlor(mine) ? florPoints(mine) : 0
    const last = h.flor.chain[h.flor.chain.length - 1]
    if (last === 'flor') {
      const resto = callOf(acts, 'contraflor_resto')
      if (resto && fp >= 35 && (them >= T - 6 || fp >= 37)) return resto
      if (fp >= 31 && callOf(acts, 'contraflor')) return callOf(acts, 'contraflor')
      return pick(acts, (a) => a.type === 'achico')
    }
    const need = last === 'contraflor_resto' ? (them >= T - 4 ? 30 : 34) : 31
    return pick(acts, (a) => a.type === (fp >= need ? 'accept' : 'reject'))
  }
  if (callOf(acts, 'flor')) return callOf(acts, 'flor')

  const ws = worlds(m, seat, random)

  // --- Envido (respondiendo, o "el envido está primero" ante un truco) ---
  const envChance = () => envidoChance(m, seat, ws)
  if (p?.kind === 'envido') {
    const chain = h.envido.chain
    const pe = envChance()
    const rejectGive = chain.length === 1 ? 1 : envidoStake(m, chain.slice(0, -1), 1 - team)
    const evReject = W(us, them + rejectGive)
    const evAccept = envidoEV(m, team, chain, pe)
    let best = { a: pick(acts, (a) => a.type === 'accept'), ev: evAccept }
    if (evReject > best.ev) best = { a: pick(acts, (a) => a.type === 'reject'), ev: evReject }
    // Subir: el rival quiere más o menos la mitad de las veces
    for (const c of ['envido', 'real', 'falta']) {
      const act = callOf(acts, c)
      if (!act) continue
      const next = [...chain, c]
      const o = envidoCallOdds(m, seat, ws, c)
      // Ya cantaron: si suben y no quieren, igual tienen algo; se toma la mitad de lo que dice el modelo
      const rej = o.reject * 0.6
      const ev = rej * W(us + envidoStake(m, chain, team), them) + (1 - rej) * envidoEV(m, team, next, o.win)
      if (ev > best.ev + 0.005) best = { a: act, ev }
    }
    return best.a
  }

  const trucoChanceNow = () => handChance(m, seat, ws)

  if (p?.kind === 'truco') {
    // El envido está primero
    const envAct = ['envido', 'real', 'falta'].map((c) => callOf(acts, c)).find(Boolean)
    if (envAct) {
      const call = chooseEnvidoCall(m, seat, acts, ws, random)
      if (call) return call
    }
    const c = trucoChanceNow()
    const stake = p.call
    const lose = p.prevValue
    const evReject = W(us, them + lose)
    const evAccept = c * W(us + stake, them) + (1 - c) * W(us, them + stake)
    let best = { a: pick(acts, (a) => a.type === 'accept'), ev: evAccept }
    if (evReject > evAccept) best = { a: pick(acts, (a) => a.type === 'reject'), ev: evReject }
    const raise = acts.find((a) => a.type === 'call' && ['retruco', 'vale4'].includes(a.call))
    if (raise) {
      const up = stake + 1
      // Ya cantaron ellos: si les subo, casi siempre quieren (tienen algo)
      const o = trucoCallOdds(m, seat, ws)
      const q = o.reject * 0.4
      const ca = Math.min(c, o.win)
      const evRaise = q * W(us + stake, them) + (1 - q) * (ca * W(us + up, them) + (1 - ca) * W(us, them + up))
      if (evRaise > best.ev + 0.004 || (c < 0.3 && c > 0.12 && random() < 0.05)) best = { a: raise, ev: evRaise }
    }
    return best.a
  }

  // --- Mi turno ---
  if (['envido', 'real', 'falta'].some((c) => callOf(acts, c))) {
    const call = chooseEnvidoCall(m, seat, acts, ws, random)
    if (call) return call
  }

  const playActs = acts.filter((a) => a.type === 'play')
  // Probar cada carta con los mismos repartos
  let bestCard = null
  if (playActs.length) {
    const scored = playActs
      .map((a) => ({ a, c: handChance(m, seat, ws, { seat, card: a.card }), r: rankOf(a.card) }))
      .sort((x, y) => y.c - x.c || x.r - y.r)
    // Entre cartas casi iguales, la más baja (guardar lo bueno y no mostrarlo)
    const top = scored[0].c
    bestCard = scored.filter((x) => x.c >= top - 0.005).sort((x, y) => x.r - y.r)[0]
  }

  const trucoCall = acts.find((a) => a.type === 'call' && ['truco', 'retruco', 'vale4'].includes(a.call))
  if (trucoCall) {
    const v = h.truco.value
    const up = { truco: 2, retruco: 3, vale4: 4 }[trucoCall.call]
    const o = trucoCallOdds(m, seat, ws, bestCard ? { seat, card: bestCard.a.card } : null)
    const c = o.all
    const noCall = c * W(us + v, them) + (1 - c) * W(us, them + v)
    const q = o.reject // si no quieren, me llevo lo que valía; si quieren, juego con menos chance
    const call = q * W(us + v, them) + (1 - q) * (o.win * W(us + up, them) + (1 - o.win) * W(us, them + up))
    // Con la mano asegurada a veces conviene esperar a que canten ellos (que no se vaya)
    const slowPlay = c > 0.97 && h.rounds.length < 3 && random() < 0.35
    if (call > noCall + 0.002 && !slowPlay) return trucoCall
    // Mentira: pocas, cuando la mesa todavía no dice nada
    if (c < 0.25 && h.rounds.length >= 2 && random() < 0.07) return trucoCall
  }

  if (bestCard) return bestCard.a
  return acts.find((a) => a.type !== 'mazo') ?? acts[0]
}

/** ¿Canto envido, real o falta? null si no conviene. */
function chooseEnvidoCall(m, seat, acts, ws, random) {
  const pe = envidoChance(m, seat, ws)
  const team = teamOf(seat)
  const T = m.config.target
  const [us, them] = scoresFor(m, team)
  const W = (a, b) => matchWin(a, b, T)
  const base = W(us, them)
  let best = { a: null, ev: base }
  for (const c of ['envido', 'real', 'falta']) {
    const act = callOf(acts, c)
    if (!act) continue
    const chain = [...m.hand.envido.chain, c]
    // Si no quieren me llevo lo de antes (o 1); si quieren, se juega
    const reject = chain.length === 1 ? 1 : envidoStake(m, chain.slice(0, -1), team)
    const o = envidoCallOdds(m, seat, ws, c)
    const ev = o.reject * W(us + reject, them) + (1 - o.reject) * envidoEV(m, team, chain, o.win)
    if (ev > best.ev + 0.003) best = { a: act, ev }
  }
  // Mentira de envido, de vez en cuando
  if (!best.a && pe < 0.3 && random() < 0.05 && callOf(acts, 'envido')) return callOf(acts, 'envido')
  return best.a
}
