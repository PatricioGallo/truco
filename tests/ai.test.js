import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createMatch, deal, apply, legalActions, viewFor, teamOf } from '../src/engine/game.js'
import { chooseAction } from '../src/engine/ai.js'

function seeded(seed) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
}

/** Juega un partido completo. `brain(seat)` devuelve 'ai' o 'random'. */
function playMatch(players, brain, rnd) {
  let m = deal(createMatch({ players }), rnd)
  let guard = 0
  while (m.winner === null) {
    if (m.hand.finished) {
      m = deal(m, rnd)
      continue
    }
    const seat = [...Array(players).keys()].find((s) => legalActions(m, s).length)
    const acts = legalActions(m, seat)
    let a
    if (brain(seat) === 'ai') a = chooseAction(viewFor(m, seat), seat, rnd)
    else {
      const plays = acts.filter((x) => x.type === 'play')
      const pool = plays.length && rnd() < 0.75 ? plays : acts.filter((x) => x.type !== 'mazo')
      a = pool[Math.floor(rnd() * pool.length)]
    }
    m = apply(m, seat, a)
    assert.ok(++guard < 4000)
  }
  return m.winner
}

test('la compu le gana a un jugador al azar la gran mayoría de las veces', () => {
  const rnd = seeded(42)
  for (const players of [2, 4]) {
    let wins = 0
    const N = 150
    for (let g = 0; g < N; g++) {
      const aiTeam = g % 2
      if (playMatch(players, (s) => (teamOf(s) === aiTeam ? 'ai' : 'random'), rnd) === aiTeam) wins++
    }
    console.log(`  ${players === 2 ? '1v1' : '2v2'}: la compu ganó ${wins} de ${N}`)
    assert.ok(wins / N > 0.75)
  }
})

test('compu contra compu: los partidos terminan y el reparto es parejo', () => {
  const rnd = seeded(7)
  const wins = [0, 0]
  for (let g = 0; g < 200; g++) wins[playMatch(2, () => 'ai', rnd)]++
  console.log(`  compu contra compu: ${wins[0]} a ${wins[1]}`)
  assert.ok(Math.min(...wins) > 60)
})

/** Partido 1v1 entre dos niveles de la compu. Devuelve el equipo ganador. */
function levelMatch(levels, rnd, players = 2) {
  let m = deal(createMatch({ players }), rnd)
  let guard = 0
  while (m.winner === null) {
    if (m.hand.finished) {
      m = deal(m, rnd)
      continue
    }
    const seat = [...Array(players).keys()].find((s) => legalActions(m, s).length)
    m = apply(m, seat, chooseAction(viewFor(m, seat), seat, rnd, levels[teamOf(seat)]))
    assert.ok(++guard < 4000)
  }
  return m.winner
}

function duel(a, b, N, seed) {
  const rnd = seeded(seed)
  let wins = 0
  for (let g = 0; g < N; g++) {
    const side = g % 2 // se alternan los lados para que no influya quién es mano
    const levels = side === 0 ? [a, b] : [b, a]
    if (levelMatch(levels, rnd) === side) wins++
  }
  return wins / N
}

test('niveles: el normal le gana al fácil y el difícil al normal', () => {
  const normalVsEasy = duel('normal', 'facil', 200, 11)
  const hardVsNormal = duel('dificil', 'normal', 400, 13) // la diferencia es chica: con más partidas no depende del azar
  console.log(`  normal contra fácil: ${(normalVsEasy * 100).toFixed(0)}%`)
  console.log(`  difícil contra normal: ${(hardVsNormal * 100).toFixed(0)}%`)
  assert.ok(normalVsEasy > 0.6)
  assert.ok(hardVsNormal > 0.55)
})

test('experto: parda con el 3 y se guarda el ancho de espada (mano asegurada)', () => {
  let m = deal(createMatch({ players: 2, target: 30, flor: true }), seeded(7))
  m.mano = 1
  m.score = [10, 10]
  m.hand.initial = [['1e', '3c', '4o'], ['3b', '5c', '6e']]
  m.hand.cards = m.hand.initial.map((c) => c.slice())
  m.hand.rounds = [{ lead: 1, plays: [], winner: null, winnerSeat: null }]
  m.hand.turn = 1
  m.hand.envido.done = true
  m = apply(m, 1, { type: 'play', card: '3b' })
  const rnd = seeded(3)
  for (let i = 0; i < 10; i++) {
    const a = chooseAction(viewFor(m, 0), 0, rnd, 'experto')
    if (a.type === 'play') assert.equal(a.card, '3c')
  }
})

test('experto: le gana seguido al normal', () => {
  const rnd = seeded(99)
  let wins = 0
  const N = 40
  for (let g = 0; g < N; g++) {
    const swap = g % 2
    let m = deal(createMatch({ players: 2 }), rnd)
    while (m.winner === null) {
      if (m.hand.finished) {
        m = deal(m, rnd)
        continue
      }
      const seat = [0, 1].find((s) => legalActions(m, s).length)
      const level = (seat ^ swap) === 0 ? 'experto' : 'normal'
      m = apply(m, seat, chooseAction(viewFor(m, seat), seat, rnd, level))
    }
    if ((m.winner ^ swap) === 0) wins++
  }
  assert.ok(wins >= N * 0.55, `experto ganó ${wins} de ${N}`)
})
