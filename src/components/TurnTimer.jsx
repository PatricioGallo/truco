import { useEffect, useState } from 'react'

/** Cuenta regresiva de la jugada. `deadline` es una hora (ms); al llegar a 0 llama a onExpire una vez.
 *  `compact`: versión chica para ir adentro del nombre del rival (segundos + línea que se achica). */
export default function TurnTimer({ deadline, total, mine, onExpire, compact }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!deadline) return
    let fired = false
    const tick = () => {
      const t = Date.now()
      setNow(t)
      if (!fired && t >= deadline) {
        fired = true
        onExpire?.()
      }
    }
    tick()
    const id = setInterval(tick, 250)
    return () => clearInterval(id)
  }, [deadline]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!deadline) return null
  const left = Math.max(0, deadline - now)
  const secs = Math.ceil(left / 1000)
  const ratio = Math.min(1, left / total)
  const urgent = secs <= 7 ? 'is-urgent' : ''
  if (compact) {
    return (
      <>
        <span className={`turn-mini-text ${urgent}`} role="timer" aria-label={`Le quedan ${secs} segundos`}>
          {secs}
        </span>
        <span className={`turn-mini-bar ${urgent}`} aria-hidden="true">
          <i style={{ transform: `scaleX(${ratio})` }} />
        </span>
      </>
    )
  }
  return (
    <div className={`turn-timer ${urgent} ${mine ? 'is-mine' : ''}`} role="timer" aria-live="off">
      <span className="turn-timer-bar">
        <i style={{ transform: `scaleX(${ratio})` }} />
      </span>
      <span className="turn-timer-text">
        {secs > 0 ? `${mine ? 'Te quedan' : 'Le quedan'} ${secs} s` : mine ? 'Se acabó: juega la compu por vos' : 'Se acabó el tiempo'}
      </span>
    </div>
  )
}
