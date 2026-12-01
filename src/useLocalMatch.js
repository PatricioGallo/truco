// Partida contra la compu: el jugador es el asiento 0; el resto juega la IA.
import { useCallback, useEffect, useRef, useState } from 'react'
import { createMatch, deal, apply, legalActions, viewFor, teamOf, myEnvidoPoints } from './engine/game.js'
import { parseCard, rank } from './engine/cards.js'
import { chooseAction } from './engine/ai.js'
import { actionText } from './texts.js'
import { TURN_MS } from './server/rooms.js'
import { speak, botVoice, shuffledVoices, preloadVoices } from './voices.js'
import { randomMesa } from './mesas.js'

const KEY = 'truco.local'
const ME = 0
const PARTNER = 2 // de a cuatro, tu compañero (la compu) se sienta enfrente
const ASK_MS = 15000 // si no le contestás, decide solo

const CALL_ASK = { truco: '¿Le canto truco?', retruco: '¿Le canto retruco?', vale4: '¿Le canto vale cuatro?', envido: '¿Le canto envido?', real: '¿Le canto real envido?', falta: '¿Le canto falta envido?' }
const rankOf = (id) => rank(parseCard(id))

/**
 * La carta que tira tu compañero según lo que le dijiste.
 * 'mato': mata con la más baja que alcance (si abre, tira la más alta); 'vengo': tira la más baja; 'pardo': empata.
 */
function partnerCard(m, seat, how) {
  const cards = m.hand.cards[seat].slice().sort((a, b) => rankOf(a) - rankOf(b))
  const round = m.hand.rounds[m.hand.rounds.length - 1]
  const top = round.plays.length ? Math.max(...round.plays.map((p) => rankOf(p.card))) : null
  if (how === 'vengo') return cards[0]
  if (how === 'pardo') return cards.find((c) => rankOf(c) === top) ?? cards[0]
  if (top === null) return cards[cards.length - 1]
  return cards.find((c) => rankOf(c) > top) ?? cards[0]
}

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY))
    return s?.match ? s : null
  } catch {
    return null
  }
}
function save(state) {
  try {
    if (state) localStorage.setItem(KEY, JSON.stringify(state))
    else localStorage.removeItem(KEY)
  } catch {
    /* sin storage */
  }
}

export const savedLocalMatch = () => load()

/** Voz de cada asiento contra la compu: vos con la tuya; cada jugador de la compu, con una distinta. */
const seatVoice = (seat, mine, match) => (seat === ME ? mine : botVoice(seat, mine, match?.config.voices))

export function useLocalMatch(initial, myVoice = 'tomas') {
  const [match, setMatch] = useState(() => initial)
  const voiceRef = useRef(myVoice)
  voiceRef.current = myVoice
  const matchRef = useRef(match)
  matchRef.current = match
  const players = match?.config.players ?? 0
  const order = match?.config.voices?.join()
  useEffect(
    () => preloadVoices([...Array(players).keys()].map((s) => seatVoice(s, myVoice, matchRef.current))),
    [myVoice, players, order]
  )
  const [bubbles, setBubbles] = useState({}) // asiento -> { text, id }
  const [ask, setAsk] = useState(null) // tu compañero te pregunta qué hacer (de a cuatro)
  const timer = useRef(null)

  useEffect(() => save(match ? { match } : null), [match])

  const say = (seat, text) => {
    if (!text) return
    const id = Math.random()
    setBubbles((b) => ({ ...b, [seat]: { text, id } }))
    setTimeout(() => setBubbles((b) => (b[seat]?.id === id ? { ...b, [seat]: undefined } : b)), 2200)
  }

  const act = useCallback((seat, action) => {
    setMatch((m) => {
      try {
        if (action.type === 'declare') say(seat, `¡${myEnvidoPoints(m, seat)}!`)
        return apply(m, seat, action)
      } catch {
        return m
      }
    })
    if (action.type !== 'declare') say(seat, actionText(action))
    speak(seatVoice(seat, voiceRef.current, matchRef.current), action)
  }, [])

  // Turno de la compu: actúa si el jugador no tiene nada para hacer
  useEffect(() => {
    clearTimeout(timer.current)
    if (!match?.hand || match.hand.finished || match.winner !== null) return
    if (legalActions(match, ME).length) return
    const seat = [...Array(match.config.players).keys()].find((s) => s !== ME && legalActions(match, s).length)
    if (seat === undefined) return
    const pending = match.hand.pending && teamOf(seat) !== match.hand.pending.byTeam
    // De a una jugada, con pausa para que se entienda: más larga si recién se definió una baza
    // o si se acaba de cantar o responder algo (así se lee el globito antes de la carta)
    const rounds = match.hand.rounds
    const newRound = rounds.length > 1 && rounds[rounds.length - 1].plays.length === 0
    const lastEvent = match.log[match.log.length - 1]?.t
    const afterTalk = ['call', 'accept', 'reject', 'declare', 'buenas', 'envido', 'flor', 'points'].includes(lastEvent)
    const first = match.log.length <= 1 // recién repartido
    timer.current = setTimeout(
      () => {
        const a = chooseAction(viewFor(match, seat), seat)
        if (!a) return
        // De a cuatro, tu compañero no juega solo: antes de cantar o de tirar te pregunta
        const question = match.config.players === 4 && seat === PARTNER && !match.hand.pending && partnerQuestion(match, a)
        if (question) {
          say(seat, question.text)
          setAsk({ key: `${match.handNo}-${match.log.length}-${question.kind}`, seat, ...question })
        } else act(seat, a)
      },
      pending ? 1100 : newRound ? 1700 : afterTalk ? 1400 : first ? 1200 : 1000
    )
    return () => clearTimeout(timer.current)
  }, [match, act])

  /** Qué te pregunta tu compañero antes de esta jugada (o null si la hace solo). */
  function partnerQuestion(m, a) {
    const playCard = (how) => () => act(PARTNER, { type: 'play', card: partnerCard(m, PARTNER, how) })
    const ownChoice = () => {
      const card = chooseAction(viewFor(m, PARTNER), PARTNER, Math.random, m.config.level)
      // Si quería cantar y le dijiste que no, tira la carta que elegiría
      if (card?.type === 'play') return card
      return { type: 'play', card: partnerCard(m, PARTNER, 'mato') }
    }
    if (a.type === 'call' && CALL_ASK[a.call]) {
      return {
        kind: 'call',
        text: CALL_ASK[a.call],
        options: [
          { label: 'Cantale', onPick: () => act(PARTNER, a) },
          { label: 'No, jugá', onPick: () => askCard(m) },
        ],
        fallback: () => act(PARTNER, a),
      }
    }
    if (a.type !== 'play') return null
    return cardQuestion(m, playCard, ownChoice)
  }

  /** ¿Voy a vos? Solo si todavía no tiraste en esta baza y le queda más de una carta. */
  function cardQuestion(m, playCard, ownChoice) {
    const round = m.hand.rounds[m.hand.rounds.length - 1]
    const iPlayed = round.plays.some((p) => p.seat === ME)
    if (iPlayed || m.hand.cards[PARTNER].length < 2) return null
    const top = round.plays.length ? Math.max(...round.plays.map((p) => rankOf(p.card))) : null
    const canTie = top !== null && m.hand.cards[PARTNER].some((c) => rankOf(c) === top)
    return {
      kind: 'card',
      text: round.plays.length ? '¿Voy a vos o mato?' : '¿Voy a vos?',
      options: [
        { label: 'Matá', onPick: playCard('mato') },
        { label: 'Vení a mí', onPick: playCard('vengo') },
        ...(canTie ? [{ label: 'Pardá', onPick: playCard('pardo') }] : []),
        { label: 'Como quieras', onPick: () => act(PARTNER, ownChoice()) },
      ],
      fallback: () => act(PARTNER, ownChoice()),
    }
  }

  /** Después de decirle que no cante: igual te pregunta por la carta (si corresponde). */
  function askCard(m) {
    const ownChoice = () => {
      const a = chooseAction(viewFor(m, PARTNER), PARTNER, Math.random, m.config.level)
      return a?.type === 'play' ? a : { type: 'play', card: partnerCard(m, PARTNER, 'mato') }
    }
    const playCard = (how) => () => act(PARTNER, { type: 'play', card: partnerCard(m, PARTNER, how) })
    const q = cardQuestion(m, playCard, ownChoice)
    if (q) {
      say(PARTNER, q.text)
      setAsk({ key: `${m.handNo}-${m.log.length}-card`, seat: PARTNER, ...q })
    } else act(PARTNER, ownChoice())
  }

  // Si no le contestás a tu compañero, decide solo
  useEffect(() => {
    if (!ask) return
    const t = setTimeout(() => {
      setAsk((cur) => (cur?.key === ask.key ? null : cur))
      ask.fallback()
    }, ASK_MS)
    return () => clearTimeout(t)
  }, [ask])
  // Cualquier jugada nueva cierra la pregunta
  useEffect(() => setAsk((cur) => (cur && match && cur.key.startsWith(`${match.handNo}-${match.log.length}-`) ? cur : null)), [match])

  const answerAsk = (option) => {
    if (!ask) return
    setAsk(null)
    say(ME, option.label.startsWith('No') ? 'No' : `¡${option.label}!`)
    option.onPick()
  }

  // Tiempo para jugar: si se acaba, la compu juega por vos
  const myTurnKey = match && legalActions(match, ME).length ? `${match.handNo}-${match.log.length}` : null
  const [deadline, setDeadline] = useState(null)
  useEffect(() => setDeadline(myTurnKey ? Date.now() + TURN_MS : null), [myTurnKey])
  const expire = () => {
    if (!match || !legalActions(match, ME).length) return
    const a = chooseAction(viewFor(match, ME), ME, Math.random, 'normal') // por vos juega bien, aunque la compu sea fácil
    if (a) act(ME, a)
  }
  const turnTimer = { deadline, total: TURN_MS, onExpire: expire }

  const nextHand = () => setMatch((m) => deal(m))
  /** Partida nueva: { players, target, flor, level } */
  const restart = (opts) => setMatch(newLocalMatch(opts))
  const quit = () => setMatch(null)

  const partnerAsk = ask && { key: ask.key, seat: ask.seat, text: ask.text, options: ask.options.map((o) => ({ label: o.label, onPick: () => answerAsk(o) })) }
  return { match, view: match ? viewFor(match, ME) : null, me: ME, act, bubbles, nextHand, restart, quit, timer: turnTimer, ask: partnerAsk }
}

/** Partida nueva contra la compu. `level`: 'facil' | 'normal' | 'dificil'. */
export function newLocalMatch({ players = 2, target = 30, flor = true, level = 'normal' } = {}) {
  const m = createMatch({ players, target, flor })
  m.config.level = level // la compu lo lee de la partida
  m.config.mesa = randomMesa() // estética de la mesa: una al azar por partida
  m.config.voices = shuffledVoices() // con qué voces canta la compu en esta partida
  return deal(m)
}
