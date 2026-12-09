// Visitas y tiempo de uso, para las estadísticas de la administración.
// Una visita por pestaña: de dónde llegó (link, publicidad con utm_*), en qué dispositivo,
// y un latido por minuto mientras la app está abierta (tiempo en la app y tiempo jugando).
import * as api from '@api'
import { platform, isStandalone } from './pwa.js'

const KEY = 'truco.visit'
let playing = false
let started = false

function session() {
  try {
    let s = sessionStorage.getItem(KEY)
    if (!s) {
      s = (crypto.randomUUID?.() ?? String(Math.random()).slice(2)) + ''
      sessionStorage.setItem(KEY, s)
    }
    return s
  } catch {
    return null
  }
}

/** ¿De dónde vino? Link externo y parámetros utm_* (para medir publicidades). */
function origin() {
  const q = new URLSearchParams(window.location.search)
  let referrer = ''
  try {
    if (document.referrer && new URL(document.referrer).origin !== window.location.origin) referrer = document.referrer
  } catch {
    /* referrer raro */
  }
  return {
    referrer,
    utmSource: q.get('utm_source') || q.get('ref') || '',
    utmMedium: q.get('utm_medium') || '',
    utmCampaign: q.get('utm_campaign') || '',
  }
}

let visitReady = Promise.resolve() // los eventos esperan a que exista la visita (trae de dónde llegó)

/** Arranca la medición (una vez). Vuelve a llamarse al iniciar sesión para asociar la visita. */
export function startVisits() {
  const s = session()
  if (!s) return
  visitReady = api.trackVisit({ session: s, ...origin(), device: platform(), installed: isStandalone() }).catch(() => {})
  if (started) return
  started = true
  const beat = () => {
    if (document.visibilityState === 'visible') api.heartbeat(s, playing).catch(() => {})
  }
  setInterval(beat, 60000)
  document.addEventListener('visibilitychange', beat)
}

/**
 * Anota algo de esta visita para las estadísticas:
 * 'landing' (vio la página de entrada sin sesión), 'demo_start' / 'demo_end' (partida de prueba)
 * y 'demo_signup' (tocó "Registrarme" al terminar la prueba).
 */
export function trackEvent(event) {
  const s = session()
  if (!s) return
  visitReady.then(() => api.trackEvent?.(s, event)).catch(() => {})
}

/** La app avisa si se está jugando una partida (para el "tiempo jugado"). */
export function setPlaying(value) {
  playing = Boolean(value)
}
