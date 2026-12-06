// Salas online: la lógica que corre en el servidor (y en el servidor simulado).
// La sala guarda el partido completo (con todas las cartas); a cada jugador
// solo se le manda su vista (viewFor), así nadie puede ver cartas ajenas.

import { createMatch, deal, apply, legalActions, viewFor, teamOf } from '../engine/game.js'
import { chooseAction } from '../engine/ai.js'

/** Nivel de la compu en las mesas online (los jugadores de la casa traen el suyo de truco_bots). */
export const CPU_LEVEL = 'experto'

const clone = (x) => JSON.parse(JSON.stringify(x))

/** Tiempo para cada jugada. Si se acaba, la compu juega por quien no jugó. */
export const TURN_MS = 30000
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function newCode(random = Math.random) {
  return Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(random() * CODE_CHARS.length)]).join('')
}

/**
 * Crea una mesa.
 * @param visibility 'private': con invitados, código y la compu si falta gente.
 *                   'public': aparece en la lista de mesas abiertas y arranca solo con personas.
 *                   Quien entra queda en la sala: el anfitrión lo saca o arranca (startRoom).
 * @param seats (solo privadas) lista por asiento: { userId } invitado, 'cpu' o null (libre para quien tenga el código)
 * @param partnerId (solo públicas de a cuatro) amigo que va de compañero: se le reserva el asiento 2
 * El anfitrión siempre es el asiento 0.
 */
export function createRoom({ id, code, hostId, players = 2, flor = true, target = 30, visibility = 'private', seats, partnerId = null, hostBot = null, now = Date.now() }) {
  if (players !== 2 && players !== 4) throw new Error('Se juega de a 2 o de a 4')
  if (target !== 15 && target !== 30) throw new Error('Se juega a 15 o a 30')
  const isPublic = visibility === 'public'
  if (partnerId && (!isPublic || players !== 4 || partnerId === hostId)) throw new Error('Compañero inválido')
  const list = Array.from({ length: players }, (_, s) =>
    s === 0 ? { userId: hostId } : isPublic ? (s === 2 && partnerId ? { userId: partnerId } : null) : seats?.[s] ?? null
  )
  const room = {
    id,
    code,
    hostId,
    players,
    flor,
    target,
    visibility: isPublic ? 'public' : 'private',
    status: 'waiting', // waiting | playing | finished | cancelled
    seats: list.map((x) =>
      x === 'cpu'
        ? { type: 'cpu' }
        : x?.userId
          ? { type: 'user', userId: x.userId, joined: x.userId === hostId, ...(x.userId === hostId ? {} : { invitedBy: hostId }) }
          : { type: 'open' }
    ),
    match: null,
    version: 0,
    turnAt: now,
  }
  if (hostBot) room.seats[0].bot = hostBot // jugador de la casa (no se le muestra a nadie)
  return maybeStart(room, now)
}

export const seatOf = (room, userId) => room.seats.findIndex((s) => s.type === 'user' && s.userId === userId)
export const invitedUserIds = (room) => room.seats.filter((s) => s.type === 'user').map((s) => s.userId)
/** Personas de verdad en la mesa (sin los jugadores de la casa). */
export const humanUserIds = (room) => room.seats.filter((s) => s.type === 'user' && !s.bot).map((s) => s.userId)
export const memberIds = (room) => room.seats.filter((s) => s.type === 'user' && s.joined).map((s) => s.userId)
/** Asientos que juega la compu: los suyos y los de quien está ausente. */
/** Personas que tienen que jugar o contestar ahora (para el aviso de "te toca"). */
export function humansToAct(room) {
  const m = room.match
  if (room.status !== 'playing' || !m || m.winner !== null || m.hand?.finished) return []
  return room.seats
    .map((s, i) => (s.type === 'user' && !s.bot && !s.away && legalActions(m, i).length ? s.userId : null))
    .filter(Boolean)
}

const isBot = (s) => s.type === 'cpu' || (s.type === 'user' && s.away)
/** Jugador de la casa: para los demás es una persona más; juega solo, con demora de persona. */
const isHouse = (s) => s.type === 'user' && Boolean(s.bot) && !s.away

/** ¿Están todos sentados? (la compu o personas que ya entraron) */
export const roomFull = (room) => room.seats.every((s) => s.type === 'cpu' || (s.type === 'user' && s.joined))
/**
 * En las públicas, la partida la arranca el anfitrión cuando ve quién se sentó
 * (así nadie cae de sorpresa en una mesa de otro nivel). Si el anfitrión es de la casa,
 * decide solo después de unos segundos, como una persona (ver houseHostDecide).
 */
export const hostStarts = (room) => room.visibility === 'public'

function maybeStart(room, now = Date.now(), { force = false, random = Math.random } = {}) {
  if (room.status === 'waiting' && roomFull(room) && (force || !hostStarts(room))) {
    room.status = 'playing'
    room.match = deal(createMatch({ players: room.players, flor: room.flor, target: room.target ?? 30 }))
    delete room.houseDecideAt
    runCpu(room)
    scheduleHouse(room, now)
  } else if (room.status === 'waiting') scheduleHouseHost(room, now, random)
  return room
}

// ---------- Anfitrión de la casa ----------
/** Cuándo decide el anfitrión de la casa (arrancar o sacar a alguien): con la mesa llena, a los 3 a 10 segundos. */
function scheduleHouseHost(room, now = Date.now(), random = Math.random) {
  const decides = room.visibility === 'public' && Boolean(room.seats[0]?.bot) && roomFull(room) && humanUserIds(room).length > 0
  if (!decides) delete room.houseDecideAt
  else if (room.houseDecideAt == null) room.houseDecideAt = now + 3000 + Math.round(random() * 7000)
}

/**
 * El anfitrión de la casa decide: casi siempre arranca; a veces saca a alguien (más seguido si
 * hay mucha diferencia de nivel; eso lo calcula el servidor y llega en `kickChance` / `kickId`).
 * Devuelve { room, kicked } o null si todavía no le toca decidir.
 */
export function houseHostDecide(prev, now = Date.now(), { kickChance = 0.1, kickId = null, random = Math.random } = {}) {
  if (prev.status !== 'waiting' || !prev.seats[0]?.bot || prev.houseDecideAt == null || now < prev.houseDecideAt) return null
  const humans = humanUserIds(prev)
  if (!roomFull(prev) || !humans.length) return null
  if (random() < kickChance) {
    const target = humans.includes(kickId) ? kickId : humans[Math.floor(random() * humans.length)]
    return { room: kickRoom(prev, prev.hostId, target, now), kicked: target }
  }
  return { room: startRoom(prev, prev.hostId, now), kicked: null }
}

// ---------- Jugadores de la casa ----------
/** Demora "de persona" antes de que juegue un jugador de la casa (ms). */
function houseDelay(m, seat, random = Math.random) {
  const acts = legalActions(m, seat)
  const answering = acts.some((a) => ['accept', 'reject', 'declare', 'buenas', 'achico'].includes(a.type))
  const first = m.hand.rounds.length <= 1 && m.hand.rounds[0]?.plays.length === 0
  const base = answering ? 1200 : first ? 1800 : 1200
  return Math.round(base + random() * (answering ? 1300 : first ? 1700 : 1800))
}

/** Asiento de la casa que tiene que jugar ahora (o -1). Si una persona del mismo equipo también puede, decide ella. */
function houseSeat(room) {
  const m = room.match
  if (!m || m.winner !== null || m.hand.finished) return -1
  const seat = room.seats.findIndex((s, i) => isHouse(s) && legalActions(m, i).length)
  if (seat === -1) return -1
  const humanCan = room.seats.some(
    (s, i) => !isBot(s) && !isHouse(s) && teamOf(i) === teamOf(seat) && legalActions(m, i).length
  )
  return humanCan ? -1 : seat
}

/** Anota cuándo le toca jugar a la casa (si le toca). */
function scheduleHouse(room, now = Date.now(), random = Math.random) {
  const seat = room.status === 'playing' ? houseSeat(room) : -1
  if (seat === -1) delete room.houseAt
  else room.houseAt = now + houseDelay(room.match, seat, random)
}

/**
 * Juega la casa si ya pasó su demora. Lo pide la app de quien espera (cada pocos segundos).
 * Devuelve la sala nueva, o null si todavía no le toca.
 */
export function houseRoom(prev, now = Date.now(), random = Math.random) {
  if (prev.status !== 'playing') return null
  const seat = houseSeat(prev)
  if (seat === -1 || now < (prev.houseAt ?? 0)) return null
  const room = clone(prev)
  const level = room.seats[seat].bot
  room.match = apply(room.match, seat, chooseAction(viewFor(room.match, seat), seat, random, level))
  runCpu(room)
  if (room.match.winner !== null) room.status = 'finished'
  room.version++
  room.turnAt = now
  scheduleHouse(room, now, random)
  return room
}

/** Termina de una la partida (alguien cerró la app y nadie sigue): juega la compu por todos. */
export function finishRoom(prev, now = Date.now(), random = Math.random) {
  const room = clone(prev)
  if (room.status !== 'playing') return room
  room.seats = room.seats.map((s) => (s.type === 'user' && !s.bot ? { ...s, away: true, left: true } : s))
  let guard = 0
  while (room.match.winner === null && guard++ < 3000) {
    const m = room.match
    if (m.hand.finished) {
      room.match = deal(m)
      continue
    }
    const seat = room.seats.findIndex((_, i) => legalActions(m, i).length)
    if (seat === -1) break
    room.match = apply(m, seat, chooseAction(viewFor(m, seat), seat, random, room.seats[seat].bot ?? (room.seats[seat].type === 'cpu' ? CPU_LEVEL : 'normal')))
  }
  if (room.match.winner !== null) room.status = 'finished'
  delete room.houseAt
  room.version++
  room.turnAt = now
  return room
}

/** ¿Se puede sumar una dupla? Hacen falta los dos asientos del equipo rival libres (el 1 y el 3). */
export const pairOpen = (room) => room.players === 4 && room.seats[1]?.type === 'open' && room.seats[3]?.type === 'open'

/**
 * Se suma a la mesa: si estaba invitado ocupa su asiento; si no, uno libre.
 * Con `partnerId` (mesas públicas de a cuatro) se sienta con un amigo de compañero:
 * ocupa el asiento 1 y al amigo se le reserva el 3 (le llega la invitación).
 */
export function joinRoom(prev, userId, now = Date.now(), { partnerId = null, bot = null } = {}) {
  const room = clone(prev)
  if (room.status !== 'waiting') throw new Error('La partida ya empezó')
  if (room.kicked?.includes(userId)) throw new Error('El anfitrión te sacó de esta mesa')
  let seat = seatOf(room, userId)
  if (partnerId) {
    if (seat !== -1) throw new Error('Ya estás en esta mesa')
    if (room.visibility !== 'public' || room.players !== 4) throw new Error('En dupla solo se entra a mesas públicas de a cuatro')
    if (partnerId === userId || seatOf(room, partnerId) !== -1) throw new Error('Tu compañero ya está en esta mesa')
    if (!pairOpen(room)) throw new Error('No quedan dos lugares juntos en esta mesa')
    room.seats[1] = { type: 'user', userId, joined: true }
    room.seats[3] = { type: 'user', userId: partnerId, joined: false, invitedBy: userId }
  } else if (seat === -1) {
    // Quien entra solo ocupa primero el lugar del equipo del anfitrión, así quedan dos juntos para una dupla
    const order = room.players === 4 ? [2, 1, 3] : [1]
    seat = order.find((s) => room.seats[s]?.type === 'open') ?? -1
    if (seat === -1) throw new Error('La sala está completa')
    room.seats[seat] = { type: 'user', userId, joined: true, ...(bot ? { bot } : {}) }
  } else room.seats[seat].joined = true
  room.version++
  room.turnAt = now
  return maybeStart(room, now)
}

/** Rechazar una invitación: en las privadas el asiento lo ocupa la compu; en las públicas queda libre. */
export function declineRoom(prev, userId, now = Date.now()) {
  const room = clone(prev)
  const seat = seatOf(room, userId)
  if (seat <= 0 || room.status !== 'waiting' || room.seats[seat].joined) throw new Error('No hay invitación para rechazar')
  room.seats[seat] = room.visibility === 'public' ? { type: 'open' } : { type: 'cpu' }
  room.version++
  room.turnAt = now
  return maybeStart(room, now)
}

/**
 * El anfitrión arranca la partida.
 * Privadas: la compu completa los asientos que faltan. Públicas: solo con la mesa llena de personas.
 */
export function startRoom(prev, userId, now = Date.now()) {
  const room = clone(prev)
  if (room.hostId !== userId) throw new Error('Solo el anfitrión puede arrancar')
  if (room.status !== 'waiting') throw new Error('La partida ya empezó')
  if (room.visibility === 'public') {
    if (!roomFull(room)) throw new Error('Todavía faltan jugadores')
  } else {
    room.seats = room.seats.map((s) => (s.type === 'user' && s.joined ? s : { type: 'cpu' }))
  }
  room.version++
  room.turnAt = now
  return maybeStart(room, now, { force: true })
}
/** Nombre viejo (privadas: arrancar con la compu). */
export const startWithCpu = startRoom

/**
 * El anfitrión saca a alguien de la mesa antes de arrancar. Su lugar queda libre
 * (y el de un compañero que haya invitado y todavía no entró). En las públicas no puede volver a entrar.
 */
export function kickRoom(prev, hostId, userId, now = Date.now()) {
  const room = clone(prev)
  if (room.hostId !== hostId) throw new Error('Solo el anfitrión puede sacar jugadores')
  if (room.status !== 'waiting') throw new Error('La partida ya empezó')
  const seat = seatOf(room, userId)
  if (seat <= 0) throw new Error('Ese jugador no está en la mesa')
  room.seats[seat] = { type: 'open' }
  room.seats = room.seats.map((s) => (s.type === 'user' && !s.joined && s.invitedBy === userId ? { type: 'open' } : s))
  if (room.visibility === 'public') room.kicked = [...(room.kicked ?? []), userId]
  delete room.houseDecideAt // ya no está llena
  room.version++
  room.turnAt = now
  return room
}

/** Salir de una mesa que todavía no arrancó. Si sale el anfitrión, la mesa se cierra. */
export function leaveRoom(prev, userId, now = Date.now()) {
  const room = clone(prev)
  if (room.status !== 'waiting') throw new Error('La partida ya empezó')
  const seat = seatOf(room, userId)
  if (seat === -1) throw new Error('No estás en esta partida')
  if (seat === 0) {
    room.status = 'cancelled'
    room.leftBy = userId
  } else {
    room.seats[seat] = { type: 'open' }
    // Si había invitado a un compañero que todavía no entró, ese lugar también se libera
    room.seats = room.seats.map((s) => (s.type === 'user' && !s.joined && s.invitedBy === userId ? { type: 'open' } : s))
  }
  delete room.houseDecideAt // ya no está llena
  room.version++
  room.turnAt = now
  return room
}

/** Vuelve a jugar quien estaba ausente (mientras tanto jugó la compu por él). */
export function backRoom(prev, userId, now = Date.now()) {
  const room = clone(prev)
  const seat = seatOf(room, userId)
  if (seat === -1) throw new Error('No estás en esta partida')
  if (!room.seats[seat].away) return room
  delete room.seats[seat].away
  room.version++
  room.turnAt = now
  scheduleHouse(room, now)
  return room
}

/** Juega la compu en sus asientos (y en los de los ausentes) hasta que le toque a una persona. */
function runCpu(room, random = Math.random) {
  let guard = 0
  while (room.match && room.match.winner === null && !room.match.hand.finished && guard++ < 200) {
    const seat = room.seats.findIndex((s, i) => isBot(s) && legalActions(room.match, i).length)
    if (seat === -1) break
    // Si una persona también puede responder (2v2, mismo equipo), le dejamos la decisión
    const humanCan = room.seats.some(
      (s, i) => !isBot(s) && teamOf(i) === teamOf(seat) && legalActions(room.match, i).length
    )
    if (humanCan) break
    // La compu de la mesa juega en experto; por quien se ausentó, en normal (no es su forma de jugar)
    const level = room.seats[seat].type === 'cpu' ? CPU_LEVEL : 'normal'
    const action = chooseAction(viewFor(room.match, seat), seat, random, level)
    room.match = apply(room.match, seat, action)
  }
}

/** Acción de una persona: jugar, cantar, responder, irse al mazo o pasar a la mano siguiente. */
export function actRoom(prev, userId, action, now = Date.now()) {
  const room = clone(prev)
  if (room.status !== 'playing') throw new Error('La partida no está en juego')
  const seat = seatOf(room, userId)
  if (seat === -1) throw new Error('No estás en esta partida')
  if (action.type !== 'leave') {
    // Si juega, ya no está ausente
    delete room.seats[seat].away
    delete room.seats[seat].left
  }
  if (action.type === 'next') {
    if (!room.match.hand.finished || room.match.winner !== null) throw new Error('La mano no terminó')
    room.match = deal(room.match)
  } else if (action.type === 'leave') {
    if (room.visibility === 'public') {
      // En las públicas la partida sigue: la compu juega por quien se fue
      room.seats[seat].away = true
      room.seats[seat].left = true
    } else {
      room.status = 'cancelled'
      room.leftBy = userId
    }
  } else {
    room.match = apply(room.match, seat, action)
  }
  runCpu(room)
  if (room.match?.winner !== null && room.match?.winner !== undefined) room.status = 'finished'
  room.version++
  room.turnAt = now
  scheduleHouse(room, now)
  return room
}

/**
 * Se acabó el tiempo: la compu hace la jugada de quien no jugó (o reparte la mano siguiente).
 * Lo puede pedir cualquiera de la partida, así no se traba si alguien cerró la app.
 */
export function timeoutRoom(prev, userId, now = Date.now()) {
  const room = clone(prev)
  if (room.status !== 'playing') throw new Error('La partida no está en juego')
  if (seatOf(room, userId) === -1) throw new Error('No estás en esta partida')
  if (now - (room.turnAt ?? 0) < TURN_MS - 1500) throw new Error('Todavía hay tiempo para jugar')
  const m = room.match
  if (m.hand.finished) {
    if (m.winner === null) room.match = deal(m)
  } else {
    const seat = room.seats.findIndex((s, i) => s.type === 'user' && !isHouse(s) && legalActions(m, i).length)
    if (seat === -1) {
      // Solo falta la casa (no se cuenta como tiempo agotado: juega y listo)
      const played = houseRoom(prev, Number.MAX_SAFE_INTEGER)
      if (!played) throw new Error('No hay ninguna jugada pendiente')
      played.turnAt = now
      scheduleHouse(played, now)
      return played
    }
    room.match = apply(m, seat, chooseAction(viewFor(m, seat), seat))
    room.match.log.push({ t: 'timeout', seat })
    room.seats[seat].away = true // hasta que vuelva, juega la compu por él
  }
  runCpu(room)
  if (room.match.winner !== null) room.status = 'finished'
  room.version++
  room.turnAt = now
  scheduleHouse(room, now)
  return room
}

/** Lo que ve cada jugador: datos de la sala + su vista del partido. */
export function viewForUser(room, userId) {
  const seat = seatOf(room, userId)
  return {
    id: room.id,
    code: room.code,
    players: room.players,
    flor: room.flor,
    target: room.target ?? 30,
    visibility: room.visibility ?? 'private',
    hostId: room.hostId,
    status: room.status,
    hostStarts: hostStarts(room),
    seats: room.seats.map(({ bot, ...rest }) => rest), // la marca de la casa no sale del servidor
    mySeat: seat,
    version: room.version,
    match: room.match && seat !== -1 ? viewFor(room.match, seat) : null,
    leftBy: room.leftBy ?? null,
    turnAt: room.turnAt ?? null,
  }
}

/** Lo que ve quien fue sacado de la mesa (para avisarle). */
export const kickedView = (room, userId) => ({ ...viewForUser(room, userId), status: 'kicked', match: null })

/** Fila para la lista de mesas abiertas (sin cartas). null si la mesa no tiene que aparecer. */
export function lobbyEntry(room) {
  if (room.visibility !== 'public' || room.status !== 'waiting') return null
  if (!room.seats.some((s) => s.type === 'open')) return null // llena, esperando que arranque el anfitrión
  return {
    room_id: room.id,
    code: room.code,
    host_id: room.hostId,
    players: room.players,
    target: room.target ?? 30,
    flor: room.flor,
    taken: room.seats.filter((s) => s.type === 'user').length,
    pair_open: pairOpen(room),
  }
}
