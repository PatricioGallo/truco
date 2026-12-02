// Modo aprendiz: consejos mientras jugás contra la compu y la explicación de cada mano.
// Usa la misma cuenta que la compu para decidir (puntos de envido, chance de ganar la mano).
import { teamOf, myEnvidoPoints } from './engine/game.js'
import { parseCard, rank, hasFlor, florPoints, cardName } from './engine/cards.js'
import { simulatedChance } from './engine/ai.js'

const KEY = 'truco.learner'
export function learnerOn() {
  try {
    return localStorage.getItem(KEY) === 'on'
  } catch {
    return false
  }
}
export function setLearner(on) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    /* sin storage */
  }
}

const nameOf = (id) => cardName(parseCard(id))
const rankOf = (id) => rank(parseCard(id))

/** Mis puntos de envido (o de flor, si tengo y se juega con flor). */
function myPoints(m, me) {
  const cards = m.hand.initial[me].map(parseCard)
  if (m.config.flor && hasFlor(cards)) return { kind: 'flor', points: florPoints(cards) }
  return { kind: 'envido', points: myEnvidoPoints(m, me) }
}

/**
 * Qué pasa si tirás cada carta en la baza actual: 'gana' | 'parda' | 'pierde'.
 * Solo cuando ya tiraron los rivales (si abrís vos, no hay contra qué comparar).
 */
export function cardHints(m, me, playable) {
  const round = m.hand.rounds[m.hand.rounds.length - 1]
  const theirs = round.plays.filter((p) => teamOf(p.seat) !== teamOf(me)).map((p) => rankOf(p.card))
  if (!theirs.length || !playable.length) return {}
  const top = Math.max(...theirs)
  const ours = round.plays.filter((p) => teamOf(p.seat) === teamOf(me)).map((p) => rankOf(p.card))
  if (ours.length && Math.max(...ours) > top) return {} // tu compañero ya va ganando
  return Object.fromEntries(playable.map((id) => [id, rankOf(id) > top ? 'gana' : rankOf(id) === top ? 'parda' : 'pierde']))
}

/** Probabilidad de ganar la mano con estas cartas (simulando muchas veces lo que pueden tener los demás). */
const chanceOf = (m, me) => simulatedChance(m, me, Math.random, 60)

const pct = (x) => `${Math.round(x * 100)}%`

/**
 * El consejo del momento (o null). `m` es tu vista de la partida; `actions`, lo que podés hacer.
 * Devuelve { text, points } donde points es tu envido/flor para mostrar al lado.
 */
export function coachTip(m, me, actions) {
  const h = m.hand
  if (!h || h.finished || m.winner !== null) return null
  const pts = myPoints(m, me)
  const isMano = teamOf(m.mano) === teamOf(me)
  const p = h.pending
  const has = (fn) => actions.some(fn)

  // Te cantaron algo
  if (p?.kind === 'declare' && has((a) => a.type === 'declare' || a.type === 'buenas')) {
    const best = h.envido.declare?.best
    if (best && has((a) => a.type === 'buenas') && pts.points <= best.points)
      return { text: `Tenés ${pts.points}: no le ganás a ${best.points}. Decí "Son buenas" y no mostrás tus puntos.`, pts }
    return { text: `Decí tus puntos: tenés ${pts.points}.`, pts }
  }
  if (p && has((a) => a.type === 'accept')) {
    if (p.kind === 'envido') {
      const v = pts.points
      const tie = isMano ? 'Si empatan, ganás vos porque sos mano.' : 'Si empatan, gana el rival porque es mano.'
      if (v >= 29) return { text: `Tenés ${v} de envido: es muy bueno. Querelo (y si te animás, subí). ${tie}`, pts }
      if (v >= 26) return { text: `Tenés ${v} de envido: es un envido justo. Querer es una apuesta. ${tie}`, pts }
      return { text: `Tenés ${v} de envido: es poco. Mejor no quieras (perdés solo lo que vale no querer).`, pts }
    }
    if (p.kind === 'truco') {
      const c = chanceOf(m, me)
      if (has((a) => a.type === 'call' && ['envido', 'real', 'falta'].includes(a.call)) && pts.points >= 27)
        return { text: `Antes de contestar el truco podés cantar envido: tenés ${pts.points}. El envido va primero.`, pts }
      if (c >= 0.65) return { text: `Con estas cartas ganás la mano ${pct(c)} de las veces: querelo, y hasta podés subir la apuesta.`, pts }
      if (c >= 0.42) return { text: `Ganás la mano ${pct(c)} de las veces: está parejo. Querer es arriesgado pero se puede.`, pts }
      return { text: `Ganás la mano solo ${pct(c)} de las veces: conviene no querer (perdés menos).`, pts }
    }
    if (p.kind === 'flor') return { text: `Te cantaron flor. Si no tenés flor, no podés hacer nada: se anotan los puntos.`, pts }
  }

  // Te toca a vos
  if (!actions.length) return null
  const canEnvido = has((a) => a.type === 'call' && a.call === 'envido')
  const canFlor = has((a) => a.type === 'call' && a.call === 'flor')
  if (canFlor) return { text: `¡Tenés flor de ${pts.points}! Cantala: vale 3 puntos.`, pts }
  if (canEnvido && pts.points >= 27)
    return { text: `Tenés ${pts.points} de envido: es un buen momento para cantar envido (solo se puede en la primera baza).`, pts }
  const trucoCall = actions.find((a) => a.type === 'call' && ['truco', 'retruco', 'vale4'].includes(a.call))
  if (trucoCall) {
    const c = chanceOf(m, me)
    const name = { truco: 'truco', retruco: 'retruco', vale4: 'vale cuatro' }[trucoCall.call]
    if (c >= 0.7) return { text: `Tus cartas son fuertes (ganás ${pct(c)} de las veces): podés cantar ${name}.`, pts }
  }
  const round = h.rounds[h.rounds.length - 1]
  const plays = actions.filter((a) => a.type === 'play').map((a) => a.card)
  if (plays.length) {
    if (!round.plays.length) return { text: 'Abrís vos la baza: muchos tiran una carta del medio y guardan la más alta.', pts }
    const hints = Object.values(cardHints(m, me, plays))
    if (!hints.length) return { text: 'Tu compañero va ganando la baza: podés tirar una carta baja y guardar las buenas.', pts }
    if (hints.includes('gana'))
      return { text: 'Las cartas marcadas en verde le ganan a la del rival. Si podés, ganá con la más baja que alcance.', pts }
    if (hints.includes('parda')) return { text: 'Ninguna le gana, pero podés empatar (parda). Si no, tirá la más baja.', pts }
    return { text: 'Ninguna de tus cartas le gana: tirá la más baja y guardá las buenas.', pts }
  }
  return null
}

/** Cómo te fue en cada baza y por qué se ganó la mano (para el resumen del final). */
export function handStory(m, me, names) {
  const h = m.hand
  const myTeam = teamOf(me)
  const lines = []
  const ord = ['Primera', 'Segunda', 'Tercera']
  h.rounds.forEach((r, i) => {
    if (r.winner === null || !r.plays.length) return
    const mine = r.plays.filter((p) => teamOf(p.seat) === myTeam)
    const theirs = r.plays.filter((p) => teamOf(p.seat) !== myTeam)
    const best = (list) => list.reduce((a, b) => (rankOf(b.card) > rankOf(a.card) ? b : a), list[0])
    const a = mine.length ? best(mine) : null
    const b = theirs.length ? best(theirs) : null
    const vs = a && b ? `${a.seat === me ? 'tu ' : ''}${nameOf(a.card)} contra ${nameOf(b.card)}` : ''
    if (r.winner === 'tie') lines.push({ text: `${ord[i]} baza: parda (${vs}).`, good: undefined })
    else
      lines.push({
        text: `${ord[i]} baza: ${r.winner === myTeam ? 'la ganaste' : `la ganó ${names[r.winnerSeat] ?? 'el rival'}`} (${vs}).`,
        good: r.winner === myTeam,
      })
  })
  const res = h.result
  if (res?.reason === 'mazo')
    lines.push({ text: res.team === myTeam ? 'El rival se fue al mazo.' : 'Te fuiste al mazo: el rival se lleva la mano.' })
  else if (res?.reason === 'no quiero')
    lines.push({
      text: res.team === myTeam ? 'El rival no quiso el truco: la mano es tuya.' : 'No quisiste el truco: el rival se lleva lo que valía.',
    })
  else if (res?.reason === 'truco') {
    const won = res.team === myTeam
    const ties = h.rounds.filter((r) => r.winner === 'tie').length
    const wonRounds = h.rounds.filter((r) => r.winner === res.team).length
    lines.push({
      text:
        !ties && wonRounds < 2
          ? `${won ? 'Ganaste' : 'Perdiste'} la mano: ya estaba definida, con lo que había en la mesa nadie la podía dar vuelta.`
          : ties
            ? `${won ? 'Ganaste' : 'Perdiste'} la mano: con pardas, gana el que ganó la otra baza (o el mano, si todas fueron pardas).`
            : `${won ? 'Ganaste' : 'Perdiste'} la mano porque ${won ? 'ganaste' : 'el rival ganó'} dos bazas.`,
    })
  }
  return lines
}
