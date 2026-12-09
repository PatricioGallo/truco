// Partida de prueba sin cuenta: mano a mano contra la máquina en difícil, con una mesa y una baraja al azar
// (incluidas las de la tienda, para que se vea lo que hay). No suma trucoins ni puntos de ranking.
import { legalActions } from '../engine/game.js'
import { useLocalMatch, savedGuestMatch } from '../useLocalMatch.js'
import { MESAS, MESAS_TIENDA } from '../mesas.js'
import { DECKS, giftActive } from '../collection.js'
import Table from './Table.jsx'
import Icon from './Icon.jsx'
import { useEffect, useState } from 'react'
import { trackEvent, setPlaying } from '../visits.js'

const pick = (list) => list[Math.floor(Math.random() * list.length)]

/** Opciones de una partida de prueba nueva. */
export const demoOptions = () => ({
  players: 2,
  target: 15,
  flor: true,
  level: 'dificil',
  mesa: pick([...MESAS, ...MESAS_TIENDA]),
  deck: pick(DECKS.filter((d) => !d.gift || giftActive(d)).map((d) => d.id)),
})

/** Al terminar: jugar otra o crear la cuenta para jugar online. */
function DemoEnd({ onSignup }) {
  return (
    <div className="demo-cta">
      <p>
        <b>¿Te gustó?</b> Creá tu cuenta gratis para jugar online contra otros usuarios, sumar puntos y rankear a nivel
        nacional.
      </p>
      <button className="btn btn-primary" onClick={onSignup}>
        <Icon name="globe" size={20} strokeWidth={1.9} /> Registrarme y jugar online
      </button>
    </div>
  )
}

export default function Demo({ onExit, onSignup }) {
  const [initial] = useState(() => {
    const saved = savedGuestMatch()
    return saved && saved.winner === null ? saved : null
  })
  const local = useLocalMatch(initial, undefined, { guest: true })
  /** Partida nueva (la cuenta para las estadísticas). */
  const start = () => {
    local.restart(demoOptions())
    trackEvent('demo_start')
  }
  // Sin partida guardada: arranca una nueva apenas se abre
  useEffect(() => {
    if (!initial) start()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Estadísticas: terminó la partida, y "jugando ahora" mientras está en curso
  const over = Boolean(local.match) && local.match.winner !== null
  useEffect(() => {
    if (over) trackEvent('demo_end')
  }, [over])
  useEffect(() => {
    setPlaying(Boolean(local.match) && !over)
    return () => setPlaying(false)
  }, [Boolean(local.match), over]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!local.match) return <div className="screen screen-game" />

  const leave = () => {
    local.quit()
    onExit()
  }
  const signup = () => {
    trackEvent('demo_signup')
    local.quit()
    onSignup()
  }

  return (
    <div className="screen screen-game">
      <Table
        view={local.view}
        me={local.me}
        mesa={local.match.config.mesa}
        deck={local.match.config.deck}
        ask={local.ask}
        actions={legalActions(local.match, local.me)}
        names={['Vos', 'La compu']}
        bubbles={local.bubbles}
        chatBubbles={local.talkBubbles}
        onAct={(a) => local.act(local.me, a)}
        onNextHand={local.nextHand}
        onRestart={start}
        restartLabel="Jugar otra"
        quitLabel="Volver"
        matchExtra={<DemoEnd onSignup={signup} />}
        onQuit={leave}
        onBack={leave}
        timer={local.timer}
      />
    </div>
  )
}
