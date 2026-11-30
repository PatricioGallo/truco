import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRoom, joinRoom, actRoom, houseRoom, finishRoom, viewForUser, timeoutRoom } from '../src/server/rooms.js'
import { legalActions } from '../src/engine/game.js'
import { rateRoom } from '../src/server/ranking.js'

const BOT = 'bot-1', P = 'persona'

/** Mesa pública de la casa con una persona sentada (ya arrancada). */
function table(now = 1000) {
  const r = createRoom({ id: 'r', code: 'ABCDE', hostId: BOT, players: 2, visibility: 'public', hostBot: 'normal', now })
  return joinRoom(r, P, now)
}

test('la mesa de la casa arranca cuando se sienta una persona', () => {
  const r = table()
  assert.equal(r.status, 'playing')
  assert.equal(r.seats[0].bot, 'normal')
})

test('la marca de la casa nunca le llega a la persona', () => {
  const v = viewForUser(table(), P)
  assert.ok(v.seats.every((s) => !('bot' in s)))
  assert.equal(JSON.stringify(v).includes('"bot"'), false)
  assert.equal(JSON.stringify(v).includes('houseAt'), false)
})

test('la casa espera su demora antes de jugar y después juega sola', () => {
  let r = table(1000)
  // Si arranca la persona, juega; después le toca a la casa
  if (legalActions(r.match, 1).length) r = actRoom(r, P, legalActions(r.match, 1).find((a) => a.type === 'play'), 1000)
  assert.ok(legalActions(r.match, 0).length > 0, 'le toca a la casa')
  assert.ok(r.houseAt > 1000, 'tiene demora')
  assert.equal(houseRoom(r, r.houseAt - 1), null, 'antes de la demora no juega')
  const after = houseRoom(r, r.houseAt)
  assert.ok(after && after.version > r.version, 'después de la demora juega')
})

test('la demora de la casa parece de persona (entre 1,5 y 8 segundos)', () => {
  for (let i = 0; i < 30; i++) {
    let r = table(0)
    if (legalActions(r.match, 1).length) r = actRoom(r, P, legalActions(r.match, 1).find((a) => a.type === 'play'), 0)
    assert.ok(r.houseAt >= 1500 && r.houseAt <= 8000, `demora ${r.houseAt}`)
  }
})

test('si la persona deja la app, la partida se termina y cuenta para el ranking', () => {
  const r = finishRoom(table(), 5000)
  assert.equal(r.status, 'finished')
  const rows = rateRoom(r, {})
  // La persona se fue: si perdió, pierde puntos y la casa gana normalmente.
  // Si ganó (jugó la compu por ella), no suma, y a la casa no le resta.
  if (r.match.winner === 0) {
    assert.deepEqual(rows.map((x) => x.user_id).sort(), [BOT, P].sort())
    assert.ok(rows.find((x) => x.user_id === P).delta <= 0)
  } else {
    assert.deepEqual(rows, [])
  }
})

test('una partida completa contra la casa: siempre termina', () => {
  let r = table(0)
  let now = 0
  for (let i = 0; i < 4000 && r.status === 'playing'; i++) {
    now += 10000
    const mine = legalActions(r.match, 1)
    if (r.match.hand.finished) r = actRoom(r, P, { type: 'next' }, now)
    else if (mine.length) r = actRoom(r, P, mine.find((a) => a.type === 'play') ?? mine[0], now)
    else r = houseRoom(r, now) ?? timeoutRoom(r, P, now + 40000)
  }
  assert.equal(r.status, 'finished')
})
