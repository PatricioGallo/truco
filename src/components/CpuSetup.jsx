import { useState } from 'react'
import Avatar from './Avatar.jsx'
import Icon from './Icon.jsx'
import Rules from './Rules.jsx'
import { learnerOn, setLearner } from '../coach.js'
import {
  RIVALS,
  TIERS,
  LEVEL_TEXT,
  LADDER_TARGET,
  ladderProgress,
  isUnlocked,
  nextRival,
  rivalById,
  tierById,
  rivalMatchOptions,
  rivalProfile,
  pickLine,
  handicapText,
} from '../rivals.js'

const PREFS_KEY = 'truco.cpuPrefs'
const MODE_KEY = 'truco.cpuMode'
const MODES = [
  ['escalera', 'trophy', 'Escalera'],
  ['libre', 'robot', 'Partida libre'],
  ['aprender', 'book', 'Aprender'],
]

/** Prender o apagar el modo aprendiz (vale para todas las partidas contra la máquina). */
function Learner() {
  const [on, setOn] = useState(learnerOn)
  const toggle = (v) => {
    setOn(v)
    setLearner(v)
  }
  return (
    <section className="panel">
      <h3>Modo aprendiz</h3>
      <p className="muted small">Mientras jugás contra la máquina, la app te ayuda:</p>
      <ul className="learner-list">
        <li>Te muestra cuántos puntos de envido (o de flor) tenés.</li>
        <li>Marca qué cartas tuyas ganan la baza y cuáles no alcanzan.</li>
        <li>Te aconseja qué hacer cuando te cantan algo, y cuándo te conviene cantar.</li>
        <li>Al final de cada mano te explica cómo fue cada baza y por qué se ganó.</li>
      </ul>
      <label className="toggle">
        <input type="checkbox" checked={on} onChange={(e) => toggle(e.target.checked)} />
        <span>{on ? 'Modo aprendiz prendido' : 'Prender el modo aprendiz'}</span>
      </label>
    </section>
  )
}
const DEFAULTS = { players: 2, target: 30, flor: true, level: 'normal' }

function loadPrefs() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(PREFS_KEY)) }
  } catch {
    return DEFAULTS
  }
}
function savePrefs(p) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p))
  } catch {
    /* sin storage */
  }
}

/** Opciones con botones tipo pestaña. */
function Choice({ label, value, options, onChange }) {
  return (
    <div className="field">
      <span>{label}</span>
      <div className="segmented" role="tablist">
        {options.map(([v, text]) => (
          <button key={String(v)} type="button" role="tab" aria-selected={value === v} onClick={() => onChange(v)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Escalera de rivales: uno detrás del otro, se desbloquean ganando. */
function Ladder({ onStart }) {
  const [progress] = useState(ladderProgress)
  const done = progress.beaten.length
  const current = RIVALS.find((r) => !progress.beaten.includes(r.id) && isUnlocked(r.id, progress))
  return (
    <section className="panel ladder">
      <div className="ladder-head">
        <h3>Escalera de rivales</h3>
        <span className="muted small">
          {done === RIVALS.length ? '¡Campeón!' : `${done} de ${RIVALS.length}`} · partidas a {LADDER_TARGET}
        </span>
      </div>
      {TIERS.map((tier) => {
        const list = RIVALS.filter((r) => r.tier === tier.id)
        const tierOpen = isUnlocked(list[0].id, progress)
        const tierDone = list.every((r) => progress.beaten.includes(r.id))
        return (
          <div key={tier.id} className={`ladder-tier ${tierOpen ? '' : 'is-locked'}`}>
            <div className="ladder-tier-head">
              <b>{tier.name}</b>
              <span className="muted small">{tierDone ? 'Completado' : tier.hint}</span>
            </div>
            <ol className="ladder-list">
              {list.map((r) => {
                const i = RIVALS.indexOf(r)
                const beaten = progress.beaten.includes(r.id)
                const open = isUnlocked(r.id, progress)
                const isNext = current?.id === r.id
                return (
                  <li
                    key={r.id}
                    className={`ladder-rival ${beaten ? 'is-beaten' : ''} ${open ? '' : 'is-locked'} ${isNext ? 'is-next' : ''}`}
                  >
                    <button type="button" disabled={!open} onClick={() => onStart(rivalMatchOptions(r))}>
                      <span className="ladder-step">{i + 1}</span>
                      <Avatar profile={rivalProfile(r)} size={46} />
                      <span className="ladder-info">
                        <b>
                          {r.name} <span className={`ladder-level level-${r.level}`}>{LEVEL_TEXT[r.level]}</span>
                        </b>
                        <span className="muted small">{open ? r.tagline : `Ganale a ${RIVALS[i - 1].name} para desbloquearlo.`}</span>
                        {handicapText(r).length > 0 && (
                          <span className="ladder-handicaps">
                            {handicapText(r).map((t) => (
                              <span key={t}>{t}</span>
                            ))}
                          </span>
                        )}
                      </span>
                      <span className="ladder-state">
                        {beaten ? (
                          <Icon name="check" size={22} strokeWidth={2.6} />
                        ) : open ? (
                          <span className="tag tag-gold">Jugar</span>
                        ) : (
                          <Icon name="lock" size={20} strokeWidth={2} />
                        )}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
          </div>
        )
      })}
    </section>
  )
}

/** Al terminar una partida de la escalera: lo que dice el rival y el próximo desafío. */
export function RivalResult({ rival, won, onPlay }) {
  const [line] = useState(() => pickLine(rival, won ? 'lose' : 'win'))
  const next = won ? nextRival(rival.id) : null
  const newTier = next && next.tier !== rival.tier ? tierById(next.tier) : null
  return (
    <div className="rival-result">
      {newTier && (
        <p className="tier-up">
          ¡Subiste al {newTier.name}! <span>{newTier.hint}.</span>
        </p>
      )}
      <p className="rival-quote">
        <Avatar profile={rivalProfile(rival)} size={36} />
        <span>
          <b>{rival.name}:</b> “{line}”
        </span>
      </p>
      {won && next && (
        <button className="btn btn-primary" onClick={() => onPlay(rivalMatchOptions(next))}>
          Siguiente rival: {next.name}
        </button>
      )}
      {won && !next && <p className="rival-champion">¡Le ganaste a toda la escalera! Sos el campeón del boliche.</p>}
    </div>
  )
}

/** Vos contra la máquina: retomar la partida guardada o armar una nueva. */
export default function CpuSetup({ saved, onResume, onStart, onBack }) {
  const [prefs, setPrefs] = useState(loadPrefs)
  const set = (k) => (v) => setPrefs((p) => ({ ...p, [k]: v }))
  const start = () => {
    savePrefs(prefs)
    onStart(prefs)
  }
  const c = saved?.config
  const savedRival = rivalById(c?.rival)
  // Pestaña: se acuerda de la última que usaste (la primera vez, la escalera)
  const [mode, setModeState] = useState(() => {
    try {
      const saved = localStorage.getItem(MODE_KEY)
      return MODES.some(([id]) => id === saved) ? saved : 'escalera'
    } catch {
      return 'escalera'
    }
  })
  const setMode = (m) => {
    setModeState(m)
    try {
      localStorage.setItem(MODE_KEY, m)
    } catch {
      /* sin storage */
    }
  }

  return (
    <main className="cpu-setup">
      <button className="back" onClick={onBack}>
        ‹ Volver
      </button>
      <h2 className="page-title">Contra la máquina</h2>

      {saved && (
        <section className="panel invites">
          <h3>Tenés una partida empezada</h3>
          <button className="room-row" onClick={onResume}>
            <span>
              {savedRival ? `Contra ${savedRival.name}` : c.players === 2 ? 'Mano a mano' : 'De a cuatro'}{' '}
              <span className="muted">
                {saved.score[0]} a {saved.score[1]} · a {c.target} · {LEVEL_TEXT[c.level ?? 'normal']}
              </span>
            </span>
            <span className="tag tag-gold">Seguir</span>
          </button>
          <p className="muted small">Si empezás una nueva, esta se pierde.</p>
        </section>
      )}

      <nav className="settings-tabs cpu-tabs" role="tablist" aria-label="Modo de juego">
        {MODES.map(([id, icon, label]) => (
          <button key={id} role="tab" aria-selected={mode === id} onClick={() => setMode(id)}>
            <Icon name={icon} size={22} strokeWidth={1.9} />
            {label}
          </button>
        ))}
      </nav>

      {mode === 'escalera' && <Ladder onStart={onStart} />}

      {mode === 'aprender' && (
        <>
          <Learner />
          <Rules />
        </>
      )}

      {mode === 'libre' && (
        <>
          <section className="panel">
            <Choice
              label="Jugadores"
              value={prefs.players}
              options={[
                [2, 'Mano a mano'],
                [4, 'De a cuatro'],
              ]}
              onChange={set('players')}
            />
            <Choice
              label="Partida a"
              value={prefs.target}
              options={[
                [15, '15 puntos'],
                [30, '30 puntos'],
              ]}
              onChange={set('target')}
            />
            <Choice label="Dificultad" value={prefs.level} options={Object.entries(LEVEL_TEXT)} onChange={set('level')} />
            <label className="toggle">
              <input type="checkbox" checked={prefs.flor} onChange={(e) => set('flor')(e.target.checked)} />
              <span>Con flor</span>
            </label>
          </section>

          <button className="btn btn-primary" onClick={start}>
            {saved ? 'Empezar una nueva' : 'Jugar'}
          </button>
        </>
      )}
    </main>
  )
}
