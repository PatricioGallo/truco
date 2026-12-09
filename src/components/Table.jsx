import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { teamOf, TRUCO_NAMES, myEnvidoPoints } from '../engine/game.js'
import Card, { preloadCards, peekFlight, takeFlight, setDeck } from './Card.jsx'
import MyHand from './MyHand.jsx'
import Icon from './Icon.jsx'
import { useVoicesEnabled, hasFemaleVoice, playCardSound } from '../voices.js'
import Fosforos from './Fosforos.jsx'
import MesaDecor from './MesaDecor.jsx'
import { MESAS_CLARAS, isMesa } from '../mesas.js'
import { dialogOf, myDialog } from '../collection.js'

const TRUCO_LABEL = { 2: 'Truco', 3: 'Retruco', 4: 'Vale cuatro' }
import TurnTimer from './TurnTimer.jsx'
import Avatar from './Avatar.jsx'
import { coachTip, cardHints, handStory } from '../coach.js'
import { BUTTON_TEXT, CALL_TEXT, REASON_TEXT } from '../texts.js'
import { shareResult } from '../shareResult.js'

/** Cómo se nombra a cada lado: mano a mano es "Vos" y "Él" (o "Ella"); de a cuatro, "Nosotros" y "Ellos". */
const teamName = (players, us, rival = 'Él') => (players === 2 ? (us ? 'Vos' : rival) : us ? 'Nosotros' : 'Ellos')
/** "Ella" si el rival (mano a mano) usa voz de mujer; si no, "Él". */
const rivalWord = (profiles, me) => (hasFemaleVoice(profiles?.[1 - me]) ? 'Ella' : 'Él')

/** Posición en la mesa de cada asiento, vista desde `me`. */
function position(seat, me, n) {
  const rel = (seat - me + n) % n
  if (n === 2) return rel === 0 ? 'bottom' : 'top'
  return ['bottom', 'right', 'top', 'left'][rel]
}

function pendingText(h, names) {
  const p = h.pending
  if (!p) return null
  if (p.kind === 'declare') {
    const d = h.envido.declare
    return d.best ? `${names[d.best.seat]} tiene ${d.best.points}. ¿Tenés más?` : 'Envido querido: cantá tus puntos'
  }
  const who = names[p.bySeat]
  const what = CALL_TEXT[p.kind === 'truco' ? TRUCO_NAMES[p.call] : p.call] ?? p.call
  return `${who}: ${what}`
}

const END_PAUSE_MS = 1500

export default function Table({
  view,
  me,
  actions,
  names,
  profiles,
  bubbles,
  chatBubbles = {},
  headerExtra,
  onAct,
  onNextHand,
  onRestart,
  onQuit,
  onBack,
  timer,
  matchExtra,
  onOpenSeat,
  mesa: mesaProp,
  ask,
  coach = false,
  deck = null,
  restartLabel = 'Revancha',
  quitLabel = 'Volver al inicio',
}) {
  setDeck(deck) // la baraja de esta partida (antes de dibujar cualquier carta)
  const mesa = isMesa(mesaProp) ? mesaProp : 'clasica'
  const m = view
  const h = m.hand
  useEffect(preloadCards, [deck])
  const n = m.config.players
  const myTeam = teamOf(me)
  const plays = actions.filter((a) => a.type === 'play').map((a) => a.card)
  const declaring = h.pending?.kind === 'declare'
  const myDeclare = declaring && actions.some((a) => a.type === 'declare' || a.type === 'buenas')
  const pending = declaring ? (myDeclare ? h.pending : null) : h.pending && h.pending.byTeam !== myTeam ? h.pending : null
  const calls = actions.filter((a) => a.type === 'call')
  const envidoCalls = calls.filter((a) => ['envido', 'real', 'falta'].includes(a.call))
  const otherCalls = calls.filter((a) => !['envido', 'real', 'falta'].includes(a.call))
  const responses = actions.filter((a) => ['accept', 'reject', 'achico', 'declare', 'buenas'].includes(a.type))
  const responseText = (a) =>
    ({
      accept: 'Quiero',
      reject: 'No quiero',
      achico: 'Me achico',
      buenas: 'Son buenas',
    })[a.type] ?? `Tengo ${myEnvidoPoints(m, me)}`
  const mazo = actions.find((a) => a.type === 'mazo')

  // Modo aprendiz: un consejo para este momento y qué pasa con cada carta (se recalcula solo si cambió algo)
  const coachKey = coach ? `${m.handNo}-${m.log.length}-${actions.map((a) => `${a.type}${a.call ?? ''}`).join()}` : null
  const tip = useMemo(() => (coachKey ? coachTip(m, me, actions) : null), [coachKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const hints = coach ? cardHints(m, me, plays) : {}

  // De a cuatro: tocando las cartas de tu compañero, las ves por unos segundos
  const partner = n === 4 ? (me + 2) % 4 : -1
  const partnerCards = partner >= 0 ? h.cards[partner].filter(Boolean) : []
  const [peek, setPeek] = useState(false)
  useEffect(() => {
    if (!peek) return
    const t = setTimeout(() => setPeek(false), 5000)
    return () => clearTimeout(t)
  }, [peek])
  useEffect(() => setPeek(false), [m.handNo])

  // Tanto (envido o flor querido): se muestra unos segundos y después desaparece
  const tantoIdx = m.log.findLastIndex((e) => e.t === 'envido' || e.t === 'flor')
  // ...o antes, apenas alguien sigue jugando (tira una carta, canta o se va al mazo)
  const movedOn = tantoIdx >= 0 && m.log.slice(tantoIdx + 1).some((e) => ['play', 'call', 'mazo'].includes(e.t))
  const tanto = tantoIdx >= 0 && !movedOn ? m.log[tantoIdx] : null
  const tantoKey = tanto ? `${m.handNo}-${tantoIdx}` : null
  const [bigTanto, setBigTanto] = useState(null)
  useEffect(() => {
    if (!tantoKey) return
    setBigTanto(tantoKey)
    const t = setTimeout(() => setBigTanto((k) => (k === tantoKey ? null : k)), 4500)
    return () => clearTimeout(t)
  }, [tantoKey])
  // Ruido de carta cayendo cada vez que alguien tira una (cuando termina de llegar a la mesa)
  const playedKey = `${m.handNo}-${h.rounds.reduce((k, r) => k + r.plays.length, 0)}`
  const lastPlayed = useRef(playedKey)
  useEffect(() => {
    const [prevHand, prevCount] = lastPlayed.current.split('-')
    lastPlayed.current = playedKey
    const [hand, count] = playedKey.split('-')
    if (Number(count) <= (hand === prevHand ? Number(prevCount) : 0)) return
    const t = setTimeout(playCardSound, 240)
    return () => clearTimeout(t)
  }, [playedKey])
  // Al terminar la mano se deja ver la última carta (y quién ganó la baza) antes del resultado
  const endKey = h.finished ? `${m.handNo}-${m.winner}` : null
  const [shownEnd, setShownEnd] = useState(endKey)
  useEffect(() => {
    if (!endKey) return
    const t = setTimeout(() => setShownEnd(endKey), END_PAUSE_MS)
    return () => clearTimeout(t)
  }, [endKey])
  const showEnd = endKey !== null && shownEnd === endKey
  // Quién tiene que jugar ahora: ahí va la barra de tiempo
  const timerSeat = (() => {
    if (actions.length > 0) return me
    const p = h.pending
    if (p?.kind === 'declare') return h.envido.declare?.order[h.envido.declare.idx] ?? me
    if (p) return (p.bySeat + 1) % n // contesta el equipo de enfrente
    return h.turn
  })()
  const showTimer = timer && !h.finished && m.winner === null
  const turnTimer = (compact) => (
    <TurnTimer deadline={timer?.deadline} total={timer?.total} mine={timerSeat === me} onExpire={timer?.onExpire} compact={compact} />
  )
  // De a cuatro (celular y compu): cada uno deja sus cartas adelante suyo, en pilas
  const piles = n === 4
  const rival = rivalWord(profiles, me)
  // Tema de los globitos de cada uno (Diálogos de la colección): el de su perfil, o el mío contra la máquina
  const dlg = (seat) => {
    const id = profiles?.[seat] ? dialogOf(profiles[seat]) : seat === me ? myDialog() : null
    return id ? `dlg dlg-${id}` : ''
  }
  const sideName = (us) => (n === 2 ? (us ? 'Vos' : names[(me + 1) % 2]) : us ? 'Nosotros' : 'Ellos')

  return (
    <main className={`table players-${n}`}>
      {/* Tanteador en una sola línea: así la mesa y tus cartas tienen más lugar */}
      <header className="scoreboard">
        {onBack && (
          <button className="chip chip-back chip-icon" onClick={onBack} aria-label="Volver al inicio" title="Inicio">
            <Icon name="back" size={17} strokeWidth={2.4} />
          </button>
        )}
        {[myTeam, 1 - myTeam].map((t) => {
          const face = t === myTeam ? profiles?.[me] : n === 2 ? profiles?.[1 - me] : null
          const manoHere = t === myTeam && m.mano === me
          return (
            <div key={t} className={`score-team ${t === myTeam ? 'is-us' : ''}`}>
              {/* Con foto, "mano" va como etiquetita sobre la foto: en la columna del nombre no entra */}
              {face && (
                <span className="score-avatar">
                  <Avatar profile={face} size={32} />
                  {manoHere && <span className="mano-tag">mano</span>}
                </span>
              )}
              <span className="score-name">
                {teamName(n, t === myTeam, rival)} <b>{m.score[t]}</b>
                {manoHere && !face && <span className="mano-tag">mano</span>}
              </span>
              <Fosforos points={m.score[t]} target={m.config.target} />
            </div>
          )
        })}
        <div className="score-meta">
          {headerExtra}
          <VoicesButton />
        </div>
      </header>

      <section className={`felt mesa-${mesa} ${MESAS_CLARAS.includes(mesa) ? 'is-light' : ''}`}>
        <MesaDecor mesa={mesa} />
        {/* Lo que vale la mano si se cantó truco (en el tanteador ya no entra) */}
        {h.truco.value > 1 && <span className="truco-badge">{TRUCO_LABEL[h.truco.value]}</span>}
        {[...Array(n).keys()].map((seat) => {
          const pos = position(seat, me, n)
          return (
            <div key={seat} className={`seat seat-${pos} ${h.turn === seat && !h.finished && !h.pending ? 'is-turn' : ''}`}>
              {seat !== me && (
                <div className="seat-head">
                  <span className="seat-name-wrap">
                    {chatBubbles[seat] && (
                      <span
                        key={chatBubbles[seat].id}
                        className={`chat-bubble chat-bubble-${pos} ${chatBubbles[seat].team ? 'is-team' : ''} ${dlg(seat)}`}
                      >
                        <span>{chatBubbles[seat].text}</span>
                      </span>
                    )}
                    {(() => {
                      const cls = `seat-name team-${teamOf(seat) === myTeam ? 'us' : 'them'} ${profiles?.[seat] ? 'has-avatar' : ''}`
                      const inner = (
                        <>
                          {profiles?.[seat] && <Avatar profile={profiles[seat]} size={n === 4 && pos !== 'top' ? 34 : 42} />}
                          {names[seat]}
                          {m.mano === seat && <span className="mano-tag">mano</span>}
                          {showTimer && seat === timerSeat && turnTimer(true)}
                        </>
                      )
                      // En las mesas online, tocar el nombre abre la ficha del jugador
                      return onOpenSeat && profiles?.[seat]?.id ? (
                        <button type="button" className={`${cls} is-tappable`} onClick={() => onOpenSeat(seat)} aria-label={`Ver perfil de ${names[seat]}`}>
                          {inner}
                        </button>
                      ) : (
                        <span className={cls}>{inner}</span>
                      )
                    })()}
                  </span>
                  {seat === partner && partnerCards.length > 0 ? (
                    <button
                      type="button"
                      className="seat-hand is-partner"
                      onClick={() => setPeek((p) => !p)}
                      aria-label={`Ver las cartas de ${names[seat]}`}
                    >
                      {h.cards[seat].map((_, i) => (
                        <Card key={i} id={null} size="opp" />
                      ))}
                      <span className="peek-hint">ver</span>
                    </button>
                  ) : (
                    <span className="seat-hand">
                      {h.cards[seat].map((_, i) => (
                        <Card key={i} id={null} size="opp" />
                      ))}
                    </span>
                  )}
                </div>
              )}
              {seat === me && chatBubbles[seat] && (
                <span key={chatBubbles[seat].id} className={`chat-bubble chat-bubble-me ${chatBubbles[seat].team ? 'is-team' : ''} ${dlg(seat)}`}>
                  <span>{chatBubbles[seat].text}</span>
                </span>
              )}
              {bubbles[seat] && (
                <span key={bubbles[seat].id} className={`bubble bubble-${pos} ${dlg(seat)}`}>
                  <span>{bubbles[seat].text}</span>
                </span>
              )}
            </div>
          )
        })}
        {/* Cartas jugadas: una pila por baza; cada carta queda encima de la que contesta,
            corrida hacia el lado de quien la jugó */}
        {piles ? (
          // De a cuatro: como en la vida real, cada uno deja sus cartas adelante suyo
          // y la de cada ronda va encima de la anterior, un poco corrida para que se vean todas
          <div className="piles">
            {[...Array(n).keys()].map((seat) => {
              const pos = position(seat, me, n)
              return (
                <div key={seat} className={`pile pile-${pos}`}>
                  {h.rounds.map((r, ri) => {
                    const p = r.plays.find((x) => x.seat === seat)
                    return (
                      p && (
                        <TrickCard
                          key={p.card}
                          id={p.card}
                          className={`trick-card from-${pos} ${r.winnerSeat === seat ? 'is-won' : ''}`}
                          style={{ '--ri': ri, zIndex: ri + 1 }}
                        />
                      )
                    )
                  })}
                </div>
              )
            })}
          </div>
        ) : (
          <div className="tricks">
            {h.rounds
              .filter((r) => r.plays.length)
              .map((r, ri) => (
                <div key={ri} className="trick">
                  {r.plays.map((p, i) => (
                    <TrickCard
                      key={p.card}
                      id={p.card}
                      className={`trick-card from-${position(p.seat, me, n)} ${r.winnerSeat === p.seat ? 'is-won' : ''}`}
                      style={{ zIndex: i + 1 }}
                    />
                  ))}
                </div>
              ))}
          </div>
        )}
        {tanto && !h.finished && bigTanto === tantoKey && (
          <div className="tanto" role="status">
            <span className="tanto-title">{tanto.t === 'envido' ? 'Envido' : 'Flor'}</span>
            <span className="tanto-row">
              {[myTeam, 1 - myTeam].map((t) => (
                <span key={t} className={tanto.winner === t ? 'is-winner' : 'is-loser'}>
                  <b>{tanto.points[t] ?? 'Buenas'}</b>
                  {sideName(t === myTeam)}
                </span>
              ))}
            </span>
            <span className="tanto-result">
              {tanto.winner === myTeam ? (n === 2 ? 'Ganaste' : 'Ganamos') : `Gana ${sideName(false)}`}
              {tanto.points[0] !== null && tanto.points[0] === tanto.points[1] ? ' (empate: gana el mano)' : ''}
            </span>
          </div>
        )}
        {peek && partnerCards.length > 0 && (
          <button type="button" className="partner-peek" onClick={() => setPeek(false)} aria-label="Esconder las cartas">
            <span className="partner-peek-title">Cartas de {names[partner]}</span>
            <span className="partner-peek-cards">
              {partnerCards.map((id) => (
                <Card key={id} id={id} size="sm" />
              ))}
            </span>
          </button>
        )}
        {showTimer && timerSeat === me && turnTimer(false)}
      </section>

      {/* Botones y cantos: suben desde abajo de la pantalla y quedan flotando sobre tus cartas,
          así la mesa ocupa todo el alto y no hace falta scrollear */}
      <FloatingControls
        show={Boolean(pending || responses.length || calls.length || mazo || ask || tip)}
        openKey={ask ? ask.key : responses.length ? `${m.handNo}-${m.log.length}` : tip ? `coach-${coachKey}` : null}
      >
        {tip && (
          <div className="coach-tip" role="status">
            <span className="coach-points">
              {tip.pts.kind === 'flor' ? 'Flor' : 'Envido'} <b>{tip.pts.points}</b>
            </span>
            <p>{tip.text}</p>
          </div>
        )}
        {ask && (
          <>
            <div className="prompt prompt-ask" role="alert">
              <p>
                {names[ask.seat]}: {ask.text}
              </p>
            </div>
            <div className="action-row">
              {ask.options.map((o) => (
                <button key={o.label} className="btn btn-call" onClick={o.onPick}>
                  {o.label}
                </button>
              ))}
            </div>
          </>
        )}
        {pending && (
          <div className="prompt" role="alert">
            <p>{pendingText(h, names)}</p>
          </div>
        )}

        <nav className="actions">
          {responses.length > 0 && (
            <div className="action-row responses">
              {responses.map((a) => (
                <button key={a.type} className={`btn btn-${a.type}`} onClick={() => onAct(a)}>
                  {responseText(a)}
                </button>
              ))}
            </div>
          )}
          <div className="action-row">
            {otherCalls.map((a) => (
              <button key={a.call} className={`btn btn-call btn-${a.call}`} onClick={() => onAct(a)}>
                {BUTTON_TEXT[a.call]}
              </button>
            ))}
            {envidoCalls.map((a) => (
              <button key={a.call} className="btn btn-call btn-envido" onClick={() => onAct(a)}>
                {BUTTON_TEXT[a.call]}
              </button>
            ))}
            {mazo && (
              <button className="btn btn-mazo" onClick={() => onAct(mazo)}>
                Mazo
              </button>
            )}
          </div>
        </nav>
      </FloatingControls>

      <MyHand cards={h.cards[me]} playable={plays} hints={hints} onPlay={(id) => onAct({ type: 'play', card: id })} />

      {showEnd && m.winner === null && <HandSummary m={m} me={me} names={names} rival={rival} coach={coach} onNext={onNextHand} />}
      {showEnd && m.winner !== null && <MatchOver m={m} me={me} names={names} onRestart={onRestart} onQuit={onQuit} extra={matchExtra} restartLabel={restartLabel} quitLabel={quitLabel} />}
    </main>
  )
}

const CONTROLS_OUT_MS = 220

const GRIP_SWIPE_PX = 18 // deslizar más que esto en la manija abre o cierra el panel

/** Panel de botones: sube desde abajo cuando hay algo para hacer y baja cuando no.
    Mientras baja muestra lo último que tenía (ya sin poder tocarse).
    Arranca bajado (solo se ve la manija): lo subís cuando querés jugar, tocándola o deslizándola.
    Solo se abre solo cuando te cantan algo y tenés que contestar (`openKey`). */
function FloatingControls({ show, openKey, children }) {
  const [leaving, setLeaving] = useState(false)
  const [collapsed, setCollapsed] = useState(true)
  const swipe = useRef(null)
  const last = useRef(null)
  if (show) last.current = children
  const wasShown = useRef(show)
  useEffect(() => {
    if (openKey) setCollapsed(false)
  }, [openKey])
  useLayoutEffect(() => {
    if (show) {
      if (!wasShown.current) setCollapsed(true) // cada vez que aparece, arranca bajado
      wasShown.current = true
      setLeaving(false)
      return
    }
    if (!wasShown.current) return
    wasShown.current = false
    setLeaving(true)
    const t = setTimeout(() => setLeaving(false), CONTROLS_OUT_MS)
    return () => clearTimeout(t)
  }, [show])
  if (!show && !leaving) return null
  const gripDown = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId)
    swipe.current = { y: e.clientY, done: false }
  }
  const gripMove = (e) => {
    const s = swipe.current
    if (!s || s.done) return
    const dy = e.clientY - s.y
    if (Math.abs(dy) < GRIP_SWIPE_PX) return
    s.done = true
    setCollapsed(dy > 0)
  }
  const gripUp = () => {
    const s = swipe.current
    swipe.current = null
    if (s && !s.done) setCollapsed((c) => !c) // un toque: alterna
  }
  return (
    <div className={`table-controls ${show ? '' : 'is-leaving'} ${collapsed ? 'is-collapsed' : ''}`} aria-hidden={!show || undefined}>
      <button
        type="button"
        className="controls-grip"
        aria-label={collapsed ? 'Mostrar las jugadas' : 'Bajar las jugadas para ver tus cartas'}
        aria-expanded={!collapsed}
        onPointerDown={gripDown}
        onPointerMove={gripMove}
        onPointerUp={gripUp}
        onPointerCancel={() => (swipe.current = null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            setCollapsed((c) => !c)
          }
        }}
      >
        <span />
        <em className="grip-label">Jugadas</em>
      </button>
      <div
        className="controls-body"
        inert={collapsed ? '' : undefined}
        onClick={(e) => e.target.closest('button') && setCollapsed(true)} // después de jugar, se vuelve a esconder
      >
        {show ? children : last.current}
      </div>
    </div>
  )
}

/** Silenciar o prender las voces de la mesa sin salir de la partida (lo mismo que en Configuración). */
function VoicesButton() {
  const [on, setOn] = useVoicesEnabled()
  return (
    <button
      className={`chip chip-back chip-icon ${on ? '' : 'is-off'}`}
      onClick={() => setOn(!on)}
      aria-label={on ? 'Silenciar las voces' : 'Prender las voces'}
      aria-pressed={on}
    >
      <Icon name={on ? 'voice' : 'voice-off'} size={16} strokeWidth={2} />
    </button>
  )
}

function HandSummary({ m, me, names, rival, coach, onNext }) {
  const myTeam = teamOf(me)
  const n = m.config.players
  const lines = []
  for (const e of m.log) {
    if (e.t === 'envido' || e.t === 'flor') {
      lines.push({
        key: `${e.t}-d`,
        text: `${e.t === 'envido' ? 'Envido' : 'Flor'}: ${teamName(n, true)} ${e.points[myTeam] ?? 'son buenas'}, ${teamName(n, false, rival)} ${e.points[1 - myTeam] ?? 'son buenas'}`,
      })
    }
    if (e.t === 'decided')
      lines.push({
        key: 'decided',
        text: 'Ya no se podía dar vuelta: la mano estaba definida',
      })
    if (e.t === 'points')
      lines.push({
        key: `${e.reason}-${e.team}-${lines.length}`,
        text: `+${e.points} ${teamName(n, e.team === myTeam, rival)} por ${REASON_TEXT[e.reason] ?? e.reason}`,
        good: e.team === myTeam,
      })
  }
  // Modo aprendiz: cómo fue cada baza y por qué se ganó la mano
  if (coach) for (const [i, l] of handStory(m, me, names).entries()) lines.push({ key: `story-${i}`, ...l })
  // Solo se ven las cartas del envido (o la flor) de quien lo ganó; las demás no se muestran nunca
  const h = m.hand
  const revealed = (h.showdown ? (h.showSeats ?? []) : [])
    .filter((s) => s !== me && h.initial[s])
    .map((s) => ({ seat: s, cards: h.initial[s] }))
  const revealedLabel = (seat) => `${h.showKind === 'flor' ? 'Flor' : 'Envido'} de ${names[seat]}`
  return (
    <div className="sheet-backdrop">
      <div className="sheet">
        <h2>{`Mano para ${teamName(n, m.hand.result.team === myTeam, rival).toLowerCase()}`}</h2>
        <ul className="summary">
          {lines.map((l) => (
            <li key={l.key} className={l.good === undefined ? 'muted' : l.good ? 'good' : 'bad'}>
              {l.text}
            </li>
          ))}
        </ul>
        {revealed.length > 0 && (
          <div className="revealed">
            {revealed.map((r) => (
              <div key={r.seat}>
                <span className="muted">{revealedLabel(r.seat)}</span>
                <div className="revealed-cards">
                  {r.cards.map((id) => (
                    <Card key={id} id={id} size="sm" />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
        <button className="btn btn-primary" onClick={onNext}>
          Siguiente mano
        </button>
      </div>
    </div>
  )
}

function MatchOver({ m, me, names = [], onRestart, onQuit, extra, restartLabel, quitLabel }) {
  const won = m.winner === teamOf(me)
  const abandoned = m.log.at(-1)?.reason === 'abandono'
  const [sharing, setSharing] = useState(false)
  const share = async () => {
    setSharing(true)
    try {
      const n = m.config.players
      const rivals = Array.from({ length: n }, (_, seat) => seat)
        .filter((seat) => teamOf(seat) !== teamOf(me))
        .map((seat) => String(names[seat] ?? '').replace(' (compu)', ''))
      await shareResult({ won, mine: m.score[teamOf(me)], theirs: m.score[1 - teamOf(me)], rivals, players: n })
    } finally {
      setSharing(false)
    }
  }
  return (
    <div className="sheet-backdrop">
      <div className={`sheet match-over ${won ? 'is-win' : 'is-loss'}`}>
        <p className="big-word">{m.config.players === 2 ? (won ? '¡Ganaste!' : 'Perdiste') : won ? '¡Ganamos!' : 'Perdimos'}</p>
        <p className="final-score">
          {m.score[teamOf(me)]} a {m.score[1 - teamOf(me)]}
        </p>
        {abandoned && <p className="muted">Abandonaste la partida.</p>}
        {extra}
        {!abandoned && (
          <button className="btn btn-ghost btn-share" onClick={share} disabled={sharing}>
            <Icon name="share" size={20} strokeWidth={1.9} /> {sharing ? 'Armando la imagen…' : 'Compartir el resultado'}
          </button>
        )}
        <div className={onRestart ? 'sheet-actions' : 'sheet-actions single'}>
          {onRestart && (
            <button className="btn btn-primary" onClick={onRestart}>
              {restartLabel}
            </button>
          )}
          <button className={onRestart ? 'btn btn-ghost' : 'btn btn-primary'} onClick={onQuit}>
            {quitLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * Carta jugada en la mesa. Si sale de tu mano, vuela desde donde la soltaste hasta su lugar
 * (sin desaparecer en el medio); las de los demás entran desde su lado de la mesa.
 */
function TrickCard({ id, className, style }) {
  const ref = useRef(null)
  const [fromHand] = useState(() => Boolean(peekFlight(id)))
  useLayoutEffect(() => {
    const f = takeFlight(id)
    const el = ref.current
    if (!f || !el?.animate) return
    const to = el.getBoundingClientRect()
    if (!to.width) return
    const dx = f.rect.left + f.rect.width / 2 - (to.left + to.width / 2)
    const dy = f.rect.top + f.rect.height / 2 - (to.top + to.height / 2)
    const s = f.rect.width / to.width
    el.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${s})` }, { transform: 'none' }], {
      duration: 320,
      easing: 'cubic-bezier(0.2, 0.85, 0.25, 1)',
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return <Card innerRef={ref} id={id} size="sm" className={`${className} ${fromHand ? 'is-flown' : ''}`} style={style} />
}
